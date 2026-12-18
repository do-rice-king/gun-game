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
    // pen: 木箱可被子弹穿透（伤害按枪械配置逐层衰减）
    this.box(x - half, 0, z - half, x + half, h, z + half, this.crateMat, 'crate', { pen: true });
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

  /**
   * 圆弧墙：碰撞只支持轴对齐盒体，因此用一串小方盒近似圆环。
   * a0/a1 为起止弧度（弧度制），count 为方盒数量。
   */
  Builder.prototype.arc = function (cx, cz, r, a0, a1, count, size, y0, y1, mat, kind) {
    const full = Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6;
    const h = size / 2;
    for (let i = 0; i < count; i++) {
      const t = full ? i / count : count === 1 ? 0.5 : i / (count - 1);
      const a = a0 + (a1 - a0) * t;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      this.box(x - h, y0, z - h, x + h, y1, z + h, mat, kind);
      this.radarRects.push({ x0: x - h, z0: z - h, x1: x + h, z1: z + h });
    }
  };

  /** 径向挡板：以圆心为中心的辐射状矮墙，长边取 x 或 z 轴以贴合 AABB 碰撞 */
  Builder.prototype.fin = function (cx, cz, r, len, thick, h, ang, mat, kind) {
    const x = cx + Math.cos(ang) * r;
    const z = cz + Math.sin(ang) * r;
    const half = len / 2;
    const t = thick / 2;
    const ax = Math.abs(Math.cos(ang)) >= Math.abs(Math.sin(ang));
    const b = ax
      ? { x0: x - half, z0: z - t, x1: x + half, z1: z + t }
      : { x0: x - t, z0: z - half, x1: x + t, z1: z + half };
    this.box(b.x0, 0, b.z0, b.x1, h, b.z1, mat, kind);
    this.radarRects.push({ x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 });
  };

  /** 空心圆筒墙：视觉是真正的圆筒，碰撞用一圈方盒近似（内外半径取方盒内外沿） */
  Builder.prototype.ring = function (cx, cz, rIn, rOut, h, mat, segs, boxSize) {
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(rOut, rOut, h, 40, 1, true), mat);
    outer.position.set(cx, h / 2, cz);
    outer.castShadow = true;
    outer.receiveShadow = true;
    this.group.add(outer);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(rIn, rIn, h, 40, 1, true), mat);
    inner.position.set(cx, h / 2, cz);
    inner.castShadow = true;
    inner.receiveShadow = true;
    this.group.add(inner);
    const cap = new THREE.Mesh(new THREE.RingGeometry(rIn, rOut, 40), mat);
    cap.rotation.x = -Math.PI / 2;
    cap.position.set(cx, h, cz);
    this.group.add(cap);
    const r = (rIn + rOut) / 2;
    this.arc(cx, cz, r, 0, Math.PI * 2, segs, boxSize, 0, h, mat, 'wall');
  };

  /** 横向大管道：视觉是圆柱，碰撞用外接方盒 */
  Builder.prototype.pipe = function (x, y, z, len, axis, r, mat) {
    const geo = new THREE.CylinderGeometry(r, r, len, 14);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    else m.rotation.x = Math.PI / 2;
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    const h = r;
    if (axis === 'x') this.collider(x - len / 2, y - h, z - h, x + len / 2, y + h, z + h, 'crate');
    else this.collider(x - h, y - h, z - len / 2, x + h, y + h, z + len / 2, 'crate');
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
    spawns[0].push({ x: -30.3, z: -10.8, yaw: -Math.PI / 2 });
    spawns[1].push({ x: 30.3, z: 10.8, yaw: Math.PI / 2 });

    // P0-19：爆破包点（A/B 均在空地，距蓝/红出生约 20 / 40 m）
    const sites = [
      { x: -10, z: 0, name: 'A' },
      { x: 10, z: 0, name: 'B' },
    ];

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      sites: sites,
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
    // 可活动边界收到南侧矮墙内沿：矮墙本体与水面/侧墙仍按 D 构建，画面不变，
    // 只把 bounds 钳制与寻路/出生范围限制在矮墙内侧，防止跳蹲收脚越过矮墙顶面后掉出港区。
    const D_PLAY = { x0: D.x0, x1: D.x1, z0: D.z0, z1: D.z1 - 1.2 };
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

    // P0-19：爆破包点（在货区空地，距蓝/红出生约 15 / 39 m）
    const sites = [
      { x: -12, z: 3, name: 'A' },
      { x: 12, z: 3, name: 'B' },
    ];

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      sites: sites,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D_PLAY,
      update: function () {},
    };
  }

  /* ================= 环形雷达站 ================= */
  /* 环形：中央圆形雷达站 + 一圈辐射挡板 + 四个象限入口，主打绕圈游走与中央争夺 */
  function buildRing() {
    const B = new Builder();
    B.crateMat = G.pbr(G.crateSet());
    const D = { x0: -26, x1: 26, z0: -26, z1: 26 };

    const groundMat = G.pbr(G.concreteSet(), { color: 0x767d85 });
    const wallMat = G.pbr(G.concreteSet(), { color: 0xa3aab1 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd95a1e, metalness: 0.35, roughness: 0.55 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x33383e, metalness: 0.85, roughness: 0.45 });
    const dishMat = new THREE.MeshStandardMaterial({ color: 0xd7dbe0, metalness: 0.25, roughness: 0.4, side: THREE.DoubleSide });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, emissive: 0xffe9b0, emissiveIntensity: 2.4, roughness: 0.4 });

    // 地面与同心圆标线
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    B.group.add(ground);
    B.collider(-120, -2, -120, 120, 0, 120, 'floor');
    [10, 16, 21].forEach((r) => {
      const line = new THREE.Mesh(
        new THREE.RingGeometry(r - 0.09, r + 0.09, 80),
        new THREE.MeshBasicMaterial({ color: 0xe0c878, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
      );
      line.rotation.x = -Math.PI / 2;
      line.position.y = 0.012;
      B.group.add(line);
    });

    // 外围围墙与场外挡板
    const WH = 4.2;
    B.box(D.x0, 0, D.z0, D.x1, WH, D.z0 + 1, wallMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z1 - 1, D.x1, WH, D.z1, wallMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z0 + 1, D.x0 + 1, WH, D.z1 - 1, wallMat, 'wall', null, 4);
    B.box(D.x1 - 1, 0, D.z0 + 1, D.x1, WH, D.z1 - 1, wallMat, 'wall', null, 4);
    B.collider(-40, 0, D.z0 - 6, 40, 30, D.z0, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z1, 40, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z0 - 6, D.x0, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(D.x1, 0, D.z0 - 6, 40, 30, D.z1 + 6, 'bound', { noBullet: true });

    // 中央雷达站：空心圆筒基座（视觉真圆，碰撞用一圈方盒近似）
    B.ring(0, 0, 5.9, 8.9, 3.6, wallMat, 16, 3.0);
    B.radarRects.push({ x0: -8.9, z0: -8.9, x1: 8.9, z1: 8.9 });

    // 寻路修正：筒内是 3.6 m 深、上方被顶盖封住的封闭坑（视觉上筒壁 + 顶盖，人本来就进不去），
    // 但筒壁碰撞用一圈方盒近似，筒内地面在寻路网格上仍被算成可走区域，于是留下一整块
    // 与主区域不连通的口袋孤岛——随机选点（自由竞技出生点 / AI 选点）会直接把人刷进坑里出不来。
    // 这里给筒内补一块不可见封板：外接方形半边长 5.9 m 正好覆盖筒内全部自由格
    // （圆形内腔 ⊂ 方形），四角落在本来就被筒壁方盒挡住的环带里，不会影响外围可走区域。
    // 外观与玩法不变（筒内依旧不可进入），其它地图不受影响。
    B.collider(-5.9, 0, -5.9, 5.9, 3.6, 5.9, 'wall');

    // 雷达天线：桁架塔 + 可旋转抛物面（地标）
    const radar = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6.6, 8), steel);
      leg.position.set(Math.cos(a) * 2.2, 3.3, Math.sin(a) * 2.2);
      leg.rotation.z = -Math.cos(a) * 0.11;
      leg.rotation.x = Math.sin(a) * 0.11;
      leg.castShadow = true;
      radar.add(leg);
    }
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.13, 8, 24), steel);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = 6.5;
    radar.add(hoop);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(5.4, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), dishMat);
    dish.position.set(0, 7.6, 0);
    dish.rotation.x = Math.PI * 0.62;
    dish.castShadow = true;
    radar.add(dish);
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 4.4, 8), steel);
    feed.position.set(0, 8.9, -2.3);
    feed.rotation.x = 0.5;
    radar.add(feed);
    radar.position.set(0, 3.6, 0);
    B.group.add(radar);

    // 辐射挡板阵列：12 片，围出环形通道，只在四个象限留出入口
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.13;
      B.fin(0, 0, 15, 5, 1.1, 1.15, a, wallMat, 'wall');
    }
    // 象限入口的错位挡板，形成 S 形绕行
    [[Math.PI / 2, 1], [Math.PI, -1], [Math.PI * 1.5, 1], [Math.PI * 2, -1]].forEach((e) => {
      const a = e[0];
      const x = Math.cos(a) * 12.5;
      const z = Math.sin(a) * 12.5;
      const ox = e[1] * 3.2;
      const oz = -e[1] * 3.2;
      B.box(x + ox - 1.6, 0, z + oz - 1.6, x + ox + 1.6, 1.15, z + oz + 1.6, wallMat, 'wall');
    });

    // 四角设备区：机房 + 屋顶警示灯 + 侧向管路
    [[-19.5, -19.5], [19.5, -19.5], [-19.5, 19.5], [19.5, 19.5]].forEach((p) => {
      B.box(p[0] - 2.2, 0, p[1] - 2.2, p[0] + 2.2, 4.4, p[1] + 2.2, wallMat, 'wall', null, 3);
      const roof = new THREE.Mesh(G.boxGeo(4.8, 0.3, 4.8, 2), trimMat);
      roof.position.set(p[0], 4.55, p[1]);
      roof.castShadow = true;
      B.group.add(roof);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), lampMat);
      beacon.position.set(p[0], 4.95, p[1]);
      B.group.add(beacon);
      const pipeX = p[0] + (p[0] < 0 ? 4.6 : -4.6);
      B.pipe(pipeX, 2.3, p[1], 5.4, 'x', 0.32, steel);
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.1, 10), steel);
      vent.position.set(p[0] - (p[0] < 0 ? 2.2 : -2.2), 5.1, p[1]);
      vent.castShadow = true;
      B.group.add(vent);
    });

    // 四个可攀爬哨台：1.0 → 1.9 两级木箱，跳上后获得高处视野
    [[-12, -12], [12, -12], [-12, 12], [12, 12]].forEach((p) => {
      B.crate(p[0] - 0.85, p[1], 1.6, 1.0);
      B.crate(p[0] + 0.85, p[1], 1.6, 1.9);
      B.barrel(p[0] + 2.6, p[1] + 1.8, trimMat);
    });

    // 油桶点缀
    [[-8.5, -17], [8.5, 17], [-17, 8.5], [17, -8.5]].forEach((p) => {
      B.barrel(p[0], p[1], trimMat);
    });

    // 出生点：南北两侧，沿 x 排开
    const spawns = [[], []];
    [-9, -4.5, 0, 4.5, 9].forEach((x) => {
      spawns[0].push({ x: x, z: -21.5, yaw: Math.PI });
      spawns[1].push({ x: x, z: 21.5, yaw: 0 });
    });

    // P0-19：爆破包点（中央环被碰撞墙封闭不可达，包点设在环外可达空地）
    const sites = [
      { x: -11.5, z: -5, name: 'A' },
      { x: 12, z: -2, name: 'B' },
    ];

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      sites: sites,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D,
      update: function (time) {
        radar.rotation.y = time * 0.12;
      },
    };
  }

  /* ================= 峡谷矿道 ================= */
  /* 狭长：中央岩脊把场地切成东西两条巷道，只能从南北两端绕行，主打远距离对枪与端点包抄 */
  function buildCanyon() {
    const B = new Builder();
    B.crateMat = G.pbr(G.crateSet());
    const D = { x0: -15, x1: 15, z0: -38, z1: 38 };

    const rockMat = G.pbr(G.sandSet(), { color: 0x9a8562 });
    const rockDark = G.pbr(G.concreteSet(), { color: 0x6f6354 });
    const oreMat = G.pbr(G.crateSet(), { color: 0x8a6a44 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.8, roughness: 0.5 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4f34, roughness: 0.95, metalness: 0.05 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x22252a, emissive: 0xffd9a0, emissiveIntensity: 2.2, roughness: 0.45 });

    // 地面
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), rockMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    B.group.add(ground);
    B.collider(-120, -2, -120, 120, 0, 120, 'floor');
    // 巷道压痕（装饰）
    [-8.5, 8.5].forEach((x) => {
      const rut = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 60), new THREE.MeshBasicMaterial({ color: 0x6d5a41, transparent: true, opacity: 0.4 }));
      rut.rotation.x = -Math.PI / 2;
      rut.position.set(x, 0.012, 0);
      B.group.add(rut);
    });

    // 外围岩壁
    B.box(D.x0 - 2, 0, D.z0 - 2, D.x0, 7, D.z1 + 2, rockMat, 'wall', null, 5);
    B.box(D.x1, 0, D.z0 - 2, D.x1 + 2, 7, D.z1 + 2, rockMat, 'wall', null, 5);
    B.box(D.x0 - 2, 0, D.z0 - 2, D.x1 + 2, 7, D.z0, rockMat, 'wall', null, 5);
    B.box(D.x0 - 2, 0, D.z1, D.x1 + 2, 7, D.z1 + 2, rockMat, 'wall', null, 5);
    B.collider(-40, 0, D.z0 - 6, 40, 30, D.z0, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z1, 40, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z0 - 6, D.x0, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(D.x1, 0, D.z0 - 6, 40, 30, D.z1 + 6, 'bound', { noBullet: true });

    // 中央岩脊：分段高低起伏，把场地切成东西两条巷道
    const spine = [
      { z0: -24, z1: -16, w: 1.9, h: 5.5 },
      { z0: -16, z1: -8, w: 2.5, h: 6.6 },
      { z0: -8, z1: -4, w: 1.7, h: 4.6 },
      { z0: 4, z1: 8, w: 1.7, h: 4.6 },
      { z0: 8, z1: 16, w: 2.5, h: 6.6 },
      { z0: 16, z1: 24, w: 1.9, h: 5.5 },
    ];
    spine.forEach((s) => {
      B.box(-s.w, 0, s.z0, s.w, s.h, s.z1, rockMat, 'wall', null, 5);
      const cap = B.box(-s.w - 0.3, s.h, s.z0 - 0.3, s.w + 0.3, s.h + 0.35, s.z1 + 0.3, rockDark, null, null, 4);
      cap.castShadow = false;
    });

    // 中央提升井高台：岩脊中段下凹成平台，可从两侧台阶登上，俯瞰两条巷道
    B.box(-4.6, 0, -4.2, 4.6, 2.6, 4.2, rockDark, 'wall', null, 4);
    // 台阶：1.0 → 1.9 → 平台 2.6
    B.crate(-5.4, 0, 1.6, 1.0);
    B.crate(-6.8, 0, 1.6, 1.9);
    B.crate(5.4, 0, 1.6, 1.0);
    B.crate(6.8, 0, 1.6, 1.9);
    // 井架与绞车（地标）
    const hoist = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 8.4, 8), steel);
      leg.position.set(Math.cos(a) * 1.9, 4.2, Math.sin(a) * 1.9);
      leg.rotation.z = -Math.cos(a) * 0.13;
      leg.rotation.x = Math.sin(a) * 0.13;
      leg.castShadow = true;
      hoist.add(leg);
    }
    const head = new THREE.Mesh(G.boxGeo(4.4, 0.5, 4.4), steel);
    head.position.y = 8.5;
    hoist.add(head);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.16, 8, 20), steel);
    wheel.position.set(0, 7.2, 0);
    wheel.rotation.x = Math.PI / 2;
    hoist.add(wheel);
    const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.7, 14), steel);
    winch.position.set(0, 7.2, 0);
    hoist.add(winch);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), lampMat);
    beacon.position.set(0, 9.0, 0);
    hoist.add(beacon);
    hoist.position.set(0, 2.6, 0);
    B.group.add(hoist);

    // 矿车：两条巷道里的主要掩体
    const carts = [
      [-9.5, -20, 0], [-7.5, -13, 0], [-10.5, -4, 0], [-8, 6, 0], [-10, 15, 0], [-8.5, 22, 0],
      [9.5, -18, 0], [7.5, -10, 0], [10.5, -1, 0], [8, 9, 0], [10, 18, 0], [8.5, 25, 0],
    ];
    carts.forEach((c) => {
      B.box(c[0] - 1.1, 0, c[1] - 1.7, c[0] + 1.1, 1.4, c[1] + 1.7, rockDark, 'crate', null, 2);
      B.radarRects.push({ x0: c[0] - 1.1, z0: c[1] - 1.7, x1: c[0] + 1.1, z1: c[1] + 1.7, crate: true });
      const ore = new THREE.Mesh(G.boxGeo(1.9, 0.5, 3.1, 1), oreMat);
      ore.position.set(c[0], 1.6, c[1]);
      ore.castShadow = true;
      B.group.add(ore);
      // 矿石堆用的是木箱贴图 → 同样给可穿透碰撞体（否则子弹会无衰减直接穿过去）
      B.collider(c[0] - 0.95, 1.35, c[1] - 1.55, c[0] + 0.95, 1.85, c[1] + 1.55, 'crate', { pen: true });
    });

    // 大管道：横跨巷道形成新的绕行点（避开南北出生区）
    B.pipe(-10.5, 1.1, -30, 12, 'z', 1.0, steel);
    B.pipe(10.5, 1.1, 30, 12, 'z', 1.0, steel);
    B.pipe(-11.5, 3.2, 0, 10, 'z', 0.8, steel);

    // 矿石堆：阶梯状，可登上
    [[-12.5, -26, 0], [12.5, 26, 0], [-12, 12, 0], [12, -12, 0]].forEach((p) => {
      B.crate(p[0], p[1], 1.6, 1.0);
      B.crate(p[0] + 1.6, p[1], 1.6, 1.9);
      B.crate(p[0] + 3.2, p[1], 1.6, 2.6);
    });

    // 支撑拱架（装饰）
    const arches = [];
    for (let z = -32; z <= 32; z += 8) {
      arches.push([-13.4, 3.2, z], [13.4, 3.2, z]);
    }
    arches.forEach((a) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 6.4, 0.34), woodMat);
      post.position.set(a[0], a[1], a[2]);
      post.castShadow = true;
      B.group.add(post);
    });

    // 矿洞口（南北端隧道口，地标）
    [[D.z0 + 1.2, 1], [D.z1 - 1.2, -1]].forEach((t) => {
      const mouth = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 2.2, 18, 1, false, 0, Math.PI), rockDark);
      mouth.rotation.z = Math.PI / 2;
      mouth.rotation.y = Math.PI / 2;
      mouth.position.set(0, 2.2, t[0]);
      B.group.add(mouth);
      const dark = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.4), new THREE.MeshBasicMaterial({ color: 0x0b0a09 }));
      dark.position.set(0, 2.2, t[0] + t[1] * 0.1);
      B.group.add(dark);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), lampMat);
      lamp.position.set(0, 4.6, t[0]);
      B.group.add(lamp);
      const light = new THREE.PointLight(0xffcf96, 260, 26, 2);
      light.position.set(0, 4.4, t[0]);
      B.group.add(light);
    });

    // 巷道照明
    [[-9, -22], [9, -6], [-9, 10], [9, 24], [-9, 30]].forEach((p) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 4.6, 8), steel);
      pole.position.set(p[0], 2.3, p[1]);
      pole.castShadow = true;
      B.group.add(pole);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), lampMat);
      head.position.set(p[0], 4.7, p[1]);
      B.group.add(head);
      const light = new THREE.PointLight(0xffdcae, 190, 22, 2);
      light.position.set(p[0], 4.6, p[1]);
      B.group.add(light);
    });

    // 出生点：南北两端
    const spawns = [[], []];
    [-7, -3.5, 0, 3.5, 7].forEach((x) => {
      spawns[0].push({ x: x, z: -33, yaw: Math.PI });
      spawns[1].push({ x: x, z: 33, yaw: 0 });
    });

    // P0-19：爆破包点（矿车旁的空地，距蓝/红出生约 37 / 32 m）
    const sites = [
      { x: -11, z: 3, name: 'A' },
      { x: 11, z: 3, name: 'B' },
    ];

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      sites: sites,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D,
      update: function () {},
    };
  }

  /* ================= 装配厂房 ================= */
  /* 室内：立柱阵列 + 工位隔断 + 中央巨型机床，主打近距离绕柱与卡视野 */
  function buildPlant() {
    const B = new Builder();
    B.crateMat = G.pbr(G.crateSet());
    const D = { x0: -30, x1: 30, z0: -22, z1: 22 };

    const floorMat = G.pbr(G.concreteSet(), { color: 0x6f767d });
    const wallMat = G.pbr(G.corrugatedSet(), { color: 0x8b939b });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x4a5057, metalness: 0.6, roughness: 0.55 });
    const machineMat = new THREE.MeshStandardMaterial({ color: 0xa8351f, metalness: 0.55, roughness: 0.45 });
    const machineDark = new THREE.MeshStandardMaterial({ color: 0x2f343a, metalness: 0.8, roughness: 0.4 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x363b41, metalness: 0.85, roughness: 0.45 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x1e2126, emissive: 0xfff2cf, emissiveIntensity: 2.6, roughness: 0.4 });
    const beltMat = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.9, metalness: 0.1 });

    // 地面与作业通道标线
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.03;
    floor.receiveShadow = true;
    B.group.add(floor);
    B.collider(-120, -2, -120, 120, 0, 120, 'floor');
    const paint = new THREE.MeshBasicMaterial({ color: 0xd8c25a, transparent: true, opacity: 0.34 });
    [-4, 4].forEach((x) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 42), paint);
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, 0.012, 0);
      B.group.add(line);
    });
    [-5, 5].forEach((z) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(58, 0.32), paint);
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.012, z);
      B.group.add(line);
    });

    // 外墙
    const WH = 8;
    B.box(D.x0, 0, D.z0, D.x1, WH, D.z0 + 1, wallMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z1 - 1, D.x1, WH, D.z1, wallMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z0 + 1, D.x0 + 1, WH, D.z1 - 1, wallMat, 'wall', null, 4);
    B.box(D.x1 - 1, 0, D.z0 + 1, D.x1, WH, D.z1 - 1, wallMat, 'wall', null, 4);
    B.collider(-40, 0, D.z0 - 6, 40, 30, D.z0, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z1, 40, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(-40, 0, D.z0 - 6, D.x0, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(D.x1, 0, D.z0 - 6, 40, 30, D.z1 + 6, 'bound', { noBullet: true });

    // 立柱阵列：外圈 4×3 + 内圈 4×2，中间留出十字主通道
    const pillarSpots = [];
    [-22, -11, 11, 22].forEach((x) => [-14, 0, 14].forEach((z) => pillarSpots.push([x, z])));
    [-16.5, -5.5, 5.5, 16.5].forEach((x) => [-7.5, 7.5].forEach((z) => pillarSpots.push([x, z])));
    pillarSpots.forEach((p) => {
      B.box(p[0] - 0.85, 0, p[1] - 0.85, p[0] + 0.85, 7.6, p[1] + 0.85, wallMat, 'wall', null, 3);
      B.radarRects.push({ x0: p[0] - 0.85, z0: p[1] - 0.85, x1: p[0] + 0.85, z1: p[1] + 0.85 });
      const cap = new THREE.Mesh(G.boxGeo(2.2, 0.35, 2.2, 2), beamMat);
      cap.position.set(p[0], 7.75, p[1]);
      cap.castShadow = true;
      B.group.add(cap);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.9, 12), machineMat);
      stripe.position.set(p[0], 0.45, p[1]);
      stripe.castShadow = true;
      B.group.add(stripe);
    });

    // 中央巨型机床（地标）：机体可登上，上方是管架与排气管
    B.box(-9, 0, -2.6, 9, 2.6, 2.6, machineMat, 'wall', null, 4);
    B.radarRects.push({ x0: -9, z0: -2.6, x1: 9, z1: 2.6 });
    const deck = new THREE.Mesh(G.boxGeo(18.4, 0.3, 5.6, 3), machineDark);
    deck.position.set(0, 2.75, 0);
    deck.castShadow = true;
    B.group.add(deck);
    const gantry = new THREE.Group();
    [-6.5, 6.5].forEach((x) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.6, 0.55), machineDark);
      col.position.set(x, 5.2, 0);
      col.castShadow = true;
      gantry.add(col);
    });
    const top = new THREE.Mesh(new THREE.BoxGeometry(15, 0.6, 1.1), machineDark);
    top.position.set(0, 7.6, 0);
    top.castShadow = true;
    gantry.add(top);
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 3.4, 14), machineDark);
    stack.position.set(6.5, 7.4, 0);
    stack.castShadow = true;
    gantry.add(stack);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 1.6, 16), machineMat);
    drum.position.set(-6.5, 6.1, 0);
    drum.castShadow = true;
    gantry.add(drum);
    B.group.add(gantry);
    // 登上机床顶的台阶
    B.crate(-10.1, 0, 1.6, 1.0);
    B.crate(-11.5, 0, 1.6, 1.9);
    B.crate(10.1, 0, 1.6, 1.0);
    B.crate(11.5, 0, 1.6, 1.9);

    // 工位隔断：低墙，卡视线用（避开东西两侧出生区）
    const parts = [
      [-21.5, -7, 5.5, 1.4], [-21.5, 7, 5.5, 1.4], [-17, -19, 6, 1.3], [-17, 19, 6, 1.3],
      [21.5, -7, 5.5, 1.4], [21.5, 7, 5.5, 1.4], [17, -19, 6, 1.3], [17, 19, 6, 1.3],
      [-17.5, -10.5, 4.5, 1.3], [-17.5, 10.5, 4.5, 1.3], [17.5, -10.5, 4.5, 1.3], [17.5, 10.5, 4.5, 1.3],
      [-6.5, -19, 5, 1.3], [6.5, 19, 5, 1.3],
    ];
    parts.forEach((p) => {
      B.box(p[0] - p[2] / 2, 0, p[1] - p[3] / 2, p[0] + p[2] / 2, 1.35, p[1] + p[3] / 2, beamMat, 'wall', null, 2);
      B.radarRects.push({ x0: p[0] - p[2] / 2, z0: p[1] - p[3] / 2, x1: p[0] + p[2] / 2, z1: p[1] + p[3] / 2 });
    });

    // 传送带：横跨通道的低矮长台
    [[-13, 0, 22, 'x'], [13, 0, 22, 'x'], [0, -16.5, 18, 'z']].forEach((c) => {
      const belt = new THREE.Mesh(G.boxGeo(c[3] === 'x' ? c[2] : 1.4, 0.22, c[3] === 'x' ? 1.4 : c[2], 2), beltMat);
      belt.position.set(c[0], 0.95, c[1]);
      belt.castShadow = true;
      B.group.add(belt);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.9, 0.22), steel);
      const legR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.9, 0.22), steel);
      if (c[3] === 'x') {
        legL.position.set(c[0] - c[2] / 2 + 0.4, 0.45, c[1]);
        legR.position.set(c[0] + c[2] / 2 - 0.4, 0.45, c[1]);
      } else {
        legL.position.set(c[0], 0.45, c[1] - c[2] / 2 + 0.4);
        legR.position.set(c[0], 0.45, c[1] + c[2] / 2 - 0.4);
      }
      B.group.add(legL);
      B.group.add(legR);
      if (c[3] === 'x') B.collider(c[0] - c[2] / 2, 0, c[1] - 0.7, c[0] + c[2] / 2, 1.06, c[1] + 0.7, 'crate');
      else B.collider(c[0] - 0.7, 0, c[1] - c[2] / 2, c[0] + 0.7, 1.06, c[1] + c[2] / 2, 'crate');
    });

    // 屋架：横梁 + 天窗带（留缝让阳光落进厂房）
    const beams = [];
    for (let z = D.z0 + 2; z <= D.z1 - 2; z += 5.5) beams.push([0, 8.4, z]);
    beams.forEach((b) => {
      const beam = new THREE.Mesh(G.boxGeo(58, 0.45, 0.55, 3), beamMat);
      beam.position.set(b[0], b[1], b[2]);
      beam.castShadow = true;
      B.group.add(beam);
    });
    const skylight = new THREE.Mesh(
      new THREE.PlaneGeometry(58, 2.4),
      new THREE.MeshBasicMaterial({ color: 0xfff6dd, transparent: true, opacity: 0.55 })
    );
    skylight.rotation.x = Math.PI / 2;
    skylight.position.set(0, 8.55, 0);
    B.group.add(skylight);
    const band = new THREE.Mesh(G.boxGeo(60, 0.4, 44, 4), beamMat);
    band.position.set(0, 8.8, 0);
    band.castShadow = false;
    B.group.add(band);

    // 厂房照明
    [[-20, -12], [20, -12], [-20, 12], [20, 12], [0, 0]].forEach((p) => {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 0.5), lampMat);
      lamp.position.set(p[0], 7.9, p[1]);
      B.group.add(lamp);
      const light = new THREE.PointLight(0xffeccd, 320, 30, 2);
      light.position.set(p[0], 7.4, p[1]);
      B.group.add(light);
    });

    // 出生点：东西两侧工区
    const spawns = [[], []];
    [-14, -7, 0, 7, 14].forEach((z) => {
      spawns[0].push({ x: -27, z: z, yaw: -Math.PI / 2 });
      spawns[1].push({ x: 27, z: z, yaw: Math.PI / 2 });
    });

    // P0-19：爆破包点（立柱阵列间的开阔工位，距双方出生均约 29 m）
    const sites = [
      { x: 0, z: 10, name: 'A' },
      { x: -8, z: -10, name: 'B' },
    ];

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      sites: sites,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D,
      update: function () {},
    };
  }

  /* ================= 沙漠二风格大地图 ================= */
  function buildDust2() {
    const B = new Builder();
    B.crateMat = G.pbr(G.crateSet());
    const D = { x0: -96, x1: 48, z0: -54, z1: 54 };

    const sandMat = G.pbr(G.sandSet(), { color: 0xd9c49a });
    const wallMat = G.pbr(G.concreteSet(), { color: 0xc7b18a });
    const corrMat = G.pbr(G.corrugatedSet(), { color: 0x9c9179 });
    const roofMat = G.pbr(G.hullSet(), { color: 0x87806f });

    // 地面：整片沙地
    const sand = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), sandMat);
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = -0.03;
    sand.receiveShadow = true;
    B.group.add(sand);
    // 地面：整片沙地（碰撞体按新边界外包 20 m）
    B.collider(D.x0 - 20, -2, D.z0 - 20, D.x1 + 20, 0, D.z1 + 20, 'floor');

    // 外围墙 + 隐形边界（挡住玩家和 Bot，不挡子弹）
    const WH = 5;
    B.box(D.x0, 0, D.z0, D.x1, WH, D.z0 + 1, corrMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z1 - 1, D.x1, WH, D.z1, corrMat, 'wall', null, 4);
    B.box(D.x0, 0, D.z0 + 1, D.x0 + 1, WH, D.z1 - 1, corrMat, 'wall', null, 4);
    B.box(D.x1 - 1, 0, D.z0 + 1, D.x1, WH, D.z1 - 1, corrMat, 'wall', null, 4);
    // 墙顶压檐
    B.box(D.x0, WH, D.z0, D.x1, WH + 0.3, D.z0 + 1.2, roofMat, null, null, 4);
    B.box(D.x0, WH, D.z1 - 1.2, D.x1, WH + 0.3, D.z1, roofMat, null, null, 4);
    B.box(D.x0, WH, D.z0 + 1.2, D.x0 + 1.2, WH + 0.3, D.z1 - 1.2, roofMat, null, null, 4);
    B.box(D.x1 - 1.2, WH, D.z0 + 1.2, D.x1, WH + 0.3, D.z1 - 1.2, roofMat, null, null, 4);
    B.collider(D.x0 - 6, 0, D.z0 - 6, D.x1 + 6, 30, D.z0, 'bound', { noBullet: true });
    B.collider(D.x0 - 6, 0, D.z1, D.x1 + 6, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(D.x0 - 6, 0, D.z0 - 6, D.x0, 30, D.z1 + 6, 'bound', { noBullet: true });
    B.collider(D.x1, 0, D.z0 - 6, D.x1 + 6, 30, D.z1 + 6, 'bound', { noBullet: true });

    /* ===== 第 2 步：A 大道 + 中路 主结构（只做分区大墙，不放细节） =====
       规则：所有墙都从地面起（y 0→h）。导航层只认 y 0.2~1.0 的碰撞体，
       所以 Bot 能看见并绕行；门洞净宽 4 m，通道净宽 ≥ 1.4 m。 */
    const H = 2.2;  // 分区矮墙
    const HB = 5.0; // 门框 / 建筑墙

    /** 实心墙 + 小地图矩形 */
    function wall(x0, z0, x1, z1, h, mat) {
      B.box(x0, 0, z0, x1, h, z1, mat || wallMat, 'wall', null, 3);
      B.radarRects.push({ x0: x0, z0: z0, x1: x1, z1: z1 });
    }

    /* --- A 大道（北侧长廊 z -30..-18，x -38..+30） --- */
    // 北侧仓库长条：第 2 步在 x -32..-26 留 6 m 门洞，接北外环货运带（与北外环内壁门洞错位切视线）
    wall(-38, -35, -32, -30, 6, wallMat);
    wall(-26, -35, 31, -30, 6, wallMat);
    // ① 大门洞 x -22..-16：门洞净宽 4 m（z -26..-22）
    wall(-22, -30, -16, -26, HB, wallMat);
    wall(-22, -22, -16, -18, HB, wallMat);
    B.box(-22, 3.2, -26, -16, 3.6, -22, corrMat, 'wall', null, 2); // 门楣：min.y=3.2 挡子弹，导航层看不见（不挡 Bot）
    // ⑤ 第二道门洞（x -4..+2，缺口贴北侧 z -30..-25，净宽 5 m）：
    //    A 大道原先是 x -38..+30 一通到底的直线视线，红方刚踏进 A 点、蓝方刚进大道就能跨半张图对枪
    //    （实测首枪发生在 50~53 m、开局约 6 s）。缺口与 ① 门洞（z -26..-22）在 z 上错开成 Z 字后，
    //    最长通视降到 ~26 m，开局必须先贴近走位才会交火。
    wall(-4, -25, 2, -18, HB, wallMat);
    // A 大道南界：与中路彻底分开，中路只能走 ② 中门洞
    wall(-38, -18, 13, -17, H, wallMat);

    /* --- A 点（x +14..+30, z -30..-14） --- */
    wall(13, -18, 14, -8, H, wallMat);   // 西界：把 A 点与中路 / 中转区分开
    // 东界：与防守方出生区隔开（第 3 步留 4 m 开口 z -22..-18，供红方进 A 点）
    wall(30, -30, 31, -22, H, wallMat);
    wall(30, -18, 31, -10, H, wallMat);
    wall(14, -14, 16, -8, H, wallMat);   // 南界西段 + 交叉口北臂西墙（第 3 步：北臂净宽 8 m，开口 x 16..24）
    wall(24, -14, 31, -8, H, wallMat);   // 南界东段 + 交叉口北臂东墙

    /* --- 中路（z -8..+8，x -38..+13） --- */
    wall(-38, -9, 13, -8, H, wallMat);   // 北墙
    wall(-38, 8, 13, 9, H, wallMat);     // 南墙
    // ② 中门洞 x -10..-4：门洞净宽 4 m（z -2..+2）
    wall(-10, -8, -4, -2, HB, wallMat);
    wall(-10, 2, -4, 8, HB, wallMat);
    B.box(-10, 3.0, -2, -4, 3.4, 2, corrMat, 'wall', null, 2); // 门楣：min.y=3.0 挡子弹，导航层看不见
    // ⑥ 中路视线折返：中路原先是 ② 门洞 → 交叉口 51 m 直通视线（实测首枪 21~40 m、开局约 7 s）。
    //    东段借中场平台（x 2..12, z -8..-4, 高 1.6 m，本就挡视线）补一段墙到 z -4，挡住 z -8..+2；
    //    西段挡 z +2..+9，留北口 z -8..+2（10 m）。两段在 z 上错开后，直通视线被切成两段，不影响抢中。
    wall(6, -4, 7, 2, H, wallMat);
    wall(-1, 2, 0, 9, H, wallMat);

    /* --- B 侧衔接（④ 隧道口保留，B 洞主体留给第 3 步） --- */
    wall(-38, 12, -31.5, 13, H, wallMat); // ④ 隧道口西段（第 3 步收窄，隧道口净宽 3.5 m）
    wall(-28, 12, 14, 13, H, wallMat);   // ④ 隧道口东段
    wall(13, 8, 14, 13, H, wallMat);     // 封住中路南侧走廊东端（中转区与 B 洞入口不互通）
    wall(30, 14, 31, 18, H, wallMat);    // B 点东界北段（第 3 步留 4 m 开口 z 18..22 供红方进 B 点）
    wall(30, 22, 31, 30, H, wallMat);    // B 点东界南段

    /* ===== 第 3 步：B 洞隧道段 + 中转交叉口 + 咽喉收口 =====
       ④ 隧道口净宽 3.5 m（x -31.5..-28），隧道 → 洞室 → 弯道管道；
       ③ 中转交叉口做成 T 字路口：西臂接中路、北臂去 A 点、南臂去 B 点，三臂净宽均 8 m。 */

    /* --- ④ 隧道口 + B 洞洞室（内部 x -31.5..14，z 13..25） --- */
    wall(-32.5, 12, -31.5, 25, H);   // 洞室西壁（含隧道段，全高从地面起）
    wall(-38, 13, -32.5, 25, H);     // 洞室西侧实心体（把西侧长廊与洞室隔开）
    wall(-28, 12, -27, 17, H);       // 隧道东壁：管道只能从北口进
    wall(-32.5, 25, -30, 26, H);     // 洞室南壁西段（第 2 步在 x -30..-24 留 6 m 口接南外环）
    wall(-24, 25, 14, 26, H);        // 洞室南壁东段
    // 第 10 步：两道弯道隔墙在 z 上各延长 1 m 互相重叠（19→20 / 19→17），
    // 原来两墙正好在 z=19 接缝，红方站 B 点能沿 z≈19 的接缝看穿整个洞室（实测 30~47 m 首枪）；
    // 重叠后任何直线都必须从 z>20 拐到 z<17，斜率大到会撞上洞室北/南壁，视线被真正切断。
    wall(-14, 13, -13, 20, H);       // 弯道管道北隔墙（逼着走南道 z 20..25）
    // 南隔墙从 x -7..-6 移到 x 4..5：洞室东端正对 B 点的 8 m 东口原本能沿长轴看进洞 30 m，
    // 移到东口前方后，红方在 B 点最多只看进洞 ~20 m，蓝方要推到 x≈5 才会被看见。
    wall(4, 17, 5, 25, H);           // 弯道管道南隔墙（逼着走北道 z 13..17）
    // 北道再挡一段：B 点东口（x 13..14, z 13..21 净宽 8 m）正对北道 z 13..17，
    // 红方站 B 点能沿这条 4 m 宽的直走廊看进洞 ~18 m（实测 8~10 s 首枪）。
    // x 10..11 补一段后，蓝方必须先拐到南侧 z 17..21 才出洞，B 点方向的通视降到 ~10 m。
    wall(10, 13, 11, 17, H);
    B.box(-31.5, 2.4, 12, -6, 2.8, 25, corrMat, 'wall', null, 3); // 隧道顶棚：min.y=2.4 挡子弹、导航层看不见
    wall(-27, 9, 13, 12, 6);         // 中路南侧那条 41 m 死走廊填实（只留西段通往隧道口）
    wall(-47, 26, -30, 35, 6);       // 深南收形：整块实心体，第 2 步在 x -30..-24 留 6 m 通道接南外环
    wall(-24, 26, 13, 35, 6);

    /* --- ③ 中转交叉口（T 字路口，x 14..24，z -8..10） --- */
    wall(13, -8, 14, -4, H);         // 西臂北侧：中路东端收窄成 8 m
    wall(13, 4, 14, 8, H);           // 西臂南侧
    // 第 10 步：西臂从 8 m 再收成 4 m（只留北侧 z -4..0），与 ⑥ 中路南口（z +2..+8）错开。
    // 原来中路南半幅和西臂正对，蓝方沿 z≈3~5 走到 x≈7 就能隔着 15 m 看见交叉口里的红方，
    // 实测 10~11 s 首枪；收窄后蓝方要拐到 z<0 才能看到交叉口，接触点整体后移 ~2 s。
    wall(13, 0, 14, 4, H);           // 西臂南半幅封口（与 ⑥ 南口错位的门洞）
    wall(24, -9, 31, 10, H);         // 交叉口东封口（连同北/南臂东墙，形成 7 m 实心带，堵住封死空腔）
    wall(14, 10, 16, 11, H);         // 南臂西侧
    wall(24, 10, 31, 13, H);         // 南臂东侧
    wall(14, 13, 16, 14, H);         // B 点北界西段 → B 点北开口 x 16..24（8 m）
    wall(24, 13, 30, 14, H);         // B 点北界东段
    wall(30, -10, 31, 14, H);        // 交叉口与红方回廊之间封死（中段只留 A/B 两处 4 m 口）

    /* --- B 点封边：西界 + 南界 --- */
    wall(13, 21, 14, 30, H);         // B 点西界（洞室东口 z 13..21 留 8 m）
    wall(13, 30, 31, 31, H);         // B 点南界

    /* ===== 第 5 步：垂直空间（A 平台 +2.0 / B 高台 +1.8 / 中场平台 +1.6 / B 坑 -1.2） =====
       规则（规划 §4.2）：平台一律做成从地面起的实心基座（y 0→h）→ 导航层 y 0.2~1.0 看得见，
       Bot 只会绕行、不会钻进平台；玩家靠「阶梯箱」跳上去（跳跃高度约 1.1 m，每级 ≤0.6 m）。 */

    /** 实心平台：基座从地面起（导航障碍）+ 台面压檐（纯视觉） */
    function platform(x0, z0, x1, z1, h) {
      B.box(x0, 0, z0, x1, h, z1, wallMat, 'wall');
      B.box(x0 - 0.15, h, z0 - 0.15, x1 + 0.15, h + 0.12, z1 + 0.15, roofMat, null);
      B.radarRects.push({ x0: x0, z0: z0, x1: x1, z1: z1 });
    }

    /** 阶梯箱：从西往东依次升高，每级 1.4 m 见方、落差 ≤0.7 m（玩家跳跃高度约 1.11 m） */
    function stairs(x0, zc, heights) {
      for (let i = 0; i < heights.length; i++) {
        B.crate(x0 + i * 1.4 + 0.7, zc, 1.4, heights[i]);
      }
    }

    /* --- A 平台（+2.0 m）：x 16..24, z -30..-24（放在 A 点西北角，不挡 A 点中心），阶梯在西南 x 14..16 --- */
    platform(16, -30, 24, -24, 2.0);
    stairs(13.2, -25, [0.7, 1.3]);
    radarDome(20, -27, 2.0);       // 雷达罩放在平台顶面（min.y=2.0，导航层看不见，Bot 上不去）

    /* --- 中场平台（+1.6 m）：x 2..12，z -8..-4 贴中路北墙，阶梯在南侧 z -4..-3 ---
       放在路中央会把中路主直线切断、蓝→A/B 的路径多绕 5 m 以上，故靠北墙布置。 */
    platform(2, -8, 12, -4, 1.6);
    stairs(-0.8, -3.35, [0.6, 1.1]);

    /* --- B 高台（+1.8 m）：环形台 x 20..27, z 22..27，中间是下沉井（B 坑）x 21..25, z 23..26 ---
       坑做成「高台顶面的下沉井」而不是地面凹陷：导航层只认碰撞体顶面 > 0.2 m 的障碍，
       地面凹坑的坑底必然 < 0 → 导航层看不见 → 坑内成孤岛、Bot 会掉进去卡死。
       井底是实心块（顶面 y=1.0）→ 导航层看得见是障碍，Bot 绕行，玩家跳进跳出（深 0.8 m）。 */
    platform(20, 23, 28, 25, 1.8);     // 台面北边
    platform(20, 28, 28, 30, 1.8);     // 台面南边
    platform(20, 25, 22, 28, 1.8);     // 台面西边
    platform(26, 25, 28, 28, 1.8);     // 台面东边
    B.box(22, 0, 25, 26, 1.0, 28, wallMat, 'wall');            // 井底实心块（导航障碍）
    B.box(21.85, 1.0, 24.85, 26.15, 1.12, 28.15, roofMat, null); // 井底装饰面（纯视觉）
    stairs(15.8, 26.5, [0.6, 1.1, 1.5]);
    radarDome(16.2, 20.5);          // B 点地面雷达罩（高台台面只有 2 m 宽，放不下 3.2 m 的基座）

    // 出生区边角掩体（避开出生点坐标）
    B.crate(-45.5, -16.5, 1.4, 1.2);
    B.crate(-45.5, 16.5, 1.4, 1.2);
    B.crate(45.5, -19, 1.4, 1.2);
    B.crate(45.5, 19, 1.4, 1.2);

    /* ===== 第 4 步：掩体与地标（只做地面层，高台/竖井属第 5 步） =====
       密度：沿三路每 15~20 m 一组；位置优先落在管道隔墙、交叉口三臂、隧道口、A/B 点入口附近。
       规则：① 所有掩体从地面起（导航层 y 0.2~1.0 看得见，Bot 会绕行）；
             ② 两侧缝隙要么 ≥1.4 m，要么紧贴墙（不留 0.8~1.4 m 的窄缝，免得玩家卡缝、Bot 判不通）；
             ③ 不侵占第 3 步验过的咽喉：①4 m、②4 m、③三臂 8 m、④3.5 m、A/B 东口 4 m。 */

    /** 油桶阵 */
    function drums(list) {
      list.forEach(function (p) { B.barrel(p[0], p[1], corrMat); });
    }

    /** 雷达罩地标：基座从地面起（导航层看得见），上面扣半球 + 天线。baseY>0 表示放在高台顶面 */
    function radarDome(cx, cz, baseY) {
      const by = baseY || 0;
      B.box(cx - 1.6, by, cz - 1.6, cx + 1.6, by + 1.1, cz + 1.6, wallMat, 'crate');
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1.6, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), roofMat);
      dome.position.set(cx, by + 1.1, cz);
      dome.castShadow = true;
      dome.receiveShadow = true;
      B.group.add(dome);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.6, 8), corrMat);
      pole.position.set(cx, by + 2.4, cz);
      pole.castShadow = true;
      B.group.add(pole);
    }

    /** 门框地标：贴在已有门框墙上的装饰柱与门楣（kind=null → 纯视觉，不产生碰撞体） */
    function doorFrame(x0, x1, z0, z1, h) {
      B.box(x0, 0, z0, x0 + 0.3, h, z1, corrMat, null);
      B.box(x1 - 0.3, 0, z0, x1, h, z1, corrMat, null);
      B.box(x0, h - 0.4, z0, x1, h, z1, corrMat, null);
    }

    /* --- 西侧长廊（蓝方三条路的集结点）：三组 --- */
    B.crate(-42.5, -32, 1.4, 1.2);
    B.crate(-42.5, -20.7, 1.4, 1.4);
    drums([[-44.2, -21.8]]);
    B.crate(-42.5, 20.7, 1.4, 1.4);
    drums([[-44.2, 21.8]]);

    /* --- A 大道（北侧长廊）：五组 + ① 大门洞门框 --- */
    B.crate(-33, -25, 1.4, 1.3);
    B.crate(-31, -20.5, 1.4, 1.2);
    B.crate(-24.5, -22, 1.4, 1.3);          // ① 门洞西侧
    doorFrame(-22, -16, -26.2, -25.8, 3.6);
    B.crate(-14, -22.7, 1.4, 1.3);          // ① 门洞东侧
    B.crate(-7, -27, 1.4, 1.3);
    drums([[-5, -28.6]]);
    B.crate(4, -21, 1.6, 1.4);
    B.crate(10, -27, 1.4, 1.2);

    /* --- A 点：三组掩体（雷达罩随第 5 步移到 A 平台顶面） --- */
    B.crate(15, -22, 1.4, 1.3);
    B.crate(16.5, -17, 1.4, 1.3);
    B.crate(27, -19, 1.4, 1.2);

    /* --- 中路：五组 --- */
    B.crate(-32, -4, 1.4, 1.3);
    B.crate(-12, -5, 1.4, 1.3);             // ② 中门洞西侧
    B.crate(-2, 5, 1.4, 1.2);               // ② 中门洞东侧
    B.crate(5, -4, 1.6, 1.4);
    B.crate(9, 4, 1.4, 1.2);

    /* --- 中转交叉口：两组（只贴角，不碰三臂喉口） --- */
    B.crate(16.5, -7, 1.4, 1.2);
    drums([[22, 8]]);

    /* --- 第 9 步平衡：进攻路线补 3 个掩体 ---
       实测（爆破纯 AI，120 次阵亡采样）：进攻方 67 次阵亡里有 33 次集中在 x 10~20 / z −20~+20，
       其中交叉口一带 14 次、中路东端 11 次——这段是进攻方的主杀伤区却几乎没有掩体，
       进攻方往往还没走到点位就被清光（实测安放率仅 2/24 回合）。
       三个箱体都避开交叉口主通道（z −4~+4）与三臂喉口：
       中路东端 (10,−2)、中路东侧 (12,6)、交叉口北缘 (20,−6)。 */
    B.crate(10, -2, 1.4, 1.3);   // 中路东端
    B.crate(12, 6, 1.4, 1.2);    // 中路东侧
    B.crate(20, -6, 1.4, 1.3);   // 交叉口北缘（不挡 z −4~+4 主通道）

    /* --- B 洞洞室：管道 pocket 里的「管弯」箱阵 + 东段四组 --- */
    B.crate(-24, 13.8, 1.4, 1.3);           // 北道贴北墙，管弯起点
    B.crate(-20, 13.8, 1.6, 1.3);
    B.crate(-16.5, 14.6, 1.4, 1.3);
    B.crate(-11, 24.2, 1.4, 1.3);           // 南道贴南墙，管弯折返
    B.crate(-9, 22.8, 1.4, 1.3);
    B.crate(0, 21.8, 1.6, 1.4);
    drums([[2, 24.3]]);
    B.crate(8, 16, 1.4, 1.3);
    B.crate(9.5, 18, 1.4, 1.3);
    doorFrame(-32, -27.6, 12, 13, 3.3);     // ④ 隧道口门框

    /* --- B 点：掩体 + 油桶阵（雷达罩随第 5 步挪到 (15.5,19)） --- */
    B.crate(18, 18, 1.6, 1.4);
    drums([[22.5, 17.5]]);
    drums([[25, 18.5], [26.4, 18.5], [25.7, 19.9]]);
    B.crate(28.8, 16.5, 1.4, 1.2);     // 原 (21,27) 会被 B 高台压住，挪到 B 点东北角

    /* --- 红方回廊：两组 + 雷达罩地标 --- */
    B.crate(34, -12, 1.4, 1.3);
    B.crate(34, 12, 1.4, 1.3);
    radarDome(36, 0);

    /* --- 第 1 步扩图：西侧蓝方集结区（x -96..-48，仅掩体与出生点西移，不改节奏/巡逻数据） --- */
    B.crate(-88, 0, 1.8, 1.4);
    B.crate(-82, -20, 1.6, 1.3);
    B.crate(-82, 20, 1.6, 1.3);
    B.crate(-78, -28, 1.4, 1.2);
    B.crate(-78, 28, 1.4, 1.2);
    B.crate(-58, -10, 1.4, 1.2);
    B.crate(-58, 10, 1.4, 1.2);
    drums([[-86, -14], [-86.7, -14.9]]);
    drums([[-86, 14], [-86.7, 14.9]]);

    /* --- 第 2 步外环：西侧纵廊 + 北/南外环通道（144×108 新扩区） ---
       外环走向：西侧纵廊（x -95..-84）→ 北外环通道（z -53..-45）→ 东侧红方回廊（x 31..47）
       → 南外环通道（z 45..53）→ 西侧纵廊。
       北通道经内壁门洞 x -38..-32 → 货运带 → A 大道北墙开口 x -32..-26 接 A 大道；
       南通道经内壁门洞 x -42..-34 → 南带 → 深南实心块通道 x -30..-24 接 B 洞。
       门洞净宽 ≥6 m，内壁与既有墙开口错位以切视线；所有墙/箱/桶自动产生碰撞体与雷达矩形。 */
    // 西侧纵廊内壁（x -84..-83）：门洞 z -32..-26 / -6..6 / 26..32（净宽 6/12/6 m）
    wall(-84, -45, -83, -32, H);
    wall(-84, -26, -83, -6, H);
    wall(-84, 6, -83, 26, H);
    wall(-84, 32, -83, 45, H);
    // 北外环内壁（z -45..-44）：门洞 x -70..-64 / -44..-38（与 A 大道开口 x -32..-26 错位 6 m）/ -8..-2
    wall(-84, -45, -70, -44, H);
    wall(-64, -45, -44, -44, H);
    wall(-38, -45, -8, -44, H);
    wall(-2, -45, 40, -44, H);
    // 北外环折返挡墙（错位留 5 m 通道，切断长直通视）
    wall(-56, -53, -55, -50, H);
    wall(-20, -48, -19, -45, H);
    wall(14, -53, 15, -50, H);
    // 南外环内壁（z 44..45）：门洞 x -70..-64 / -42..-34 / -12..-6 / 14..20
    wall(-84, 44, -70, 45, H);
    wall(-64, 44, -42, 45, H);
    wall(-34, 44, -12, 45, H);
    wall(-6, 44, 14, 45, H);
    wall(20, 44, 40, 45, H);
    // 南外环折返挡墙（错位留 5 m 通道）
    wall(-58, 50, -57, 53, H);
    wall(-24, 45, -23, 48, H);
    wall(10, 50, 11, 53, H);
    // 西侧纵廊折返挡墙（错位留 6 m / 5 m 通道）
    wall(-95, -34, -90, -33, H);
    wall(-90, 34, -84, 35, H);

    // 外环通道与货运带掩体 / 地标（木箱、油桶自动进碰撞体与雷达矩形）
    B.crate(-76, -52.1, 1.4, 1.2);   // 北通道贴外墙
    drums([[-36, -52.3]]);           // 北通道贴外墙
    B.crate(-8, -52.1, 1.6, 1.3);    // 北通道贴外墙（门口在 x -8..-2 内壁，不挡门）
    B.crate(-76, 52.1, 1.4, 1.2);    // 南通道贴外墙
    drums([[-36, 52.3]]);            // 南通道贴外墙
    B.crate(2, 52.1, 1.6, 1.3);      // 南通道贴外墙
    // 西侧纵廊 / 集结区补充掩体（纵廊内贴西外墙，中间留 9 m）
    B.crate(-94.2, 22, 1.4, 1.2);
    B.crate(-94.2, -22, 1.4, 1.2);
    B.crate(-64, -18, 1.4, 1.3);
    B.crate(-64, 18, 1.4, 1.3);
    drums([[-66, -26], [-66.8, -26.8]]);
    drums([[-66, 26], [-66.8, 26.8]]);
    // 北/南外环货运带掩体 + 雷达罩地标（掩体贴既有墙，带内留 ≥5 m 通道）
    B.crate(-48, -35.8, 1.6, 1.3);
    drums([[-22, -35.9]]);
    B.crate(-16, -35.8, 1.4, 1.2);
    B.crate(6, -35.8, 1.4, 1.2);
    B.crate(12, -35.8, 1.4, 1.2);
    radarDome(-57, -37.2);           // 北外环地标（货运带雷达罩）
    B.crate(-50, 43.2, 1.4, 1.2);    // 南带贴内壁
    B.crate(-34, 38.5, 1.6, 1.3);    // 南带门洞与 B 洞通道之间挡视线
    drums([[-18, 35.9]]);            // 南带贴深南块
    B.crate(2, 35.8, 1.4, 1.2);      // 南带贴深南块
    B.crate(24, 42.8, 1.4, 1.2);     // 南带东段贴内壁
    radarDome(-56, 41.8);            // 南外环地标（沟道雷达罩）

    // 出生点：进攻方（蓝）西移到 x≈-72（不贴最西墙），防守方（红）保持东侧 x≈+44，各 12 个
    const spawns = [[], []];
    [-15, -10, -5, 0, 5, 10, 15].forEach((z) => {
      spawns[1].push({ x: 44, z: z, yaw: Math.PI / 2 });
    });
    [-13, -6, 1, 8, 15].forEach((z) => {
      spawns[1].push({ x: 41.5, z: z, yaw: Math.PI / 2 });
    });
    [-12, -8, -4, 0, 4, 8, 12].forEach((z) => {
      spawns[0].push({ x: -72, z: z, yaw: -Math.PI / 2 });
    });
    [-6, -2, 2, 6, 11].forEach((z) => {
      spawns[0].push({ x: -69.5, z: z, yaw: -Math.PI / 2 });
    });

    // 爆破模式的安放点（双点位）：A 点在北、B 点在南，均为玩家可站立的空地
    const sites = [
      { x: 22, z: -21, name: 'A' },
      { x: 22, z: 20, name: 'B' },
    ];

    // 生存 / 感染防守的专用刷怪区：6 个点分布在 A 大道 / A 点 / 中转交叉口 / B 洞 / B 点 / 红方回廊，
    // 全部落在图的东半区（离蓝方出生区 x≈-44 均 ≥ 50 m），由 game.js 的 spawnWave 按波次轮换，
    // 保证不同波次落在不同区域，而不是每波都挤在同一处。yaw 统一朝西（面向来敌方向）。
    const waveSpawns = [
      { x: 6, z: -24, yaw: Math.PI / 2 },
      { x: 20, z: -20, yaw: Math.PI / 2 },
      { x: 18, z: 0, yaw: Math.PI / 2 },
      { x: 4, z: 18, yaw: Math.PI / 2 },
      { x: 20, z: 16, yaw: Math.PI / 2 },
      { x: 40, z: 0, yaw: Math.PI / 2 },
    ];

    // 大图专用导航参数：第 1 步扩到 144×108 后格子提到 1.0 m（格数 144×108=15552），
    // 重寻路节流到 1.2~2.0 s、目标位移超过 3 m 才重算；其余地图不声明 nav，走默认值。
    const nav = { cell: 1.0, radius: 0.45, repath: [1.2, 2.0], repathDist: 3.0 };

    // 地图级巡逻点：覆盖三路与 A/B 两点，Bot 没有目标时在这些点之间游走，
    // 双方 Bot 都会走进 B 洞、交叉口和 A 大道，而不是全挤在出生区附近。
    const patrolPoints = [
      { x: -24, z: -24 }, // A 大道 · 大门洞西
      { x: -8, z: -25 },  // A 大道 · 中段
      { x: 8, z: -25 },   // A 大道 · 东段
      { x: 20, z: -20 },  // A 点
      { x: -20, z: 0 },   // 中路 · 西段
      { x: 0, z: 0 },     // 中路 · 中段
      { x: 19, z: 0 },    // 中转交叉口
      { x: -28, z: 21 },  // B 洞 · 洞室西端
      { x: -20, z: 21 },  // B 洞 · 弯道南道
      { x: -3, z: 21 },   // B 洞 · 东段
      { x: 6, z: 21 },    // B 洞 · 洞口东
      { x: 24, z: 20 },   // B 点
      { x: 40, z: 0 },    // 红方回廊
      { x: -40, z: 0 },   // 蓝方出生区
      // 第 9 步平衡：实测「第 8 步加巡逻点后 A 点 / B 点驻留占比反而下降」，
      // 说明点位密度偏向中段，目标区偏薄；这里给 A 点、B 点和中路东端补 5 个点。
      { x: 19, z: -16 },  // A 点 · 南侧
      { x: 26, z: -21 },  // A 点 · 东北角
      { x: 17, z: 15 },   // B 点 · 西北角
      { x: 12, z: 2 },    // 中路 · 东端
      { x: 12, z: -27 },  // A 大道 · 东端
    ];

    // 第 10 步：开局交火节奏（目标首枪 12~15 s）
    // 原巡逻点双方共用，蓝方会抽到「红方回廊 (40,0)」、红方会抽到「蓝方出生区 (-40,0)」，
    // 双方开局就横穿整张图对跑；红方还会前压到 A 大道东段 (8,-25)、B 洞东口 (6,21)、
    // 中路东端 (12,2) 甚至交叉口 (19,0)，等于把防线摆到蓝方推过来的半路上，
    // 实测 6~10 s 就撞头（蓝方跑到 x≈6 只要 9 s）。
    // 这里按半场拆成两套：蓝方走三路进攻（止于 A/B 点与交叉口，不进红方回廊），
    // 红方只守 A 点 / B 点 / 回廊三处目标区——蓝方最快也要跑到 A/B 点（≈66~70 m）才会接触。
    const patrolPointsByTeam = [
      patrolPoints.filter(function (p) { return p.x <= 30; }),   // 蓝：去掉红方回廊 (40,0)
      /* 红：只守 A 点 / B 点 / 回廊，不占交叉口、中路东端和大道东段 */
      [
        { x: 20, z: -20 },  // A 点
        { x: 19, z: -16 },  // A 点 · 南侧
        { x: 26, z: -21 },  // A 点 · 东北角
        { x: 17, z: 15 },   // B 点 · 西北角
        { x: 24, z: 20 },   // B 点
        { x: 40, z: 0 },    // 红方回廊
      ],
    ];

    // 第 10 步（之二）：开局集结。视线都切断后，三路都要到蓝方推到 x≈4~7 才会接触（≈10 s），
    // 差的最后 2~3 s 从「开局先走哪条路」上拿：蓝方前 5 s 只在自家半场（x ≤ -20）走位/抢路，
    // 5 s 后才按三路进攻。不改任何移动速度，其他地图不声明该字段，行为不变。
    const openingTime = 5;
    const openingPoints = [
      patrolPoints.filter(function (p) { return p.x <= -20; }),  // 蓝：半场集结位
      null, // 红：不用集结，直接去 A/B 点架枪
    ];

    // 第 10 步（之三）：爆破模式的进攻集结。爆破的蓝方是任务式推进（安放/占位/掩护），
    // 任务从第 0 秒就下达 → 安放手与「没有前进位的那名占位 Bot」直接冲向安放点，
    // 实测 11 s 就走到交叉口被 A 点红方看见。这里让进攻方前 4 s 原地集结（不前进、也不领任务），
    // 4 s 后再执行安放/占位/掩护（红方驻守与玩家不受影响）。未声明 bombPushDelay 的地图 delay=0。
    const bombPushDelay = 2;
    // 外围游走位的半径带（默认 16~30 m）：B 洞东口到 B 点只有 ~19 m 通视，
    // 16 m 的游走位常常正好落在 B 点红方的视线里（实测 9.9~10.8 s 首枪）。
    // 沙漠二号放宽到 28~40 m，游走位退到中路 / B 洞西段，双方要真正贴脸才会交火。
    const bombFlank = [28, 40];

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
      radarRects: B.radarRects,
      detail: B.detail,
      bounds: D,
      sites: sites,
      waveSpawns: waveSpawns,
      nav: nav,
      patrolPoints: patrolPoints,
      patrolPointsByTeam: patrolPointsByTeam,
      openingTime: openingTime,
      bombPushDelay: bombPushDelay,
      bombFlank: bombFlank,
      openingPoints: openingPoints,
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
    {
      id: 'ring',
      name: '环形雷达站',
      desc: '圆形场地 · 辐射挡板绕圈，中央雷达站争夺',
      build: buildRing,
      sky: 'day',
      sun: { dir: [-0.34, 0.74, -0.58], color: 0xfff4e4, intensity: 5.2 },
      fog: { color: [0.72, 0.82, 0.9], density: 0.004 },
      env: 0.92,
      exposure: 0.98,
      menu: { rx: 44, rz: 44, h: 24, ty: 2 },
    },
    {
      id: 'canyon',
      name: '峡谷矿道',
      desc: '狭长双巷道 · 中央岩脊隔断，远距离对枪',
      build: buildCanyon,
      sky: 'dusk',
      sun: { dir: [0.36, 0.34, 0.87], color: 0xffb877, intensity: 4.0 },
      fog: { color: [0.6, 0.44, 0.31], density: 0.0085 },
      env: 0.8,
      exposure: 1.05,
      menu: { rx: 17, rz: 54, h: 20, ty: 2 },
    },
    {
      id: 'plant',
      name: '装配厂房',
      desc: '室内立柱阵列 · 工位隔断与中央机床，近距离绕柱',
      build: buildPlant,
      sky: 'day',
      sun: { dir: [0.42, 0.86, 0.28], color: 0xfff6e8, intensity: 5.4 },
      fog: { color: [0.78, 0.8, 0.82], density: 0.0028 },
      env: 0.95,
      exposure: 1.0,
      menu: { rx: 46, rz: 36, h: 24, ty: 2 },
    },
    {
      id: 'dust2',
      name: '沙漠二号',
      desc: '144×108 m 三路攻防 · 西侧扩建集结区 · A 大道 / 中路 / B 洞 · A/B 双安放点 · 高台与 B 坑',
      build: buildDust2,
      sky: 'day',
      sun: { dir: [-0.48, 0.7, 0.53], color: 0xfff0cc, intensity: 5.0 },
      fog: { color: [0.82, 0.73, 0.52], density: 0.0032 },
      env: 0.9,
      exposure: 1.0,
      menu: { rx: 62, rz: 48, h: 30, ty: 3 },
    },
  ];

  FPS.MAPS.forEach((m) => {
    m.sunDir = new THREE.Vector3(m.sun.dir[0], m.sun.dir[1], m.sun.dir[2]).normalize();
    m.fogColor = new THREE.Color().setRGB(m.fog.color[0], m.fog.color[1], m.fog.color[2]);
    m.fogDensity = m.fog.density;
    m.skyPreset = FPS.Gfx.SKY_PRESETS[m.sky];
  });
})();
