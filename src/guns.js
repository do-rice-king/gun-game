/* 枪械资产层：把内嵌 GLB 解析成可复用模板，向 Gfx.buildGun 提供真实枪模。 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});
  const Guns = (FPS.Guns = {});
  const templates = {};
  Guns.templates = templates;

  /** 游戏武器 id → fc-weapons 模型（多把枪共用同一模型以控制体积） */
  const MODEL_MAP = {
    ak47: 'rifle', m4a1: 'carbine', scar: 'battle_rifle', g3: 'battle_rifle',
    awm: 'marksman', m24: 'marksman', barrett: 'marksman',
    mp5: 'smg', vector: 'smg', ump45: 'smg', p90: 'bullpup',
    g18: 'machine_pistol', usp: 'pistol_ph', deagle: 'revolver',
    m870: 'pump_shotgun', spas12: 'pump_shotgun', aa12: 'drum_shotgun',
    mk14: 'marksman', sks: 'marksman', qbu: 'marksman',
    m110: 'marksman', psg1: 'marksman', svd: 'marksman',
    m249: 'lmg', rpk: 'lmg', mg4: 'minigun',
  };
  Guns.MODEL_MAP = MODEL_MAP;

  /** 左手托护木位置（沿用程序化枪模的经验值） */
  const HAND_Z = {
    ak47: -0.3, m4a1: -0.24, scar: -0.32, g3: -0.32,
    awm: -0.36, m24: -0.36, barrett: -0.36,
    mp5: -0.21, vector: -0.2, ump45: -0.2, p90: -0.1,
    g18: 0, usp: 0, deagle: 0,
    m870: -0.33, spas12: -0.33, aa12: -0.33,
    mk14: -0.33, sks: -0.33, qbu: -0.33, m110: -0.33, psg1: -0.33, svd: -0.33,
    m249: -0.33, rpk: -0.33, mg4: -0.3,
  };

  Guns.init = function () {
    const assets = FPS.GunAssets || {};
    for (const id in assets) {
      if (templates[id]) continue;
      try {
        templates[id] = FPS.GLB.parse(FPS.GLB.decode(assets[id]));
      } catch (err) {
        console.warn('[FPS.Guns] 解析模型失败：' + id, err);
      }
    }
  };

  Guns.get = function (id) {
    const key = MODEL_MAP[id];
    return (key && templates[key]) || null;
  };

  /** 克隆一份枪模，返回与原 buildGun 相同的契约对象 */
  Guns.instantiate = function (id, lod) {
    const t = Guns.get(id);
    if (!t) return null;
    const group = t.scene.clone(true);
    group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    return {
      group: group,
      muzzle: t.muzzle.clone(),
      mag: t.mag ? group.getObjectByName(t.mag.name) : null,
      bolt: t.bolt ? group.getObjectByName(t.bolt.name) : null,
      handZ: HAND_Z[id] == null ? -0.24 : HAND_Z[id],
      magY: t.mag ? t.mag.position.y : 0,
      source: 'glb',
    };
  };

  Guns.init();
})();
