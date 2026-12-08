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

    return {
      group: B.group,
      colliders: B.colliders,
      spawns: spawns,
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
  ];

  FPS.MAPS.forEach((m) => {
    m.sunDir = new THREE.Vector3(m.sun.dir[0], m.sun.dir[1], m.sun.dir[2]).normalize();
    m.fogColor = new THREE.Color().setRGB(m.fog.color[0], m.fog.color[1], m.fog.color[2]);
    m.fogDensity = m.fog.density;
    m.skyPreset = FPS.Gfx.SKY_PRESETS[m.sky];
  });
})();
