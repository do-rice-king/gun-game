/* 运输船地图：甲板、集装箱、通道、掩体等简化布局（全部为轴对齐盒体，便于碰撞与寻路） */
(function () {
  'use strict';
  const FPS = window.FPS;

  /** 可活动甲板范围 */
  const DECK = { x0: -31, x1: 31, z0: -12.5, z1: 12.5 };
  const C_H = 2.6; // 集装箱高
  const C_W = 2.5; // 集装箱宽
  const LEN = { 20: 6, 40: 12 }; // 20 尺 / 40 尺箱长度

  const COLORS = {
    red: '#b23a2e',
    blue: '#2f62a8',
    green: '#2f7a52',
    yellow: '#c9a12a',
    orange: '#cf6a2a',
    white: '#c9cdd2',
  };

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

  function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  function speckle(g, w, h, n, maxAlpha, dark) {
    for (let i = 0; i < n; i++) {
      const v = dark ? 0 : 255;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + Math.random() * maxAlpha + ')';
      const s = 1 + Math.random() * 3;
      g.fillRect(Math.random() * w, Math.random() * h, s, s);
    }
  }

  function containerSideTexture(base) {
    return canvasTexture(512, 256, (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 16) {
        const grad = g.createLinearGradient(x, 0, x + 16, 0);
        grad.addColorStop(0, 'rgba(255,255,255,0.12)');
        grad.addColorStop(0.5, 'rgba(0,0,0,0.25)');
        grad.addColorStop(1, 'rgba(255,255,255,0.12)');
        g.fillStyle = grad;
        g.fillRect(x, 12, 16, h - 24);
      }
      g.fillStyle = 'rgba(0,0,0,0.4)';
      g.fillRect(0, 0, w, 12);
      g.fillRect(0, h - 12, w, 12);
      speckle(g, w, h, 500, 0.12, true);
      speckle(g, w, h, 200, 0.1, false);
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(40, 44, 96, 30);
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(48, 52, 60, 6);
      g.fillRect(48, 62, 80, 6);
    });
  }

  function containerEndTexture(base) {
    return canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,0.45)';
      g.lineWidth = 6;
      g.strokeRect(3, 3, w - 6, h - 6);
      g.beginPath();
      g.moveTo(w / 2, 6);
      g.lineTo(w / 2, h - 6);
      g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.35)';
      [48, 96, 160, 208].forEach((x) => g.fillRect(x - 3, 14, 6, h - 28));
      g.fillStyle = 'rgba(255,255,255,0.25)';
      [48, 96, 160, 208].forEach((x) => g.fillRect(x - 10, h / 2 - 8, 20, 16));
      speckle(g, w, h, 300, 0.12, true);
    });
  }

  function containerTopTexture(base) {
    return canvasTexture(128, 128, (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 3, h);
      speckle(g, w, h, 200, 0.15, true);
    });
  }

  function deckTexture() {
    return canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#70757a';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = 'rgba(' + (Math.random() < 0.5 ? '40,30,25' : '150,155,160') + ',' + Math.random() * 0.08 + ')';
        const r = 30 + Math.random() * 90;
        g.beginPath();
        g.ellipse(Math.random() * w, Math.random() * h, r, r * (0.4 + Math.random() * 0.6), Math.random() * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = 'rgba(20,22,25,0.55)';
      g.lineWidth = 3;
      for (let i = 0; i <= 2; i++) {
        g.beginPath();
        g.moveTo((i * w) / 2, 0);
        g.lineTo((i * w) / 2, h);
        g.moveTo(0, (i * h) / 2);
        g.lineTo(w, (i * h) / 2);
        g.stroke();
      }
      speckle(g, w, h, 2500, 0.1, true);
      speckle(g, w, h, 1500, 0.08, false);
    });
  }

  function crateTexture() {
    return canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = '#a67c46';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = 'rgba(60,35,10,' + (0.08 + Math.random() * 0.12) + ')';
        g.fillRect(0, (i * h) / 6, w, h / 6 - 3);
        g.fillStyle = 'rgba(40,25,10,0.5)';
        g.fillRect(0, ((i + 1) * h) / 6 - 3, w, 3);
      }
      g.strokeStyle = '#6f4d25';
      g.lineWidth = 22;
      g.strokeRect(11, 11, w - 22, h - 22);
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(16, 16);
      g.lineTo(w - 16, h - 16);
      g.stroke();
      speckle(g, w, h, 600, 0.12, true);
    });
  }

  function windowTexture() {
    return canvasTexture(512, 128, (g, w, h) => {
      g.fillStyle = '#e9edf0';
      g.fillRect(0, 0, w, h);
      for (let x = 14; x < w - 30; x += 62) {
        g.fillStyle = '#1c2f45';
        g.fillRect(x, 34, 48, 54);
        g.fillStyle = 'rgba(140,190,230,0.35)';
        g.fillRect(x + 4, 38, 18, 46);
      }
      g.fillStyle = '#b9c0c6';
      g.fillRect(0, h - 12, w, 12);
    });
  }

  FPS.Map = { DECK: DECK };

  FPS.Map.build = function () {
    const group = new THREE.Group();
    const colliders = [];
    const radarRects = [];

    const lambert = (opts) => new THREE.MeshLambertMaterial(opts);

    function addCollider(x0, y0, z0, x1, y1, z1, kind, extra) {
      const b = { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, kind: kind };
      if (extra) Object.assign(b, extra);
      colliders.push(b);
      return b;
    }

    function addBox(x0, y0, z0, x1, y1, z1, material, kind, extra) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      if (kind) addCollider(x0, y0, z0, x1, y1, z1, kind, extra);
      return mesh;
    }

    /* ---------- 船体与甲板 ---------- */
    const deckTex = deckTexture();
    deckTex.repeat.set(16, 7);
    const hullMat = lambert({ color: 0x2a3038 });
    const hullRed = lambert({ color: 0x8a2b22 });
    const deckMat = lambert({ map: deckTex });
    const bulwarkMat = lambert({ color: 0xd4d9de });
    const whiteMat = lambert({ color: 0xe9edf0 });

    addBox(-31.5, -7, -13, 31.5, 0, 13, [hullMat, hullMat, deckMat, hullMat, hullMat, hullMat], 'floor');
    // 水线以下的红色船底
    const keel = new THREE.Mesh(new THREE.BoxGeometry(63.2, 2.2, 26.2), hullRed);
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
    const bow = new THREE.Mesh(bowGeo, [lambert({ color: 0x5a4a42 }), hullMat]);
    bow.castShadow = true;
    bow.receiveShadow = true;
    group.add(bow);

    // 船尾上层建筑（不可进入）
    const winTex = windowTexture();
    winTex.repeat.set(2, 1);
    const winMat = lambert({ map: winTex });
    addBox(31.5, -7, -13, 42, 0, 13, hullMat, null).castShadow = false;
    addBox(31.5, 0, -10, 39.5, 9, 10, whiteMat, null);
    addBox(31.5, 9, -12, 40, 12, 12, [winMat, whiteMat, whiteMat, whiteMat, whiteMat, whiteMat], null);
    addBox(32.5, 12, -6, 38.5, 12.4, 6, lambert({ color: 0xb9c0c6 }), null);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, 5, 20), lambert({ color: 0xb23a2e }));
    funnel.position.set(36, 14.9, 0);
    funnel.castShadow = true;
    group.add(funnel);
    const funnelTop = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.65, 0.8, 20), lambert({ color: 0x1b1d20 }));
    funnelTop.position.set(36, 17.6, 0);
    group.add(funnelTop);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 8), lambert({ color: 0xdfe3e6 }));
    mast.position.set(33.4, 15.9, 0);
    group.add(mast);

    /* ---------- 舷墙（可见、可挡子弹）与不可见边界（仅阻挡移动） ---------- */
    const BW = 1.3;
    addBox(-31.5, 0, -13, 31.5, BW, -12.5, bulwarkMat, 'wall');
    addBox(-31.5, 0, 12.5, 31.5, BW, 13, bulwarkMat, 'wall');
    addBox(-31.5, 0, -12.5, -31, BW, 12.5, bulwarkMat, 'wall');
    addBox(31, 0, -12.5, 31.5, BW, 12.5, bulwarkMat, 'wall');
    addCollider(-33, 0, -15, 33, 40, -12.5, 'bound', { noBullet: true });
    addCollider(-33, 0, 12.5, 33, 40, 15, 'bound', { noBullet: true });
    addCollider(-33, 0, -15, -31, 40, 15, 'bound', { noBullet: true });
    addCollider(31, 0, -15, 33, 40, 15, 'bound', { noBullet: true });

    /* ---------- 集装箱 ---------- */
    const matCache = {};
    function containerMats(color, axis) {
      const key = color + axis;
      if (matCache[key]) return matCache[key];
      const base = COLORS[color];
      const side = lambert({ map: containerSideTexture(base) });
      const end = lambert({ map: containerEndTexture(base) });
      const top = lambert({ map: containerTopTexture(base) });
      // BoxGeometry 面顺序：+x, -x, +y, -y, +z, -z
      const mats = axis === 'x' ? [end, end, top, top, side, side] : [side, side, top, top, end, end];
      matCache[key] = mats;
      return mats;
    }
    CONTAINERS.forEach((c) => {
      const len = LEN[c.len];
      const hx = c.axis === 'x' ? len / 2 : C_W / 2;
      const hz = c.axis === 'x' ? C_W / 2 : len / 2;
      for (let l = 0; l < c.levels; l++) {
        addBox(c.x - hx, l * C_H, c.z - hz, c.x + hx, (l + 1) * C_H, c.z + hz, containerMats(c.color, c.axis), 'container');
      }
      radarRects.push({ x0: c.x - hx, z0: c.z - hz, x1: c.x + hx, z1: c.z + hz });
    });

    /* ---------- 木箱 ---------- */
    const crateMat = lambert({ map: crateTexture() });
    CRATES.forEach((c) => {
      const h = c.s / 2;
      addBox(c.x - h, 0, c.z - h, c.x + h, c.h, c.z + h, crateMat, 'crate');
      radarRects.push({ x0: c.x - h, z0: c.z - h, x1: c.x + h, z1: c.z + h, crate: true });
    });

    /* ---------- 海面 ---------- */
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshLambertMaterial({ color: 0x1f6f8f })
    );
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

    return { group: group, colliders: colliders, spawns: spawns, radarRects: radarRects };
  };
})();
