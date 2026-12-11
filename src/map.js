/* 运输船地图：甲板、集装箱、通道、掩体等布局（碰撞体全部为轴对齐盒体，外观细节不影响玩法） */
(function () {
  'use strict';
  const FPS = window.FPS;
  const G = FPS.Gfx;

  /** 可活动甲板范围 */
  const DECK = { x0: -31, x1: 31, z0: -12.5, z1: 12.5 };
  const C_H = 2.6; // 集装箱高
  const C_W = 2.5; // 集装箱宽
  const LEN = { 20: 6, 40: 12 }; // 20 尺 / 40 尺箱长度
  let cachedWindowTex = null; // 建图专用贴图只生成一次，切图时由调用方释放材质而非贴图

  const COLORS = {
    red: '#b23a2e',
    blue: '#2f62a8',
    green: '#2f7a52',
    yellow: '#c9a12a',
    orange: '#cf6a2a',
    white: '#c9cdd2',
  };

  const LOGOS = [
    ['OCEAN LINE', '远洋物流 · 40HQ'],
    ['NORDWIND', '北风航运 · 40HQ'],
    ['KESTREL', '红隼货运 · 20GP'],
    ['海风物流', 'SEAWIND · 40HQ'],
    ['PACIFIC', '太平洋船务 · 20GP'],
    ['MERIDIAN', '子午线运输 · 40HQ'],
  ];

  /** 集装箱：x/z 为中心，axis 为长边方向，levels 为堆叠层数 */
  const CONTAINERS = [
    // 北侧一排
    { x: -14, z: -8.5, len: 40, axis: 'x', color: 'blue', levels: 1 },
    { x: 1, z: -8.5, len: 40, axis: 'x', color: 'red', levels: 2 },
    { x: 16, z: -8.5, len: 40, axis: 'x', color: 'green', levels: 1 },
    // 南侧一排
    { x: -16, z: 8.5, len: 40, axis: 'x', color: 'yellow', levels: 1 },
    { x: -1, z: 8.5, len: 40, axis: 'x', color: 'white', levels: 2 },
    { x: 14, z: 8.5, len: 40, axis: 'x', color: 'orange', levels: 1 },
    // 中路横向阻挡
    { x: -12, z: 0, len: 20, axis: 'z', color: 'red', levels: 1 },
    { x: 12, z: 0, len: 20, axis: 'z', color: 'blue', levels: 1 },
    // 中心通道两侧
    { x: 0, z: -2.75, len: 20, axis: 'x', color: 'green', levels: 1 },
    { x: 0, z: 2.75, len: 20, axis: 'x', color: 'yellow', levels: 1 },
    // 出生点背板
    { x: -29.2, z: 0, len: 40, axis: 'z', color: 'white', levels: 2 },
    { x: 29.2, z: 0, len: 40, axis: 'z', color: 'red', levels: 2 },
  ];

  /** 木箱掩体：x/z 为中心，s 为边长，h 为高度 */
  const CRATES = [
    // 出生点前沿
    { x: -22.5, z: -4.5, s: 1.3, h: 1.1 },
    { x: -22.5, z: 4.5, s: 1.3, h: 1.1 },
    { x: 22.5, z: 4.5, s: 1.3, h: 1.1 },
    { x: 22.5, z: -4.5, s: 1.3, h: 1.1 },
    // 中场掩体
    { x: -6.5, z: 0, s: 1.4, h: 1.2 },
    { x: 6.5, z: 0, s: 1.4, h: 1.2 },
    { x: -16, z: 5.2, s: 1.3, h: 2.0 },
    { x: 16, z: -5.2, s: 1.3, h: 2.0 },
    // 贴箱掩体
    { x: -3.5, z: -6.7, s: 1.1, h: 1.0 },
    { x: 3.5, z: 6.7, s: 1.1, h: 1.0 },
    // 边路掩体
    { x: -14, z: -11.95, s: 1.1, h: 1.0 },
    { x: 16, z: -10.3, s: 1.1, h: 1.0 },
    { x: -16, z: 10.3, s: 1.1, h: 1.0 },
    { x: 14, z: 11.95, s: 1.1, h: 1.0 },
    // 可攀爬台阶（可登上单层集装箱）
    { x: -10, z: -6.65, s: 1.2, h: 1.0 },
    { x: -11.2, z: -6.65, s: 1.2, h: 1.9 },
    { x: 10, z: 6.65, s: 1.2, h: 1.0 },
    { x: 11.2, z: 6.65, s: 1.2, h: 1.9 },
  ];

  function windowTexture() {
    if (cachedWindowTex) return cachedWindowTex;
    const c = G.canvas(512, 128);
    const g = c.getContext('2d');
    const w = 512;
    const h = 128;
    g.fillStyle = '#dfe3e6';
    g.fillRect(0, 0, w, h);
    for (let x = 14; x < w - 30; x += 62) {
      g.fillStyle = '#0f1c2b';
      g.fillRect(x - 3, 30, 54, 62);
      const grad = g.createLinearGradient(x, 34, x + 48, 88);
      grad.addColorStop(0, '#3d6d9c');
      grad.addColorStop(0.5, '#12263c');
      grad.addColorStop(1, '#27486b');
      g.fillStyle = grad;
      g.fillRect(x, 34, 48, 54);
      g.fillStyle = 'rgba(190,220,245,0.5)';
      g.fillRect(x, 34, 48, 3);
      g.fillStyle = '#0f1c2b';
      g.fillRect(x + 23, 34, 2, 54);
    }
    g.fillStyle = '#b3bac1';
    g.fillRect(0, h - 12, w, 12);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 0, w, 4);
    cachedWindowTex = G.tex(c, true);
    return cachedWindowTex;
  }

  FPS.Map = { DECK: DECK };

  /**
   * opt: { sunDir: Vector3, fogColor: Color, fogDensity: number }
   * 返回 { group, colliders, spawns, radarRects, detail, update(time) }
   */
  FPS.Map.build = function (opt) {
    opt = opt || {};
    const group = new THREE.Group();
    const detail = new THREE.Group(); // 低画质档位可整体隐藏的装饰
    group.add(detail);
    const colliders = [];
    const radarRects = [];
    const sunDir = opt.sunDir || new THREE.Vector3(-0.55, 0.68, 0.48).normalize();
    const fogColor = opt.fogColor || new THREE.Color().setRGB(0.7, 0.81, 0.92);
    const fogDensity = opt.fogDensity || 0.0035;

    function addCollider(x0, y0, z0, x1, y1, z1, kind, extra) {
      const b = { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, kind: kind };
      if (extra) Object.assign(b, extra);
      colliders.push(b);
      return b;
    }

    function addBox(x0, y0, z0, x1, y1, z1, material, kind, extra, unit) {
      const mesh = new THREE.Mesh(G.boxGeo(x1 - x0, y1 - y0, z1 - z0, unit), material);
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      if (kind) addCollider(x0, y0, z0, x1, y1, z1, kind, extra);
      return mesh;
    }

    const dummy = new THREE.Object3D();
    /** 批量实例化：list 每项为 [x, y, z, rx, ry, rz, sx, sy, sz] */
    function instanced(geo, mat, list, parent, shadow) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it[0], it[1], it[2]);
        dummy.rotation.set(it[3] || 0, it[4] || 0, it[5] || 0);
        dummy.scale.set(it[6] || 1, it[7] || 1, it[8] || 1);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = !!shadow;
      im.receiveShadow = true;
      (parent || group).add(im);
      return im;
    }

    const std = (o) => new THREE.MeshStandardMaterial(o);

    /* ---------- 材质 ---------- */
    const deckSet = G.deckSet();
    const hullSet = G.hullSet();
    const whiteSet = G.whiteSet();
    const deckMat = G.pbr(deckSet);
    const hullMat = G.pbr(hullSet);
    const hullRed = std({ color: 0x7a2a22, roughness: 1, metalness: 0.3, normalMap: hullSet.normal, roughnessMap: hullSet.orm });
    const bulwarkMat = G.pbr(whiteSet, { color: 0xe4e8ec });
    const whiteMat = G.pbr(whiteSet);
    const steelDark = std({ color: 0x2c3036, metalness: 0.85, roughness: 0.5 });
    const steelGalv = std({ color: 0x8d9298, metalness: 0.9, roughness: 0.45 });
    const paintOrange = std({ color: 0xe0561c, metalness: 0.1, roughness: 0.55 });

    /* ---------- 船体与甲板 ---------- */
    addBox(-31.5, -7, -13, 31.5, 0, 13, [hullMat, hullMat, deckMat, hullMat, hullMat, hullMat], 'floor', null, 4);
    // 水线以下的红色船底
    const keel = new THREE.Mesh(G.boxGeo(63.2, 2.2, 26.2, 4), hullRed);
    keel.position.set(0, -6.2, 0);
    group.add(keel);

    // 船头（不可进入的弧形船艏）
    const bowShape = new THREE.Shape();
    bowShape.moveTo(-31.5, -13);
    bowShape.lineTo(-40, -9.5);
    bowShape.lineTo(-47, -1.2);
    bowShape.lineTo(-47, 1.2);
    bowShape.lineTo(-40, 9.5);
    bowShape.lineTo(-31.5, 13);
    bowShape.closePath();
    const bowGeo = new THREE.ExtrudeGeometry(bowShape, { depth: 8.3, bevelEnabled: false });
    bowGeo.rotateX(-Math.PI / 2);
    bowGeo.translate(0, -7, 0);
    const bowUv = bowGeo.attributes.uv;
    for (let i = 0; i < bowUv.count; i++) bowUv.setXY(i, bowUv.getX(i) * 0.25, bowUv.getY(i) * 0.25);
    const bow = new THREE.Mesh(bowGeo, [deckMat, hullMat]);
    bow.castShadow = true;
    bow.receiveShadow = true;
    group.add(bow);

    // 船尾上层建筑（不可进入）
    const winTex = windowTexture();
    winTex.repeat.set(2, 1);
    const winMat = G.pbr(whiteSet, { map: winTex, envMapIntensity: 1.5 });
    addBox(31.5, -7, -13, 42, 0, 13, hullMat, null, null, 4).castShadow = false;
    addBox(31.5, 0, -10, 39.5, 9, 10, whiteMat, null, null, 4);
    addBox(31.5, 9, -12, 40, 12, 12, [winMat, whiteMat, whiteMat, whiteMat, whiteMat, whiteMat], null, null, 4);
    addBox(32.5, 12, -6, 38.5, 12.4, 6, std({ color: 0x8f969c, metalness: 0.6, roughness: 0.55 }), null, null, 4);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, 5, 24), std({ color: 0xb23a2e, metalness: 0.35, roughness: 0.5 }));
    funnel.position.set(36, 14.9, 0);
    funnel.castShadow = true;
    group.add(funnel);
    const funnelTop = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.65, 0.8, 24), std({ color: 0x15171a, metalness: 0.5, roughness: 0.6 }));
    funnelTop.position.set(36, 17.6, 0);
    group.add(funnelTop);
    const funnelBand = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.72, 0.5, 24), whiteMat);
    funnelBand.position.set(36, 16.4, 0);
    group.add(funnelBand);

    /* ---------- 上层建筑细节 ---------- */
    // 舱门与门框
    const door = new THREE.Mesh(G.rboxGeo(0.08, 2.05, 1.0, 0.02), std({ color: 0x56606a, metalness: 0.6, roughness: 0.5 }));
    door.position.set(31.46, 1.03, 0);
    detail.add(door);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 20), steelGalv);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(31.4, 1.1, 0);
    detail.add(wheel);
    // 救生圈
    [-7.5, -3.5, 3.5, 7.5].forEach((z) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.075, 10, 24), paintOrange);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(31.42, 1.7, z);
      ring.castShadow = true;
      detail.add(ring);
    });
    // 墙面管线
    [-1, 1].forEach((s) => {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 9, 8), steelGalv);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(31.42, 2.9, s * 5);
      detail.add(pipe);
    });
    // 顶部栏杆、雷达与天线
    const topPosts = [];
    for (let x = 32.5; x <= 38.5; x += 2) {
      topPosts.push([x, 12.9, -6], [x, 12.9, 6]);
    }
    for (let z = -6; z <= 6; z += 2) {
      topPosts.push([32.5, 12.9, z], [38.5, 12.9, z]);
    }
    instanced(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), steelGalv, topPosts, detail, false);
    [13.4, 12.9].forEach((y) => {
      [-6, 6].forEach((z) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(6, 0.04, 0.04), steelGalv);
        rail.position.set(35.5, y, z);
        detail.add(rail);
      });
      [32.5, 38.5].forEach((x) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 12), steelGalv);
        rail.position.set(x, y, 0);
        detail.add(rail);
      });
    });
    const radarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.1, 12), whiteMat);
    radarBase.position.set(34, 12.95, -3.5);
    const radarBar = new THREE.Mesh(G.rboxGeo(0.22, 0.16, 1.9, 0.03), whiteMat);
    radarBar.position.set(34, 13.6, -3.5);
    detail.add(radarBase, radarBar);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 6.5, 8), whiteMat);
    mast.position.set(33.4, 15.6, 0);
    mast.castShadow = true;
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 6), whiteMat);
    yard.rotation.x = Math.PI / 2;
    yard.position.set(33.4, 17.4, 0);
    group.add(mast, yard);

    /* ---------- 舷墙（可见、可挡子弹）与不可见边界（仅阻挡移动） ---------- */
    const BW = 1.3;
    addBox(-31.5, 0, -13, 31.5, BW, -12.5, bulwarkMat, 'wall', null, 4);
    addBox(-31.5, 0, 12.5, 31.5, BW, 13, bulwarkMat, 'wall', null, 4);
    addBox(-31.5, 0, -12.5, -31, BW, 12.5, bulwarkMat, 'wall', null, 4);
    addBox(31, 0, -12.5, 31.5, BW, 12.5, bulwarkMat, 'wall', null, 4);
    addCollider(-33, 0, -15, 33, 40, -12.5, 'bound', { noBullet: true });
    addCollider(-33, 0, 12.5, 33, 40, 15, 'bound', { noBullet: true });
    addCollider(-33, 0, -15, -31, 40, 15, 'bound', { noBullet: true });
    addCollider(31, 0, -15, 33, 40, 15, 'bound', { noBullet: true });

    // 舷墙顶栏杆
    const posts = [];
    for (let x = -31; x <= 31; x += 2) posts.push([x, BW + 0.5, -12.75], [x, BW + 0.5, 12.75]);
    for (let z = -10; z <= 10; z += 2) posts.push([-31.25, BW + 0.5, z], [31.25, BW + 0.5, z]);
    instanced(new THREE.CylinderGeometry(0.028, 0.028, 1.0, 6), steelGalv, posts, detail, false);
    [BW + 1.0, BW + 0.5].forEach((y) => {
      [-12.75, 12.75].forEach((z) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(62.5, 0.045, 0.045), steelGalv);
        rail.position.set(0, y, z);
        detail.add(rail);
      });
      [-31.25, 31.25].forEach((x) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 25.5), steelGalv);
        rail.position.set(x, y, 0);
        detail.add(rail);
      });
    });

    // 灯柱（立在舷墙上，不占活动区域）
    const poles = [];
    const lamps = [];
    [-24, -8, 8, 24].forEach((x) => {
      [-1, 1].forEach((s) => {
        poles.push([x, BW + 2.1, s * 12.75]);
        lamps.push([x, BW + 4.2, s * 12.2]);
      });
    });
    instanced(new THREE.CylinderGeometry(0.055, 0.075, 4.2, 8), steelDark, poles, detail, true);
    instanced(new THREE.BoxGeometry(0.1, 0.08, 1.2), steelDark, lamps, detail, false);
    const lampGlow = std({ color: 0x202020, emissive: 0xfff0d0, emissiveIntensity: 3.2, roughness: 0.4 });
    const lampHeads = [];
    [-24, -8, 8, 24].forEach((x) => {
      [-1, 1].forEach((s) => lampHeads.push([x, BW + 4.14, s * 11.75]));
    });
    instanced(new THREE.BoxGeometry(0.34, 0.05, 0.24), lampGlow, lampHeads, detail, false);

    /* ---------- 船头细节 ---------- */
    const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.5, 16), steelDark);
    winch.rotation.x = Math.PI / 2;
    winch.position.set(-36.2, 1.95, 0);
    winch.castShadow = true;
    const winchBase = new THREE.Mesh(G.rboxGeo(1.3, 0.5, 2.1, 0.05), std({ color: 0x4a525a, metalness: 0.7, roughness: 0.55 }));
    winchBase.position.set(-36.2, 1.55, 0);
    winchBase.castShadow = true;
    detail.add(winch, winchBase);
    const bollards = [];
    [
      [-33.6, 5.6],
      [-33.6, -5.6],
      [-38.5, 3.2],
      [-38.5, -3.2],
    ].forEach((p) => {
      bollards.push([p[0], 1.62, p[1]]);
    });
    instanced(new THREE.CylinderGeometry(0.17, 0.2, 0.64, 12), steelDark, bollards, detail, true);
    const foreMast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 6.4, 10), whiteMat);
    foreMast.position.set(-42, 4.5, 0);
    foreMast.castShadow = true;
    const foreYard = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6), whiteMat);
    foreYard.rotation.x = Math.PI / 2;
    foreYard.position.set(-42, 6.6, 0);
    group.add(foreMast, foreYard);
    const foreLight = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), lampGlow);
    foreLight.position.set(-42, 7.75, 0);
    detail.add(foreLight);

    /* ---------- 集装箱 ---------- */
    function containerGeo(len, axis) {
      const w = axis === 'x' ? len : C_W;
      const d = axis === 'x' ? C_W : len;
      const g = new THREE.BoxGeometry(w, C_H, d);
      const uv = g.attributes.uv;
      const scale = (f, su, sv) => {
        for (let i = 0; i < 4; i++) {
          const k = f * 4 + i;
          uv.setXY(k, uv.getX(k) * su, uv.getY(k) * sv);
        }
      };
      // 面顺序：+x, -x, +y, -y, +z, -z
      const longF = axis === 'x' ? [4, 5] : [0, 1];
      const shortF = axis === 'x' ? [0, 1] : [4, 5];
      longF.forEach((f) => scale(f, len / 6, 1));
      shortF.forEach((f) => scale(f, 1, 1));
      scale(2, axis === 'x' ? len / 6 : 1, axis === 'x' ? 1 : len / 6);
      scale(3, axis === 'x' ? len / 6 : 1, axis === 'x' ? 1 : len / 6);
      return g;
    }

    const castings = [];
    const rods = [];
    const decalMat = (map) =>
      std({
        map: map,
        transparent: true,
        depthWrite: false,
        roughness: 0.55,
        metalness: 0.2,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    CONTAINERS.forEach((c, ci) => {
      const len = LEN[c.len];
      const hx = c.axis === 'x' ? len / 2 : C_W / 2;
      const hz = c.axis === 'x' ? C_W / 2 : len / 2;
      const m = G.containerMats(COLORS[c.color]);
      // BoxGeometry 面顺序：+x, -x, +y, -y, +z, -z
      const mats = c.axis === 'x' ? [m.end, m.end, m.top, m.top, m.side, m.side] : [m.side, m.side, m.top, m.top, m.end, m.end];
      const logo = LOGOS[ci % LOGOS.length];
      const logoTex = G.logoTexture(logo[0], logo[1], c.color === 'white' ? '#1f3f6e' : '#eef0f2');
      const logoMat = decalMat(logoTex);
      for (let l = 0; l < c.levels; l++) {
        const y0 = l * C_H;
        const mesh = new THREE.Mesh(containerGeo(len, c.axis), mats);
        mesh.position.set(c.x, y0 + C_H / 2, c.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        addCollider(c.x - hx, y0, c.z - hz, c.x + hx, y0 + C_H, c.z + hz, 'container');
        // 角件
        for (let sx = -1; sx <= 1; sx += 2) {
          for (let sz = -1; sz <= 1; sz += 2) {
            castings.push([c.x + sx * (hx - 0.09), y0 + 0.08, c.z + sz * (hz - 0.09)]);
            castings.push([c.x + sx * (hx - 0.09), y0 + C_H - 0.08, c.z + sz * (hz - 0.09)]);
          }
        }
        // 箱门锁杆
        [-0.75, -0.3, 0.3, 0.75].forEach((off) => {
          [-1, 1].forEach((s) => {
            if (c.axis === 'x') rods.push([c.x + s * (hx + 0.02), y0 + C_H / 2, c.z + off]);
            else rods.push([c.x + off, y0 + C_H / 2, c.z + s * (hz + 0.02)]);
          });
        });
        // 侧面喷字（仅底层）
        if (l === 0) {
          [-1, 1].forEach((s) => {
            const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.06), logoMat);
            if (c.axis === 'x') {
              plane.position.set(c.x, y0 + 1.55, c.z + s * (hz + 0.012));
              if (s < 0) plane.rotation.y = Math.PI;
            } else {
              plane.position.set(c.x + s * (hx + 0.012), y0 + 1.55, c.z);
              plane.rotation.y = (s * Math.PI) / 2;
            }
            plane.userData.noAO = true;
            plane.receiveShadow = true;
            group.add(plane);
          });
        }
      }
      radarRects.push({ x0: c.x - hx, z0: c.z - hz, x1: c.x + hx, z1: c.z + hz });
    });
    instanced(new THREE.BoxGeometry(0.2, 0.18, 0.2), steelDark, castings, group, false);
    instanced(new THREE.CylinderGeometry(0.022, 0.022, 2.25, 6), steelGalv, rods, group, false);

    /* ---------- 木箱 ---------- */
    const crateMat = G.pbr(G.crateSet());
    CRATES.forEach((c) => {
      const h = c.s / 2;
      addBox(c.x - h, 0, c.z - h, c.x + h, c.h, c.z + h, crateMat, 'crate', { pen: true });
      radarRects.push({ x0: c.x - h, z0: c.z - h, x1: c.x + h, z1: c.z + h, crate: true });
    });

    /* ---------- 甲板标线 ---------- */
    const hazTex = G.hazardTexture();
    hazTex.repeat.set(31, 1);
    const hazMat = decalMat(hazTex);
    hazMat.roughness = 0.7;
    [-11.9, 11.9].forEach((z) => {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(62, 0.36), hazMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.008, z);
      strip.receiveShadow = true;
      strip.userData.noAO = true;
      group.add(strip);
    });

    /* ---------- 海面 ---------- */
    const seaMat = new THREE.ShaderMaterial({
      uniforms: {
        tNormal: { value: G.waterNormal() },
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone() },
        uFogColor: { value: fogColor.clone() },
        uFogDensity: { value: fogDensity },
        uHull: { value: new THREE.Vector4(-44, -13.3, 42.3, 13.3) },
        ...G.skyUniforms(opt.sky),
      },
      vertexShader: [
        'varying vec3 vWorld;',
        'void main() {',
        '  vec4 w = modelMatrix * vec4(position, 1.0);',
        '  vWorld = w.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * w;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D tNormal;',
        'uniform float uTime;',
        'uniform vec3 uSunDir;',
        'uniform vec3 uFogColor;',
        'uniform float uFogDensity;',
        'uniform vec4 uHull;',
        'varying vec3 vWorld;',
        G.SKY_UNIFORMS_GLSL,
        G.SKY_GLSL,
        'void main() {',
        '  vec3 V = cameraPosition - vWorld;',
        '  float dist = length(V);',
        '  V /= dist;',
        '  vec2 p = vWorld.xz;',
        '  vec2 n1 = texture2D(tNormal, p * 0.045 + uTime * vec2(0.010, 0.006)).xy * 2.0 - 1.0;',
        '  vec2 n2 = texture2D(tNormal, p * 0.13 + uTime * vec2(-0.016, 0.012)).xy * 2.0 - 1.0;',
        '  vec2 n3 = texture2D(tNormal, p * 0.012 + uTime * vec2(0.004, -0.003)).xy * 2.0 - 1.0;',
        '  float fade = 1.0 / (1.0 + dist * 0.012);',
        '  vec2 nn = (n1 * 0.9 + n2 * 0.5 + n3 * 0.6) * (0.25 + 0.75 * fade);',
        '  vec3 N = normalize(vec3(nn.x, 1.0, nn.y));',
        '  float NdV = max(dot(N, V), 0.0);',
        '  float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);',
        '  vec3 R = reflect(-V, N);',
        '  R.y = abs(R.y);',
        '  vec3 refl = skyBase(R, uSunDir);',
        '  float sd = max(dot(R, uSunDir), 0.0);',
        '  float spec = pow(sd, 240.0) * 7.0 + pow(sd, 30.0) * 0.3;',
        '  vec3 body = mix(vec3(0.010, 0.060, 0.090), vec3(0.030, 0.170, 0.210), clamp(0.5 + nn.y * 0.6, 0.0, 1.0));',
        '  vec3 col = mix(body, refl, F) + vec3(1.0, 0.88, 0.66) * spec;',
        '  vec2 d = max(vec2(uHull.x, uHull.y) - p, p - vec2(uHull.z, uHull.w));',
        '  float outside = length(max(d, 0.0));',
        '  float fn = texture2D(tNormal, p * 0.09 + uTime * 0.012).x;',
        '  float foam = smoothstep(2.4, 0.2, outside) * smoothstep(0.30, 0.70, fn + 0.22);',
        '  col = mix(col, vec3(0.82, 0.88, 0.90), foam * 0.65);',
        '  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);',
        '  gl_FragColor = vec4(mix(col, uFogColor, fog), 1.0);',
        '}',
      ].join('\n'),
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -5.6;
    group.add(sea);

    /* ---------- 出生点 ---------- */
    const spawns = [[], []];
    const zs = [-9, -4.5, 0, 4.5, 9];
    zs.forEach((z) => {
      spawns[0].push({ x: -25.5, z: z, yaw: -Math.PI / 2 });
      spawns[1].push({ x: 25.5, z: z, yaw: Math.PI / 2 });
    });
    [-6.75, 6.75].forEach((z) => {
      spawns[0].push({ x: -23.6, z: z, yaw: -Math.PI / 2 });
      spawns[1].push({ x: 23.6, z: z, yaw: Math.PI / 2 });
    });

    // P0-19：爆破包点。两点均在可通行空地，距双方出生点约 18.5 / 32.5 m
    const sites = [
      { x: -7, z: -4, name: 'A' },
      { x: 7, z: 4, name: 'B' },
    ];

    return {
      group: group,
      colliders: colliders,
      spawns: spawns,
      sites: sites,
      radarRects: radarRects,
      detail: detail,
      bounds: DECK,
      update: function (time) {
        seaMat.uniforms.uTime.value = time;
      },
    };
  };
})();
