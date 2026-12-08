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
    this.crouch = 0;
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
  const DOWN = new THREE.Vector3(0, -1, 0);

  /* 手臂与持枪参数（躯干局部坐标：+Z 为角色正前方，+X 为角色左手侧） */
  const UPPER_LEN = 0.3;
  const FORE_LEN = 0.28;
  const GUN_Y = 0.36; // 枪械挂点高度
  const GUN_Z = 0.22; // 枪械挂点前伸
  const SHOULDER_X = 0.2;

  /** 第三人称枪模缓存：按武器 id 复用几何体，避免 Bot 每次重生都重建整套网格 */
  const sharedGuns = {};
  function thirdPersonGun(id) {
    if (!sharedGuns[id]) {
      const built = FPS.Gfx.buildGun(id, 0);
      built.group.traverse((o) => {
        if (o.isMesh && o.geometry) o.userData.sharedGeometry = true;
      });
      sharedGuns[id] = built;
    }
    return sharedGuns[id];
  }

  /** 肩关节位置 */
  function shoulderPos(sx) {
    return new THREE.Vector3(sx * SHOULDER_X, 0.5, 0.02);
  }
  /** 肘部朝向：向下并向外，避免手臂横向甩出 */
  function elbowPole(sx) {
    return new THREE.Vector3(sx * 0.55, -0.85, -0.05);
  }
  /** 解析式两段 IK：肩 → 肘 → 手，肘沿极向量方向偏移 */
  function solveArm(arm, hand) {
    const S = arm.shoulder;
    const d = U.clamp(S.distanceTo(hand), Math.abs(UPPER_LEN - FORE_LEN) + 0.03, UPPER_LEN + FORE_LEN - 0.02);
    const u = new THREE.Vector3().subVectors(hand, S).normalize();
    const a = (UPPER_LEN * UPPER_LEN - FORE_LEN * FORE_LEN + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, UPPER_LEN * UPPER_LEN - a * a));
    const pole = elbowPole(arm.sx);
    const n = pole.clone().addScaledVector(u, -pole.dot(u));
    if (n.lengthSq() < 1e-6) n.set(0, -1, 0);
    n.normalize();
    const E = S.clone().addScaledVector(u, a).addScaledVector(n, h);
    arm.inner.quaternion.setFromUnitVectors(DOWN, E.clone().sub(S).normalize());
    const inv = arm.inner.quaternion.clone().invert();
    arm.elbow.position.copy(E).sub(S).applyQuaternion(inv);
    const local = hand.clone().sub(E).applyQuaternion(inv).normalize();
    arm.elbow.quaternion.setFromUnitVectors(DOWN, local);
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
    g.fillText(text, 134, 33);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.2, 0.3, 1);
    sp.position.y = 2.08;
    return sp;
  }

  /**
   * 士兵模型：本地 +Z 为正前方，+X 为左手侧（与 root.rotation.y = yaw + PI 的朝向约定一致）。
   * 骨架：root → tilt（倒地）→ 髋/腿 + 躯干 → 肩/臂 + 颈/头
   */
  function CharacterModel(team, name, showTag) {
    const G = FPS.Gfx;
    const fab = G.fabric();
    this.mats = [];
    const std = (o) => {
      const m = new THREE.MeshStandardMaterial(o);
      this.mats.push(m);
      return m;
    };
    const cloth = (color, rough) =>
      std({ color: color, roughness: rough == null ? 0.95 : rough, metalness: 0.02, normalMap: fab.normal, roughnessMap: fab.orm });

    const suitMat = cloth(0x3e444a);
    const pantsMat = cloth(0x343940);
    const vestMat = cloth(TEAM_COLOR[team], 0.72);
    const strapMat = cloth(0x23262a);
    const gearMat = std({ color: 0x2b2e33, roughness: 0.62, metalness: 0.14 });
    const gloveMat = cloth(0x1d1f22, 0.78);
    const bootMat = cloth(0x17181a, 0.82);
    const soleMat = std({ color: 0x0f1012, roughness: 0.95, metalness: 0 });
    const helmetMat = std({ color: TEAM_COLOR[team], roughness: 0.44, metalness: 0.16 });
    this.vestMat = vestMat;
    this.helmetMat = helmetMat;
    this.baseTeam = team;
    const visorMat = std({ color: 0x0a1017, roughness: 0.1, metalness: 0.95 });
    const skinMat = std({ color: 0xbd8d67, roughness: 0.72, metalness: 0 });
    const metalMat = std({ color: 0x565c63, roughness: 0.4, metalness: 0.85 });
    const lampMat = std({ color: 0x1d1f22, emissive: 0xffe9b0, emissiveIntensity: 2.0, roughness: 0.4 });

    /* ---------- 几何小工具 ---------- */
    /** 锥形肢体段：自关节向下延伸 */
    function limb(rTop, rBot, len, mat, seg) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, seg || 10), mat);
      m.position.y = -len / 2;
      return m;
    }
    function ball(r, mat, seg) {
      return new THREE.Mesh(new THREE.SphereGeometry(r, seg || 10, 8), mat);
    }
    /** 旋转体：profile 为 [半径, 高度] 序列 */
    function lathe(profile, mat, seg) {
      const pts = profile.map((p) => new THREE.Vector2(p[0], p[1]));
      const m = new THREE.Mesh(new THREE.LatheGeometry(pts, seg || 18), mat);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    }
    const box = (w, h, d, mat, x, y, z, o) => {
      const m = G.rbox(w, h, d, mat, x, y, z, o || {});
      m.receiveShadow = true;
      return m;
    };

    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    /* ---------- 腿 ---------- */
    const HIP_Y = 0.94;
    function buildLeg(sx) {
      const hip = new THREE.Group();
      hip.position.set(sx * 0.105, HIP_Y, 0);
      hip.add(limb(0.098, 0.076, 0.44, pantsMat));
      const kneeBall = ball(0.072, pantsMat);
      kneeBall.position.y = -0.44;
      hip.add(kneeBall);
      hip.add(box(0.15, 0.13, 0.13, gearMat, 0, -0.43, 0.032, { r: 0.045 }));
      hip.add(box(0.085, 0.15, 0.07, gearMat, sx * 0.055, -0.2, -0.035, { r: 0.025 }));
      // 小腿与靴
      const shin = new THREE.Group();
      shin.position.y = -0.44;
      shin.add(limb(0.074, 0.048, 0.4, pantsMat));
      const boot = new THREE.Group();
      boot.position.y = -0.4;
      boot.add(box(0.115, 0.13, 0.135, bootMat, 0, -0.02, 0, { r: 0.04 }));
      boot.add(box(0.118, 0.075, 0.26, bootMat, 0, -0.0625, 0.045, { r: 0.03 }));
      boot.add(box(0.125, 0.035, 0.275, soleMat, 0, -0.0825, 0.045, { r: 0.015 }));
      shin.add(boot);
      hip.add(shin);
      tilt.add(hip);
      return hip;
    }
    this.legL = buildLeg(1);
    this.legR = buildLeg(-1);

    /* ---------- 躯干 ---------- */
    const torso = new THREE.Group();
    torso.position.y = HIP_Y;
    tilt.add(torso);
    this.torso = torso;

    const body = lathe(
      [
        [0.02, 0.0], [0.145, 0.03], [0.163, 0.12], [0.15, 0.2], [0.132, 0.27],
        [0.148, 0.34], [0.172, 0.42], [0.178, 0.5], [0.166, 0.56], [0.118, 0.62], [0.072, 0.655], [0.02, 0.662],
      ],
      suitMat
    );
    body.scale.set(1, 1, 0.68);
    torso.add(body);

    // 战术背心
    const vest = lathe(
      [
        [0.02, 0.15], [0.152, 0.2], [0.14, 0.28], [0.158, 0.35], [0.182, 0.43], [0.188, 0.51], [0.174, 0.57], [0.1, 0.612], [0.02, 0.618],
      ],
      vestMat
    );
    vest.scale.set(1, 1, 0.7);
    torso.add(vest);

    // 胸前弹匣袋
    [-0.085, 0, 0.085].forEach((x) => {
      torso.add(box(0.082, 0.12, 0.055, strapMat, x, 0.42, 0.128, { r: 0.018 }));
    });
    // 侧袋
    [-1, 1].forEach((s) => {
      torso.add(box(0.06, 0.11, 0.085, strapMat, s * 0.165, 0.3, -0.01, { r: 0.02 }));
    });
    // 腰带与扣具
    torso.add(box(0.15, 0.07, 0.045, strapMat, 0, 0.175, 0.118, { r: 0.015 }));
    torso.add(box(0.15, 0.07, 0.045, strapMat, 0, 0.175, -0.112, { r: 0.015 }));
    [-1, 1].forEach((s) => {
      torso.add(box(0.05, 0.07, 0.16, strapMat, s * 0.142, 0.175, 0, { r: 0.015 }));
    });
    torso.add(box(0.06, 0.05, 0.03, metalMat, 0, 0.175, 0.142, { r: 0.012 }));
    // 肩带
    [-1, 1].forEach((s) => {
      const st = box(0.05, 0.26, 0.03, strapMat, s * 0.105, 0.45, 0.115, { r: 0.012 });
      st.rotation.x = -0.12;
      torso.add(st);
    });
    // 背部战术包
    const pack = box(0.26, 0.32, 0.13, strapMat, 0, 0.4, -0.16, { r: 0.03 });
    torso.add(pack);
    torso.add(box(0.24, 0.06, 0.12, gearMat, 0, 0.565, -0.16, { r: 0.02 }));
    [-1, 1].forEach((s) => {
      torso.add(box(0.07, 0.13, 0.09, gearMat, s * 0.145, 0.33, -0.14, { r: 0.02 }));
    });

    /* ---------- 手臂（两段 IK 持枪姿势） ---------- */
    function buildArm(sx) {
      const swing = new THREE.Group();
      const S = shoulderPos(sx);
      swing.position.copy(S);
      const inner = new THREE.Group();
      swing.add(inner);
      torso.add(swing);

      const shoulderBall = ball(0.078, suitMat);
      shoulderBall.position.set(sx * 0.19, 0.49, 0.0);
      torso.add(shoulderBall);
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.093, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), vestMat);
      pad.position.set(sx * 0.198, 0.5, 0.0);
      pad.scale.set(1, 0.72, 1);
      torso.add(pad);

      inner.add(limb(0.062, 0.048, UPPER_LEN, suitMat));
      const elbow = new THREE.Group();
      inner.add(elbow);
      elbow.add(ball(0.05, suitMat));
      elbow.add(limb(0.05, 0.04, FORE_LEN, suitMat));
      const hand = box(0.078, 0.1, 0.105, gloveMat, 0, -FORE_LEN - 0.035, 0.02, { r: 0.03 });
      elbow.add(hand);

      return { swing: swing, inner: inner, elbow: elbow, shoulder: S, sx: sx };
    }
    this.armL = buildArm(1);
    this.armR = buildArm(-1);

    /* ---------- 头与头盔 ---------- */
    const head = new THREE.Group();
    head.position.set(0, 0.74, 0);
    torso.add(head);
    this.head = head;

    const neck = limb(0.058, 0.05, 0.12, skinMat);
    neck.position.y = 0.7;
    torso.add(neck);
    const skull = ball(0.105, skinMat, 14);
    skull.position.set(0, 0.02, 0);
    skull.scale.set(0.95, 1.06, 1);
    head.add(skull);
    head.add(box(0.15, 0.075, 0.06, gearMat, 0, -0.035, 0.075, { r: 0.022 })); // 面罩
    head.add(box(0.19, 0.052, 0.04, visorMat, 0, 0.035, 0.082, { r: 0.018 })); // 护目镜
    head.add(box(0.045, 0.05, 0.045, gearMat, 0, 0.03, 0.098, { r: 0.015 })); // 鼻梁支架

    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.128, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), helmetMat);
    dome.position.set(0, 0.03, 0);
    dome.scale.set(1, 1.02, 1.04);
    dome.castShadow = true;
    head.add(dome);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.126, 0.011, 6, 20), gearMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 0.032, 0);
    head.add(rim);
    // 耳机与头灯支架
    [-1, 1].forEach((s) => {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.032, 12), gearMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(s * 0.115, 0.005, -0.005);
      cup.castShadow = true;
      head.add(cup);
    });
    const rail = box(0.05, 0.05, 0.03, metalMat, 0, 0.075, 0.115, { r: 0.01 });
    head.add(rail);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 10), lampMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0.085, 0.055, 0.115);
    head.add(lamp);
    // 下巴带
    head.add(box(0.15, 0.022, 0.03, strapMat, 0, -0.055, 0.045, { r: 0.01 }));

    /* ---------- 武器 ---------- */
    this.gun = new THREE.Group();
    this.gun.position.set(0, GUN_Y, GUN_Z);
    torso.add(this.gun);
    this.muzzle = new THREE.Object3D();
    this.gun.add(this.muzzle);

    this.tag = null;
    if (showTag) {
      this.tag = nameTag(name, team === 0 ? '#4d9bff' : '#ff5a48');
      root.add(this.tag);
    }
    // 只有主要体块投影：小配件不参与阴影通道，避免每个角色的阴影绘制翻倍
    root.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
    [body, vest, skull, dome, pack].forEach((m) => {
      m.castShadow = true;
    });
    this.legL.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    this.legR.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });

    this.root = root;
    this.tilt = tilt;
    this.phase = Math.random() * 6;
    this.flashV = 0;
    this.flinchV = 0;
    this.dead = false;
    this.deathT = 0;
    this.setWeapon('ak47');
  }

  /** 切换感染外观：护甲/头盔变为病态色，武器换成利爪 */
  CharacterModel.prototype.setInfected = function (on) {
    this.vestMat.color.setHex(on ? 0x6d3b2a : TEAM_COLOR[this.baseTeam] || TEAM_COLOR[0]);
    this.helmetMat.color.setHex(on ? 0x4c2b21 : TEAM_COLOR[this.baseTeam] || TEAM_COLOR[0]);
    this.setWeapon(on ? 'infected' : 'ak47');
  };

  /** 依据手中枪械重算双手握持位置（躯干局部坐标） */
  CharacterModel.prototype.applyHold = function (handZ, pistol) {
    const grip = new THREE.Vector3(0, GUN_Y - 0.085, GUN_Z - 0.07);
    const support = pistol
      ? new THREE.Vector3(0.03, GUN_Y - 0.05, GUN_Z - 0.02)
      : new THREE.Vector3(0.035, GUN_Y - 0.03, GUN_Z - handZ);
    solveArm(this.armR, grip);
    solveArm(this.armL, support);
  };

  CharacterModel.prototype.setWeapon = function (id) {
    const g = this.gun;
    for (let i = g.children.length - 1; i >= 0; i--) {
      const old = g.children[i];
      if (old === this.muzzle) continue;
      g.remove(old);
    }
    // 缓存的枪模几何体由所有 Bot 共用，clone() 只复制骨架节点、共享几何体与材质
    const gun = thirdPersonGun(id);
    const group = gun.group.clone(true);
    group.rotation.y = Math.PI; // 角色模型朝 +Z，枪械默认朝 -Z
    g.add(group);
    this.muzzle.position.set(-gun.muzzle.x, gun.muzzle.y, -gun.muzzle.z);
    // 手枪双手并拢握持，长枪左手扶护木
    this.applyHold(gun.handZ, Math.abs(gun.handZ) < 0.1);
  };

  /** 显式释放角色独占的显存资源；缓存枪模与 gfx.js 的共享贴图不在释放范围内 */
  CharacterModel.prototype.dispose = function () {
    if (this.disposed) return;
    this.disposed = true;
    this.root.traverse((o) => {
      if (o.isMesh && o.geometry && !o.userData.sharedGeometry) o.geometry.dispose();
    });
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    if (this.tag) {
      if (this.tag.material.map) this.tag.material.map.dispose();
      this.tag.material.dispose();
    }
    if (this.root.parent) this.root.parent.remove(this.root);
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
      this.torso.rotation.z = this.flinchV;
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
    const swing = Math.sin(this.phase) * 0.62 * k;

    // 腿：前后摆动
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    // 手臂：与腿反相摆动，保持持枪姿态
    this.armL.swing.rotation.x = swing * 0.5;
    this.armR.swing.rotation.x = -swing * 0.55;
    // 躯干：反向扭转 + 起伏
    this.torso.rotation.y = -swing * 0.22;
    this.torso.position.y = 0.94 + Math.abs(Math.sin(this.phase)) * 0.022 * k;
    // 头部：抵消部分躯干扭转，保持视线稳定
    this.head.rotation.y = swing * 0.12;
    this.head.rotation.x = -this.torso.rotation.y * 0.6 - pitch;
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
    this.torso.rotation.z = 0;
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
