/* 玩家存档：金币、已解锁武器与出战方案（主武器 + 副武器 + 近战）、对局设置（localStorage；不可用时退化为仅内存存档） */
(function () {
  'use strict';
  const FPS = window.FPS;
  const KEY = 'fps.profile.v1';
  const SETTINGS_KEY = 'fps.settings.v1';
  const S = (FPS.Store = {});
  let mem = null;
  let settingsMem = null;
  /** 开发调试开关：?rich 时把金币拉满，便于测试全武器解锁；正常游玩不受影响 */
  const DEV_RICH = /[?&]rich\b/.test(window.location.search);

  /** 初始自带武器：价格为 0 的武器 */
  function starters() {
    return FPS.WEAPON_ORDER.filter((id) => FPS.WEAPONS[id].price === 0);
  }

  /** 按展示顺序取第一把已拥有、且属于该槽位的武器 */
  function firstOwned(owned, slot) {
    for (let i = 0; i < FPS.WEAPON_ORDER.length; i++) {
      const id = FPS.WEAPON_ORDER[i];
      if (FPS.WEAPONS[id].slot === slot && owned.indexOf(id) >= 0) return id;
    }
    return null;
  }

  function cleanName(name, index) {
    const t = String(name == null ? '' : name).trim().slice(0, FPS.BAG_NAME_MAX);
    return t || '方案 ' + (index + 1);
  }

  function blank() {
    const owned = starters();
    return {
      coins: FPS.ECONOMY.start,
      owned: owned,
      nades: [], // 已解锁的投掷物种类（白名单由 sanitize 校正）
      bags: [{ name: '方案 1', primary: firstOwned(owned, 'primary'), secondary: null, melee: firstOwned(owned, 'melee') }],
      active: 0,
      stats: { matches: 0, wins: 0, kills: 0 },
    };
  }

  /** 旧存档（5 个武器槽位）迁移：每把主武器生成一套方案，副武器按顺序配对 */
  function migrateLegacyBag(rawBag, owned) {
    if (!Array.isArray(rawBag)) return [];
    const ok = (id, slot) => !!FPS.WEAPONS[id] && FPS.WEAPONS[id].slot === slot && owned.indexOf(id) >= 0;
    const primaries = rawBag.filter((id) => ok(id, 'primary'));
    const pistols = rawBag.filter((id) => ok(id, 'secondary'));
    const melee = firstOwned(owned, 'melee');
    return primaries.map((id, i) => ({ name: '方案 ' + (i + 1), primary: id, secondary: pistols[i] || null, melee: melee }));
  }

  /** 校正读到的数据：剔除不存在的武器、未解锁的武器与槽位不匹配的武器 */
  function sanitize(raw) {
    const d = blank();
    if (!raw || typeof raw !== 'object') {
      if (DEV_RICH) d.coins = 999999; // 全新存档也要应用 ?rich 调试开关
      return d;
    }
    if (Number.isFinite(raw.coins) && raw.coins >= 0) d.coins = Math.floor(raw.coins);
    // P0-17 存档迁移：旧开发版把初始金币写死为 999999，读取时重置为正常经济起点
    if (d.coins >= 999999) d.coins = FPS.ECONOMY.start;
    if (DEV_RICH) d.coins = 999999;
    if (Array.isArray(raw.owned)) {
      raw.owned.forEach((id) => {
        if (FPS.WEAPONS[id] && d.owned.indexOf(id) < 0) d.owned.push(id);
      });
    }
    // 已解锁的投掷物：只保留白名单里的合法 id
    // 用 hasOwnProperty 判断，避免 '__proto__' / 'constructor' 这类原型链上的键被当成合法 id 混进来
    if (Array.isArray(raw.nades)) {
      raw.nades.forEach((id) => {
        if (typeof id === 'string' && Object.prototype.hasOwnProperty.call(FPS.THROWABLES, id) &&
            d.nades.indexOf(id) < 0) d.nades.push(id);
      });
    }
    const list = Array.isArray(raw.bags) ? raw.bags : migrateLegacyBag(raw.bag, d.owned);
    const bags = [];
    for (let i = 0; i < list.length && bags.length < FPS.MAX_BAGS; i++) {
      const b = list[i];
      if (!b || typeof b !== 'object') continue;
      // 主武器与近战必填：缺失或非法时回落到已拥有的第一把；副武器可空
      const pick = (slot, allowEmpty) => {
        const id = b[slot];
        if (id === null && allowEmpty) return null;
        if (FPS.WEAPONS[id] && FPS.WEAPONS[id].slot === slot && d.owned.indexOf(id) >= 0) return id;
        return allowEmpty ? null : firstOwned(d.owned, slot);
      };
      bags.push({
        name: cleanName(b.name, bags.length),
        primary: pick('primary', false),
        secondary: pick('secondary', true),
        melee: pick('melee', false),
      });
    }
    d.bags = bags.length ? bags : blank().bags;
    d.active = Number.isInteger(raw.active) && raw.active >= 0 && raw.active < d.bags.length ? raw.active : 0;
    if (raw.stats && typeof raw.stats === 'object') {
      ['matches', 'wins', 'kills'].forEach((k) => {
        if (Number.isFinite(raw.stats[k]) && raw.stats[k] >= 0) d.stats[k] = Math.floor(raw.stats[k]);
      });
    }
    return d;
  }

  function load() {
    if (mem) return mem;
    let raw = null;
    try {
      const txt = window.localStorage.getItem(KEY);
      raw = txt ? JSON.parse(txt) : null;
    } catch (e) {
      raw = null;
    }
    mem = sanitize(raw);
    return mem;
  }

  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(mem));
      return true;
    } catch (e) {
      return false; // 隐私模式等场景：仅保留内存存档
    }
  }

  S.get = () => load();
  S.coins = () => load().coins;
  S.owns = (id) => load().owned.indexOf(id) >= 0;
  /** 全部方案（副本） */
  S.bags = () => load().bags.map((b) => Object.assign({}, b));
  /** 当前出战方案（副本） */
  S.bag = () => Object.assign({}, load().bags[load().active]);
  S.active = () => load().active;
  S.persisted = () => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(load()));
      return true;
    } catch (e) {
      return false;
    }
  };

  S.addCoins = (n) => {
    const d = load();
    d.coins = Math.max(0, d.coins + Math.round(n));
    save();
    return d.coins;
  };

  /** 购买并永久解锁武器；金币不足或已拥有时返回 false */
  S.buy = (id) => {
    const d = load();
    const w = FPS.WEAPONS[id];
    if (!w || d.owned.indexOf(id) >= 0 || d.coins < w.price) return false;
    d.coins -= w.price;
    d.owned.push(id);
    save();
    return true;
  };

  /* ---------- 投掷物（独立于武器槽位） ---------- */
  /** 已解锁的投掷物种类列表（副本） */
  S.nades = () => load().nades.slice();
  /** 是否已解锁某个投掷物 */
  S.ownsNade = (id) => load().nades.indexOf(id) >= 0;
  /** 购买并永久解锁投掷物；金币不足或已拥有时返回 false */
  S.buyNade = (id) => {
    const d = load();
    const t = FPS.THROWABLES[id];
    if (!t || d.nades.indexOf(id) >= 0 || d.coins < t.price) return false;
    d.coins -= t.price;
    d.nades.push(id);
    save();
    return true;
  };

  /**
   * 修改第 i 套方案：patch 可含 name / primary / secondary / melee。
   * 武器必须已解锁且属于对应槽位；只有副武器可以传 null 清空。
   */
  S.setBag = (i, patch) => {
    const d = load();
    const b = d.bags[i];
    if (!b || !patch) return false;
    for (let k = 0; k < FPS.SLOT_KEYS.length; k++) {
      const slot = FPS.SLOT_KEYS[k];
      if (!Object.prototype.hasOwnProperty.call(patch, slot)) continue;
      const id = patch[slot];
      if (id === null) {
        if (slot !== 'secondary') return false;
        b[slot] = null;
        continue;
      }
      const w = FPS.WEAPONS[id];
      if (!w || w.slot !== slot || d.owned.indexOf(id) < 0) return false;
      b[slot] = id;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'name')) b.name = cleanName(patch.name, i);
    save();
    return true;
  };

  /** 新建方案 = 复制当前方案并切换过去；已到上限时返回 -1 */
  S.addBag = () => {
    const d = load();
    if (d.bags.length >= FPS.MAX_BAGS) return -1;
    const src = d.bags[d.active];
    d.bags.push({
      name: cleanName(src.name + ' 副本', d.bags.length),
      primary: src.primary,
      secondary: src.secondary,
      melee: src.melee,
    });
    d.active = d.bags.length - 1;
    save();
    return d.active;
  };

  /** 删除方案；至少保留一套，删除后当前方案落到第一套 */
  S.removeBag = (i) => {
    const d = load();
    if (!d.bags[i] || d.bags.length <= 1) return false;
    d.bags.splice(i, 1);
    d.active = 0;
    save();
    return true;
  };

  /** 切换当前出战方案 */
  S.setActive = (i) => {
    const d = load();
    if (!d.bags[i]) return false;
    d.active = i;
    save();
    return true;
  };

  /* ---------- 对局设置（画质 / 地图 / 模式 / 难度 / 人数 / 复活 / 灵敏度 / 音量） ---------- */
  function defaultSettings() {
    const d = {};
    for (const k in FPS.DEFAULTS) d[k] = FPS.DEFAULTS[k];
    d.sensitivity = FPS.PLAYER.sensitivity;
    d.volume = 0.7;
    return d;
  }

  function sanitizeSettings(raw) {
    const d = defaultSettings();
    if (!raw || typeof raw !== 'object') return d;
    const clamp = FPS.U.clamp;
    if (Number.isFinite(raw.sensitivity)) d.sensitivity = clamp(raw.sensitivity, 0.0005, 0.01);
    if (Number.isFinite(raw.volume)) d.volume = clamp(raw.volume, 0, 1);
    if (Number.isFinite(raw.blue)) d.blue = Math.round(clamp(raw.blue, 1, 5));
    if (Number.isFinite(raw.red)) d.red = Math.round(clamp(raw.red, 1, 5));
    if (d.blue + d.red > FPS.RULES.maxTotal) d.red = FPS.RULES.maxTotal - d.blue;
    if (Number.isFinite(raw.bots)) d.bots = Math.round(clamp(raw.bots, 1, 9));
    if (FPS.TIME_OPTIONS.some((t) => t.sec === raw.timeLimit)) d.timeLimit = raw.timeLimit;
    if (FPS.RESPAWN_OPTIONS.some((t) => t.sec === raw.respawnDelay)) d.respawnDelay = raw.respawnDelay;
    if (FPS.DIFFICULTY[raw.difficulty]) d.difficulty = raw.difficulty;
    if (FPS.QUALITY_ORDER.indexOf(raw.quality) >= 0) d.quality = raw.quality;
    if (FPS.MODES.some((m) => m.id === raw.mode)) d.mode = raw.mode;
    if (FPS.MAPS && FPS.MAPS.some((m) => m.id === raw.map)) d.map = raw.map;
    return d;
  }

  function loadSettings() {
    if (settingsMem) return settingsMem;
    let raw = null;
    try {
      const txt = window.localStorage.getItem(SETTINGS_KEY);
      raw = txt ? JSON.parse(txt) : null;
    } catch (e) {
      raw = null;
    }
    settingsMem = sanitizeSettings(raw);
    return settingsMem;
  }

  /** 读取设置（返回副本，避免外部直接改写内部状态） */
  S.settings = () => Object.assign({}, loadSettings());

  /** 合并并持久化设置；字段合法性由 sanitizeSettings 统一校正 */
  S.saveSettings = (patch) => {
    if (!patch || typeof patch !== 'object') return S.settings();
    settingsMem = sanitizeSettings(Object.assign(loadSettings(), patch));
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settingsMem));
    } catch (e) {
      // 隐私模式：仅保留内存设置
    }
    return S.settings();
  };

  /** 累计战绩副本（对局数 / 胜场 / 总击杀） */
  S.stats = () => Object.assign({}, load().stats);

  /** 记录一局战绩 */
  S.recordMatch = (kills, won) => {
    const d = load();
    d.stats.matches++;
    d.stats.kills += kills;
    if (won) d.stats.wins++;
    save();
  };
})();
