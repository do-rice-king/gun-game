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
  const TEAM_DARK = [0x1d3f7a, 0x7d2419];

  function box(w, h, d, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  }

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
    this.mats = [];
    const lam = (color) => {
      const m = new THREE.MeshLambertMaterial({ color: color });
      this.mats.push(m);
      return m;
    };
    const torsoMat = lam(TEAM_COLOR[team]);
    const limbMat = lam(TEAM_DARK[team]);
    const skinMat = lam(0xd9a47c);
    const gunMat = new THREE.MeshLambertMaterial({ color: 0x1c1e22 });
    this.mats.push(gunMat);

    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    this.legL = new THREE.Group();
    this.legL.position.set(0.11, 0.78, 0);
    this.legL.add(box(0.17, 0.78, 0.19, limbMat, 0, -0.39, 0));
    this.legR = new THREE.Group();
    this.legR.position.set(-0.11, 0.78, 0);
    this.legR.add(box(0.17, 0.78, 0.19, limbMat, 0, -0.39, 0));
    tilt.add(this.legL, this.legR);

    const upper = new THREE.Group();
    upper.position.y = 0.78;
    tilt.add(upper);
    upper.add(box(0.46, 0.62, 0.27, torsoMat, 0, 0.31, 0));
    upper.add(box(0.25, 0.26, 0.25, skinMat, 0, 0.79, 0));
    upper.add(box(0.29, 0.11, 0.29, limbMat, 0, 0.95, 0));

    const armL = new THREE.Group();
    armL.position.set(0.29, 0.55, 0.02);
    armL.rotation.set(-1.15, 0, 0.28);
    armL.add(box(0.13, 0.52, 0.13, torsoMat, 0, -0.24, 0));
    const armR = new THREE.Group();
    armR.position.set(-0.29, 0.55, 0.02);
    armR.rotation.set(-1.0, 0, -0.2);
    armR.add(box(0.13, 0.52, 0.13, torsoMat, 0, -0.24, 0));
    upper.add(armL, armR);

    this.gun = new THREE.Group();
    this.gun.position.set(-0.06, 0.42, 0.3);
    upper.add(this.gun);
    this.muzzle = new THREE.Object3D();
    this.gun.add(this.muzzle);

    if (showTag) root.add(nameTag(name, team === 0 ? '#4d9bff' : '#ff5a48'));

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
      if (g.children[i] !== this.muzzle) g.remove(g.children[i]);
    }
    const mat = this.mats[this.mats.length - 1];
    const spec = {
      ak47: { body: 0.5, barrel: 0.3, stock: 0.24, mag: 0.17 },
      m4a1: { body: 0.48, barrel: 0.26, stock: 0.24, mag: 0.15 },
      awm: { body: 0.6, barrel: 0.5, stock: 0.3, mag: 0.1 },
      mp5: { body: 0.36, barrel: 0.14, stock: 0.18, mag: 0.18 },
    }[id] || { body: 0.5, barrel: 0.3, stock: 0.24, mag: 0.17 };
    g.add(box(0.07, 0.11, spec.body, mat, 0, 0, spec.body / 2 - 0.15));
    g.add(box(0.032, 0.032, spec.barrel, mat, 0, 0.015, spec.body - 0.15 + spec.barrel / 2));
    g.add(box(0.06, 0.1, spec.stock, mat, 0, -0.01, -0.15 - spec.stock / 2));
    g.add(box(0.05, spec.mag, 0.08, mat, 0, -0.06 - spec.mag / 2, 0.05));
    this.muzzle.position.set(0, 0.015, spec.body - 0.15 + spec.barrel + 0.03);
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
    this.upper.position.y = 0.78 + Math.abs(Math.sin(this.phase)) * 0.035 * k;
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
