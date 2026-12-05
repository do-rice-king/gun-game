/* 参战者（玩家与 AI 共用的数据）与第三人称角色模型 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;

  /** 参战者：pos 为脚底坐标，yaw/pitch 采用与相机一致的约定（forward = (-sin yaw, 0, -cos yaw)） */
  function Combatant(game, team, name, isPlayer) {
    this.game = game;
    this.team = team;
    this.name = name;
    this.isPlayer = isPlayer;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.health = FPS.PLAYER.health;
    this.alive = false;
    this.kills = 0;
    this.deaths = 0;
    this.weapon = null;
    this.ammo = 0;
    this.reserve = 0;
    this.spawnProtect = 0;
    this.respawnTimer = 0;
    this.lastShotTime = -99;
    this.model = null;
  }

  Combatant.prototype.aimDir = function (out) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  };

  Combatant.prototype.chest = function (out) {
    return out.set(this.pos.x, this.pos.y + 1.15, this.pos.z);
  };

  Combatant.prototype.head = function (out) {
    return out.set(this.pos.x, this.pos.y + 1.56, this.pos.z);
  };

  FPS.Combatant = Combatant;

  /* ================= 第三人称角色模型 ================= */
  const TEAM_COLOR = [0x2f6fd0, 0xd0412f];

  function nameTag(text, color) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(28, 10, 200, 44);
    g.fillStyle = color;
    g.fillRect(28, 10, 6, 44);
    g.font = 'bold 28px "Microsoft YaHei", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(text, 134, 33);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.2, 0.3, 1);
    sp.position.y = 2.08;
    return sp;
  }

  function CharacterModel(team, name, showTag) {
    const G = FPS.Gfx;
    const fab = G.fabric();
    this.mats = [];
    const std = (o) => {
      const m = new THREE.MeshStandardMaterial(o);
      this.mats.push(m);
      return m;
    };
    const cloth = (color) => std({ color: color, roughness: 1, metalness: 0, normalMap: fab.normal, roughnessMap: fab.orm });
    const suitMat = cloth(0x3b4149);
    const vestMat = cloth(TEAM_COLOR[team]);
    const limbMat = cloth(0x2a2f36);
    const helmetMat = std({ color: TEAM_COLOR[team], roughness: 0.5, metalness: 0.25 });
    const skinMat = std({ color: 0xd9a47c, roughness: 0.7, metalness: 0 });
    const bootMat = std({ color: 0x191a1d, roughness: 0.7, metalness: 0.05 });
    const visorMat = std({ color: 0x0a0f16, roughness: 0.08, metalness: 1 });
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    // 腿：髋关节为轴，大腿 / 小腿 / 靴 / 护膝
    const leg = (sx) => {
      const g = new THREE.Group();
      g.position.set(sx * 0.11, 0.86, 0);
      g.add(G.capsule(V(0, -0.03, 0), V(0, -0.42, 0.01), 0.095, limbMat, 10));
      g.add(G.capsule(V(0, -0.46, 0.01), V(0, -0.76, -0.01), 0.075, limbMat, 10));
      g.add(G.rbox(0.12, 0.13, 0.27, bootMat, 0, -0.795, 0.04, { r: 0.04 }));
      g.add(G.rbox(0.13, 0.1, 0.08, vestMat, 0, -0.45, 0.08, { r: 0.03 }));
      return g;
    };
    this.legL = leg(1);
    this.legR = leg(-1);
    tilt.add(this.legL, this.legR);

    // 上身：骨盆、躯干、战术背心、弹匣包、背包、头盔与护目镜
    const upper = new THREE.Group();
    upper.position.y = 0.86;
    tilt.add(upper);
    upper.add(G.rbox(0.36, 0.2, 0.24, limbMat, 0, 0.05, 0, { r: 0.06 }));
    upper.add(G.rbox(0.42, 0.46, 0.26, suitMat, 0, 0.36, 0, { r: 0.08 }));
    upper.add(G.rbox(0.45, 0.36, 0.32, vestMat, 0, 0.38, 0.005, { r: 0.06 }));
    [-0.13, 0, 0.13].forEach((x) => upper.add(G.rbox(0.1, 0.13, 0.06, vestMat, x, 0.26, 0.17, { r: 0.015 })));
    upper.add(G.rbox(0.3, 0.36, 0.14, limbMat, 0, 0.38, -0.2, { r: 0.05 }));
    [-1, 1].forEach((s) => {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), suitMat);
      sh.position.set(s * 0.25, 0.55, 0);
      upper.add(sh);
    });
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), skinMat);
    neck.position.set(0, 0.64, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), skinMat);
    head.position.set(0, 0.74, 0.01);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), helmetMat);
    helmet.position.set(0, 0.755, 0);
    upper.add(neck, head, helmet);
    upper.add(G.rbox(0.17, 0.05, 0.06, visorMat, 0, 0.74, 0.085, { r: 0.02 }));

    // 双臂：肩 → 肘 → 手（相对肩部坐标）
    const arm = (sx, elbow, hand) => {
      const g = new THREE.Group();
      g.position.set(sx * 0.26, 0.55, 0.02);
      g.add(G.capsule(V(0, 0, 0), elbow, 0.055, suitMat, 8));
      g.add(G.capsule(elbow, hand, 0.048, suitMat, 8));
      g.add(G.rbox(0.08, 0.09, 0.1, bootMat, hand.x, hand.y, hand.z, { r: 0.03 }));
      return g;
    };
    upper.add(arm(-1, V(-0.02, -0.26, 0.06), V(0.19, -0.21, 0.23)));
    upper.add(arm(1, V(-0.02, -0.24, 0.24), V(-0.24, -0.18, 0.52)));

    this.gun = new THREE.Group();
    this.gun.position.set(-0.04, 0.42, 0.3);
    upper.add(this.gun);
    this.muzzle = new THREE.Object3D();
    this.gun.add(this.muzzle);

    if (showTag) root.add(nameTag(name, team === 0 ? '#4d9bff' : '#ff5a48'));
    root.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });

    this.root = root;
    this.tilt = tilt;
    this.upper = upper;
    this.phase = Math.random() * 6;
    this.flashV = 0;
    this.flinchV = 0;
    this.dead = false;
    this.deathT = 0;
    this.setWeapon('ak47');
  }

  CharacterModel.prototype.setWeapon = function (id) {
    const g = this.gun;
    for (let i = g.children.length - 1; i >= 0; i--) {
      const old = g.children[i];
      if (old === this.muzzle) continue;
      old.traverse((o) => {
        if (o.isMesh) o.geometry.dispose();
      });
      g.remove(old);
    }
    const gun = FPS.Gfx.buildGun(id, 0);
    gun.group.rotation.y = Math.PI; // 角色模型朝 +Z，枪械默认朝 -Z
    g.add(gun.group);
    this.muzzle.position.set(-gun.muzzle.x, gun.muzzle.y, -gun.muzzle.z);
  };

  CharacterModel.prototype.update = function (dt, speed, pitch) {
    if (this.flashV > 0) {
      this.flashV = Math.max(0, this.flashV - dt * 9);
      const f = this.flashV * 0.85;
      for (let i = 0; i < this.mats.length; i++) this.mats[i].emissive.setScalar(f);
    }
    if (this.flinchV !== 0) {
      this.flinchV = U.damp(this.flinchV, 0, 12, dt);
      if (Math.abs(this.flinchV) < 0.002) this.flinchV = 0;
      this.upper.rotation.z = this.flinchV;
    }
    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt * 3.2);
      const e = 1 - (1 - this.deathT) * (1 - this.deathT);
      this.tilt.rotation.x = -e * 1.5;
      this.tilt.position.y = e * 0.16;
      return;
    }
    const k = Math.min(1, speed / 4.5);
    this.phase += dt * (4 + speed * 1.9) * (k > 0.05 ? 1 : 0);
    const swing = Math.sin(this.phase) * 0.75 * k;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.upper.position.y = 0.86 + Math.abs(Math.sin(this.phase)) * 0.035 * k;
    this.upper.rotation.x = -pitch;
  };

  CharacterModel.prototype.flash = function () {
    this.flashV = 1;
  };

  CharacterModel.prototype.flinch = function () {
    this.flinchV = (Math.random() < 0.5 ? -1 : 1) * U.rand(0.25, 0.45);
  };

  CharacterModel.prototype.die = function () {
    this.dead = true;
    this.deathT = 0;
    this.legL.rotation.x = 0;
    this.legR.rotation.x = 0;
  };

  CharacterModel.prototype.revive = function () {
    this.dead = false;
    this.deathT = 0;
    this.tilt.rotation.x = 0;
    this.tilt.position.y = 0;
    this.upper.rotation.z = 0;
    this.flinchV = 0;
    this.flashV = 0;
    for (let i = 0; i < this.mats.length; i++) this.mats[i].emissive.setScalar(0);
  };

  CharacterModel.prototype.sync = function (c) {
    this.root.position.copy(c.pos);
    this.root.rotation.y = c.yaw + Math.PI;
  };

  CharacterModel.prototype.muzzleWorld = function (out) {
    this.root.updateWorldMatrix(true, true);
    return this.muzzle.getWorldPosition(out);
  };

  FPS.CharacterModel = CharacterModel;
})();
