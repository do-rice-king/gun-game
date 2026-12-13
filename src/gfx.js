/* 图形资源：程序化 PBR 贴图、材质、天空与枪械模型（全部运行时生成，不依赖外部资产） */
(function () {
  'use strict';
  const FPS = window.FPS;
  const G = (FPS.Gfx = {});

  const cache = {};
  const cached = (k, f) => cache[k] || (cache[k] = f());
  let aniso = 8;
  G.setAnisotropy = (v) => {
    aniso = v;
  };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  /* ---------- 画布与贴图 ---------- */
  function mkCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  G.canvas = mkCanvas;

  function tex(canvas, srgb) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    return t;
  }
  G.tex = tex;

  /** 高度图（取红通道）→ 切线空间法线贴图，可平铺 */
  G.normalFromHeight = function (hc, strength) {
    const w = hc.width;
    const h = hc.height;
    const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
    const out = mkCanvas(w, h);
    const og = out.getContext('2d');
    const img = og.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      const ym = ((y - 1 + h) % h) * w;
      const yp = ((y + 1) % h) * w;
      const yc = y * w;
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w;
        const xp = (x + 1) % w;
        const dx = ((src[(yc + xp) * 4] - src[(yc + xm) * 4]) / 255) * strength;
        const dy = ((src[(yp + x) * 4] - src[(ym + x) * 4]) / 255) * strength;
        const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const i = (yc + x) * 4;
        d[i] = (-dx * l * 0.5 + 0.5) * 255;
        d[i + 1] = (dy * l * 0.5 + 0.5) * 255;
        d[i + 2] = (l * 0.5 + 0.5) * 255;
        d[i + 3] = 255;
      }
    }
    og.putImageData(img, 0, 0);
    return tex(out, false);
  };

  /* ---------- 可平铺噪声 ---------- */
  function hash2(x, y, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  G.hash2 = hash2;

  function vnoise(x, y, px, py, seed) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % px) + px) % px;
    const x1 = (x0 + 1) % px;
    const y0 = ((yi % py) + py) % py;
    const y1 = (y0 + 1) % py;
    const a = hash2(x0, y0, seed);
    const b = hash2(x1, y0, seed);
    const c = hash2(x0, y1, seed);
    const d = hash2(x1, y1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /** 分形噪声，px/py 为周期（整数），保证贴图可无缝平铺 */
  function fbm(x, y, px, py, oct, seed) {
    let amp = 0.5;
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * vnoise(x, y, px, py, seed + i * 31);
      norm += amp;
      amp *= 0.5;
      x *= 2;
      y *= 2;
      px *= 2;
      py *= 2;
    }
    return sum / norm;
  }
  G.fbm = fbm;

  /**
   * 逐像素烘焙三张图：颜色（可带透明度，用于叠加层）、ORM（R=AO G=粗糙度 B=金属度）、高度。
   * fn(u, v, o) 填写 o.r/g/b/a/rough/metal/ao/h，u、v ∈ [0,1)。
   */
  function bake(w, h, fn) {
    const col = mkCanvas(w, h);
    const orm = mkCanvas(w, h);
    const hgt = mkCanvas(w, h);
    const cg = col.getContext('2d');
    const og = orm.getContext('2d');
    const hg = hgt.getContext('2d');
    const ci = cg.createImageData(w, h);
    const oi = og.createImageData(w, h);
    const hi = hg.createImageData(w, h);
    const cd = ci.data;
    const od = oi.data;
    const hd = hi.data;
    const o = { r: 0, g: 0, b: 0, a: 1, rough: 0.5, metal: 0, ao: 1, h: 0.5 };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        fn(x / w, y / h, o, x, y);
        const i = (y * w + x) * 4;
        cd[i] = o.r;
        cd[i + 1] = o.g;
        cd[i + 2] = o.b;
        cd[i + 3] = o.a * 255;
        od[i] = o.ao * 255;
        od[i + 1] = o.rough * 255;
        od[i + 2] = o.metal * 255;
        od[i + 3] = 255;
        const hv = o.h * 255;
        hd[i] = hv;
        hd[i + 1] = hv;
        hd[i + 2] = hv;
        hd[i + 3] = 255;
      }
    }
    cg.putImageData(ci, 0, 0);
    og.putImageData(oi, 0, 0);
    hg.putImageData(hi, 0, 0);
    return { col: col, orm: orm, hgt: hgt, cg: cg, og: og, hg: hg, w: w, h: h };
  }

  function finish(set, strength) {
    return {
      map: tex(set.col, true),
      orm: tex(set.orm, false),
      normal: G.normalFromHeight(set.hgt, strength),
    };
  }

  /** 标准 PBR 材质：颜色 / 法线 / ORM 三张贴图 */
  G.pbr = function (set, opt) {
    const m = new THREE.MeshStandardMaterial({
      map: set.map || null,
      normalMap: set.normal || null,
      roughnessMap: set.orm || null,
      metalnessMap: set.orm || null,
      aoMap: set.orm || null,
      roughness: 1,
      metalness: 1,
    });
    if (opt) {
      for (const k in opt) {
        if (k === 'color') m.color.set(opt[k]);
        else if (k === 'normalScale') m.normalScale.set(opt[k], opt[k]);
        else m[k] = opt[k];
      }
    }
    return m;
  };

  /** 按真实尺寸缩放 UV 的盒体：unit 为贴图一个平铺单元对应的米数 */
  G.boxGeo = function (w, h, d, unit) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (unit) {
      const uv = g.attributes.uv;
      const su = [d, d, w, w, w, w];
      const sv = [h, h, d, d, h, h];
      for (let f = 0; f < 6; f++) {
        for (let i = 0; i < 4; i++) {
          const k = f * 4 + i;
          uv.setXY(k, (uv.getX(k) * su[f]) / unit, (uv.getY(k) * sv[f]) / unit);
        }
      }
    }
    return g;
  };

  /* ================= 场景贴图 ================= */

  /** 甲板：花纹钢板 + 焊缝 + 锈斑 */
  function deckSet() {
    return cached('deck', () => {
      const S = 512;
      const set = bake(S, S, (u, v, o) => {
        const n = fbm(u * 6, v * 6, 6, 6, 4, 21);
        const n2 = fbm(u * 24, v * 24, 24, 24, 3, 5);
        const fu = (u * 2) % 1;
        const fv = (v * 2) % 1;
        const seam = Math.min(Math.min(fu, 1 - fu), Math.min(fv, 1 - fv)) < 0.008 ? 1 : 0;
        const a = u * 32;
        const b = v * 32;
        const ca = (a % 1) - 0.5;
        const cb = (b % 1) - 0.5;
        const par = (Math.floor(a) + Math.floor(b)) % 2;
        const dd = par ? Math.abs(ca) * 1.6 + Math.abs(cb) * 0.5 : Math.abs(ca) * 0.5 + Math.abs(cb) * 1.6;
        const tread = clamp01(1 - dd * 2.6);
        o.h = seam ? 0 : 0.45 + tread * 0.35 + (n2 - 0.5) * 0.08;
        const rust = clamp01((n - 0.66) * 4) * 0.6;
        const grime = 0.62 + 0.38 * n;
        let r = 92 * grime;
        let g = 97 * grime;
        let bl = 104 * grime;
        r = r * (1 - rust) + 96 * rust;
        g = g * (1 - rust) + 56 * rust;
        bl = bl * (1 - rust) + 32 * rust;
        if (seam) {
          r *= 0.45;
          g *= 0.45;
          bl *= 0.45;
        }
        o.r = r;
        o.g = g;
        o.b = bl;
        o.a = 1;
        o.rough = clamp01(0.5 + 0.22 * n2 - tread * 0.12 + rust * 0.35 + seam * 0.3);
        o.metal = clamp01(0.75 - rust * 0.6 - seam * 0.4);
        o.ao = seam ? 0.55 : 0.85 + tread * 0.15;
      });
      return finish(set, 2.2);
    });
  }
  G.deckSet = deckSet;

  /** 深色船体钢板 */
  function hullSet() {
    return cached('hull', () => {
      const S = 512;
      const set = bake(S, S, (u, v, o) => {
        const n = fbm(u * 8, v * 8, 8, 8, 4, 41);
        const s = fbm(u * 40, v * 3, 40, 3, 3, 43);
        const pu = (u * 4) % 1;
        const pv = (v * 2) % 1;
        const seam = Math.min(Math.min(pu, 1 - pu) / 4, Math.min(pv, 1 - pv) / 2) < 0.004 ? 1 : 0;
        const rust = clamp01((s - 0.55) * 4 + (n - 0.6) * 2);
        const grime = 0.7 + 0.3 * n;
        const k = 0.6 + 0.6 * n;
        o.r = 38 * grime * (1 - rust) + 104 * rust * k;
        o.g = 44 * grime * (1 - rust) + 54 * rust * k;
        o.b = 52 * grime * (1 - rust) + 28 * rust * k;
        o.a = 1;
        o.h = seam ? 0.1 : 0.5 + (n - 0.5) * 0.12;
        o.rough = clamp01(0.48 + 0.2 * n + rust * 0.35);
        o.metal = clamp01(0.7 - rust * 0.6);
        o.ao = seam ? 0.6 : 1;
      });
      return finish(set, 1.6);
    });
  }
  G.hullSet = hullSet;

  /** 白色涂装钢板（舷墙、上层建筑） */
  function whiteSet() {
    return cached('white', () => {
      const S = 512;
      const set = bake(S, S, (u, v, o) => {
        const n = fbm(u * 8, v * 8, 8, 8, 4, 61);
        const s = fbm(u * 36, v * 3, 36, 3, 3, 67);
        const pu = (u * 4) % 1;
        const pv = (v * 4) % 1;
        const seam = Math.min(Math.min(pu, 1 - pu), Math.min(pv, 1 - pv)) / 4 < 0.003 ? 1 : 0;
        const rust = clamp01((s - 0.68) * 4 * (0.3 + n));
        const grime = 0.8 + 0.2 * n;
        o.r = 214 * grime * (1 - rust) + 112 * rust;
        o.g = 216 * grime * (1 - rust) + 62 * rust;
        o.b = 218 * grime * (1 - rust) + 34 * rust;
        o.a = 1;
        o.h = seam ? 0.2 : 0.5 + (n - 0.5) * 0.06;
        o.rough = clamp01(0.42 + 0.2 * n + rust * 0.4);
        o.metal = 0.25 * (1 - rust);
        o.ao = seam ? 0.7 : 1;
      });
      return finish(set, 1.4);
    });
  }
  G.whiteSet = whiteSet;

  /** 木箱：木板 + 边框 + 斜撑 */
  function crateSet() {
    return cached('crate', () => {
      const S = 256;
      const set = bake(S, S, (u, v, o) => {
        const plank = Math.floor(v * 6);
        const pv = (v * 6) % 1;
        const gap = pv < 0.05 || pv > 0.95 ? 1 : 0;
        const grain = fbm(u * 3, v * 60, 3, 60, 3, 71 + plank);
        const tone = 0.75 + 0.35 * grain + (hash2(plank, 3, 9) - 0.5) * 0.18;
        let r = 150 * tone;
        let g = 108 * tone;
        let b = 62 * tone;
        if (gap) {
          r *= 0.35;
          g *= 0.35;
          b *= 0.35;
        }
        o.r = r;
        o.g = g;
        o.b = b;
        o.a = 1;
        o.h = gap ? 0.1 : 0.5 + (grain - 0.5) * 0.25;
        o.rough = 0.72 + 0.2 * grain;
        o.metal = 0;
        o.ao = gap ? 0.5 : 1;
      });
      const g = set.cg;
      const hg = set.hg;
      const og = set.og;
      const frame = (c) => {
        c.fillRect(0, 0, S, 22);
        c.fillRect(0, S - 22, S, 22);
        c.fillRect(0, 0, 22, S);
        c.fillRect(S - 22, 0, 22, S);
        c.save();
        c.translate(S / 2, S / 2);
        c.rotate(Math.PI / 4);
        c.fillRect(-S * 0.62, -11, S * 1.24, 22);
        c.restore();
      };
      g.fillStyle = 'rgba(92,58,28,0.5)';
      frame(g);
      hg.fillStyle = 'rgb(215,215,215)';
      frame(hg);
      og.fillStyle = 'rgb(255,190,0)';
      frame(og);
      // 钉子
      g.fillStyle = 'rgba(30,24,20,0.8)';
      [
        [11, 11], [S - 11, 11], [11, S - 11], [S - 11, S - 11], [S / 2, 11], [S / 2, S - 11], [11, S / 2], [S - 11, S / 2],
      ].forEach((p) => g.fillRect(p[0] - 2, p[1] - 2, 4, 4));
      return finish(set, 2.0);
    });
  }
  G.crateSet = crateSet;

  /** 水泥地面：骨料颗粒 + 伸缩缝 + 油污 */
  function concreteSet() {
    return cached('concrete', () => {
      const S = 512;
      const set = bake(S, S, (u, v, o) => {
        const n = fbm(u * 10, v * 10, 10, 10, 4, 131);
        const grain = fbm(u * 48, v * 48, 48, 48, 2, 137);
        const ju = (u * 4) % 1;
        const jv = (v * 4) % 1;
        const joint = Math.min(Math.min(ju, 1 - ju), Math.min(jv, 1 - jv)) < 0.012 ? 1 : 0;
        const stain = clamp01((fbm(u * 3, v * 3, 3, 3, 3, 139) - 0.52) * 3.2);
        const tone = 0.82 + 0.24 * n + (grain - 0.5) * 0.1;
        let r = 150 * tone;
        let g = 148 * tone;
        let b = 143 * tone;
        r = r * (1 - stain) + 96 * stain;
        g = g * (1 - stain) + 92 * stain;
        b = b * (1 - stain) + 84 * stain;
        if (joint) {
          r *= 0.55;
          g *= 0.55;
          b *= 0.55;
        }
        o.r = r;
        o.g = g;
        o.b = b;
        o.a = 1;
        o.h = joint ? 0.1 : 0.5 + (n - 0.5) * 0.12;
        o.rough = clamp01(0.78 + 0.16 * n - stain * 0.2);
        o.metal = 0;
        o.ao = joint ? 0.6 : 1;
      });
      return finish(set, 1.4);
    });
  }
  G.concreteSet = concreteSet;

  /** 沙地：风纹 + 碎石 */
  function sandSet() {
    return cached('sand', () => {
      const S = 512;
      const set = bake(S, S, (u, v, o) => {
        const ripple = Math.sin((u * 26 + fbm(u * 4, v * 4, 4, 4, 3, 151) * 6) * Math.PI) * 0.5 + 0.5;
        const n = fbm(u * 8, v * 8, 8, 8, 4, 157);
        const peb = fbm(u * 60, v * 60, 60, 60, 2, 163);
        const tone = 0.78 + 0.3 * n + 0.12 * ripple + (peb - 0.5) * 0.16;
        o.r = 198 * tone;
        o.g = 166 * tone;
        o.b = 116 * tone;
        o.a = 1;
        o.h = 0.5 + (ripple - 0.5) * 0.35 + (n - 0.5) * 0.15;
        o.rough = clamp01(0.92 - 0.08 * peb);
        o.metal = 0;
        o.ao = 0.92 + 0.08 * ripple;
      });
      return finish(set, 1.1);
    });
  }
  G.sandSet = sandSet;

  /** 波纹铁皮墙（仓库与厂房外墙） */
  function corrugatedSet() {
    return cached('corr', () => {
      const S = 512;
      const set = bake(S, S, (u, v, o) => {
        const t = (u * 26) % 1;
        const rib = t < 0.2 ? t / 0.2 : t < 0.5 ? 1 : t < 0.7 ? 1 - (t - 0.5) / 0.2 : 0;
        const n = fbm(u * 9, v * 9, 9, 9, 4, 171);
        const rust = clamp01((n - 0.66) * 3.4);
        const base = 0.7 + 0.35 * n;
        let r = 168 * base;
        let g = 170 * base;
        let b = 168 * base;
        r = r * (1 - rust) + 128 * rust;
        g = g * (1 - rust) + 74 * rust;
        b = b * (1 - rust) + 40 * rust;
        o.r = r;
        o.g = g;
        o.b = b;
        o.a = 1;
        o.h = 0.1 + rib * 0.7;
        o.rough = clamp01(0.5 + 0.2 * n + rust * 0.35);
        o.metal = clamp01(0.55 - rust * 0.45);
        o.ao = 0.72 + rib * 0.28;
      });
      return finish(set, 2.4);
    });
  }
  G.corrugatedSet = corrugatedSet;

  /** 集装箱通用叠加层：波纹法线、污渍与锈迹（颜色层带透明度，按箱体颜色叠加） */
  function containerBase() {
    return cached('cbase', () => {
      const side = bake(512, 256, (u, v, o) => {
        const t = (u * 21) % 1;
        const rib = t < 0.18 ? t / 0.18 : t < 0.5 ? 1 : t < 0.68 ? 1 - (t - 0.5) / 0.18 : 0;
        const rail = v < 0.06 || v > 0.94;
        const n = fbm(u * 10, v * 5, 10, 5, 4, 3);
        const s = fbm(u * 48, v * 6, 48, 6, 3, 9);
        const low = clamp01((v - 0.72) * 3.6);
        const rust = clamp01(Math.max(0, s - 0.66) * 3.2 + low * Math.max(0, n - 0.52) * 1.8);
        o.h = rail ? 0.55 : 0.12 + rib * 0.72;
        o.ao = rail ? 1 : 0.7 + rib * 0.3;
        o.rough = clamp01(0.4 + 0.2 * n + rust * 0.4);
        o.metal = 0.4 * (1 - rust);
        if (rust > 0.03) {
          o.r = 98;
          o.g = 52;
          o.b = 27;
          o.a = Math.min(0.7, rust);
        } else {
          o.r = 14;
          o.g = 12;
          o.b = 10;
          o.a = Math.min(0.5, 0.1 + n * 0.35 + low * 0.22);
        }
      });
      const end = bake(256, 256, (u, v, o) => {
        const n = fbm(u * 5, v * 5, 5, 5, 4, 13);
        const s = fbm(u * 24, v * 4, 24, 4, 3, 17);
        const frame = u < 0.05 || u > 0.95 || v < 0.05 || v > 0.95;
        const mid = Math.abs(u - 0.5) < 0.012;
        const low = clamp01((v - 0.7) * 3.3);
        const rust = clamp01(Math.max(0, s - 0.66) * 3.2 + low * Math.max(0, n - 0.52) * 1.8);
        o.h = frame ? 0.75 : mid ? 0.15 : 0.45 + (n - 0.5) * 0.05;
        o.ao = mid ? 0.5 : 1;
        o.rough = clamp01(0.42 + 0.2 * n + rust * 0.4);
        o.metal = 0.4 * (1 - rust);
        if (rust > 0.03) {
          o.r = 98;
          o.g = 52;
          o.b = 27;
          o.a = Math.min(0.88, rust);
        } else {
          o.r = 14;
          o.g = 12;
          o.b = 10;
          o.a = Math.min(0.55, 0.1 + n * 0.35 + low * 0.25);
        }
      });
      // 门锁杆、把手、铰链
      const eg = end.cg;
      const eh = end.hg;
      [0.2, 0.38, 0.62, 0.8].forEach((x) => {
        const px = x * 256;
        eg.fillStyle = 'rgba(0,0,0,0.3)';
        eg.fillRect(px - 5, 14, 10, 228);
        eg.fillStyle = 'rgba(255,255,255,0.2)';
        eg.fillRect(px - 1, 14, 2, 228);
        eh.fillStyle = 'rgb(232,232,232)';
        eh.fillRect(px - 3, 14, 6, 228);
        eg.fillStyle = 'rgba(0,0,0,0.38)';
        eg.fillRect(px - 15, 116, 30, 9);
        eh.fillStyle = 'rgb(240,240,240)';
        eh.fillRect(px - 15, 116, 30, 9);
      });
      const top = bake(256, 256, (u, v, o) => {
        const t = (u * 8) % 1;
        const rib = t < 0.2 ? t / 0.2 : t < 0.5 ? 1 : t < 0.7 ? 1 - (t - 0.5) / 0.2 : 0;
        const n = fbm(u * 6, v * 6, 6, 6, 4, 23);
        const rust = clamp01((n - 0.62) * 3);
        o.h = 0.15 + rib * 0.6;
        o.ao = 0.7 + rib * 0.3;
        o.rough = 0.55 + 0.25 * n + rust * 0.2;
        o.metal = 0.35 * (1 - rust);
        if (rust > 0.03) {
          o.r = 92;
          o.g = 50;
          o.b = 28;
          o.a = Math.min(0.6, rust);
        } else {
          o.r = 10;
          o.g = 10;
          o.b = 10;
          o.a = 0.08 + n * 0.22;
        }
      });
      const part = (set, strength) => ({
        raw: set,
        normal: G.normalFromHeight(set.hgt, strength),
        orm: tex(set.orm, false),
      });
      return { side: part(side, 2.6), end: part(end, 2.0), top: part(top, 2.2) };
    });
  }

  /** 指定箱体颜色的三套材质（侧板 / 箱门 / 顶面） */
  G.containerMats = function (hex) {
    return cached('cm' + hex, () => {
      const b = containerBase();
      const paint = (raw) => {
        const c = mkCanvas(raw.w, raw.h);
        const g = c.getContext('2d');
        g.fillStyle = hex;
        g.fillRect(0, 0, raw.w, raw.h);
        g.drawImage(raw.col, 0, 0);
        return tex(c, true);
      };
      const mk = (p) =>
        new THREE.MeshStandardMaterial({
          map: paint(p.raw),
          normalMap: p.normal,
          roughnessMap: p.orm,
          metalnessMap: p.orm,
          aoMap: p.orm,
          roughness: 1,
          metalness: 1,
        });
      return { side: mk(b.side), end: mk(b.end), top: mk(b.top) };
    });
  };

  /** 集装箱喷字（透明底贴花） */
  G.logoTexture = function (text, sub, color) {
    return cached('logo' + text + sub + color, () => {
      const c = mkCanvas(512, 160);
      const g = c.getContext('2d');
      g.fillStyle = color || '#eef0f2';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 84px "Arial Black", "Microsoft YaHei", sans-serif';
      const tw = g.measureText(text).width;
      if (tw > 470) g.font = '900 ' + Math.floor((84 * 470) / tw) + 'px "Arial Black", "Microsoft YaHei", sans-serif';
      g.fillText(text, 256, 62);
      g.font = '700 22px Arial, "Microsoft YaHei", sans-serif';
      g.fillText(sub, 256, 128);
      const t = tex(c, true);
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    });
  };

  /** 甲板警示条纹 */
  G.hazardTexture = function () {
    return cached('hazard', () => {
      const c = mkCanvas(256, 32);
      const g = c.getContext('2d');
      g.fillStyle = '#d9a514';
      g.fillRect(0, 0, 256, 32);
      g.fillStyle = '#16181a';
      for (let x = -32; x < 288; x += 64) {
        g.beginPath();
        g.moveTo(x, 32);
        g.lineTo(x + 32, 32);
        g.lineTo(x + 64, 0);
        g.lineTo(x + 32, 0);
        g.closePath();
        g.fill();
      }
      // 磨损
      for (let i = 0; i < 500; i++) {
        g.fillStyle = 'rgba(60,64,68,' + Math.random() * 0.5 + ')';
        g.fillRect(Math.random() * 256, Math.random() * 32, 1 + Math.random() * 5, 1 + Math.random() * 2);
      }
      return tex(c, true);
    });
  };

  /** 海面法线 */
  G.waterNormal = function () {
    return cached('water', () => {
      const set = bake(256, 256, (u, v, o) => {
        o.h = fbm(u * 6, v * 6, 6, 6, 4, 91);
      });
      return G.normalFromHeight(set.hgt, 3.0);
    });
  };

  /* ================= 枪械与角色材质 ================= */

  function gunRough() {
    return cached('gunRough', () => {
      const set = bake(128, 128, (u, v, o) => {
        const n = fbm(u * 8, v * 8, 8, 8, 4, 101);
        o.rough = clamp01(0.55 + 0.45 * n);
        o.metal = 1;
        o.ao = 1;
        o.h = n;
      });
      return { orm: tex(set.orm, false), normal: G.normalFromHeight(set.hgt, 0.6) };
    });
  }

  function gunWood() {
    return cached('gunWood', () => {
      const set = bake(128, 128, (u, v, o) => {
        const gr = fbm(u * 2, v * 24, 2, 24, 4, 111);
        const tone = 0.7 + 0.5 * gr;
        o.r = 132 * tone;
        o.g = 78 * tone;
        o.b = 38 * tone;
        o.a = 1;
        o.h = 0.5 + (gr - 0.5) * 0.3;
        o.rough = 0.45 + 0.25 * gr;
        o.metal = 0;
        o.ao = 1;
      });
      return finish(set, 1.2);
    });
  }

  /** 织物：只提供法线与粗糙度，颜色由材质决定 */
  G.fabric = function () {
    return cached('fabric', () => {
      const set = bake(128, 128, (u, v, o) => {
        const w = 0.5 + 0.25 * Math.sin(u * Math.PI * 64) * Math.sin(v * Math.PI * 64);
        const n = fbm(u * 8, v * 8, 8, 8, 3, 121);
        o.h = w * 0.6 + n * 0.4;
        o.rough = 0.75 + 0.2 * n;
        o.metal = 0;
        o.ao = 0.8 + 0.2 * w;
      });
      return { normal: G.normalFromHeight(set.hgt, 1.5), orm: tex(set.orm, false) };
    });
  };

  /**
   * 迷彩布料：多尺度色块（近似 multicam 的亮/中/暗三档）+ 织物颗粒。
   * 返回 { map }，颜色写在贴图里，材质 color 用白色，方便同一张贴图换 repeat 复用。
   */
  G.camo = function () {
    return cached('camo', () => {
      const set = bake(256, 256, (u, v, o, x, y) => {
        const big = fbm(u * 9, v * 9, 9, 9, 4, 77);
        const mid = fbm(u * 21, v * 21, 21, 21, 3, 91);
        const n = big * 0.72 + mid * 0.28;
        // 三档底色：对比压得很低，只做微妙的斑块，不做大花格
        let r = 0x45;
        let g = 0x49;
        let b = 0x3e;
        if (n > 0.545) {
          r = 0x54;
          g = 0x57;
          b = 0x49;
        } else if (n < 0.455) {
          r = 0x36;
          g = 0x3a;
          b = 0x31;
        }
        // 稀疏深色斑点，打散大块色域的机械感
        if (hash2(Math.floor(u * 200), Math.floor(v * 200), 13) > 0.992) {
          r = 0x2b;
          g = 0x2e;
          b = 0x28;
        }
        const grain = 0.95 + 0.1 * hash2(x, y, 7);
        o.r = r * grain;
        o.g = g * grain;
        o.b = b * grain;
        o.a = 1;
        o.h = 0.5 + (mid - 0.5) * 0.12;
        o.rough = 0.94;
        o.metal = 0;
        o.ao = 1;
      });
      const map = tex(set.col, true);
      map.repeat.set(3.2, 2.8);
      return { map: map };
    });
  };

  function gunMats() {
    return cached('gunMats', () => {
      const gr = gunRough();
      const wd = gunWood();
      const std = (o) => new THREE.MeshStandardMaterial(o);
      const ns = (v) => new THREE.Vector2(v, v);
      return {
        steel: std({ color: 0x3a3d42, metalness: 1, roughness: 0.62, roughnessMap: gr.orm, metalnessMap: gr.orm, normalMap: gr.normal, normalScale: ns(0.25) }),
        dark: std({ color: 0x1d1f22, metalness: 1, roughness: 0.78, roughnessMap: gr.orm, metalnessMap: gr.orm }),
        polymer: std({ color: 0x1b1c1f, metalness: 0.05, roughness: 0.6 }),
        wood: std({ map: wd.map, normalMap: wd.normal, roughnessMap: wd.orm, roughness: 1, metalness: 0 }),
        green: std({ color: 0x35452f, metalness: 0.3, roughness: 0.62, roughnessMap: gr.orm }),
        lens: std({ color: 0x06121c, metalness: 1, roughness: 0.06, envMapIntensity: 1.6 }),
        brass: std({ color: 0xc8a04a, metalness: 1, roughness: 0.32 }),
        flesh: std({ color: 0x8f3028, metalness: 0.05, roughness: 0.78 }),
      };
    });
  }
  G.gunMats = gunMats;

  /* ---------- 新增枪械的程序化外形参数 ---------- */
  const EXTRA_GUNS = {
    scar: { body: 0.36, fore: 0.22, barrel: 0.30, r: 0.011, stock: 'std', optic: 'rail', mag: 'box', magSize: [0.034, 0.15, 0.07], handZ: -0.29, muzzleZ: -0.65, accent: 'polymer', extras: ['laser'] },
    g3: { body: 0.40, fore: 0.24, barrel: 0.30, r: 0.011, stock: 'std', optic: 'iron', mag: 'box', magSize: [0.032, 0.18, 0.065], handZ: -0.32, muzzleZ: -0.70, accent: 'polymer', extras: ['ribbed'] },
    m24: { body: 0.46, fore: 0.30, barrel: 0.42, r: 0.0105, stock: 'skeleton', optic: 'scope', mag: 'box', magSize: [0.030, 0.08, 0.075], handZ: -0.35, muzzleZ: -0.88, accent: 'green', extras: ['bolt'] },
    barrett: { body: 0.52, fore: 0.32, barrel: 0.50, r: 0.014, stock: 'std', optic: 'scope', mag: 'box', magSize: [0.050, 0.12, 0.10], handZ: -0.40, muzzleZ: -1.02, accent: 'green', extras: ['brake', 'bipod'] },
    ump45: { body: 0.30, fore: 0.14, barrel: 0.18, r: 0.010, stock: 'compact', optic: 'iron', mag: 'long', magSize: [0.036, 0.20, 0.055], handZ: -0.18, muzzleZ: -0.43, accent: 'polymer', extras: ['ribbed'] },
    p90: { body: 0.38, fore: 0.20, barrel: 0.18, r: 0.009, stock: 'bullpup', optic: 'red', mag: 'box', magSize: [0.050, 0.08, 0.16], handZ: -0.20, muzzleZ: -0.52, accent: 'polymer', extras: ['topLoad'] },
    deagle: { body: 0.22, fore: 0.0, barrel: 0.20, r: 0.012, stock: 'none', optic: 'iron', mag: 'box', magSize: [0.028, 0.105, 0.042], handZ: -0.02, muzzleZ: -0.27, accent: 'steel', extras: [] },
    usp: { body: 0.20, fore: 0.0, barrel: 0.15, r: 0.009, stock: 'none', optic: 'iron', mag: 'box', magSize: [0.026, 0.09, 0.04], handZ: -0.01, muzzleZ: -0.22, accent: 'polymer', extras: [] },
    aa12: { body: 0.42, fore: 0.28, barrel: 0.38, r: 0.016, stock: 'compact', optic: 'iron', mag: 'drum', magSize: [0.11, 0.11, 0.13], handZ: -0.34, muzzleZ: -0.76, accent: 'polymer', extras: ['bipod'] },
    spas12: { body: 0.38, fore: 0.30, barrel: 0.42, r: 0.015, stock: 'std', optic: 'iron', mag: 'box', magSize: [0.035, 0.09, 0.075], handZ: -0.36, muzzleZ: -0.80, accent: 'wood', extras: ['ribbed'] },
    sks: { body: 0.40, fore: 0.26, barrel: 0.36, r: 0.011, stock: 'wood', optic: 'iron', mag: 'box', magSize: [0.034, 0.10, 0.07], handZ: -0.32, muzzleZ: -0.74, accent: 'wood', extras: ['bayonet'] },
    qbu: { body: 0.42, fore: 0.28, barrel: 0.40, r: 0.011, stock: 'skeleton', optic: 'scope', mag: 'box', magSize: [0.032, 0.11, 0.07], handZ: -0.34, muzzleZ: -0.80, accent: 'polymer', extras: ['bipod'] },
    rpk: { body: 0.42, fore: 0.28, barrel: 0.40, r: 0.012, stock: 'std', optic: 'iron', mag: 'drum', magSize: [0.10, 0.12, 0.13], handZ: -0.33, muzzleZ: -0.78, accent: 'green', extras: ['bipod'] },
    mg4: { body: 0.46, fore: 0.30, barrel: 0.42, r: 0.012, stock: 'folding', optic: 'red', mag: 'box', magSize: [0.10, 0.12, 0.15], handZ: -0.36, muzzleZ: -0.84, accent: 'green', extras: ['bipod', 'carry'] },
    m110: { body: 0.44, fore: 0.30, barrel: 0.40, r: 0.011, stock: 'skeleton', optic: 'scope', mag: 'box', magSize: [0.034, 0.13, 0.07], handZ: -0.34, muzzleZ: -0.80, accent: 'green', extras: ['suppressor'] },
    psg1: { body: 0.44, fore: 0.26, barrel: 0.42, r: 0.0105, stock: 'skeleton', optic: 'scope', mag: 'box', magSize: [0.032, 0.11, 0.07], handZ: -0.32, muzzleZ: -0.82, accent: 'polymer', extras: [] },
  };

  /** 按参数表生成差异化枪模：每把枪的外形由机匣、枪管、枪托、弹匣、瞄具与附件组合而成 */
  function buildExtraGun(id, g, M, rb, cylZ, hi, seg) {
    const p = EXTRA_GUNS[id];
    if (!p) return null;
    const mat = M[p.accent] || M.polymer;
    const bodyZ = -p.body * 0.05;
    g.add(rb(0.05, 0.075, p.body, M.steel, 0, 0, bodyZ));
    g.add(rb(0.044, 0.022, p.body * 0.82, M.dark, 0, 0.047, bodyZ, { r: 0.006 }));
    if (p.fore > 0) {
      const foreZ = -(p.body * 0.5 + p.fore * 0.5 - 0.04);
      g.add(rb(0.048, 0.055, p.fore, mat, 0, -0.005, foreZ));
    }
    const barrelStart = -(p.body * 0.5 + p.fore - 0.04);
    g.add(cylZ(p.r, p.r * 0.92, p.barrel, M.steel, 0, 0.012, barrelStart - p.barrel * 0.5, seg));
    g.add(cylZ(p.r * 1.45, p.r * 1.3, 0.05, M.dark, 0, 0.012, p.muzzleZ + 0.025, seg));

    const stockZ = p.body * 0.5 + 0.12;
    if (p.stock === 'std') {
      g.add(rb(0.045, 0.085, 0.26, mat, 0, -0.02, stockZ, { rx: -0.06 }));
      g.add(rb(0.042, 0.1, 0.045, mat, 0, -0.085, 0.08, { rx: 0.3 }));
    } else if (p.stock === 'wood') {
      g.add(rb(0.05, 0.095, 0.3, M.wood, 0, -0.02, stockZ, { rx: -0.08 }));
      g.add(rb(0.04, 0.1, 0.045, M.wood, 0, -0.085, 0.08, { rx: 0.3 }));
    } else if (p.stock === 'compact') {
      g.add(rb(0.04, 0.07, 0.18, mat, 0, -0.015, stockZ - 0.04, { rx: -0.05 }));
      g.add(rb(0.038, 0.1, 0.045, mat, 0, -0.085, 0.07, { rx: 0.3 }));
    } else if (p.stock === 'skeleton') {
      g.add(rb(0.02, 0.07, 0.26, mat, 0, 0.02, stockZ, { rx: -0.03 }));
      g.add(rb(0.04, 0.09, 0.03, mat, 0, -0.03, stockZ + 0.13));
      g.add(rb(0.038, 0.1, 0.045, mat, 0, -0.085, 0.08, { rx: 0.3 }));
    } else if (p.stock === 'folding') {
      g.add(cylZ(0.006, 0.006, 0.26, M.steel, 0.025, 0.02, stockZ, 6));
      g.add(cylZ(0.006, 0.006, 0.26, M.steel, -0.025, 0.02, stockZ, 6));
      g.add(rb(0.04, 0.09, 0.03, mat, 0, 0.02, stockZ + 0.13));
      g.add(rb(0.038, 0.1, 0.045, mat, 0, -0.085, 0.08, { rx: 0.3 }));
    } else if (p.stock === 'bullpup') {
      g.add(rb(0.05, 0.07, 0.18, mat, 0, -0.012, p.body * 0.5 + 0.05));
      g.add(rb(0.038, 0.1, 0.045, mat, 0, -0.085, 0.16, { rx: 0.3 }));
    } else {
      g.add(rb(0.034, 0.115, 0.05, mat, 0, -0.085, 0.05, { rx: 0.22 }));
    }

    const mw = p.magSize[0];
    const mh = p.magSize[1];
    const md = p.magSize[2];
    const mag = new THREE.Group();
    mag.position.set(0, -0.045, -p.body * 0.2);
    if (p.mag === 'drum') {
      mag.add(rb(mw, mh, md, M.green, 0, -mh * 0.5, 0, { r: 0.02 }));
      mag.add(rb(mw * 0.7, mh * 0.5, md * 0.8, M.dark, 0, -mh * 0.2, 0));
    } else if (p.mag === 'long') {
      mag.add(rb(mw, mh, md, M.steel, 0, -mh * 0.5, 0, { rx: -0.12 }));
    } else {
      mag.add(rb(mw, mh, md, M.steel, 0, -mh * 0.5, 0, { rx: p.stock === 'none' ? 0.22 : -0.08 }));
    }
    g.add(mag);

    if (p.optic === 'scope') {
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.055, -0.12));
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.055, 0.03));
      g.add(cylZ(0.022, 0.022, 0.28, M.dark, 0, 0.085, -0.06, seg));
      g.add(cylZ(0.028, 0.026, 0.07, M.dark, 0, 0.085, -0.23, seg));
      g.add(cylZ(0.024, 0.024, 0.004, M.lens, 0, 0.085, -0.268, seg));
    } else if (p.optic === 'red') {
      g.add(rb(0.024, 0.032, 0.06, M.dark, 0, 0.072, -0.05, { r: 0.008 }));
      g.add(rb(0.016, 0.016, 0.008, M.lens, 0, 0.072, -0.084));
    } else if (p.optic === 'rail') {
      g.add(rb(0.022, 0.012, 0.18, M.dark, 0, 0.058, -0.06));
      g.add(rb(0.008, 0.04, 0.012, M.dark, 0, 0.075, -0.13));
    } else if (p.optic === 'iron') {
      g.add(rb(0.01, 0.035, 0.012, M.dark, 0, 0.06, -0.14));
      g.add(rb(0.012, 0.028, 0.012, M.dark, 0, 0.058, 0.06));
    }
    if (p.extras.indexOf('bipod') >= 0) {
      g.add(capsule(new THREE.Vector3(0.03, -0.02, p.muzzleZ + 0.22), new THREE.Vector3(0.07, -0.17, p.muzzleZ + 0.28), 0.005, M.steel, 6));
      g.add(capsule(new THREE.Vector3(-0.03, -0.02, p.muzzleZ + 0.22), new THREE.Vector3(-0.07, -0.17, p.muzzleZ + 0.28), 0.005, M.steel, 6));
    }
    if (p.extras.indexOf('ribbed') >= 0) {
      for (let i = 0; i < 3; i++) g.add(rb(0.052, 0.006, 0.022, M.dark, 0, 0.025, -0.16 - i * 0.07));
    }
    if (p.extras.indexOf('laser') >= 0) g.add(rb(0.02, 0.018, 0.06, M.dark, 0.04, 0.01, -0.18, { r: 0.006 }));
    if (p.extras.indexOf('bolt') >= 0) {
      g.add(cylZ(0.008, 0.008, 0.08, M.steel, 0.04, 0.015, -0.02, 8));
      g.add(rb(0.012, 0.03, 0.012, M.dark, 0.04, 0.015, 0.03));
    }
    if (p.extras.indexOf('brake') >= 0) g.add(cylZ(p.r * 1.8, p.r * 1.8, 0.09, M.steel, 0, 0.012, p.muzzleZ - 0.02, seg));
    if (p.extras.indexOf('topLoad') >= 0) g.add(rb(0.04, 0.02, 0.2, mat, 0, 0.055, -0.18));
    if (p.extras.indexOf('bayonet') >= 0) g.add(rb(0.008, 0.008, 0.18, M.steel, 0, -0.018, p.muzzleZ + 0.08));
    if (p.extras.indexOf('suppressor') >= 0) g.add(cylZ(p.r * 1.6, p.r * 1.6, 0.18, M.dark, 0, 0.012, p.muzzleZ - 0.09, seg));
    if (p.extras.indexOf('carry') >= 0) g.add(rb(0.02, 0.025, 0.24, M.dark, 0, 0.075, -0.18, { r: 0.006 }));

    return { mag: mag, muzzle: new THREE.Vector3(0, 0.012, p.muzzleZ), handZ: p.handZ };
  }

  /* ---------- C4 与安放点 ---------- */
  /** C4 炸药包：黑色箱体 + 红色指示灯 + 屏幕 + 天线，返回 { group, led } */
  G.buildC4 = function () {
    const M = gunMats();
    const g = new THREE.Group();
    const body = rbox(0.26, 0.1, 0.18, M.dark, 0, 0.05, 0, { r: 0.02 });
    body.castShadow = true;
    g.add(body);
    g.add(rbox(0.2, 0.02, 0.13, M.green, 0, 0.105, 0, { r: 0.008 }));
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0xff2010, emissiveIntensity: 2.4, roughness: 0.4 })
    );
    led.position.set(0.08, 0.12, 0.05);
    g.add(led);
    g.add(rbox(0.08, 0.05, 0.012, M.polymer, -0.06, 0.11, 0.04, { r: 0.005 }));
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.16, 6), M.steel);
    ant.position.set(-0.1, 0.13, -0.05);
    ant.rotation.z = 0.35;
    g.add(ant);
    return { group: g, led: led };
  };

  /** 安放点标记：地面光环 + 半透明光柱 */
  G.buildSiteMarker = function (radius) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.84, radius, 48),
      new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(ring);
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, 3.4, 28, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide })
    );
    column.position.y = 1.7;
    g.add(column);
    return { group: g, ring: ring, column: column };
  };

  /* ---------- 几何体小工具 ---------- */
  function rbox(w, h, d, mat, x, y, z, o) {
    o = o || {};
    const r = o.r !== undefined ? o.r : Math.min(w, h, d) * 0.3;
    const m = new THREE.Mesh(new THREE.RoundedBoxGeometry(w, h, d, o.seg || 2, r), mat);
    m.position.set(x, y, z);
    if (o.rx) m.rotation.x = o.rx;
    if (o.ry) m.rotation.y = o.ry;
    if (o.rz) m.rotation.z = o.rz;
    if (o.shadow) m.castShadow = true;
    return m;
  }
  G.rbox = rbox;
  G.rboxGeo = function (w, h, d, r) {
    return new THREE.RoundedBoxGeometry(w, h, d, 2, r);
  };

  /** 沿 Z 轴的圆柱：rBack 为 +Z（枪托侧）半径，rFront 为 -Z（枪口侧）半径 */
  function cylZ(rBack, rFront, len, mat, x, y, z, seg) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rBack, rFront, len, seg || 12), mat);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    return m;
  }
  G.cylZ = cylZ;

  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  /** 从 a 到 b 的胶囊体（手臂、腿等肢体） */
  function capsule(a, b, r, mat, seg) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, seg || 10), mat);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(Y_AXIS, dir.normalize());
    return m;
  }
  G.capsule = capsule;

  /* ================= 枪械模型 ================= */
  /**
   * 构建枪械模型（枪口朝 -Z）。lod>0 为第一人称精细模型，lod=0 为第三人称简化模型。
   * 返回 { group, muzzle: Vector3, mag: Group, handZ }
   */
  const buildGunProcedural = function (id, lod) {
    const M = gunMats();
    const hi = lod > 0;
    const seg = hi ? 14 : 6;
    const bseg = hi ? 2 : 1;
    const g = new THREE.Group();
    const rb = (w, h, d, mat, x, y, z, o) => {
      o = o || {};
      o.seg = bseg;
      return rbox(w, h, d, mat, x, y, z, o);
    };
    /** 近战刀身：侧面轮廓（x 沿刀长、y 为高度）拉伸成带刃口倒角的薄片，刀尖朝 -Z */
    const blade = (pts, th, mat, x, y, z) => {
      const sh = new THREE.Shape();
      pts.forEach((p, i) => (i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])));
      const geo = new THREE.ExtrudeGeometry(sh, {
        depth: th * 0.3,
        bevelEnabled: true,
        bevelThickness: th * 0.35,
        bevelSize: th,
        bevelOffset: -th,
        bevelSegments: 1,
      });
      geo.translate(0, 0, -th * 0.15);
      const m = new THREE.Mesh(geo, mat);
      m.rotation.y = Math.PI / 2;
      m.position.set(x, y, z);
      return m;
    };
    let mag;
    let muzzle;
    let handZ;
    if (id === 'ak47') {
      g.add(rb(0.05, 0.07, 0.34, M.steel, 0, 0, -0.02));
      g.add(rb(0.046, 0.022, 0.3, M.dark, 0, 0.044, -0.02, { r: 0.008 }));
      g.add(rb(0.054, 0.058, 0.22, M.wood, 0, -0.004, -0.3));
      g.add(rb(0.046, 0.03, 0.2, M.wood, 0, 0.038, -0.3, { r: 0.012 }));
      g.add(cylZ(0.011, 0.011, 0.24, M.steel, 0, 0.045, -0.34, seg));
      g.add(cylZ(0.0095, 0.0085, 0.36, M.steel, 0, 0.012, -0.5, seg));
      g.add(cylZ(0.013, 0.013, 0.04, M.dark, 0, 0.012, -0.685, seg));
      g.add(rb(0.008, 0.045, 0.012, M.dark, 0, 0.05, -0.63));
      g.add(rb(0.022, 0.02, 0.03, M.dark, 0, 0.062, -0.02));
      g.add(rb(0.042, 0.075, 0.26, M.wood, 0, -0.028, 0.27, { rx: -0.08 }));
      g.add(rb(0.04, 0.11, 0.05, M.wood, 0, -0.085, 0.06, { rx: 0.3 }));
      g.add(cylZ(0.006, 0.006, 0.03, M.steel, 0.03, 0.02, -0.05, 6));
      mag = new THREE.Group();
      mag.position.set(0, -0.04, -0.075);
      mag.add(rb(0.034, 0.11, 0.07, M.steel, 0, -0.05, -0.012, { rx: -0.25 }));
      mag.add(rb(0.034, 0.1, 0.068, M.steel, 0, -0.13, -0.045, { rx: -0.5 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.012, -0.71);
      handZ = -0.3;
    } else if (id === 'm4a1') {
      g.add(rb(0.05, 0.05, 0.2, M.steel, 0, 0.018, 0));
      g.add(rb(0.046, 0.05, 0.18, M.dark, 0, -0.025, 0.01));
      g.add(rb(0.02, 0.012, 0.46, M.dark, 0, 0.05, -0.12, { r: 0.003 }));
      g.add(rb(0.052, 0.055, 0.24, M.polymer, 0, 0.005, -0.27));
      g.add(cylZ(0.009, 0.009, 0.2, M.steel, 0, 0.005, -0.49, seg));
      g.add(cylZ(0.012, 0.012, 0.05, M.dark, 0, 0.005, -0.6, seg));
      g.add(rb(0.012, 0.06, 0.012, M.dark, 0, 0.045, -0.37));
      g.add(rb(0.02, 0.035, 0.12, M.dark, 0, 0.06, 0.02, { r: 0.008 }));
      g.add(cylZ(0.014, 0.014, 0.2, M.dark, 0, 0, 0.2, seg));
      g.add(rb(0.045, 0.075, 0.12, M.polymer, 0, -0.012, 0.3));
      g.add(rb(0.038, 0.1, 0.045, M.polymer, 0, -0.085, 0.07, { rx: 0.3 }));
      mag = new THREE.Group();
      mag.position.set(0, -0.05, -0.06);
      mag.add(rb(0.032, 0.15, 0.065, M.steel, 0, -0.07, -0.01, { rx: -0.15 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.005, -0.63);
      handZ = -0.27;
    } else if (id === 'awm') {
      g.add(rb(0.055, 0.08, 0.5, M.green, 0, 0, -0.05));
      g.add(cylZ(0.012, 0.0105, 0.52, M.steel, 0, 0.01, -0.56, seg));
      g.add(rb(0.036, 0.03, 0.06, M.dark, 0, 0.01, -0.83));
      g.add(rb(0.05, 0.1, 0.3, M.green, 0, -0.02, 0.34));
      g.add(cylZ(0.027, 0.027, 0.3, M.dark, 0, 0.078, -0.08, seg));
      g.add(cylZ(0.03, 0.037, 0.08, M.dark, 0, 0.078, -0.27, seg));
      g.add(cylZ(0.032, 0.027, 0.06, M.dark, 0, 0.078, 0.09, seg));
      g.add(cylZ(0.034, 0.034, 0.004, M.lens, 0, 0.078, -0.306, seg));
      g.add(cylZ(0.028, 0.028, 0.004, M.lens, 0, 0.078, 0.121, seg));
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.022, 10), M.dark);
      turret.position.set(0, 0.112, -0.08);
      const turret2 = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.022, 10), M.dark);
      turret2.rotation.z = Math.PI / 2;
      turret2.position.set(0.034, 0.078, -0.08);
      g.add(turret, turret2);
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.05, -0.02));
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.05, -0.16));
      g.add(cylZ(0.006, 0.006, 0.05, M.steel, 0.04, 0.02, 0.08, 6));
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), M.polymer);
      knob.position.set(0.068, 0.02, 0.08);
      g.add(knob);
      mag = new THREE.Group();
      mag.position.set(0, -0.03, -0.05);
      mag.add(rb(0.035, 0.08, 0.09, M.steel, 0, -0.04, 0));
      g.add(mag);
      g.add(rb(0.038, 0.1, 0.045, M.green, 0, -0.085, 0.1, { rx: 0.3 }));
      muzzle = new THREE.Vector3(0, 0.01, -0.87);
      handZ = -0.3;
    } else if (id === 'mp5') {
      g.add(rb(0.045, 0.075, 0.26, M.steel, 0, 0, -0.02));
      g.add(rb(0.05, 0.05, 0.14, M.polymer, 0, -0.01, -0.21));
      g.add(cylZ(0.009, 0.009, 0.1, M.steel, 0, 0.005, -0.33, seg));
      g.add(rb(0.012, 0.03, 0.012, M.dark, 0, 0.05, -0.33));
      g.add(rb(0.02, 0.025, 0.03, M.dark, 0, 0.05, 0.06));
      g.add(cylZ(0.006, 0.006, 0.2, M.steel, 0.02, 0, 0.22, 6));
      g.add(cylZ(0.006, 0.006, 0.2, M.steel, -0.02, 0, 0.22, 6));
      g.add(rb(0.035, 0.05, 0.03, M.polymer, 0, -0.01, 0.33));
      g.add(rb(0.036, 0.095, 0.045, M.polymer, 0, -0.08, 0.06, { rx: 0.3 }));
      mag = new THREE.Group();
      mag.position.set(0, -0.04, -0.07);
      mag.add(rb(0.028, 0.17, 0.045, M.steel, 0, -0.08, -0.01, { rx: -0.2 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.005, -0.4);
      handZ = -0.21;
    } else if (id === 'g18') {
      // 手枪：套筒 + 套筒座 + 握把
      g.add(rb(0.034, 0.048, 0.2, M.steel, 0, 0.022, -0.05));
      g.add(rb(0.03, 0.03, 0.18, M.polymer, 0, -0.012, -0.04));
      g.add(cylZ(0.007, 0.007, 0.03, M.dark, 0, 0.022, -0.16, seg));
      g.add(rb(0.008, 0.012, 0.012, M.dark, 0, 0.05, -0.135));
      g.add(rb(0.022, 0.014, 0.014, M.dark, 0, 0.05, 0.04));
      g.add(rb(0.012, 0.03, 0.06, M.polymer, 0, -0.036, -0.005));
      g.add(rb(0.034, 0.115, 0.048, M.polymer, 0, -0.08, 0.045, { rx: 0.22 }));
      mag = new THREE.Group();
      mag.position.set(0, -0.055, 0.048);
      mag.add(rb(0.026, 0.1, 0.036, M.steel, 0, -0.045, 0.004, { rx: 0.22 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.022, -0.18);
      handZ = -0.02;
    } else if (id === 'm870') {
      // 霰弹枪：机匣 + 枪管 + 弹仓管 + 护木 + 枪托
      g.add(rb(0.05, 0.072, 0.3, M.steel, 0, 0, 0));
      g.add(cylZ(0.013, 0.013, 0.5, M.steel, 0, 0.022, -0.4, seg));
      g.add(cylZ(0.012, 0.012, 0.38, M.dark, 0, -0.024, -0.35, seg));
      g.add(rb(0.054, 0.052, 0.17, M.wood, 0, -0.024, -0.36));
      g.add(rb(0.044, 0.088, 0.3, M.wood, 0, -0.032, 0.3, { rx: -0.1 }));
      g.add(rb(0.04, 0.1, 0.05, M.wood, 0, -0.085, 0.1, { rx: 0.3 }));
      g.add(rb(0.009, 0.015, 0.013, M.dark, 0, 0.043, -0.63));
      mag = new THREE.Group();
      mag.position.set(0, -0.03, -0.06);
      mag.add(rb(0.022, 0.022, 0.09, M.dark, 0, -0.022, -0.01));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.022, -0.66);
      handZ = -0.36;
    } else if (id === 'vector') {
      // 冲锋枪：上机匣 + 导轨光学座 + 前握把 + 折叠托
      g.add(rb(0.046, 0.07, 0.26, M.polymer, 0, 0.01, -0.02));
      g.add(rb(0.04, 0.05, 0.2, M.dark, 0, -0.042, 0.0));
      g.add(rb(0.03, 0.032, 0.11, M.dark, 0, 0.032, -0.2));
      g.add(cylZ(0.008, 0.008, 0.1, M.steel, 0, 0.006, -0.3, seg));
      g.add(cylZ(0.013, 0.013, 0.07, M.dark, 0, 0.006, -0.36, seg));
      g.add(rb(0.022, 0.03, 0.1, M.dark, 0, 0.062, 0.0, { r: 0.008 }));
      g.add(rb(0.028, 0.05, 0.032, M.dark, 0, 0.082, -0.02));
      g.add(rb(0.03, 0.048, 0.2, M.polymer, 0, 0.0, 0.24));
      g.add(rb(0.038, 0.1, 0.046, M.polymer, 0, -0.085, 0.07, { rx: 0.3 }));
      mag = new THREE.Group();
      mag.position.set(0, -0.05, -0.09);
      mag.add(rb(0.028, 0.19, 0.042, M.steel, 0, -0.09, 0, { rx: 0.06 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.006, -0.4);
      handZ = -0.2;
    } else if (id === 'mk14') {
      // 精确射手步枪：胡桃木护木 + 长枪管 + 瞄准镜
      g.add(rb(0.05, 0.07, 0.4, M.steel, 0, 0, -0.02));
      g.add(rb(0.048, 0.05, 0.26, M.wood, 0, -0.004, -0.33));
      g.add(cylZ(0.0105, 0.009, 0.36, M.steel, 0, 0.01, -0.62, seg));
      g.add(cylZ(0.014, 0.014, 0.05, M.dark, 0, 0.01, -0.8, seg));
      g.add(rb(0.008, 0.04, 0.012, M.dark, 0, 0.05, -0.76));
      g.add(rb(0.044, 0.082, 0.28, M.wood, 0, -0.028, 0.32, { rx: -0.08 }));
      g.add(rb(0.04, 0.1, 0.05, M.wood, 0, -0.085, 0.08, { rx: 0.3 }));
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.05, -0.17));
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.05, -0.02));
      g.add(cylZ(0.02, 0.02, 0.24, M.dark, 0, 0.085, -0.09, seg));
      g.add(cylZ(0.026, 0.024, 0.06, M.dark, 0, 0.085, -0.23, seg));
      g.add(cylZ(0.024, 0.022, 0.05, M.dark, 0, 0.085, 0.05, seg));
      g.add(cylZ(0.023, 0.023, 0.004, M.lens, 0, 0.085, -0.262, seg));
      g.add(cylZ(0.021, 0.021, 0.004, M.lens, 0, 0.085, 0.077, seg));
      mag = new THREE.Group();
      mag.position.set(0, -0.04, -0.07);
      mag.add(rb(0.034, 0.1, 0.075, M.steel, 0, -0.05, -0.005, { rx: -0.15 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.01, -0.83);
      handZ = -0.33;
    } else if (id === 'm249') {
      // 轻机枪：长机匣 + 提把 + 两脚架 + 弹箱
      g.add(rb(0.055, 0.08, 0.42, M.steel, 0, 0, -0.02));
      g.add(rb(0.05, 0.03, 0.3, M.dark, 0, 0.05, -0.06, { r: 0.008 }));
      g.add(rb(0.05, 0.058, 0.2, M.polymer, 0, 0.0, -0.33));
      g.add(cylZ(0.012, 0.011, 0.4, M.steel, 0, 0.006, -0.6, seg));
      g.add(cylZ(0.015, 0.015, 0.06, M.dark, 0, 0.006, -0.82, seg));
      g.add(rb(0.012, 0.05, 0.012, M.dark, 0, 0.042, -0.7));
      g.add(rb(0.03, 0.05, 0.03, M.dark, 0, 0.082, -0.1));
      g.add(rb(0.028, 0.026, 0.11, M.dark, 0, 0.098, 0.04, { r: 0.01 }));
      g.add(rb(0.046, 0.09, 0.26, M.polymer, 0, -0.024, 0.34));
      g.add(rb(0.038, 0.1, 0.046, M.polymer, 0, -0.085, 0.09, { rx: 0.3 }));
      g.add(cylZ(0.006, 0.006, 0.24, M.steel, 0.03, -0.05, -0.44, 6));
      g.add(cylZ(0.006, 0.006, 0.24, M.steel, -0.03, -0.05, -0.44, 6));
      mag = new THREE.Group();
      mag.position.set(0, -0.055, -0.08);
      mag.add(rb(0.092, 0.115, 0.13, M.green, 0, -0.06, 0));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.006, -0.86);
      handZ = -0.33;
    } else if (id === 'svd') {
      // 连狙：长管 + 枪托 + 高倍镜
      g.add(rb(0.05, 0.07, 0.42, M.steel, 0, 0, -0.02));
      g.add(rb(0.046, 0.05, 0.24, M.wood, 0, -0.004, -0.32));
      g.add(cylZ(0.011, 0.0095, 0.5, M.steel, 0, 0.01, -0.66, seg));
      g.add(cylZ(0.014, 0.014, 0.06, M.dark, 0, 0.01, -0.92, seg));
      g.add(rb(0.008, 0.045, 0.012, M.dark, 0, 0.05, -0.87));
      g.add(rb(0.042, 0.06, 0.3, M.wood, 0, -0.022, 0.33, { rx: -0.06 }));
      g.add(rb(0.04, 0.1, 0.05, M.wood, 0, -0.085, 0.09, { rx: 0.3 }));
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.05, -0.19));
      g.add(rb(0.02, 0.03, 0.03, M.dark, 0, 0.05, -0.02));
      g.add(cylZ(0.021, 0.021, 0.28, M.dark, 0, 0.088, -0.1, seg));
      g.add(cylZ(0.027, 0.025, 0.07, M.dark, 0, 0.088, -0.27, seg));
      g.add(cylZ(0.024, 0.022, 0.05, M.dark, 0, 0.088, 0.06, seg));
      g.add(cylZ(0.024, 0.024, 0.004, M.lens, 0, 0.088, -0.307, seg));
      g.add(cylZ(0.021, 0.021, 0.004, M.lens, 0, 0.088, 0.087, seg));
      mag = new THREE.Group();
      mag.position.set(0, -0.04, -0.08);
      mag.add(rb(0.034, 0.11, 0.08, M.steel, 0, -0.055, -0.005, { rx: -0.15 }));
      g.add(mag);
      muzzle = new THREE.Vector3(0, 0.01, -0.96);
      handZ = -0.32;
    } else if (id === 'infected') {
      // 感染体：短爪 + 前臂骨架，无枪械挂点
      g.add(rb(0.052, 0.06, 0.16, M.dark, 0, 0.01, 0.06));
      g.add(capsule(new THREE.Vector3(0.045, -0.02, -0.02), new THREE.Vector3(0.075, -0.02, -0.22), 0.024, M.flesh, seg));
      g.add(capsule(new THREE.Vector3(-0.045, -0.02, -0.02), new THREE.Vector3(-0.075, -0.02, -0.22), 0.024, M.flesh, seg));
      for (let i = 0; i < 3; i++) {
        const x = 0.075 + (i - 1) * 0.018;
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.085, 6), M.flesh);
        claw.rotation.x = Math.PI / 2;
        claw.position.set(x, -0.01, -0.255);
        g.add(claw);
        const claw2 = claw.clone();
        claw2.position.x = -x;
        g.add(claw2);
      }
      mag = new THREE.Group();
      mag.position.set(0, -0.04, 0);
      g.add(mag);
      muzzle = new THREE.Vector3(0, -0.01, -0.3);
      handZ = -0.1;
    } else if (id === 'knife') {
      // 战术匕首：聚合物握把 + 护手 + 短直刃，刃长约 0.18 米
      const w = new THREE.Group();
      w.position.set(0, -0.065, 0); // 握把轴线穿过右手
      w.rotation.z = -0.4; // 刀身侧倾，刃口朝左下
      g.add(w);
      w.add(rb(0.026, 0.034, 0.16, M.polymer, 0, 0, 0.03));
      w.add(rb(0.028, 0.036, 0.022, M.steel, 0, 0, 0.121));
      w.add(rb(0.014, 0.06, 0.012, M.steel, 0, 0, -0.056));
      w.add(blade([[0, -0.017], [0.115, -0.017], [0.15, -0.012], [0.18, 0.003], [0.135, 0.017], [0, 0.017]], 0.0045, M.steel, 0, 0, -0.062));
      w.add(rb(0.0052, 0.006, 0.08, M.dark, 0, 0.004, -0.11));
      mag = new THREE.Group();
      g.add(mag);
      muzzle = new THREE.Vector3(0, -0.065, -0.242);
      handZ = 0;
    } else if (id === 'machete') {
      // 砍刀：木质握把 + 宽刃，刃长约 0.45 米
      const w = new THREE.Group();
      w.position.set(0, -0.065, 0);
      w.rotation.z = -0.4;
      g.add(w);
      w.add(rb(0.03, 0.042, 0.2, M.wood, 0, 0, 0.03));
      w.add(rb(0.033, 0.046, 0.014, M.dark, 0, 0, -0.063));
      w.add(blade([[0, -0.03], [0.24, -0.04], [0.35, -0.045], [0.415, -0.03], [0.45, 0.012], [0.4, 0.025], [0, 0.025]], 0.003, M.steel, 0, 0, -0.07));
      mag = new THREE.Group();
      g.add(mag);
      muzzle = new THREE.Vector3(0, -0.065, -0.52);
      handZ = 0;
    } else if (id === 'hammer') {
      // 破拆锤：长柄 + 锤头（下方锤面、上方尖镐），柄长约 0.5 米
      const hy = -0.065;
      g.add(cylZ(0.019, 0.019, 0.22, M.polymer, 0, hy, 0.02, seg));
      g.add(cylZ(0.015, 0.02, 0.55, M.green, 0, hy, -0.155, seg));
      g.add(rb(0.046, 0.07, 0.056, M.steel, 0, hy, -0.43));
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.05, seg), M.steel);
      face.position.set(0, hy - 0.06, -0.43);
      g.add(face);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.012, seg), M.dark);
      rim.position.set(0, hy - 0.091, -0.43);
      g.add(rim);
      const pick = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, seg), M.dark);
      pick.position.set(0, hy + 0.08, -0.43);
      g.add(pick);
      mag = new THREE.Group();
      g.add(mag);
      muzzle = new THREE.Vector3(0, hy, -0.46);
      handZ = 0;
    } else {
      const extra = buildExtraGun(id, g, M, rb, cylZ, hi, seg);
      if (extra) {
        mag = extra.mag;
        muzzle = extra.muzzle;
        handZ = extra.handZ;
      } else {
        g.add(rb(0.045, 0.075, 0.26, M.steel, 0, 0, -0.02));
        g.add(rb(0.05, 0.05, 0.14, M.polymer, 0, -0.01, -0.21));
        g.add(cylZ(0.009, 0.009, 0.1, M.steel, 0, 0.005, -0.33, seg));
        g.add(rb(0.036, 0.095, 0.045, M.polymer, 0, -0.08, 0.06, { rx: 0.3 }));
        mag = new THREE.Group();
        mag.position.set(0, -0.04, -0.07);
        mag.add(rb(0.028, 0.17, 0.045, M.steel, 0, -0.08, -0.01, { rx: -0.2 }));
        g.add(mag);
        muzzle = new THREE.Vector3(0, 0.005, -0.4);
        handZ = -0.21;
      }
    }
    return { group: g, muzzle: muzzle, mag: mag, handZ: handZ };
  };

  /** 优先使用真实 GLB 枪模；没有资产时回退到程序化模型 */
  G.buildGun = function (id, lod) {
    if (FPS.Guns && FPS.Guns.get(id)) {
      const built = FPS.Guns.instantiate(id, lod);
      if (built) return built;
    }
    return buildGunProcedural(id, lod);
  };
  G.buildGunProcedural = buildGunProcedural;

  /** 第一人称双臂（战术手套 + 迷彩袖管），handZ 为左手托护木的位置。
   * 2026-12-12：与第三人称特战兵同款材质（迷彩袖 + 皮革战术手套 + 硬塑护指），
   * 并在腕部加低饱和队伍色识别带。手掌/护木的关键坐标保持原值，枪械握持不受影响。 */
  G.buildArms = function (handZ, team) {
    const fab = G.fabric();
    const camo = G.camo();
    const t = team || 0;
    // 队伍色只做低比例染色（与第三人称 teamTint 同口径），避免第一人称强光下变成发光色块
    const teamBase = new THREE.Color(0x2c3029);
    const teamHex = teamBase.clone().lerp(new THREE.Color([0x2f6fd0, 0xd0412f][t] || 0x2f6fd0), 0.38).getHex();
    // 迷彩作战服袖子：与 CharacterModel 的 suitMat 一致（贴图给色，材质留白）
    const sleeve = new THREE.MeshStandardMaterial({
      name: 'armSleeve', color: 0xffffff, map: camo.map,
      roughness: 0.94, metalness: 0.02, normalMap: fab.normal,
      normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: fab.orm,
    });
    // 战术手套：深色皮革带颗粒高光，与第三人称 gloveMat 一致
    const glove = new THREE.MeshStandardMaterial({
      name: 'armGlove', color: 0x1d1f22, roughness: 0.58, metalness: 0.02, normalMap: fab.normal,
      normalScale: new THREE.Vector2(1.25, 1.25),
    });
    // 硬塑护指 / 护腕（第一人称灯光很强，压低 env 反射避免小配件发亮）
    const armor = new THREE.MeshStandardMaterial({ name: 'armPlate', color: 0x2b2e33, roughness: 0.7, metalness: 0.04, envMapIntensity: 0.25 });
    // 队伍色腕带：极低饱和 + 哑光，只做识别不抢镜（第一人称强光下亮蓝会变成荧光条）
    const bandTint = new THREE.Color(0x2c3029).lerp(new THREE.Color(teamHex), 0.18).getHex();
    const band = new THREE.MeshBasicMaterial({ name: 'armBand', color: bandTint });
    const g = new THREE.Group();
    const v = (x, y, z) => new THREE.Vector3(x, y, z);

    /* ---- 右手（握把）---- 手掌关键坐标保持原值，保证仍贴在枪握把上 */
    g.add(rbox(0.062, 0.085, 0.075, glove, 0.004, -0.092, 0.072, { r: 0.02 }));
    g.add(rbox(0.06, 0.03, 0.05, glove, 0, -0.046, 0.03, { r: 0.012 }));
    g.add(rbox(0.058, 0.018, 0.055, armor, 0.006, -0.128, 0.072, { r: 0.008 }));   // 手背护片
    g.add(rbox(0.064, 0.012, 0.052, band, 0, -0.050, 0.031, { r: 0.006 }));        // 腕部队伍色带
    g.add(capsule(v(0.012, -0.1, 0.09), v(0.14, -0.32, 0.44), 0.042, sleeve, 12));
    // 袖口束带
    g.add(capsule(v(0.045, -0.155, 0.16), v(0.062, -0.178, 0.19), 0.045, armor, 10));

    /* ---- 左手（托护木）---- */
    g.add(rbox(0.066, 0.062, 0.085, glove, -0.004, -0.052, handZ, { r: 0.02 }));
    g.add(rbox(0.07, 0.03, 0.06, glove, 0.004, -0.012, handZ - 0.012, { r: 0.012 }));
    g.add(rbox(0.062, 0.016, 0.062, armor, -0.004, -0.084, handZ, { r: 0.008 }));  // 手背护片
    g.add(rbox(0.068, 0.012, 0.058, band, 0.004, -0.014, handZ - 0.012, { r: 0.006 }));
    g.add(capsule(v(-0.012, -0.062, handZ + 0.02), v(-0.24, -0.36, handZ + 0.44), 0.042, sleeve, 12));
    g.add(capsule(v(-0.055, -0.13, handZ + 0.08), v(-0.075, -0.155, handZ + 0.11), 0.045, armor, 10));
    return g;
  };

  /* ================= 天空与环境光 ================= */
  /** 天空配色预设：低空 / 中空 / 高空 / 日晕 / 地平线下 / 云层 / 日轮 */
  G.SKY_PRESETS = {
    day: {
      low: [0.7, 0.81, 0.92], mid: [0.26, 0.5, 0.86], high: [0.08, 0.24, 0.58],
      glow: [1.0, 0.8, 0.55], ground: [0.3, 0.44, 0.56],
      cloudDark: [0.58, 0.65, 0.74], cloudLit: [1.25, 1.22, 1.18], cloud: 0.9,
      disc: [1.0, 0.93, 0.8], discStrength: 40, env: 0.85,
    },
    dusk: {
      low: [0.86, 0.68, 0.48], mid: [0.44, 0.5, 0.72], high: [0.1, 0.2, 0.5],
      glow: [1.0, 0.66, 0.36], ground: [0.45, 0.38, 0.32],
      cloudDark: [0.5, 0.42, 0.4], cloudLit: [1.25, 1.0, 0.78], cloud: 0.55,
      disc: [1.0, 0.85, 0.62], discStrength: 26, env: 0.8,
    },
    night: {
      low: [0.055, 0.075, 0.125], mid: [0.028, 0.045, 0.095], high: [0.008, 0.016, 0.05],
      glow: [0.32, 0.4, 0.62], ground: [0.015, 0.025, 0.045],
      cloudDark: [0.02, 0.03, 0.06], cloudLit: [0.08, 0.1, 0.16], cloud: 0.4,
      disc: [0.88, 0.92, 1.0], discStrength: 10, env: 0.42,
    },
  };

  /** 天空着色器共用的 uniform 声明（天空穹顶与海面反射共用） */
  G.SKY_UNIFORMS_GLSL = [
    'uniform vec3 uSkyLow;',
    'uniform vec3 uSkyMid;',
    'uniform vec3 uSkyHigh;',
    'uniform vec3 uSkyGlow;',
    'uniform vec3 uSkyGround;',
  ].join('\n');

  /** 天空颜色函数（天空与海面反射共用） */
  G.SKY_GLSL = [
    'vec3 skyBase(vec3 d, vec3 sun) {',
    '  float t = clamp(d.y, 0.0, 1.0);',
    '  vec3 c = mix(uSkyLow, uSkyMid, smoothstep(0.0, 0.28, t));',
    '  c = mix(c, uSkyHigh, smoothstep(0.22, 0.95, t));',
    '  float s = max(dot(d, sun), 0.0);',
    '  c += uSkyGlow * (pow(s, 6.0) * 0.20 + pow(s, 48.0) * 0.55);',
    '  return mix(c, uSkyGround, smoothstep(0.0, -0.10, d.y));',
    '}',
  ].join('\n');

  /** 由预设生成天空 uniform 值 */
  G.skyUniforms = function (preset) {
    const p = preset || G.SKY_PRESETS.day;
    const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    return {
      uSkyLow: { value: v3(p.low) },
      uSkyMid: { value: v3(p.mid) },
      uSkyHigh: { value: v3(p.high) },
      uSkyGlow: { value: v3(p.glow) },
      uSkyGround: { value: v3(p.ground) },
    };
  };

  /** 天空穹顶：大气渐变 + 太阳 / 月亮 + 程序化云层 */
  G.buildSky = function (sunDir, preset) {
    const p = preset || G.SKY_PRESETS.day;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: sunDir.clone() },
        uTime: { value: 0 },
        uSunDisc: { value: 1 },
        uDiscColor: { value: new THREE.Vector3(p.disc[0], p.disc[1], p.disc[2]) },
        uDiscStrength: { value: p.discStrength },
        uCloudDark: { value: new THREE.Vector3(p.cloudDark[0], p.cloudDark[1], p.cloudDark[2]) },
        uCloudLit: { value: new THREE.Vector3(p.cloudLit[0], p.cloudLit[1], p.cloudLit[2]) },
        uCloudAmt: { value: p.cloud },
        ...G.skyUniforms(p),
      },
      vertexShader: ['varying vec3 vDir;', 'void main() {', '  vDir = position;', '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);', '}'].join('\n'),
      fragmentShader: [
        'uniform vec3 uSunDir;',
        'uniform float uTime;',
        'uniform float uSunDisc;',
        'uniform vec3 uDiscColor;',
        'uniform float uDiscStrength;',
        'uniform vec3 uCloudDark;',
        'uniform vec3 uCloudLit;',
        'uniform float uCloudAmt;',
        'varying vec3 vDir;',
        G.SKY_UNIFORMS_GLSL,
        G.SKY_GLSL,
        'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
        'float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
        '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }',
        'float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  vec3 col = skyBase(d, uSunDir);',
        '  if (d.y > 0.0 && uCloudAmt > 0.001) {',
        '    vec2 p = d.xz / (d.y + 0.12) * 1.3 + uTime * vec2(0.004, 0.0015);',
        '    float f = fbm(p);',
        '    float cov = smoothstep(0.50, 0.80, f) * smoothstep(0.0, 0.16, d.y) * uCloudAmt;',
        '    float lit = 0.8 + 0.5 * pow(max(dot(d, uSunDir), 0.0), 3.0);',
        '    vec3 cc = mix(uCloudDark, uCloudLit, smoothstep(0.55, 0.95, f)) * lit;',
        '    col = mix(col, cc, cov * 0.9);',
        '  }',
        '  col += uSunDisc * uDiscColor * uDiscStrength * smoothstep(0.99965, 0.99985, dot(d, uSunDir));',
        '  gl_FragColor = vec4(col, 1.0);',
        '}',
      ].join('\n'),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  };

  /** 集装箱几何：按真实尺寸缩放 UV，长边面重复贴图 */
  G.containerGeo = function (len, axis, ch, cw) {
    ch = ch || 2.6;
    cw = cw || 2.5;
    const w = axis === 'x' ? len : cw;
    const d = axis === 'x' ? cw : len;
    const g = new THREE.BoxGeometry(w, ch, d);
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
  };

  /** 用天空生成 PMREM 环境贴图（IBL），不含太阳圆盘以避免高光噪点 */
  G.buildEnvironment = function (renderer, sky) {
    const pm = new THREE.PMREMGenerator(renderer);
    const sc = new THREE.Scene();
    const mat = sky.material.clone();
    mat.uniforms.uSunDisc.value = 0;
    sc.add(new THREE.Mesh(sky.geometry, mat));
    const rt = pm.fromScene(sc, 0, 1, 1500);
    pm.dispose();
    mat.dispose();
    return rt.texture;
  };
})();
