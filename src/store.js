/* 玩家存档：金币、已解锁武器与背包配置（localStorage；不可用时退化为仅内存存档） */
(function () {
  'use strict';
  const FPS = window.FPS;
  const KEY = 'fps.profile.v1';
  const S = (FPS.Store = {});
  let mem = null;

  /** 初始自带武器：价格为 0 的武器 */
  function starters() {
    return FPS.WEAPON_ORDER.filter((id) => FPS.WEAPONS[id].price === 0);
  }

  function blank() {
    const bag = new Array(FPS.BAG_SLOTS).fill(null);
    starters().forEach((id, i) => {
      if (i < FPS.BAG_SLOTS) bag[i] = id;
    });
    return { coins: FPS.ECONOMY.start, owned: starters(), bag: bag, stats: { matches: 0, wins: 0, kills: 0 } };
  }

  /** 校正读到的数据：剔除不存在的武器、未解锁的武器与重复槽位 */
  function sanitize(raw) {
    const d = blank();
    if (!raw || typeof raw !== 'object') return d;
    if (Number.isFinite(raw.coins) && raw.coins >= 0) d.coins = Math.floor(raw.coins);
    if (Array.isArray(raw.owned)) {
      raw.owned.forEach((id) => {
        if (FPS.WEAPONS[id] && d.owned.indexOf(id) < 0) d.owned.push(id);
      });
    }
    if (Array.isArray(raw.bag)) {
      const bag = new Array(FPS.BAG_SLOTS).fill(null);
      for (let i = 0; i < FPS.BAG_SLOTS && i < raw.bag.length; i++) {
        const id = raw.bag[i];
        if (FPS.WEAPONS[id] && d.owned.indexOf(id) >= 0 && bag.indexOf(id) < 0) bag[i] = id;
      }
      d.bag = bag;
    }
    if (!d.bag.some(Boolean)) d.bag = blank().bag; // 背包至少保留一把武器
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
  S.bag = () => load().bag.slice();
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

  /**
   * 把武器放入背包槽位。id 为 null 表示清空该槽位（背包至少保留一把武器）。
   * 若该武器已在其他槽位，则与目标槽位交换。
   */
  S.setSlot = (i, id) => {
    const d = load();
    if (i < 0 || i >= FPS.BAG_SLOTS) return false;
    if (id === null) {
      if (d.bag[i] && d.bag.filter(Boolean).length <= 1) return false;
      d.bag[i] = null;
    } else {
      if (d.owned.indexOf(id) < 0) return false;
      const at = d.bag.indexOf(id);
      if (at === i) return true;
      if (at >= 0) d.bag[at] = d.bag[i];
      d.bag[i] = id;
    }
    save();
    return true;
  };

  /** 记录一局战绩 */
  S.recordMatch = (kills, won) => {
    const d = load();
    d.stats.matches++;
    d.stats.kills += kills;
    if (won) d.stats.wins++;
    save();
  };
})();
