/* HUD：准星、命中标记、伤害反馈、击杀信息、雷达、计分与结算界面 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const H = (FPS.HUD = {});
  const $ = (id) => document.getElementById(id);
  const DEG = Math.PI / 180;

  let game = null;
  const els = {};
  const floaters = [];
  const dirs = [];
  const feed = [];
  let radarCtx = null;
  let radarAcc = 0;
  let popupLife = 0;
  let bannerLife = 0;
  let streakLife = 0;
  let flashLife = 0; // 闪光弹致盲剩余时间
  let flashDur = 0; // 本次致盲总时长
  let objLife = 0; // P1-62：目标卡剩余显示时间
  let objOpen = false;
  let dcLife = 0; // P1-67：死亡信息卡剩余显示时间
  let dmgSrcLife = 0; // P1-66：受击来源文字剩余时间
  const cache = {};
  const _v = new THREE.Vector3();

  H.vignette = 0;

  H.init = function (g) {
    game = g;
    [
      'hud', 'scoreBlue', 'scoreRed', 'nameBlue', 'nameRed', 'matchTarget', 'matchTimer', 'radar', 'killfeed', 'crosshair',
      'hitmarker', 'scope', 'dmgVignette', 'dmgDir', 'floaters', 'killPopup', 'healthBox', 'healthNum',
      'healthBar', 'weaponName', 'ammoMag', 'ammoReserve', 'bags', 'respawn', 'banner', 'streakBanner', 'invuln', 'invulnText', 'prompt',
      'nadeRow', 'flashOverlay',
      'scoreboard', 'sbMode', 'sbBody', 'sbFootL', 'sbFootR',
      'loadout', 'loadoutBar', 'loadoutHint', 'loadoutTip',
      'dmgSrc', 'c4Chip', 'reloadRing',
      'objectiveCard', 'ocTitle', 'ocGoal', 'ocState', 'ocKeys',
      'deathCard', 'dcTitle', 'dcArrow', 'dcWeapon', 'dcTag', 'dcBar', 'dcHp', 'dcFoot', 'endMe',
    ].forEach((id) => (els[id] = $(id)));
    radarCtx = els.radar.getContext('2d');

    for (let i = 0; i < 12; i++) {
      const el = document.createElement('div');
      el.className = 'floater';
      els.floaters.appendChild(el);
      floaters.push({ el: el, life: 0, dur: 0.7, pos: new THREE.Vector3(), ox: 0 });
    }
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('div');
      el.className = 'dir';
      els.dmgDir.appendChild(el);
      dirs.push({ el: el, life: 0 });
    }
    H.buildBags();
  };

  /** 投掷物数量行：显示当前投掷物与剩余数量；未解锁 / 不可用时整行隐藏 */
  H.nadeRow = function () {
    const el = els.nadeRow;
    if (!el) return;
    const n = game.nade;
    if (!n || !n.type || !nAllowed()) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    const def = FPS.THROWABLES[n.type];
    el.classList.remove('hidden');
    el.classList.toggle('empty', n.count <= 0);
    el.textContent = def.name + ' ×' + n.count + '（G 投掷）';
  };
  /** 感染体形态不可投掷；模式不允许时也不可用 */
  function nAllowed() {
    if (!game.nade || !game.nadeAllowed) return false;
    if (game.player && game.player.infected) return false;
    return true;
  }

  /* ---------- 闪光弹致盲 ---------- */
  /** 全屏白闪 dur 秒；期间由 game 层屏蔽移动 / 切换武器投掷物 / 投掷 / 开火 / 开镜 */
  H.flash = function (dur) {
    const el = els.flashOverlay;
    if (!el) return;
    flashDur = Math.max(0.05, dur || 0);
    flashLife = flashDur;
    el.style.opacity = '1';
  };
  /** 是否正处于致盲状态 */
  H.isFlashed = function () {
    return flashLife > 0;
  };
  /** 立即解除致盲（回合重置 / 复位用） */
  H.clearFlash = function () {
    flashLife = 0;
    flashDur = 0;
    if (els.flashOverlay) els.flashOverlay.style.opacity = '0';
  };

  /** 武器槽位条：按当前方案的三个槽位生成（空槽位灰显） */
  H.buildBags = function () {    const bag = FPS.Store.bag();
    els.bags.innerHTML = '';
    FPS.SLOT_KEYS.forEach((key, i) => {
      const w = bag[key] ? FPS.WEAPONS[bag[key]] : null;
      const el = document.createElement('div');
      el.className = 'bag' + (w ? '' : ' empty');
      el.dataset.slot = i;
      el.innerHTML = '<b>' + (i + 1) + '</b>' + (w ? w.name : '空');
      els.bags.appendChild(el);
    });
  };

  H.show = function (v) {
    els.hud.classList.toggle('hidden', !v);
  };

  H.reset = function (cfg) {
    cache.hp = cache.wkey = cache.score = cache.timer = cache.inv = cache.target = cache.bombOn = cache.gap = cache.vig = cache.inf = null;
    cache.rp = cache.c4 = null;
    radarAcc = 0;
    H.clearFlash();
    H.hideObjective();
    H.hideDeathCard();
    dmgSrcLife = 0;
    if (els.dmgSrc) els.dmgSrc.classList.remove('show');
    if (els.c4Chip) els.c4Chip.classList.add('hidden');
    const opt = FPS.TIME_OPTIONS.find((t) => t.sec === cfg.timeLimit);
    H.timeLabel = opt ? opt.label : Math.round(cfg.timeLimit / 60) + ' 分钟';
    H.buildBags();
    els.killfeed.innerHTML = '';
    feed.length = 0;
    floaters.forEach((f) => {
      f.life = 0;
      f.el.style.opacity = 0;
    });
    dirs.forEach((d) => {
      d.life = 0;
      d.el.style.opacity = 0;
    });
    els.killPopup.className = '';
    els.respawn.classList.add('hidden');
    els.banner.className = '';
    els.streakBanner.className = '';
    els.streakBanner.innerHTML = '';
    els.prompt.classList.remove('show');
    els.matchTimer.classList.remove('danger');
    H.vignette = 0;
    H.showScoreboard(false);
  };

  /** 按模式计算比分板内容：{ l, r, ln, rn } */
  function scoreView(g) {
    const mode = g.mode;
    const p = g.player;
    if (!mode) return { l: g.score[0], r: g.score[1], ln: '蓝队', rn: '红队' };
    if (mode.ffa) {
      // 个人竞技：左侧是玩家击杀，右侧是当前榜首
      let lead = p;
      for (let i = 0; i < g.combatants.length; i++) {
        const c = g.combatants[i];
        if (c.kills > lead.kills) lead = c;
      }
      return { l: p.kills, r: lead.kills, ln: '你', rn: lead === p ? '榜首' : lead.name };
    }
    if (mode.infection && !mode.infectionDefense) {
      let humans = 0;
      let infected = 0;
      for (let i = 0; i < g.combatants.length; i++) {
        if (g.combatants[i].infected) infected++;
        else humans++;
      }
      return { l: humans, r: infected, ln: '人类', rn: '感染' };
    }
    if (mode.waves) return { l: g.wave || 0, r: p ? p.kills : 0, ln: '波次', rn: '击杀' };
    if (mode.bomb) {
      const b = g.bomb || { score: [0, 0] };
      return { l: b.score[0], r: b.score[1], ln: '进攻', rn: '防守' };
    }
    return { l: g.score[0], r: g.score[1], ln: '蓝队', rn: '红队' };
  }

  /** 顶部中间的模式说明 */
  function modeInfo(g) {
    const mode = g.mode;
    if (!mode) return '';
    const m = FPS.MODES.find((x) => x.id === mode.id);
    const label = m ? m.label : '';
    if (mode.infection && g.prepLeft > 0) return label + ' · 准备 ' + Math.ceil(g.prepLeft) + 's';
    if (mode.waves) return label + ' · 第 ' + (g.wave || 0) + ' 波';
    if (mode.bomb) return label + ' · 第 ' + ((g.bomb && g.bomb.round) || 1) + ' 回合';
    return label + ' · ' + (H.timeLabel || '');
  }

  /** 上下文提示（安放/拆除 C4 等） */
  H.prompt = function (text, danger) {
    const el = els.prompt;
    if (!text) {
      el.classList.remove('show');
      el.classList.remove('danger');
      if (el.textContent) el.textContent = ''; // 同时清空文案，避免切模式后残留上一模式的提示
      return;
    }
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('danger', !!danger);
    el.classList.add('show');
  };

  /* ---------- 即时反馈 ---------- */
  H.hitMarker = function (head, kill) {
    const el = els.hitmarker;
    el.className = '';
    void el.offsetWidth; // 重启动画
    el.className = 'show' + (kill ? ' kill' : head ? ' head' : '');
  };

  H.damageNumber = function (x, y, z, amount, head) {
    let f = floaters[0];
    for (let i = 0; i < floaters.length; i++) {
      if (floaters[i].life <= 0) {
        f = floaters[i];
        break;
      }
      if (floaters[i].life < f.life) f = floaters[i];
    }
    f.pos.set(x, y, z);
    f.life = f.dur = head ? 0.9 : 0.7;
    f.ox = FPS.U.rand(-18, 18);
    f.el.textContent = Math.round(amount);
    f.el.className = 'floater' + (head ? ' head' : '');
  };

  H.damageFrom = function (angle, amount, source) {
    let d = dirs[0];
    for (let i = 0; i < dirs.length; i++) {
      if (dirs[i].life <= 0) {
        d = dirs[i];
        break;
      }
      if (dirs[i].life < d.life) d = dirs[i];
    }
    d.life = 1.3;
    // P1-66：红弧按伤害分级：<15 擦伤 / 15–34 中创 / ≥35 重创
    const cls = amount >= 35 ? 'heavy' : amount >= 15 ? 'medium' : 'light';
    d.el.className = 'dir ' + cls;
    d.el.style.transform = 'rotate(' + angle.toFixed(3) + 'rad)';
    // P1-66：来源文字（攻击者名 + 伤害档位）
    if (els.dmgSrc) {
      dmgSrcLife = 1.6;
      els.dmgSrc.textContent =
        '受击' + (cls === 'heavy' ? ' · 重创' : cls === 'light' ? ' · 擦伤' : '') + (source ? ' · 来自 ' + source : '');
      els.dmgSrc.classList.add('show');
    }
  };

  H.killFeed = function (killer, victim, weaponName, head, killerTeam, victimTeam) {
    const el = document.createElement('div');
    el.className = 'feed';
    const tn = (n, t) => '<span class="' + (t === 0 ? 'b' : 'r') + '">' + n + '</span>';
    el.innerHTML = tn(killer, killerTeam) + '<em' + (head ? ' class="head"' : '') + '>' + (head ? '爆头 · ' : '') + weaponName + '</em>' + tn(victim, victimTeam);
    els.killfeed.appendChild(el);
    feed.push({ el: el, life: 5 });
    while (feed.length > 5) els.killfeed.removeChild(feed.shift().el);
  };

  /**
   * 给刚插入的最后一条击杀信息加连杀角标（×N）。
   * Bot 用灰色角标，玩家用金色角标；连杀数低于门槛时什么都不做。
   */
  H.markFeedStreak = function (streak, cls) {
    if (!streak || streak < FPS.BROADCAST.feedMinStreak) return;
    const last = feed[feed.length - 1];
    if (!last) return;
    const badge = document.createElement('i');
    badge.className = 'sbadge ' + (cls || FPS.BROADCAST.botFeed);
    badge.textContent = '×' + streak;
    // 角标放在「武器名 <em>」之后、受害者名字之前
    const em = last.el.querySelector('em');
    if (em && em.nextSibling) last.el.insertBefore(badge, em.nextSibling);
    else last.el.appendChild(badge);
  };

  H.killPopup = function (name, head) {
    els.killPopup.textContent = (head ? '爆头击杀  ' : '击杀  ') + name;
    els.killPopup.className = '';
    void els.killPopup.offsetWidth;
    els.killPopup.className = 'show' + (head ? ' head' : '');
    popupLife = 1.6;
  };

  H.banner = function (text, cls, dur) {
    els.banner.textContent = text;
    els.banner.className = '';
    void els.banner.offsetWidth;
    els.banner.className = 'show ' + (cls || '');
    bannerLife = dur || 2;
  };

  /**
   * 连杀播报（独立元素与独立计时，不与 #banner 抢位）。
   * tier 为 FPS.BROADCAST.tiers 里的一档；head 为真时追加金色「· 爆头」。
   */
  H.streak = function (tier, head) {
    if (!tier) return;
    const el = els.streakBanner;
    const text = document.createElement('span');
    text.className = 'sText';
    text.textContent = tier.text;
    text.style.color = tier.color;
    text.style.fontSize = tier.size + 'px';
    el.innerHTML = '';
    el.appendChild(text);
    if (head) {
      const tag = document.createElement('span');
      tag.className = 'sHead';
      tag.textContent = FPS.BROADCAST.headTag;
      el.appendChild(tag);
    }
    el.className = '';
    void el.offsetWidth; // 重启动画
    el.className = 'show ' + (tier.cls || '');
    el.style.animationDuration = (tier.dur || 1.6) + 's';
    streakLife = tier.dur || 1.6;
  };

  H.respawn = function (text) {
    if (!text) {
      els.respawn.classList.add('hidden');
      return;
    }
    els.respawn.classList.remove('hidden');
    if (els.respawn.textContent !== text) els.respawn.textContent = text;
  };

  /* ---------- P1-62 开局目标卡 ---------- */
  /**
   * data = { title, goal, state, keys: [{ k: ['W','A'], t: '移动' }] }；dur 为自动隐藏秒数（默认 8s）。
   * 内容全部用 textContent 写入，避免拼接 HTML。
   */
  H.showObjective = function (data, dur) {
    if (!data || !els.objectiveCard) return;
    els.ocTitle.textContent = data.title || '目标';
    els.ocGoal.textContent = data.goal || '';
    if (data.state) {
      els.ocState.textContent = data.state;
      els.ocState.classList.remove('hidden');
    } else {
      els.ocState.classList.add('hidden');
    }
    els.ocKeys.innerHTML = '';
    (data.keys || []).forEach((row) => {
      const line = document.createElement('div');
      (row.k || []).forEach((key) => {
        const kb = document.createElement('kbd');
        kb.textContent = key;
        line.appendChild(kb);
      });
      const txt = document.createElement('span');
      txt.textContent = ' ' + (row.t || '');
      line.appendChild(txt);
      els.ocKeys.appendChild(line);
    });
    els.objectiveCard.classList.remove('closing');
    els.objectiveCard.classList.remove('hidden');
    objLife = dur || 8;
    objOpen = true;
  };
  H.hideObjective = function () {
    objLife = 0;
    objOpen = false;
    if (!els.objectiveCard) return;
    els.objectiveCard.classList.add('hidden');
    els.objectiveCard.classList.remove('closing');
  };
  /** H 键：打开时关闭，关闭时重新展示并重新计时 */
  H.toggleObjective = function (data, dur) {
    if (objOpen) H.hideObjective();
    else H.showObjective(data, dur);
  };
  H.objectiveOpen = function () {
    return objOpen;
  };

  /* ---------- P1-67 死亡信息卡 ---------- */
  /** 角度（弧度，0=正前，正=右）→ 方位文字 */
  function dirWord(angle) {
    const d = ((((angle * 180) / Math.PI) % 360) + 540) % 360 - 180;
    const a = Math.abs(d);
    if (a <= 30) return '正前方';
    if (a <= 75) return d > 0 ? '右前方' : '左前方';
    if (a <= 120) return d > 0 ? '右侧' : '左侧';
    if (a <= 150) return d > 0 ? '右后方' : '左后方';
    return '正后方';
  }
  /** info = { name, weapon, head, hp, maxHp, angle, dist, self }；传空隐藏 */
  H.deathCard = function (info) {
    if (!els.deathCard) return;
    if (!info) {
      H.hideDeathCard();
      return;
    }
    els.dcTitle.textContent = info.self ? '你被自己的投掷物击杀' : '你被 ' + info.name + ' 击杀';
    els.dcWeapon.textContent = info.weapon || '';
    els.dcTag.classList.toggle('hidden', !info.head);
    const maxHp = info.maxHp || 100;
    const hp = Math.max(0, Math.min(maxHp, Math.round(info.hp || 0)));
    els.dcBar.style.width = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100))) + '%';
    els.dcHp.textContent = String(hp);
    if (info.self) {
      els.dcArrow.classList.add('hidden');
      els.dcFoot.textContent = '注意投掷物的爆炸半径';
    } else {
      els.dcArrow.classList.remove('hidden');
      els.dcArrow.style.transform = 'rotate(' + (info.angle || 0).toFixed(3) + 'rad)';
      els.dcFoot.textContent = '来自' + dirWord(info.angle || 0) + ' · ' + (info.dist || 0).toFixed(1) + ' 米';
    }
    els.deathCard.classList.remove('hidden');
    dcLife = 3.2;
  };
  H.hideDeathCard = function () {
    dcLife = 0;
    if (els.deathCard) els.deathCard.classList.add('hidden');
  };

  /* ---------- 局内选包（B 键） ---------- */
  let loKey = null;
  let tipText = null;

  /** 方案卡：键号 + 方案名 + 三槽缩略（文本一律走 textContent，方案名是玩家输入） */
  function loCard(key, name, slots, cls) {
    const el = document.createElement('div');
    el.className = 'lo-card' + (cls || '');
    if (key) {
      const k = document.createElement('span');
      k.className = 'lo-key';
      k.textContent = key;
      el.appendChild(k);
    }
    const n = document.createElement('span');
    n.className = 'lo-name';
    n.textContent = name;
    el.appendChild(n);
    const s = document.createElement('div');
    s.className = 'lo-slots';
    s.textContent = slots;
    el.appendChild(s);
    return el;
  }

  /**
   * 刷新选包横条：list 为全部方案，opt = { active, disabled, infected, hint }。
   * 内容没变时不重建 DOM（game.js 每帧调用）。
   */
  H.setLoadout = function (list, opt) {
    opt = opt || {};
    const key = JSON.stringify([list, opt.active, opt.disabled, opt.infected, opt.hint]);
    if (key === loKey) return;
    loKey = key;
    const bar = els.loadoutBar;
    bar.innerHTML = '';
    if (opt.infected) {
      bar.appendChild(loCard('', '感染者无背包', FPS.INFECTED_WEAPON.name, ' disabled'));
    } else {
      for (let i = 0; i < FPS.MAX_BAGS; i++) {
        const b = list[i];
        if (!b) {
          bar.appendChild(loCard(String(i + 1), '空', '—', ' empty disabled'));
          continue;
        }
        const slots = FPS.SLOT_KEYS.map((k) => (b[k] && FPS.WEAPONS[b[k]] ? FPS.WEAPONS[b[k]].name : '空')).join(' / ');
        const cls = (i === opt.active ? ' active' : '') + (opt.disabled ? ' disabled' : '');
        bar.appendChild(loCard(String(i + 1), b.name, slots, cls));
      }
    }
    els.loadoutHint.textContent = opt.hint || '';
  };

  /** 选包横条显示 / 隐藏 */
  H.showLoadout = function (v) {
    els.loadout.classList.toggle('hidden', !v);
  };

  /** 开局提示：传空串隐藏 */
  H.loadoutTip = function (text) {
    text = text || '';
    if (text === tipText) return;
    tipText = text;
    els.loadoutTip.textContent = text;
    els.loadoutTip.classList.toggle('hidden', !text);
  };

  /* ---------- 每帧刷新 ---------- */
  H.update = function (dt) {
    const p = game.player;
    const w = game.weapons;
    const cam = game.camera;

    // 闪光弹致盲：白屏随时间衰减
    if (flashLife > 0) {
      flashLife -= dt;
      const t = flashLife / flashDur;
      if (els.flashOverlay) els.flashOverlay.style.opacity = String(Math.max(0, Math.min(1, t * 1.6)));
      if (flashLife <= 0) {
        flashLife = 0;
        if (els.flashOverlay) els.flashOverlay.style.opacity = '0';
      }
    }

    // 准星：间距随扩散变化，开镜或阵亡时隐藏
    const scoped = w.scopeT > 0.5;
    const gap = Math.max(3, Math.tan(w.spreadDeg() * DEG) * (window.innerHeight / 2) / Math.tan(cam.fov * DEG / 2));
    const gapKey = gap.toFixed(1) + 'px';
    if (cache.gap !== gapKey) {
      cache.gap = gapKey;
      els.crosshair.style.setProperty('--gap', gapKey);
    }
    const chOpacity = !p.alive || scoped ? '0' : '1';
    if (cache.ch !== chOpacity) {
      cache.ch = chOpacity;
      els.crosshair.style.opacity = chOpacity;
      els.scope.style.opacity = scoped ? '1' : '0';
    }

    // 生命
    const hp = Math.max(0, Math.ceil(p.health));
    if (hp !== cache.hp) {
      cache.hp = hp;
      els.healthNum.textContent = hp;
      els.healthBar.style.width = hp + '%';
      els.healthBox.classList.toggle('low', hp <= 30);
    }

    // 武器与弹药
    const b = w.bag;
    const reloading = w.reloadT >= 0;
    const wkey =
      (p.infected ? 'infected' : w.bags.map((x) => x.def.id).join(',')) +
      '|' + w.cur + '|' + b.ammo + '|' + b.reserve + '|' + reloading;
    if (wkey !== cache.wkey) {
      cache.wkey = wkey;
      if (p.infected) {
        els.weaponName.textContent = FPS.INFECTED_WEAPON.name + ' · ' + FPS.INFECTED_WEAPON.cls;
        els.ammoMag.textContent = '近战';
        els.ammoReserve.textContent = '';
        els.ammoMag.classList.remove('empty');
      } else if (b.def.melee) {
        els.weaponName.textContent = b.def.name + ' · ' + b.def.cls;
        els.ammoMag.textContent = '近战';
        els.ammoReserve.textContent = '';
        els.ammoMag.classList.remove('empty');
      } else {
        // P1-66：换弹时保留弹药数字，由外圈环形进度 + 武器名后缀「换弹中」提示
        els.weaponName.textContent = b.def.name + ' · ' + b.def.cls + (reloading ? ' · 换弹中' : '');
        els.ammoMag.textContent = b.ammo;
        els.ammoReserve.textContent = '/ ' + b.reserve;
        els.ammoMag.classList.toggle('empty', !reloading && b.ammo <= Math.ceil(b.def.magSize * 0.2));
      }
      const nodes = els.bags.children;
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].classList.toggle('active', !p.infected && +nodes[i].dataset.slot === b.slot);
      }
    }
    // P1-66：换弹环形进度（围住弹药数字），仅在换弹期间显示
    const rp = reloading ? Math.min(1, Math.max(0, w.reloadT / (w.reloadDur || 1))) : 0;
    const rpKey = reloading ? rp.toFixed(3) : 'off';
    if (rpKey !== cache.rp) {
      cache.rp = rpKey;
      if (els.reloadRing) {
        els.reloadRing.classList.toggle('on', reloading);
        if (reloading) els.reloadRing.style.setProperty('--rp', String(Math.round(rp * 100)));
      }
    }

    // 投掷物数量（变化时才写 DOM）
    const nk = game.nade ? game.nade.type + '|' + game.nade.count + '|' + game.nadeAllowed : '';
    if (nk !== cache.nade) {
      cache.nade = nk;
      H.nadeRow();
    }

    // 比分与时间（按模式切换）
    const sv = scoreView(game);
    const sk = sv.l + ':' + sv.r + ':' + sv.ln + ':' + sv.rn;
    if (sk !== cache.score) {
      cache.score = sk;
      els.scoreBlue.textContent = sv.l;
      els.scoreRed.textContent = sv.r;
      els.nameBlue.textContent = sv.ln;
      els.nameRed.textContent = sv.rn;
    }
    const mi = modeInfo(game);
    if (mi !== cache.target) {
      cache.target = mi;
      els.matchTarget.textContent = mi;
    }
    const bombOn = !!(game.mode && game.mode.bomb && game.bomb && game.bomb.planted);
    const bombState = game.mode && game.mode.bomb && game.bomb ? game.bomb : null;
    // 回合休整期显示休整倒计时，其余时间显示回合倒计时
    const tsec = bombOn
      ? bombState.bombTimer
      : bombState
      ? bombState.phase === 'intermission'
        ? bombState.inter
        : bombState.timer
      : game.timeLeft;
    const tt = FPS.U.fmtTime(tsec);
    if (tt !== cache.timer) {
      cache.timer = tt;
      els.matchTimer.textContent = tt;
    }
    if (cache.bombOn !== bombOn) {
      cache.bombOn = bombOn;
      els.matchTimer.classList.toggle('danger', bombOn);
    }

    // P1-65：C4 状态常驻条（仅爆破模式）—— 未安放 / 已安放倒计时 / 回合休整
    let chip = '';
    if (bombState) {
      if (bombState.phase !== 'live') {
        chip = '第 ' + bombState.round + ' 回合结束 · 休整 ' + Math.max(0, Math.ceil(bombState.inter)) + 's';
      } else if (bombState.planted) {
        chip = 'C4 已安放 · 爆炸倒计时 ' + Math.max(0, Math.ceil(bombState.bombTimer)) + 's';
      } else {
        chip = 'C4 未安放 · 安放点 ' + (bombState.siteName ? bombState.siteName + ' 点' : '见雷达');
      }
    }
    const c4Key = chip + '|' + (bombState ? (bombState.planted ? 'p' : 'n') + bombState.phase : '');
    if (c4Key !== cache.c4) {
      cache.c4 = c4Key;
      if (els.c4Chip) {
        els.c4Chip.classList.toggle('hidden', !chip);
        els.c4Chip.classList.toggle('danger', !!(bombState && bombState.planted && bombState.phase === 'live'));
        els.c4Chip.classList.toggle('inter', !!(bombState && bombState.phase !== 'live'));
        if (chip) els.c4Chip.textContent = chip;
      }
    }

    // 复活无敌倒计时
    const inv = p.alive && p.spawnProtect > 0 ? p.spawnProtect : 0;
    const invKey = inv > 0 ? inv.toFixed(1) : '0';
    if (invKey !== cache.inv) {
      cache.inv = invKey;
      els.invuln.classList.toggle('show', inv > 0);
      els.invulnText.textContent = '无敌 ' + inv.toFixed(1) + 's';
    }

    // 受击红屏 + 低血量脉动
    H.vignette = Math.max(0, H.vignette - dt * 1.6);
    const low = p.alive && p.health <= 30 ? 0.32 + 0.14 * Math.sin(game.time * 5) : 0;
    const vigKey = Math.max(H.vignette, low).toFixed(2);
    if (cache.vig !== vigKey) {
      cache.vig = vigKey;
      els.dmgVignette.style.opacity = vigKey;
    }

    // 伤害数字
    for (let i = 0; i < floaters.length; i++) {
      const f = floaters[i];
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.el.style.opacity = 0;
        continue;
      }
      _v.copy(f.pos).project(cam);
      if (_v.z > 1 || _v.z < -1) {
        f.el.style.opacity = 0;
        continue;
      }
      const t = 1 - f.life / f.dur;
      const x = (_v.x * 0.5 + 0.5) * window.innerWidth + f.ox;
      const y = (-_v.y * 0.5 + 0.5) * window.innerHeight - 18 - t * 44;
      f.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      f.el.style.opacity = Math.min(1, (f.life / f.dur) * 2.2).toFixed(2);
    }

    // 受击方向
    for (let i = 0; i < dirs.length; i++) {
      const d = dirs[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      d.el.style.opacity = Math.max(0, Math.min(1, d.life)).toFixed(2);
    }

    // 击杀提示、播报、击杀信息过期
    if (popupLife > 0) {
      popupLife -= dt;
      if (popupLife <= 0) els.killPopup.className = '';
    }
    if (bannerLife > 0) {
      bannerLife -= dt;
      if (bannerLife <= 0) els.banner.className = '';
    }
    if (streakLife > 0) {
      streakLife -= dt;
      if (streakLife <= 0) {
        els.streakBanner.className = '';
        els.streakBanner.innerHTML = '';
      }
    }
    // P1-62：目标卡倒计时（最后 0.3s 淡出后自动隐藏）
    if (objLife > 0) {
      objLife -= dt;
      if (objLife <= 0.3) els.objectiveCard.classList.add('closing');
      if (objLife <= 0) H.hideObjective();
    }
    // P1-67：死亡信息卡倒计时
    if (dcLife > 0) {
      dcLife -= dt;
      if (dcLife <= 0) H.hideDeathCard();
    }
    // P1-66：受击来源文字倒计时
    if (dmgSrcLife > 0) {
      dmgSrcLife -= dt;
      if (dmgSrcLife <= 0 && els.dmgSrc) els.dmgSrc.classList.remove('show');
    }
    for (let i = feed.length - 1; i >= 0; i--) {
      feed[i].life -= dt;
      if (feed[i].life < 0.6) feed[i].el.style.opacity = Math.max(0, feed[i].life / 0.6).toFixed(2);
      if (feed[i].life <= 0) {
        els.killfeed.removeChild(feed[i].el);
        feed.splice(i, 1);
      }
    }

    // 雷达约 30Hz 刷新，避免每帧重绘 canvas
    radarAcc += dt;
    if (radarAcc >= 1 / 30) {
      radarAcc = 0;
      drawRadar();
    }

    // 战绩面板：显示期间按 10Hz 刷新，保证数字与游戏内统计同步
    if (scoreboardOn) {
      sbAcc += dt;
      if (sbAcc >= 0.1) {
        sbAcc = 0;
        renderScoreboard();
      }
    }
  };

  /* ---------- 雷达 ---------- */
  function drawRadar() {
    const ctx = radarCtx;
    const S = els.radar.width;
    const c = S / 2;
    const R = c - 4;
    const p = game.player;
    const scale = R / 32; // 雷达半径对应 32 米
    const sy = Math.sin(p.yaw);
    const cy = Math.cos(p.yaw);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(12,22,32,0.62)';
    ctx.fillRect(0, 0, S, S);

    // 地图（以前进方向为上）
    ctx.setTransform(cy * scale, sy * scale, -sy * scale, cy * scale, c, c);
    ctx.fillStyle = 'rgba(150,170,185,0.38)';
    const deck = game.map.bounds;
    ctx.fillRect(deck.x0 - p.pos.x, deck.z0 - p.pos.z, deck.x1 - deck.x0, deck.z1 - deck.z0);
    const rects = game.map.radarRects;
    ctx.fillStyle = 'rgba(205,215,225,0.75)';
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      ctx.fillRect(r.x0 - p.pos.x, r.z0 - p.pos.z, r.x1 - r.x0, r.z1 - r.z0);
    }

    // 角色
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const now = game.time;
    const ffa = !!(game.mode && game.mode.ffa);
    for (let i = 0; i < game.combatants.length; i++) {
      const o = game.combatants[i];
      if (!o.alive || o === p) continue;
      // 个人竞技里所有人都是敌人，雷达直接全显示
      let show = ffa ? true : o.team === p.team;
      if (!show) show = now - o.lastShotTime < 2;
      if (!show) {
        for (let j = 0; j < game.bots.length; j++) {
          const b = game.bots[j];
          if (b.team === p.team && b.alive && b.targetVisible && b.target === o) {
            show = true;
            break;
          }
        }
      }
      if (!show) continue;
      const dx = o.pos.x - p.pos.x;
      const dz = o.pos.z - p.pos.z;
      let x = (dx * cy - dz * sy) * scale;
      let y = (dx * sy + dz * cy) * scale;
      const d = Math.hypot(x, y);
      if (d > R - 5) {
        x *= (R - 5) / d;
        y *= (R - 5) / d;
      }
      ctx.fillStyle = o.team === 0 ? '#58a6ff' : '#ff5a48';
      ctx.beginPath();
      ctx.arc(c + x, c + y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // P1-65：爆破模式雷达标出安放点与已安放的 C4（超出雷达半径时钉在边缘）
    const B = game.mode && game.mode.bomb ? game.bomb : null;
    if (B) {
      const mark = (wx, wz, color, fill, label, radius) => {
        let mx = ((wx - p.pos.x) * cy - (wz - p.pos.z) * sy) * scale;
        let my = ((wx - p.pos.x) * sy + (wz - p.pos.z) * cy) * scale;
        const dd = Math.hypot(mx, my);
        if (dd > R - 9) {
          mx *= (R - 9) / dd;
          my *= (R - 9) / dd;
        }
        ctx.fillStyle = fill;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(c + mx, c + my, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = 'bold ' + (label.length > 1 ? 8 : 11) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, c + mx, c + my + 0.5);
      };
      if (B.site && B.phase === 'live') {
        mark(B.site.x, B.site.z, 'rgba(255,209,102,.95)', 'rgba(40,32,10,.85)', B.siteName || '包', 9);
      }
      if (B.planted && B.plantPos && B.phase === 'live') {
        ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now * 10);
        mark(B.plantPos.x, B.plantPos.z, 'rgba(255,70,60,.98)', 'rgba(70,10,10,.9)', 'C4', 10);
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();

    // 玩家
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(c, c - 7);
    ctx.lineTo(c + 5, c + 5);
    ctx.lineTo(c, c + 2);
    ctx.lineTo(c - 5, c + 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.stroke();
  }

  /* ---------- 战绩面板（按住 Tab 显示，松开隐藏） ---------- */
  let scoreboardOn = false;
  let sbAcc = 0;

  /** 按住 Tab 显示 / 松开隐藏；只切显示，不影响任何游戏状态 */
  H.showScoreboard = function (v) {
    scoreboardOn = !!v;
    els.scoreboard.classList.toggle('hidden', !scoreboardOn);
    if (scoreboardOn) renderScoreboard();
  };

  /** 面板是否处于显示状态（输入层判断用） */
  H.scoreboardVisible = function () {
    return scoreboardOn;
  };

  /** 玩家所在分组标题与配色；感染模式按“人类/感染”分，其余按阵营分 */
  function groupsOf(g) {
    const mode = g.mode;
    if (mode && mode.ffa) return [{ title: '全部选手', cls: '', test: () => true }];
    if (mode && mode.infection) {
      return [
        { title: '人类', cls: 'b', test: (c) => !c.infected },
        { title: '感染', cls: 'r', test: (c) => !!c.infected },
      ];
    }
    return [
      { title: FPS.TEAM_NAME[0], cls: 'b', test: (c) => c.team === 0 },
      { title: FPS.TEAM_NAME[1], cls: 'r', test: (c) => c.team !== 0 },
    ];
  }

  /** 单行 HTML：阵营标签 + 名字 + 击杀 + 死亡 + 当前连杀 + 最高连杀 + 状态 */
  function sbRow(c) {
    const mode = game.mode;
    const ffa = !!(mode && mode.ffa);
    const tagCls = mode && mode.infection ? (c.infected ? 'inf' : 'human') : '';
    const tag = mode && mode.infection ? '<span class="tag ' + tagCls + '">' + (c.infected ? '感染' : '人类') + '</span>' : '';
    const teamCls = ffa ? '' : c.team === 0 ? 'b' : 'r';
    // 当前连杀与 FPS.BROADCAST 同口径：超过连杀窗口未再击杀则按 0 显示
    const BC = FPS.BROADCAST;
    const streak = c.streak > 0 && c.streakT >= 0 && game.time - c.streakT <= BC.window ? c.streak : 0;
    const maxStreak = c.maxStreak || 0;
    return (
      '<tr class="' + (c.isPlayer ? 'me' : '') + (c.alive ? '' : ' dead') + '">' +
      '<td class="' + teamCls + '">' + c.name + tag + '</td>' +
      '<td class="num">' + c.kills + '</td>' +
      '<td class="num">' + c.deaths + '</td>' +
      '<td class="num sbStreak">' + streak + '</td>' +
      '<td class="num sbStreak">' + maxStreak + '</td>' +
      '<td class="num">' + (c.alive ? '存活' : '阵亡') + '</td>' +
      '</tr>'
    );
  }

  /** 组内排序：击杀多者在前，玩家置顶 */
  function sbSort(list) {
    return list.slice().sort((a, b) => {
      if (a.isPlayer !== b.isPlayer) return a.isPlayer ? -1 : 1;
      return b.kills - a.kills || a.deaths - b.deaths;
    });
  }

  function renderScoreboard() {
    const g = game;
    if (!g || !g.combatants) return;
    const mode = g.mode;
    const groups = groupsOf(g);
    let html = '';
    for (let i = 0; i < groups.length; i++) {
      const gr = groups[i];
      const list = sbSort(g.combatants.filter(gr.test));
      if (!list.length) continue;
      html += '<div class="sbTeam ' + gr.cls + '">' + gr.title + ' · ' + list.length + ' 人</div>';
      html +=
        '<table class="sbTable"><thead><tr><th>玩家</th><th style="text-align:right">击杀</th>' +
        '<th style="text-align:right">死亡</th><th style="text-align:right">当前连杀</th>' +
        '<th style="text-align:right">最高连杀</th><th style="text-align:right">状态</th></tr></thead><tbody>' +
        list.map(sbRow).join('') +
        '</tbody></table>';
    }
    els.sbBody.innerHTML = html;

    const md = FPS.MODES.find((x) => x.id === (mode && mode.id));
    els.sbMode.textContent = md ? md.label : '';

    // 底部：队伍比分 / 玩家爆头（沿用游戏内已有统计口径）
    let left = '';
    if (mode && mode.ffa) {
      left = '你的击杀 ' + g.player.kills;
    } else if (mode && mode.infection) {
      let humans = 0;
      let infected = 0;
      for (let i = 0; i < g.combatants.length; i++) {
        if (g.combatants[i].infected) infected++;
        else humans++;
      }
      left = '人类 ' + humans + ' · 感染 ' + infected;
    } else if (mode && mode.waves) {
      left = '第 ' + (g.wave || 0) + ' 波';
    } else {
      left = FPS.TEAM_NAME[0] + ' ' + g.score[0] + ' : ' + g.score[1] + ' ' + FPS.TEAM_NAME[1];
    }
    els.sbFootL.textContent = left;
    els.sbFootR.textContent = '你的爆头 ' + (g.headshots || 0) + ' · 按住 Tab 查看';
  }

  /* ---------- 结算 ---------- */
  H.showEnd = function (winner, score, list, coins, opt) {
    opt = opt || {};
    const title = $('endTitle');
    if (opt.title) {
      title.textContent = opt.title;
      title.className = opt.cls || 'draw';
    } else {
      title.textContent = winner === 0 ? '胜利' : winner === 1 ? '失败' : '平局';
      title.className = winner === 0 ? 'win' : winner === 1 ? 'lose' : 'draw';
    }
    $('endScore').innerHTML =
      opt.scoreHtml || '<span class="b">' + score[0] + '</span><i>:</i><span class="r">' + score[1] + '</span>';
    const rows = list
      .slice()
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .map(
        (c) =>
          '<tr class="' + (c.team === 0 ? 'b' : 'r') + (c.isPlayer ? ' me' : '') + '"><td>' + c.name + '</td><td>' +
          FPS.TEAM_NAME[c.team] + '</td><td>' + c.kills + '</td><td>' + c.deaths + '</td></tr>'
      )
      .join('');
    $('endTable').innerHTML =
      '<tr><th>玩家</th><th>阵营</th><th>击杀</th><th>阵亡</th></tr>' + rows;
    // P1-71：结算页「我的本局」——K/D、爆头、命中率、金币拆解、累计胜率
    const em = els.endMe || $('endMe');
    const ec = $('endCoins');
    const me = opt.me;
    if (me && em) {
      const kd = me.deaths > 0 ? (me.kills / me.deaths).toFixed(2) : String(me.kills);
      const acc = me.shots > 0 ? Math.round((me.hits / me.shots) * 100) + '%' : '—';
      const hsRate = me.kills > 0 ? Math.round((me.headshots / me.kills) * 100) + '%' : '—';
      const st = FPS.Store.stats ? FPS.Store.stats() : FPS.Store.get().stats || { matches: 0, wins: 0 };
      const wr = st.matches > 0 ? Math.round((st.wins / st.matches) * 100) : 0;
      const rows = (me.breakdown || [])
        .map((x) => '<div class="rowline"><span>' + x.label + '</span><span>+' + x.value + '</span></div>')
        .join('');
      em.innerHTML =
        '<h4>我的本局</h4>' +
        '<div class="em-grid">' +
        '<div><span class="k">击杀 / 阵亡</span><span class="v">' + me.kills + ' / ' + me.deaths + '</span></div>' +
        '<div><span class="k">K/D</span><span class="v">' + kd + '</span></div>' +
        '<div><span class="k">爆头（爆头率）</span><span class="v">' + me.headshots + ' <small>' + hsRate + '</small></span></div>' +
        '<div><span class="k">命中率</span><span class="v">' + acc + '</span></div>' +
        '</div>' +
        '<div class="em-coins">' +
        (rows || '<div class="rowline"><span>对局奖励</span><span>+' + (coins || 0) + '</span></div>') +
        '<div class="total"><span>本局金币</span><b>+' + (coins || 0) + '</b></div>' +
        '</div>' +
        '<div class="em-career"><span>累计 ' + st.matches + ' 局 · 胜 ' + st.wins + ' 局 · 累计胜率 ' + wr + '%</span>' +
        '<span>金币余额 ' + FPS.Store.coins() + '</span></div>';
      em.classList.remove('hidden');
      if (ec) {
        ec.classList.add('hidden');
        ec.innerHTML = '';
        ec.classList.remove('show');
      }
    } else {
      if (em) {
        em.classList.add('hidden');
        em.innerHTML = '';
      }
      if (ec) {
        ec.classList.remove('hidden');
        ec.innerHTML = '本局获得 <b>+' + (coins || 0) + '</b> 金币　总余额 <b>' + FPS.Store.coins() + '</b>';
        ec.classList.add('show');
      }
    }
  };
})();
