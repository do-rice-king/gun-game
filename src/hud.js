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
  let popupLife = 0;
  let bannerLife = 0;
  const cache = {};
  const _v = new THREE.Vector3();

  H.vignette = 0;

  H.init = function (g) {
    game = g;
    [
      'hud', 'scoreBlue', 'scoreRed', 'matchTarget', 'matchTimer', 'radar', 'killfeed', 'crosshair',
      'hitmarker', 'scope', 'dmgVignette', 'dmgDir', 'floaters', 'killPopup', 'healthBox', 'healthNum',
      'healthBar', 'weaponName', 'ammoMag', 'ammoReserve', 'bags', 'respawn', 'banner', 'invuln', 'invulnText',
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

  /** 背包槽位条：按当前背包生成（含空槽位） */
  H.buildBags = function () {
    const bag = FPS.Store.bag();
    els.bags.innerHTML = '';
    for (let i = 0; i < FPS.BAG_SLOTS; i++) {
      const id = bag[i];
      const w = id ? FPS.WEAPONS[id] : null;
      const el = document.createElement('div');
      el.className = 'bag' + (w ? '' : ' empty');
      el.dataset.slot = i;
      el.innerHTML = '<b>' + (i + 1) + '</b>' + (w ? w.name : '空');
      els.bags.appendChild(el);
    }
  };

  H.show = function (v) {
    els.hud.classList.toggle('hidden', !v);
  };

  H.reset = function (cfg) {
    cache.hp = cache.wkey = cache.score = cache.timer = cache.inv = null;
    const opt = FPS.TIME_OPTIONS.find((t) => t.sec === cfg.timeLimit);
    const timeLabel = opt ? opt.label : Math.round(cfg.timeLimit / 60) + ' 分钟';
    els.matchTarget.textContent =
      (cfg.mode === 'combat' ? '竞技模式' : '目标 ' + cfg.killTarget) + ' · ' + timeLabel;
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
    H.vignette = 0;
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

  H.damageFrom = function (angle, amount) {
    let d = dirs[0];
    for (let i = 0; i < dirs.length; i++) {
      if (dirs[i].life <= 0) {
        d = dirs[i];
        break;
      }
      if (dirs[i].life < d.life) d = dirs[i];
    }
    d.life = 1.3;
    d.el.style.transform = 'rotate(' + angle.toFixed(3) + 'rad)';
  };

  H.killFeed = function (killer, victim, weaponName, head, killerTeam, victimTeam) {
    const el = document.createElement('div');
    el.className = 'feed';
    const tn = (n, t) => '<span class="' + (t === 0 ? 'b' : 'r') + '">' + n + '</span>';
    el.innerHTML = tn(killer, killerTeam) + '<em>' + (head ? '爆头 · ' : '') + weaponName + '</em>' + tn(victim, victimTeam);
    els.killfeed.appendChild(el);
    feed.push({ el: el, life: 5 });
    while (feed.length > 5) els.killfeed.removeChild(feed.shift().el);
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

  H.respawn = function (text) {
    if (!text) {
      els.respawn.classList.add('hidden');
      return;
    }
    els.respawn.classList.remove('hidden');
    if (els.respawn.textContent !== text) els.respawn.textContent = text;
  };

  /* ---------- 每帧刷新 ---------- */
  H.update = function (dt) {
    const p = game.player;
    const w = game.weapons;
    const cam = game.camera;

    // 准星：间距随扩散变化，开镜或阵亡时隐藏
    const scoped = w.scopeT > 0.5;
    const gap = Math.max(3, Math.tan(w.spreadDeg() * DEG) * (window.innerHeight / 2) / Math.tan(cam.fov * DEG / 2));
    els.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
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
    const wkey = w.bags.map((x) => x.def.id).join(',') + '|' + w.cur + '|' + b.ammo + '|' + b.reserve + '|' + reloading;
    if (wkey !== cache.wkey) {
      cache.wkey = wkey;
      els.weaponName.textContent = b.def.name + ' · ' + b.def.cls;
      els.ammoMag.textContent = reloading ? '换弹中' : b.ammo;
      els.ammoReserve.textContent = '/ ' + b.reserve;
      els.ammoMag.classList.toggle('empty', !reloading && b.ammo <= Math.ceil(b.def.magSize * 0.2));
      const nodes = els.bags.children;
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].classList.toggle('active', +nodes[i].dataset.slot === b.slot);
      }
    }

    // 比分与时间
    const sk = game.score[0] + ':' + game.score[1];
    if (sk !== cache.score) {
      cache.score = sk;
      els.scoreBlue.textContent = game.score[0];
      els.scoreRed.textContent = game.score[1];
    }
    const tt = FPS.U.fmtTime(game.timeLeft);
    if (tt !== cache.timer) {
      cache.timer = tt;
      els.matchTimer.textContent = tt;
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
    els.dmgVignette.style.opacity = Math.max(H.vignette, low).toFixed(2);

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
    for (let i = feed.length - 1; i >= 0; i--) {
      feed[i].life -= dt;
      if (feed[i].life < 0.6) feed[i].el.style.opacity = Math.max(0, feed[i].life / 0.6).toFixed(2);
      if (feed[i].life <= 0) {
        els.killfeed.removeChild(feed[i].el);
        feed.splice(i, 1);
      }
    }

    drawRadar();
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
    for (let i = 0; i < game.combatants.length; i++) {
      const o = game.combatants[i];
      if (!o.alive || o === p) continue;
      let show = o.team === p.team;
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

  /* ---------- 结算 ---------- */
  H.showEnd = function (winner, score, list, coins) {
    const title = $('endTitle');
    title.textContent = winner === 0 ? '胜利' : winner === 1 ? '失败' : '平局';
    title.className = winner === 0 ? 'win' : winner === 1 ? 'lose' : 'draw';
    $('endScore').innerHTML = '<span class="b">' + score[0] + '</span><i>:</i><span class="r">' + score[1] + '</span>';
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
    const ec = $('endCoins');
    if (ec) {
      ec.innerHTML = '本局获得 <b>+' + (coins || 0) + '</b> 金币　总余额 <b>' + FPS.Store.coins() + '</b>';
      ec.classList.add('show');
    }
  };
})();
