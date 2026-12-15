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
    // 连杀计数：streak = 当前连杀数，streakT = 最近一次击杀的时刻（秒），maxStreak = 本局最高连杀
    this.streak = 0;
    this.streakT = -99;
    this.maxStreak = 0;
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
  const TEAM_DARK = 0x2c3029; // 队伍色只做极低比例染色，主体保持军事低饱和
  const DOWN = new THREE.Vector3(0, -1, 0);
  const UP = new THREE.Vector3(0, 1, 0);

  /** 把队伍色按 t 混进深色底：t=1 为原色，t 越小越接近军灰 */
  function teamTint(team, t) {
    return new THREE.Color(TEAM_DARK).lerp(new THREE.Color(TEAM_COLOR[team]), t).getHex();
  }

  /* 手臂与持枪参数（躯干局部坐标：+Z 为角色正前方，+X 为角色左手侧） */
  const UPPER_LEN = 0.3;
  const FORE_LEN = 0.28;
  const GUN_Y = 0.37; // 枪械挂点高度
  const GUN_Z = 0.24; // 枪械挂点前伸
  const SHOULDER_X = 0.185;
  const HIP_Y = 0.9; // 髋关节高度（站立时脚底为 0）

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
    return new THREE.Vector3(sx * SHOULDER_X, 0.52, 0.02);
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
   * opts.gear === false 时跳过特战装备（对比页 / 低画质档位用）
   */
  function CharacterModel(team, name, showTag, opts) {
    const G = FPS.Gfx;
    const fab = G.fabric();
    const camo = G.camo();
    const GEAR = !(opts && opts.gear === false);
    this.mats = [];
    const std = (o) => {
      const m = new THREE.MeshStandardMaterial(o);
      this.mats.push(m);
      return m;
    };
    const nscale = (v) => new THREE.Vector2(v || 1, v || 1);
    /**
     * 织物：法线 + ORM（G=粗糙度、R=AO）。
     * aoMap 的 UV 通道由 texture.channel 决定，r187 默认 0 → 复用第一套 uv，无需 uv1 属性。
     */
    const cloth = (color, name, rough, nScale) =>
      std({
        name: name,
        color: color,
        roughness: rough,
        metalness: 0.02,
        normalMap: fab.normal,
        normalScale: nscale(nScale),
        roughnessMap: fab.orm,
        aoMap: fab.orm,
        aoMapIntensity: 1,
      });
    /** 迷彩织物：颜色由贴图提供，材质 color 留白 */
    const camoCloth = (name, rough, nScale) =>
      std({
        name: name,
        color: 0xffffff,
        map: camo.map,
        roughness: rough,
        metalness: 0.02,
        normalMap: fab.normal,
        normalScale: nscale(nScale),
        roughnessMap: fab.orm,
        aoMap: fab.orm,
        aoMapIntensity: 1,
      });
    /** 皮革 / 橡胶：只有法线颗粒，粗糙度直接生效（不乘织物 G 通道，才有真正的高光差） */
    const leather = (color, name, rough, nScale) =>
      std({ name: name, color: color, roughness: rough, metalness: 0.02, normalMap: fab.normal, normalScale: nscale(nScale) });

    // 作战服与裤子用迷彩；背心/头盔只做极低比例的队伍染色，纯队伍色留在臂章与盔带
    const suitMat = camoCloth('suit', 0.94, 0.55);
    const pantsMat = camoCloth('pants', 0.96, 0.5);
    const vestHex = teamTint(team, 0.07);
    const helmetHex = teamTint(team, 0.05);
    const vestMat = cloth(vestHex, 'vest', 0.8, 1.15); // 板载背心：cordura，略平滑
    const strapMat = cloth(0x23262a, 'strap', 0.9, 1.4); // 织带：法线最粗
    const gearMat = std({ name: 'gear', color: 0x2b2e33, roughness: 0.55, metalness: 0.06 }); // 硬塑护具
    const gloveMat = leather(0x1d1f22, 'glove', 0.58, 1.25); // 战术手套：皮革有高光
    const bootMat = leather(0x17181a, 'boot', 0.52, 1.0); // 靴：磨损皮革，比布亮
    const soleMat = std({ name: 'sole', color: 0x0f1012, roughness: 0.92, metalness: 0 });
    const helmetMat = std({ name: 'helmet', color: helmetHex, roughness: 0.5, metalness: 0.04 }); // 喷漆盔壳，非金属
    const teamMat = std({ name: 'team', color: TEAM_COLOR[team], roughness: 0.62, metalness: 0.04 }); // 臂章 / 盔带
    this.vestMat = vestMat;
    this.helmetMat = helmetMat;
    this.teamMat = teamMat;
    this.vestBase = vestHex;
    this.helmetBase = helmetHex;
    this.baseTeam = team;
    this.hipY = HIP_Y;
    const visorMat = std({ name: 'visor', color: 0x0a1017, roughness: 0.12, metalness: 0.88, envMapIntensity: 1.35 });
    const skinMat = std({ name: 'skin', color: 0xbd8d67, roughness: 0.62, metalness: 0 });
    const metalMat = std({ name: 'metal', color: 0x565c63, roughness: 0.36, metalness: 0.9 });
    const nvgMat = std({ name: 'nvg', color: 0x1a1c1f, roughness: 0.44, metalness: 0.18 }); // 夜视仪外壳
    const lampMat = std({ name: 'lamp', color: 0x1d1f22, emissive: 0xffe9b0, emissiveIntensity: 2.0, roughness: 0.4 });

    /* ---------- 几何小工具 ---------- */
    /** 锥形肢体段：自关节向下延伸 */
    function limb(rTop, rBot, len, mat, seg) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, seg || 10), mat);
      m.position.y = -len / 2;
      return m;
    }
    /** 有起伏的肢体段：profile 为 [半径, y] 序列，y 自 0 向下为负 */
    function shaped(profile, mat, seg) {
      const pts = profile.map((p) => new THREE.Vector2(p[0], p[1]));
      return new THREE.Mesh(new THREE.LatheGeometry(pts, seg || 14), mat);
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
    /** 两点之间的圆柱（天线、麦克风支架、绑带） */
    const rod = (a, b, r, mat, seg) => {
      const d = new THREE.Vector3().subVectors(b, a);
      const len = d.length();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg || 6), mat);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(UP, d.normalize());
      return m;
    };

    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    /* ---------- 腿（大腿与小腿都做体积起伏，避免直筒） ---------- */
    function buildLeg(sx) {
      const hip = new THREE.Group();
      hip.position.set(sx * 0.102, HIP_Y, 0);
      // 大腿：上粗下细，前侧略鼓
      hip.add(
        shaped(
          [
            [0.1, 0.045], [0.116, -0.02], [0.119, -0.1], [0.108, -0.23], [0.092, -0.36], [0.085, -0.44],
          ],
          pantsMat
        )
      );
      const kneeBall = ball(0.076, pantsMat);
      kneeBall.position.y = -0.44;
      hip.add(kneeBall);
      // 护膝：贴合膝盖前侧并向前突出，上下各一道绑带
      hip.add(box(0.128, 0.152, 0.07, gearMat, 0, -0.428, 0.056, { r: 0.03 }));
      hip.add(box(0.106, 0.05, 0.05, gearMat, 0, -0.508, 0.058, { r: 0.018 }));
      hip.add(box(0.164, 0.02, 0.158, strapMat, 0, -0.352, 0, { r: 0.007 }));
      hip.add(box(0.152, 0.02, 0.148, strapMat, 0, -0.5, 0, { r: 0.007 }));
      // 右腿（-X）挂腿套：特战剪影里很吃重的一件
      if (GEAR && sx < 0) {
        const hol = new THREE.Group();
        hol.position.set(-0.09, -0.19, 0.012);
        hol.rotation.z = 0.1;
        hol.add(box(0.07, 0.155, 0.09, gearMat, 0, 0, 0, { r: 0.022 }));
        hol.add(box(0.072, 0.05, 0.058, leather(0x191b1e, 'holster', 0.62, 1.1), 0, -0.088, 0.024, { r: 0.016 }));
        hol.add(box(0.018, 0.075, 0.018, strapMat, 0.03, 0.072, -0.012, { r: 0.005 }));
        hip.add(hol);
      }
      // 小腿与靴
      const shin = new THREE.Group();
      shin.position.y = -0.44;
      shin.add(
        shaped(
          [
            [0.072, 0.0], [0.088, -0.045], [0.094, -0.11], [0.079, -0.205], [0.06, -0.29], [0.052, -0.355],
          ],
          pantsMat
        )
      );
      const boot = new THREE.Group();
      boot.position.y = -0.355;
      boot.add(box(0.113, 0.125, 0.132, bootMat, 0, -0.03, 0, { r: 0.038 }));
      boot.add(box(0.116, 0.072, 0.255, bootMat, 0, -0.0725, 0.045, { r: 0.03 }));
      boot.add(box(0.123, 0.032, 0.27, soleMat, 0, -0.0925, 0.045, { r: 0.014 }));
      // 靴筒：把裤脚和小腿的接缝盖住
      boot.add(box(0.122, 0.07, 0.14, bootMat, 0, 0.038, 0.003, { r: 0.028 }));
      shin.add(boot);
      hip.add(shin);
      tilt.add(hip);
      return hip;
    }
    this.legL = buildLeg(1);
    this.legR = buildLeg(-1);

    /* ---------- 躯干（收腰 + 扩胸，并向下包住腿根） ---------- */
    const torso = new THREE.Group();
    torso.position.y = HIP_Y;
    tilt.add(torso);
    this.torso = torso;

    const body = lathe(
      [
        [0.02, -0.085], [0.126, -0.062], [0.152, -0.012], [0.159, 0.06],
        [0.152, 0.15], [0.144, 0.245], // 腰
        [0.165, 0.32], [0.192, 0.405], [0.202, 0.475], [0.19, 0.535],
        [0.15, 0.58], [0.098, 0.612], [0.02, 0.625],
      ],
      suitMat
    );
    body.scale.set(1, 1, 0.74);
    torso.add(body);

    // 战术背心：只覆盖胸腹，收口在腰线以上，让腰部的收势露出来
    const vest = lathe(
      [
        [0.02, 0.185], [0.148, 0.215], [0.152, 0.285], [0.172, 0.35],
        [0.198, 0.415], [0.208, 0.475], [0.196, 0.53], [0.152, 0.572], [0.02, 0.583],
      ],
      vestMat
    );
    vest.scale.set(1, 1, 0.78);
    torso.add(vest);

    const shadowParts = [];
    if (GEAR) {
      // 前腹板：板载背心的硬质主体，向前压出一层厚度，和前胸形成明暗分界
      const plate = box(0.19, 0.225, 0.034, vestMat, 0, 0.42, 0.148, { r: 0.026 });
      torso.add(plate);
      shadowParts.push(plate);
      // 胸前弹匣袋：尺寸不一致，避免排成键盘
      const pouchSpec = [[-0.062, 0.398, 0.062, 0.098], [0.004, 0.404, 0.056, 0.108], [0.066, 0.396, 0.06, 0.094]];
      pouchSpec.forEach((p) => {
        const m = box(p[2], p[3], 0.05, strapMat, p[0], p[1], 0.181, { r: 0.014 });
        torso.add(m);
        shadowParts.push(m);
      });
      // 上胸行政包（偏一侧）
      torso.add(box(0.098, 0.055, 0.04, strapMat, -0.016, 0.518, 0.168, { r: 0.013 }));
      // 侧围（cummerbund）
      [-1, 1].forEach((s) => {
        torso.add(box(0.038, 0.155, 0.19, strapMat, s * 0.166, 0.325, 0, { r: 0.016 }));
      });
      // 背部电台 + 鞭状天线：远距离剪影里最容易被读成「特战」的一根线
      torso.add(box(0.062, 0.10, 0.042, gearMat, 0.086, 0.50, -0.248, { r: 0.014 }));
      const antA = new THREE.Vector3(0.102, 0.548, -0.254);
      const antB = new THREE.Vector3(0.138, 0.85, -0.212);
      torso.add(rod(antA, antB, 0.0055, metalMat));
      const antTip = ball(0.009, metalMat, 6);
      antTip.position.copy(antB);
      torso.add(antTip);
    } else {
      [-0.085, 0, 0.085].forEach((x) => {
        const m = box(0.082, 0.12, 0.055, strapMat, x, 0.42, 0.128, { r: 0.018 });
        torso.add(m);
        shadowParts.push(m);
      });
      [-1, 1].forEach((s) => {
        torso.add(box(0.06, 0.11, 0.085, strapMat, s * 0.165, 0.3, -0.01, { r: 0.02 }));
      });
    }
    // 腰带与扣具
    torso.add(box(0.152, 0.062, 0.042, strapMat, 0, 0.175, 0.122, { r: 0.014 }));
    torso.add(box(0.152, 0.062, 0.042, strapMat, 0, 0.175, -0.118, { r: 0.014 }));
    [-1, 1].forEach((s) => {
      torso.add(box(0.048, 0.062, 0.16, strapMat, s * 0.138, 0.175, 0, { r: 0.014 }));
    });
    torso.add(box(0.058, 0.046, 0.028, metalMat, 0, 0.175, 0.144, { r: 0.011 }));
    // 肩带
    [-1, 1].forEach((s) => {
      const st = box(0.05, 0.24, 0.03, strapMat, s * 0.1, 0.46, 0.126, { r: 0.012 });
      st.rotation.x = -0.14;
      torso.add(st);
    });
    // 背部战术包（收小，避免从背后看是一整块黑板）
    const pack = box(0.215, 0.245, 0.105, strapMat, 0, 0.395, -0.172, { r: 0.028 });
    torso.add(pack);
    torso.add(box(0.2, 0.052, 0.098, gearMat, 0, 0.518, -0.172, { r: 0.018 }));
    [-1, 1].forEach((s) => {
      torso.add(box(0.06, 0.11, 0.078, gearMat, s * 0.128, 0.335, -0.156, { r: 0.018 }));
    });

    /* ---------- 手臂（两段 IK 持枪姿势） ---------- */
    function buildArm(sx) {
      const swing = new THREE.Group();
      const S = shoulderPos(sx);
      swing.position.copy(S);
      const inner = new THREE.Group();
      swing.add(inner);
      torso.add(swing);

      // 三角肌：整颗椭球埋进肩窝，避免半球"蘑菇盖"
      const deltoid = ball(0.092, suitMat, 12);
      deltoid.position.set(sx * 0.178, 0.5, 0.0);
      deltoid.scale.set(1.0, 1.02, 1.0);
      torso.add(deltoid);
      // 肩甲：护片挂在躯干上（挂到手臂骨骼组会跟着 IK 飞到空中）
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.096, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), gearMat);
      pad.position.set(sx * 0.178, 0.512, 0.0);
      pad.scale.set(1.02, 0.55, 1.02);
      torso.add(pad);
      shadowParts.push(pad);

      // 上臂：二头肌微鼓
      inner.add(shaped([[0.082, 0.02], [0.088, -0.06], [0.08, -0.15], [0.066, -0.25], [0.06, -0.3]], suitMat, 12));
      if (GEAR) {
        // 臂章：用和上臂同一锥度的短筒，保证与袖子严丝合缝（不能另起一个圆柱，否则会浮在手臂外）
        inner.add(shaped([[0.0868, -0.095], [0.0824, -0.148]], teamMat, 12));
      }
      const elbow = new THREE.Group();
      inner.add(elbow);
      elbow.add(ball(0.056, suitMat, 10));
      elbow.add(shaped([[0.062, 0.0], [0.066, -0.05], [0.055, -0.14], [0.046, -0.24], [0.042, -0.28]], suitMat, 12));
      const hand = box(0.078, 0.1, 0.105, gloveMat, 0, -FORE_LEN - 0.035, 0.02, { r: 0.03 });
      elbow.add(hand);
      if (GEAR) {
        elbow.add(box(0.068, 0.026, 0.05, gearMat, 0, -FORE_LEN - 0.005, 0.05, { r: 0.01 }));
      }

      return { swing: swing, inner: inner, elbow: elbow, shoulder: S, sx: sx };
    }
    this.armL = buildArm(1);
    this.armR = buildArm(-1);

    /* ---------- 头与头盔 ---------- */
    const head = new THREE.Group();
    head.position.set(0, 0.715, 0);
    torso.add(head);
    this.head = head;

    const neck = limb(GEAR ? 0.07 : 0.062, GEAR ? 0.064 : 0.056, 0.1, GEAR ? strapMat : skinMat);
    neck.position.y = 0.665;
    torso.add(neck);
    // 戴装备时头颈由头套/面罩包住，不再露出肤色球
    const headSkin = GEAR ? strapMat : skinMat;
    const skull = ball(0.108, headSkin, 16);
    skull.position.set(0, 0.018, 0);
    skull.scale.set(0.94, 1.04, 1.0);
    head.add(skull);
    // 下颌：把球头前下方压出一点，避免完全正圆
    const jaw = ball(0.086, headSkin, 12);
    jaw.position.set(0, -0.055, 0.024);
    jaw.scale.set(0.86, 0.72, 0.94);
    head.add(jaw);

    if (GEAR) {
      // 面罩：包住口鼻与下颌，比原来的方块更贴脸
      head.add(box(0.15, 0.108, 0.076, strapMat, 0, -0.048, 0.048, { r: 0.036 }));
      // 护目镜 + 镜带
      head.add(box(0.185, 0.052, 0.042, visorMat, 0, 0.036, 0.083, { r: 0.018 }));
      head.add(box(0.192, 0.02, 0.03, gearMat, 0, 0.036, 0.057, { r: 0.008 }));
    } else {
      head.add(box(0.15, 0.075, 0.06, gearMat, 0, -0.035, 0.075, { r: 0.022 }));
      head.add(box(0.19, 0.052, 0.04, visorMat, 0, 0.035, 0.082, { r: 0.018 }));
      head.add(box(0.045, 0.05, 0.045, gearMat, 0, 0.03, 0.098, { r: 0.015 }));
    }

    // 盔壳：高切（侧面让出耳位）
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.126, 20, 12, 0, Math.PI * 2, 0, GEAR ? Math.PI * 0.5 : Math.PI * 0.54), helmetMat);
    dome.position.set(0, 0.03, 0);
    dome.scale.set(1, 1.02, 1.06);
    dome.castShadow = true;
    head.add(dome);
    if (GEAR) {
      // 后枕罩：把后半部压低，形成 FAST 盔前高后低的轮廓
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.127, 16, 10, Math.PI * 0.5, Math.PI, Math.PI * 0.4, Math.PI * 0.3), helmetMat);
      back.position.set(0, 0.028, -0.006);
      back.scale.set(1, 1.08, 1.06);
      head.add(back);
      // 盔带：队伍色的第二处识别点
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.012, 6, 22), teamMat);
      band.rotation.x = Math.PI / 2;
      band.position.set(0, 0.03, 0);
      head.add(band);
    }
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.011, 6, 20), gearMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 0.032, 0);
    if (!GEAR) head.add(rim);
    // 耳机
    [-1, 1].forEach((s) => {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.032, 12), gearMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(s * 0.113, 0.0, -0.006);
      cup.castShadow = true;
      head.add(cup);
    });
    const rail = box(0.05, 0.05, 0.03, metalMat, 0, 0.072, 0.112, { r: 0.01 });
    head.add(rail);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.028, 10), lampMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0.082, 0.054, 0.112);
    head.add(lamp);
    head.add(box(0.146, 0.022, 0.03, strapMat, 0, -0.058, 0.044, { r: 0.01 }));

    if (GEAR) {
      /* 夜视仪：盔前座 + 支架 + 双筒镜体 */
      head.add(box(0.05, 0.048, 0.028, metalMat, 0, 0.086, 0.108, { r: 0.008 }));
      head.add(box(0.028, 0.05, 0.058, metalMat, 0, 0.07, 0.136, { r: 0.006 }));
      head.add(box(0.104, 0.06, 0.05, nvgMat, 0, 0.045, 0.16, { r: 0.016 }));
      [-1, 1].forEach((s) => {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.042, 10), nvgMat);
        tube.rotation.x = Math.PI / 2;
        tube.position.set(s * 0.03, 0.045, 0.194);
        head.add(tube);
        const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 10), visorMat);
        eye.rotation.x = Math.PI / 2;
        eye.position.set(s * 0.03, 0.045, 0.212);
        head.add(eye);
      });
      // 麦克风：从耳罩绕到嘴前
      const micA = new THREE.Vector3(-0.11, -0.015, 0.03);
      const micB = new THREE.Vector3(-0.05, -0.062, 0.084);
      head.add(rod(micA, micB, 0.0045, metalMat));
      const micTip = ball(0.011, gearMat, 6);
      micTip.position.copy(micB);
      head.add(micTip);
    }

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
    // 投影白名单：主要体块 + 贴在身上的装备；导轨/头灯/天线等小件不投影，避免阴影绘制随角色数翻倍
    root.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
    [body, vest, skull, dome, pack].concat(shadowParts).forEach((m) => {
      m.castShadow = true;
    });
    /** 供画质档位/对比页按需开关的「配件投影」集合（主投影体不在此列） */
    this.shadowParts = shadowParts;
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
    this.vestMat.color.setHex(on ? 0x6d3b2a : this.vestBase);
    this.helmetMat.color.setHex(on ? 0x4c2b21 : this.helmetBase);
    this.teamMat.color.setHex(on ? 0x7a3f26 : TEAM_COLOR[this.baseTeam] || TEAM_COLOR[0]);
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
    this.torso.position.y = this.hipY + Math.abs(Math.sin(this.phase)) * 0.022 * k;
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
