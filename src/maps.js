/* 地图注册表与新地图：运输船（map.js）、沙漠仓库、夜间港区 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const G = FPS.Gfx;

  const COLORS = {
    red: '#b23a2e',
    blue: '#2f62a8',
    green: '#2f7a52',
    yellow: '#c9a12a',
    orange: '#cf6a2a',
    white: '#c9cdd2',
    gray: '#7d848c',
  };
  const C_H = 2.6; // 集装箱高
  const C_W = 2.5; // 集装箱宽
  const LEN = { 20: 6, 40: 12 };

  /* ================= 通用构建工具 ================= */
  function Builder() {
    this.group = new THREE.Group();
    this.detail = new THREE.Group();
    this.group.add(this.detail);
    this.colliders = [];
    this.radarRects = [];
    this.dummy = new THREE.Object3D();
    this.crateMat = null;
  }

  Builder.prototype.collider = function (x0, y0, z0, x1, y1, z1, kind, extra) {
    const b = { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, kind: kind || 'wall' };
    if (extra) Object.assign(b, extra);
    this.colliders.push(b);
    return b;
  };

  Builder.prototype.box = function (x0, y0, z0, x1, y1, z1, material, kind, extra, unit) {
    const mesh = new THREE.Mesh(G.boxGeo(x1 - x0, y1 - y0, z1 - z0, unit), material);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    if (kind) this.collider(x0, y0, z0, x1, y1, z1, kind, extra);
    return mesh;
  };

  /** 批量实例化：list 每项为 [x, y, z, rx, ry, rz, sx, sy, sz] */
  Builder.prototype.inst = function (geo, mat, list, parent, shadow) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      this.dummy.position.set(it[0], it[1], it[2]);
      this.dummy.rotation.set(it[3] || 0, it[4] || 0, it[5] || 0);
      this.dummy.scale.set(it[6] || 1, it[7] || 1, it[8] || 1);
      this.dummy.updateMatrix();
      im.setMatrixAt(i, this.dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = !!shadow;
    im.receiveShadow = true;
    (parent || this.group).add(im);
    return im;
  };

  /** 集装箱：c = { x, z, len: 20|40, axis, color, levels } */
  Builder.prototype.container = function (c) {
    const len = LEN[c.len];
    const m = G.containerMats(COLORS[c.color]);
    const face = c.axis === 'x' ? [m.end, m.end, m.top, m.top, m.side, m.side] : [m.side, m.side, m.top, m.top, m.end, m.end];
    const hx = c.axis === 'x' ? len / 2 : C_W / 2;
    const hz = c.axis === 'x' ? C_W / 2 : len / 2;
    for (let l = 0; l < c.levels; l++) {
      const y0 = l * C_H;
      const mesh = new THREE.Mesh(G.containerGeo(len, c.axis), face);
      mesh.position.set(c.x, y0 + C_H / 2, c.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.collider(c.x - hx, y0, c.z - hz, c.x + hx, y0 + C_H, c.z + hz, 'container');
    }
    this.radarRects.push({ x0: c.x - hx, z0: c.z - hz, x1: c.x + hx, z1: c.z + hz });
  };

  Builder.prototype.crate = function (x, z, s, h) {
    const half = s / 2;
    this.box(x - half, 0, z - half, x + half, h, z + half, this.crateMat, 'crate');
    this.radarRects.push({ x0: x - half, z0: z - half, x1: x + half, z1: z + half, crate: true });
  };

  /** 油桶：带碰撞的圆柱 */
  Builder.prototype.barrel = function (x, z, mat) {
    const r = 0.32;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.92, 14), mat);
    m.position.set(x, 0.46, z);
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    this.collider(x - r, 0, z - r, x + r, 0.92, z + r, 'crate');
    this.radarRects.push({ x0: x - r, z0: z - r, x1: x + r, z1: z + r, crate: true });
  };

  /* ================= 沙漠仓库 ================= */
  function buildDesert() {
    const B = new Builder();
    B.crateMat = G.pbr(G.crateSet());
    const D = { x0: -32, x1: 32, z0: -20, z1: 20 };

    const sandMat = G.pbr(G.sandSet(), { color: 0xd9c69e });
    const concreteMat = G.pbr(G.concreteSet());
    const corrMat = G.pbr(G.corrugatedSet());
    const roofMat = G.pbr(G.hullSet(), { color: 0x8d9298 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x4d5560, metalness: 0.6, roughness: 0.55 });
    const drumMat = new THREE.MeshStandardMaterial({ color: 0xb2551f, metalness: 0.5, roughness: 0.6 });
    const blueDrumMat = new THREE.MeshStandardMaterial({ color: 0x2f5f86, metalness: 0.5, roughness: 0.6 });

    // 地面
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), sandMat);
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = -0.03;
    sand.receiveShadow = true;
    B.group.add(sand);
    B.collider(-120, -2, -120, 120, 0, 120, 'floor');
    const slab = B.box(-20, -0.03, -12, 20, 0.03, 12, concreteMat, null, null, 6);
    slab.castShadow = false;

    // 围墙
    const WH = 5;
    B.box(D.x0, 0, D.z0, D.x1, WH, D.z0 + 1, corrMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z1 - 1, D.x1, WH, D.z1, corrMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z0 + 1, D.x0 + 1, WH, D.z1 - 1, corrMat, 'wall', null, 4);
    B.box(D.x1 - 1, 0, D.z0 + 1, D.x1, WH, D.z1 - 1, corrMat, 'wall', null, 4);
    // 墙顶压檐（沿墙四条，不能整片覆盖）
    B.box(D.x0, WH, D.z0, D.x1, WH + 0.3, D.z0 + 1.2, roofMat, null, null, 4);
    B.box(D.x0, WH, D.z1 - 1.2, D.x1, WH + 0.3, D.z1, roofMat, null, null, 4);
    B.box(D.x0, WH, D.z0 + 1.2, D.x0 + 1.2, WH + 0.3, D.z1 - 1.2, roofMat, null, null, 4);
    B.box(D.x1 - 1.2, WH, D.z0 + 1.2, D.x1, WH + 0.3, D.z1 - 1.2, roofMat, null, null, 4);
    B.collider(-40, 0, D.z0 - 4, 40, 30, D.z0, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z1, 40, 30, D.z1 + 4, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z0 - 4, D.x0, 30, D.z1 + 4, 'bound', { noBullet: true });
    B.collider(D.x1, 0, D.z0 - 4, 40, 30, D.z1 + 4, 'bound', { noBullet: true });

    /** 仓库主体 + 屋檐 + 卷帘门 */
    function warehouse(x0, z0, x1, z1, h, door) {
      B.box(x0, 0, z0, x1, h, z1, corrMat, 'wall', null, 4);
      B.box(x0 - 0.2, h, z0 - 0.2, x1 + 0.2, h + 0.28, z1 + 0.2, roofMat, null, null, 4);
      B.box(x0 - 0.15, 0, z0 - 0.15, x1 + 0.15, 0.65, z1 + 0.15, concreteMat, null, null, 3);
      const dw = 4.2;
      const dh = 3.6;
      if (door === 'z+') {
        const m = new THREE.Mesh(G.boxGeo(dw, dh, 0.18), doorMat);
        m.position.set((x0 + x1) / 2, dh / 2, z1 + 0.02);
        B.group.add(m);
        const lintel = new THREE.Mesh(G.boxGeo(dw + 0.5, 0.3, 0.3), concreteMat);
        lintel.position.set((x0 + x1) / 2, dh + 0.15, z1 + 0.08);
        B.group.add(lintel);
      } else if (door === 'x+') {
        const m = new THREE.Mesh(G.boxGeo(0.18, dh, dw), doorMat);
        m.position.set(x1 + 0.02, dh / 2, (z0 + z1) / 2);
        B.group.add(m);
        const lintel = new THREE.Mesh(G.boxGeo(0.3, 0.3, dw + 0.5), concreteMat);
        lintel.position.set(x1 + 0.08, dh + 0.15, (z0 + z1) / 2);
        B.group.add(lintel);
      }
      // 屋顶通风机
      const vents = [];
      for (let vx = x0 + 2; vx < x1 - 1; vx += 4) vents.push([vx, h + 0.55, (z0 + z1) / 2]);
      if (vents.length) B.inst(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 10), roofMat, vents, B.group, true);
    }

    warehouse(-29, -18, -17, -8, 7, 'x+');
    warehouse(17, 8, 29, 18, 7, 'x-');
    warehouse(-5, -19, 9, -13, 6, 'z+');
    warehouse(-9, 13, 5, 19, 6, 'z-');

    // 集装箱堆场
    B.container({ x: -12, z: -6, len: 40, axis: 'x', color: 'red', levels: 1 });
    B.container({ x: 6, z: -6, len: 40, axis: 'x', color: 'white', levels: 2 });
    B.container({ x: -6, z: 6, len: 40, axis: 'x', color: 'blue', levels: 1 });
    B.container({ x: 12, z: 6, len: 40, axis: 'x', color: 'yellow', levels: 1 });
    B.container({ x: -21, z: 1, len: 20, axis: 'z', color: 'green', levels: 1 });
    B.container({ x: 21, z: -1, len: 20, axis: 'z', color: 'orange', levels: 1 });
    B.container({ x: -1, z: -17.5, len: 20, axis: 'x', color: 'gray', levels: 1 });

    // 木箱与油桶
    B.crate(-22, -4, 1.3, 1.1);
    B.crate(-22, 4, 1.3, 1.1);
    B.crate(22, 4, 1.3, 1.1);
    B.crate(22, -4, 1.3, 1.1);
    B.crate(-2, 0, 1.4, 1.2);
    B.crate(3, 0, 1.4, 1.2);
    B.crate(-15, 8, 1.3, 2.0);
    B.crate(16, -8, 1.3, 2.0);
    B.crate(-26, 9, 1.1, 1.0);
    B.crate(26, -9, 1.1, 1.0);
    B.crate(9, 11, 1.2, 1.0);
    B.crate(-11, -11, 1.2, 1.0);
    // 可攀爬台阶（登上二层集装箱）
    B.crate(6, -4.2, 1.2, 1.0);
    B.crate(6, -3.3, 1.2, 1.9);
    B.crate(-6, 4.2, 1.2, 1.0);
    B.crate(-6, 3.3, 1.2, 1.9);
    B.barrel(-18.4, -3.2, drumMat);
    B.barrel(-17.3, -3.2, blueDrumMat);
    B.barrel(17.4, 3.3, drumMat);
    B.barrel(16.3, 3.3, drumMat);
    B.barrel(-4.2, 12.2, blueDrumMat);
    B.barrel(12.4, -12.3, drumMat);

    // 铁皮围墙立柱（装饰）
    const posts = [];
    for (let x = D.x0 + 2; x <= D.x1 - 2; x += 4) {
      posts.push([x, WH + 0.6, D.z0 + 0.5], [x, WH + 0.6, D.z1 - 0.5]);
    }
    B.inst(new THREE.BoxGeometry(0.12, 0.9, 0.12), roofMat, posts, B.detail, false);

    // 出生点
    const spawns = [[], []];
    [-7, -3.5, 0, 3.5, 7].forEach((z) => {
      spawns[0].push({ x: -30, z: z, yaw: -Math.PI / 2 });
      spawns[1].push({ x: 30, z: z, yaw: Math.PI / 2 });
    });
    spawns[0].push({ x: -29, z: -9.5, yaw: -Math.PI / 2 });
    spawns[1].push({ x: 29, z: 9.5, yaw: Math.PI / 2 });

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D,
      update: function () {},
    };
  }

  /* ================= 夜间港区 ================= */
  function buildNight() {
    const B = new Builder();
    B.crateMat = G.pbr(G.crateSet());
    const D = { x0: -30, x1: 30, z0: -18, z1: 18 };

    const groundMat = G.pbr(G.concreteSet(), { color: 0x4c5056 });
    const corrMat = G.pbr(G.corrugatedSet(), { color: 0x8b939b });
    const roofMat = G.pbr(G.hullSet(), { color: 0x767c83 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x2f343a, metalness: 0.85, roughness: 0.5 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, emissive: 0xfff0c8, emissiveIntensity: 2.4, roughness: 0.4 });
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x0b1622, metalness: 0.5, roughness: 0.22 });

    // 地面与水面
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    B.group.add(ground);
    B.collider(-120, -2, -120, 120, 0, 120, 'floor');
    const water = new THREE.Mesh(new THREE.PlaneGeometry(700, 320), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -1.6, D.z1 + 160);
    B.group.add(water);

    // 码头边沿（阻挡玩家进入水面）
    B.box(D.x0, 0, D.z1 - 1.2, D.x1, 1.4, D.z1, G.pbr(G.concreteSet()), 'wall', null, 4);
    const edge = new THREE.Mesh(G.boxGeo(D.x1 - D.x0, 0.35, 0.5), new THREE.MeshStandardMaterial({ color: 0xd8b400, roughness: 0.8 }));
    edge.position.set(0, 1.55, D.z1 - 0.6);
    B.group.add(edge);

    // 北侧仓库与两侧围墙
    B.box(-28, 0, -18, 28, 9, -9, corrMat, 'wall', null, 4);
    B.box(-28, 9, -18.2, 28, 9.3, -8.8, roofMat, null, null, 4);
    B.box(D.x0, 0, D.z0, D.x0 + 1, 7, D.z1 - 1, corrMat, 'wall', null, 4);
    B.box(D.x1 - 1, 0, D.z0, D.x1, 7, D.z1 - 1, corrMat, 'wall', null, 4);
    B.collider(-40, 0, D.z0 - 4, 40, 30, D.z0, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z0 - 4, D.x0, 30, D.z1 + 4, 'bound', { noBullet: true });
    B.collider(D.x1, 0, D.z0 - 4, 40, 30, D.z1 + 4, 'bound', { noBullet: true });

    // 仓库卷帘门与窗户（装饰）
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x3d444c, metalness: 0.6, roughness: 0.55 });
    [-20, -10, 0, 10, 20].forEach((x) => {
      const m = new THREE.Mesh(G.boxGeo(4.2, 3.6, 0.18), doorMat);
      m.position.set(x, 1.8, -8.88);
      B.group.add(m);
      const win = new THREE.Mesh(G.boxGeo(2.4, 1.2, 0.14), lampMat);
      win.position.set(x + 2.4, 6.2, -8.9);
      B.group.add(win);
    });

    // 集装箱堆场（多层堆叠）
    B.container({ x: -16, z: -2, len: 40, axis: 'x', color: 'red', levels: 2 });
    B.container({ x: 0, z: -2, len: 40, axis: 'x', color: 'blue', levels: 3 });
    B.container({ x: 16, z: -2, len: 40, axis: 'x', color: 'green', levels: 2 });
    B.container({ x: -22, z: 9, len: 20, axis: 'z', color: 'white', levels: 2 });
    B.container({ x: 22, z: 9, len: 20, axis: 'z', color: 'yellow', levels: 2 });
    B.container({ x: -8, z: 9, len: 20, axis: 'z', color: 'orange', levels: 1 });
    B.container({ x: 8, z: 9, len: 20, axis: 'z', color: 'gray', levels: 1 });

    // 掩体
    B.crate(-4, 3, 1.4, 1.2);
    B.crate(4, 3, 1.4, 1.2);
    B.crate(-24, -6, 1.3, 1.1);
    B.crate(24, -6, 1.3, 1.1);
    B.crate(-14, 12, 1.3, 2.0);
    B.crate(14, 12, 1.3, 2.0);
    B.crate(0, -5.2, 1.2, 1.0);
    B.crate(0, -4.3, 1.2, 1.9);

    // 探照灯塔
    const towers = [
      [-16, -6],
      [16, -6],
      [-16, 12],
      [16, 12],
    ];
    towers.forEach((p) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 11, 10), steel);
      pole.position.set(p[0], 5.5, p[1]);
      pole.castShadow = true;
      B.group.add(pole);
      const head = new THREE.Mesh(G.boxGeo(1.5, 0.5, 0.7), steel);
      head.position.set(p[0], 11.1, p[1]);
      B.group.add(head);
      const lamp = new THREE.Mesh(G.boxGeo(1.3, 0.16, 0.55), lampMat);
      lamp.position.set(p[0], 10.82, p[1]);
      B.group.add(lamp);
      const light = new THREE.PointLight(0xffe6bb, 900, 58, 2);
      light.position.set(p[0], 10.6, p[1]);
      B.group.add(light);
      // 灯架斜撑
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6), steel);
      brace.rotation.x = Math.PI / 2;
      brace.position.set(p[0], 10.4, p[1]);
      B.group.add(brace);
    });

    // 龙门吊剪影（纯装饰，位于场地北侧仓库之上）
    const gantry = new THREE.Group();
    [-10, 10].forEach((x) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 14, 0.7), steel);
      leg.position.set(x, 7, 0);
      gantry.add(leg);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(21, 0.8, 0.8), steel);
    beam.position.set(0, 14, 0);
    gantry.add(beam);
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.6), steel);
    trolley.position.set(4, 13.2, 0);
    gantry.add(trolley);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 5), steel);
    cable.position.set(4, 9.6, 0);
    gantry.add(cable);
    gantry.position.set(0, 0, -13.5);
    gantry.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    B.group.add(gantry);

    // 出生点
    const spawns = [[], []];
    [-8, -4, 0, 4, 8].forEach((z) => {
      spawns[0].push({ x: -27, z: z, yaw: -Math.PI / 2 });
      spawns[1].push({ x: 27, z: z, yaw: Math.PI / 2 });
    });

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D,
      update: function () {},
    };
  }

  /* ================= 地图注册表 ================= */
  FPS.MAPS = [
    {
      id: 'ship',
      name: '运输船',
      desc: '货轮甲板 · 集装箱纵横',
      build: FPS.Map.build,
      sky: 'day',
      sun: { dir: [-0.55, 0.68, 0.48], color: 0xfff1dc, intensity: 5.0 },
      fog: { color: [0.7, 0.81, 0.92], density: 0.0035 },
      env: 0.85,
      exposure: 0.95,
      menu: { rx: 50, rz: 38, h: 22, ty: 1.5 },
    },
    {
      id: 'desert',
      name: '沙漠仓库',
      desc: '黄昏货场 · 厂房与油桶',
      build: buildDesert,
      sky: 'dusk',
      sun: { dir: [-0.62, 0.42, 0.66], color: 0xffcf9a, intensity: 4.4 },
      fog: { color: [0.84, 0.68, 0.5], density: 0.005 },
      env: 0.9,
      exposure: 1.0,
      menu: { rx: 46, rz: 44, h: 20, ty: 2 },
    },
    {
      id: 'night',
      name: '夜间港区',
      desc: '月光货场 · 探照灯与龙门吊',
      build: buildNight,
      sky: 'night',
      sun: { dir: [0.28, 0.62, 0.73], color: 0x9fb6e8, intensity: 1.5 },
      fog: { color: [0.05, 0.07, 0.11], density: 0.011 },
      env: 0.5,
      exposure: 1.15,
      menu: { rx: 44, rz: 40, h: 18, ty: 2 },
    },
  ];

  FPS.MAPS.forEach((m) => {
    m.sunDir = new THREE.Vector3(m.sun.dir[0], m.sun.dir[1], m.sun.dir[2]).normalize();
    m.fogColor = new THREE.Color().setRGB(m.fog.color[0], m.fog.color[1], m.fog.color[2]);
    m.skyPreset = FPS.Gfx.SKY_PRESETS[m.sky];
  });
})();
