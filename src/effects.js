/* 打击感特效：曳光弹、枪口火光、命中粒子、弹孔、弹壳、镜头震动 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const E = (FPS.Effects = {});

  function canvasTexture(size, draw) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function makeFlashTexture() {
    return canvasTexture(128, (g, s) => {
      const c = s / 2;
      const grad = g.createRadialGradient(c, c, 0, c, c, c);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.25, 'rgba(255,225,140,0.95)');
      grad.addColorStop(0.6, 'rgba(255,140,40,0.45)');
      grad.addColorStop(1, 'rgba(255,90,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
      g.globalCompositeOperation = 'lighter';
      g.translate(c, c);
      for (let i = 0; i < 6; i++) {
        g.rotate(Math.PI / 3 + (i % 2) * 0.3);
        const spike = g.createLinearGradient(0, 0, c, 0);
        spike.addColorStop(0, 'rgba(255,240,190,0.9)');
        spike.addColorStop(1, 'rgba(255,160,60,0)');
        g.fillStyle = spike;
        g.beginPath();
        g.moveTo(0, -5);
        g.lineTo(c * (0.7 + (i % 3) * 0.12), 0);
        g.lineTo(0, 5);
        g.closePath();
        g.fill();
      }
    });
  }

  function makeDecalTexture() {
    return canvasTexture(64, (g, s) => {
      const c = s / 2;
      const grad = g.createRadialGradient(c, c, 0, c, c, c);
      grad.addColorStop(0, 'rgba(8,8,8,0.95)');
      grad.addColorStop(0.28, 'rgba(15,15,15,0.9)');
      grad.addColorStop(0.5, 'rgba(40,40,40,0.45)');
      grad.addColorStop(1, 'rgba(60,60,60,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    });
  }

  /* ---------- 粒子系统 ---------- */
  const PARTICLE_VS = [
    'uniform float uScale;',
    'attribute vec4 aColor;',
    'attribute float aSize;',
    'varying vec4 vColor;',
    'void main() {',
    '  vColor = aColor;',
    '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
    '  gl_PointSize = aSize * uScale / max(0.1, -mv.z);',
    '  gl_Position = projectionMatrix * mv;',
    '}',
  ].join('\n');
  const PARTICLE_FS = [
    'varying vec4 vColor;',
    'void main() {',
    '  vec2 c = gl_PointCoord - 0.5;',
    '  float d = dot(c, c) * 4.0;',
    '  if (d > 1.0) discard;',
    '  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - d));',
    '}',
  ].join('\n');

  function ParticleSystem(count, blending) {
    this.count = count;
    this.cursor = 0;
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 4);
    this.size = new Float32Array(count);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count);
    this.grav = new Float32Array(count);
    this.drag = new Float32Array(count);
    this.alpha0 = new Float32Array(count);
    this.size0 = new Float32Array(count);
    this.grow = new Float32Array(count);
    this.collide = new Uint8Array(count);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: PARTICLE_VS,
      fragmentShader: PARTICLE_FS,
      transparent: true,
      depthWrite: false,
      blending: blending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.alive = 0;
  }

  ParticleSystem.prototype.spawn = function (x, y, z, vx, vy, vz, life, size, r, g, b, alpha, grav, drag, grow, collide) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.count;
    const i3 = i * 3;
    const i4 = i * 4;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.col[i4] = r;
    this.col[i4 + 1] = g;
    this.col[i4 + 2] = b;
    this.col[i4 + 3] = alpha;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size0[i] = size;
    this.size[i] = size;
    this.alpha0[i] = alpha;
    this.grav[i] = grav || 0;
    this.drag[i] = drag || 0;
    this.grow[i] = grow || 0;
    this.collide[i] = collide ? 1 : 0;
  };

  ParticleSystem.prototype.update = function (dt) {
    let alive = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      const i4 = i * 4;
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        this.col[i4 + 3] = 0;
        continue;
      }
      alive++;
      this.vel[i3 + 1] -= this.grav[i] * dt;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= k;
      this.vel[i3 + 1] *= k;
      this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.collide[i] && this.pos[i3 + 1] < 0.02) {
        this.pos[i3 + 1] = 0.02;
        this.vel[i3] = 0;
        this.vel[i3 + 1] = 0;
        this.vel[i3 + 2] = 0;
      }
      const t = this.life[i] / this.maxLife[i];
      this.col[i4 + 3] = this.alpha0[i] * t;
      this.size[i] = this.size0[i] * (1 + (1 - t) * this.grow[i]);
    }
    if (alive > 0 || this.alive > 0) {
      const g = this.points.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.aColor.needsUpdate = true;
      g.attributes.aSize.needsUpdate = true;
    }
    this.alive = alive;
  };

  ParticleSystem.prototype.clear = function () {
    this.life.fill(0);
    this.size.fill(0);
    this.alive = 1;
  };

  /* ---------- 初始化 ---------- */
  let scene = null;
  let sparks = null;
  let puffs = null;
  let tracers = [];
  let flashes = [];
  let bangLights = []; // 闪光弹的临时强光点光源
  const smokeClouds = []; // 烟雾云：{ x, y, z, r, age, dur, density, sprites[] }
  const smokeSprites = []; // 大尺度软云 sprite 池（回收复用）
  let decals = [];
  let decalCursor = 0;
  let flashLight = null;
  let lightLevel = 0;
  let trauma = 0;
  let shakeT = 0;
  let lastImpactSound = 0;
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const tmpV = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tracerMats = {};

  E.init = function (scn) {
    scene = scn;
    E.flashTexture = makeFlashTexture();

    sparks = new ParticleSystem(500, THREE.AdditiveBlending);
    puffs = new ParticleSystem(500, THREE.NormalBlending);
    scene.add(sparks.points);
    scene.add(puffs.points);

    const tGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(tGeo, null);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.userData.noAO = true;
      scene.add(mesh);
      tracers.push({ mesh: mesh, active: false, sx: 0, sy: 0, sz: 0, dx: 0, dy: 0, dz: 0, total: 0, head: 0 });
    }

    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({
        map: E.flashTexture,
        color: new THREE.Color().setScalar(3),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      scene.add(sp);
      flashes.push({ sprite: sp, life: 0 });
    }

    const dGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 72; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: makeDecalTexture(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(dGeo, mat);
      mesh.visible = false;
      mesh.userData.noAO = true;
      scene.add(mesh);
      decals.push(mesh);
    }

    flashLight = new THREE.PointLight(0xffc070, 0, 14, 2);
    scene.add(flashLight);

    // 烟雾：软云 sprite 池（每团烟云借 3 团，用完回收）
    E.smokeTexture = makeSmokeTexture();
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({
        map: E.smokeTexture,
        color: new THREE.Color().setScalar(1),
        transparent: true,
        depthWrite: false,
        opacity: 0,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.frustumCulled = false;
      scene.add(sp);
      smokeSprites.push({ sprite: sp, busy: false });
    }
  };

  E.setViewport = function (heightPx, fovRad) {
    const s = heightPx / (2 * Math.tan(fovRad / 2));
    sparks.material.uniforms.uScale.value = s;
    puffs.material.uniforms.uScale.value = s;
  };

  E.update = function (dt) {
    sparks.update(dt);
    puffs.update(dt);

    const TRACER_SPEED = 260;
    const SEG = 11;
    for (let i = 0; i < tracers.length; i++) {
      const t = tracers[i];
      if (!t.active) continue;
      t.head += TRACER_SPEED * dt;
      const tail = Math.max(0, t.head - SEG);
      if (tail >= t.total) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      const head = Math.min(t.head, t.total);
      const len = Math.max(0.05, head - tail);
      const mid = (head + tail) / 2;
      t.mesh.position.set(t.sx + t.dx * mid, t.sy + t.dy * mid, t.sz + t.dz * mid);
      t.mesh.scale.set(0.028, 0.028, len);
    }

    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.sprite.visible = false;
    }

    if (lightLevel > 0.01) {
      lightLevel *= Math.exp(-dt * 38);
      flashLight.intensity = lightLevel;
    } else if (flashLight.intensity !== 0) {
      lightLevel = 0;
      flashLight.intensity = 0;
    }

    // 闪光弹强光：随时间平方衰减，到期从场景移除（不残留）
    for (let i = bangLights.length - 1; i >= 0; i--) {
      const b = bangLights[i];
      b.life -= dt;
      if (b.life <= 0) {
        scene.remove(b.light);
        bangLights.splice(i, 1);
        continue;
      }
      const t = b.life / b.maxLife;
      b.light.intensity = b.peak * t * t;
    }

    // 烟雾云：密度先升后降，持续到期消散
    for (let i = smokeClouds.length - 1; i >= 0; i--) {
      const c = smokeClouds[i];
      c.age += dt;
      const t = c.age / c.dur;
      if (t >= 1) {
        for (let k = 0; k < c.sprites.length; k++) {
          const sl = c.sprites[k].slot;
          sl.busy = false;
          sl.sprite.visible = false;
          sl.sprite.material.opacity = 0;
        }
        smokeClouds.splice(i, 1);
        continue;
      }
      const rise = Math.min(1, c.age / 1.0);
      const fall = t > 0.8 ? Math.max(0, 1 - (t - 0.8) / 0.2) : 1;
      c.density = Math.max(0, rise * fall);
      // 软云：缓慢漂移 + 随密度淡入淡出
      for (let k = 0; k < c.sprites.length; k++) {
        const sp = c.sprites[k];
        const s = sp.slot.sprite;
        const wob = Math.sin(c.age * 0.7 + c.seed + k) * 0.18;
        s.position.set(c.x + sp.ox + wob, c.y + sp.oy + c.age * 0.05, c.z + sp.oz + wob * 0.5);
        const sc = sp.scale * (1 + c.age * 0.02);
        s.scale.set(sc, sc, 1);
        s.material.opacity = 0.72 * c.density;
      }
      // 烟尘粒子
      const S = FPS.SMOKE;
      c.spawnAcc += dt * S.particleRate * c.density;
      while (c.spawnAcc >= 1) {
        c.spawnAcc -= 1;
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * c.r * 0.9;
        puffs.spawn(
          c.x + Math.cos(a) * rr,
          c.y + (Math.random() - 0.4) * c.r * 0.7,
          c.z + Math.sin(a) * rr,
          (Math.random() - 0.5) * 0.5,
          0.25 + Math.random() * 0.35,
          (Math.random() - 0.5) * 0.5,
          1.6 + Math.random() * 1.4,
          0.55 + Math.random() * 0.5,
          0.82, 0.82, 0.8, 0.55,
          -0.25, 0.5, 1.8, false
        );
      }
    }

    trauma = Math.max(0, trauma - dt * 1.9);
    shakeT += dt;
  };

  E.clear = function () {
    sparks.clear();
    puffs.clear();
    tracers.forEach((t) => {
      t.active = false;
      t.mesh.visible = false;
    });
    flashes.forEach((f) => {
      f.life = 0;
      f.sprite.visible = false;
    });
    decals.forEach((d) => (d.visible = false));
    for (let i = bangLights.length - 1; i >= 0; i--) {
      scene.remove(bangLights[i].light);
      bangLights.splice(i, 1);
    }
    for (let i = 0; i < smokeClouds.length; i++) {
      for (let k = 0; k < smokeClouds[i].sprites.length; k++) {
        const sl = smokeClouds[i].sprites[k].slot;
        sl.busy = false;
        sl.sprite.visible = false;
        sl.sprite.material.opacity = 0;
      }
    }
    smokeClouds.length = 0;
    trauma = 0;
  };

  function makeSmokeTexture() {
    return canvasTexture(128, (g, s) => {
      const c = s / 2;
      const grad = g.createRadialGradient(c, c, 0, c, c, c);
      grad.addColorStop(0, 'rgba(228,228,226,0.85)');
      grad.addColorStop(0.45, 'rgba(206,206,203,0.55)');
      grad.addColorStop(0.8, 'rgba(180,180,178,0.22)');
      grad.addColorStop(1, 'rgba(160,160,158,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
      // 叠几团不规则白团，让软云看起来不是标准圆
      g.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * c * 0.55;
        const x = c + Math.cos(a) * rr;
        const y = c + Math.sin(a) * rr;
        const r = c * (0.18 + Math.random() * 0.3);
        const g2 = g.createRadialGradient(x, y, 0, x, y, r);
        g2.addColorStop(0, 'rgba(255,255,255,0.22)');
        g2.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = g2;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    });
  }

  /* ---------- 烟雾云（烟雾弹） ----------
   * 落点生成一团持续烟雾：几团大尺度软云 sprite + 持续冒出的灰白烟尘粒子，
   * 密度先升后降，到期整体消散（sprite 回收复用）。
   * 烟云列表同时供视线遮挡查询（见 E.smokeClouds）。
   */
  E.smokeCloud = function (x, y, z, radius, dur) {
    const S = FPS.SMOKE;
    const r = radius || S.cloudRadius;
    const life = dur || S.cloudDuration;
    const c = {
      x: x, y: y, z: z, r: r, age: 0, dur: life, density: 0,
      sprites: [], seed: Math.random() * 1000, spawnAcc: 0,
    };
    const need = S.cloudSprites || 3;
    for (let i = 0; i < need; i++) {
      let slot = null;
      for (let k = 0; k < smokeSprites.length; k++) {
        if (!smokeSprites[k].busy) { slot = smokeSprites[k]; break; }
      }
      if (!slot) break;
      slot.busy = true;
      slot.sprite.visible = true;
      slot.sprite.material.opacity = 0;
      const a = (i / need) * Math.PI * 2 + Math.random();
      const rr = r * 0.35;
      c.sprites.push({
        slot: slot,
        ox: Math.cos(a) * rr,
        oy: (Math.random() - 0.35) * r * 0.55,
        oz: Math.sin(a) * rr,
        scale: r * (1.15 + Math.random() * 0.5),
      });
    }
    smokeClouds.push(c);
    return c;
  };

  /** 当前所有烟雾云（只读用途：视线遮挡查询） */
  E.smokeClouds = function () {
    return smokeClouds;
  };

  /**
   * 线段 a→b 是否被烟雾云挡住（视线遮挡查询）。
   * 只负责"是否被挡"，不判断口径——挡谁由调用方按 config 的开关决定
   * （Bot 用 FPS.SMOKE.blocksBotVision，玩家用 FPS.SMOKE.blocksPlayerVision）。
   */
  E.smokeBlocksLine = function (ax, ay, az, bx, by, bz) {
    for (let i = 0; i < smokeClouds.length; i++) {
      const c = smokeClouds[i];
      if (c.density <= 0.05) continue;
      if (FPS.Physics.segHitsSphere(ax, ay, az, bx, by, bz, c.x, c.y, c.z, c.r)) return true;
    }
    return false;
  };

  /* ---------- 爆闪（闪光弹） ----------
   * 与破片手雷的火球不同：闪光弹是一次高强度点光 + 全屏白闪，由 HUD 层负责白屏，
   * 这里只负责场景里那一下强光；强度随时间平方衰减，到期后从场景移除（不残留）。
   */
  E.flashBang = function (x, y, z, intensity, dur) {
    const peak = intensity || 300;
    const life = dur || 0.4;
    const l = new THREE.PointLight(0xffffff, peak, 70, 2);
    l.position.set(x, y, z);
    scene.add(l);
    bangLights.push({ light: l, life: life, maxLife: life, peak: peak });
  };

  /* ---------- 曳光弹 ---------- */
  E.tracer = function (fx, fy, fz, tx, ty, tz, color) {
    const dx = tx - fx;
    const dy = ty - fy;
    const dz = tz - fz;
    const total = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (total < 2.5) return;
    let t = null;
    for (let i = 0; i < tracers.length; i++) {
      if (!tracers[i].active) {
        t = tracers[i];
        break;
      }
    }
    if (!t) t = tracers[0];
    t.active = true;
    t.sx = fx;
    t.sy = fy;
    t.sz = fz;
    t.dx = dx / total;
    t.dy = dy / total;
    t.dz = dz / total;
    t.total = total;
    t.head = 1.2;
    if (!tracerMats[color]) {
      tracerMats[color] = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(3.5),
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
    }
    t.mesh.material = tracerMats[color];
    tmpDir.set(t.dx, t.dy, t.dz);
    t.mesh.quaternion.setFromUnitVectors(Z_AXIS, tmpDir);
    t.mesh.visible = true;
  };

  /* ---------- 命中场景 ---------- */
  E.impact = function (px, py, pz, nx, ny, nz, kind) {
    const metal = kind !== 'crate';
    const n = metal ? 7 : 5;
    for (let i = 0; i < n; i++) {
      const sp = U.rand(2.5, 7.5);
      const vx = nx * sp + U.rand(-2.4, 2.4);
      const vy = ny * sp + U.rand(-1.5, 3.2);
      const vz = nz * sp + U.rand(-2.4, 2.4);
      if (metal) {
        sparks.spawn(px, py, pz, vx, vy, vz, U.rand(0.12, 0.3), 0.045, 3.2, U.rand(2.0, 2.8), 1.1, 1, 10, 1.5, 0, false);
      } else {
        puffs.spawn(px, py, pz, vx * 0.6, vy * 0.6, vz * 0.6, U.rand(0.3, 0.6), 0.05, 0.62, 0.45, 0.25, 1, 9, 1, 0, false);
      }
    }
    for (let i = 0; i < 2; i++) {
      puffs.spawn(
        px + nx * 0.05,
        py + ny * 0.05,
        pz + nz * 0.05,
        nx * U.rand(0.4, 1.2) + U.rand(-0.3, 0.3),
        ny * U.rand(0.4, 1.2) + U.rand(0, 0.5),
        nz * U.rand(0.4, 1.2) + U.rand(-0.3, 0.3),
        U.rand(0.35, 0.6),
        0.16,
        0.72,
        0.7,
        0.66,
        0.42,
        -0.4,
        2.5,
        2.2,
        false
      );
    }

    const d = decals[decalCursor];
    decalCursor = (decalCursor + 1) % decals.length;
    d.position.set(px + nx * 0.012, py + ny * 0.012, pz + nz * 0.012);
    d.rotation.set(0, 0, 0);
    if (nz < 0) d.rotation.y = Math.PI;
    else if (nx > 0) d.rotation.y = Math.PI / 2;
    else if (nx < 0) d.rotation.y = -Math.PI / 2;
    else if (ny > 0) d.rotation.x = -Math.PI / 2;
    else if (ny < 0) d.rotation.x = Math.PI / 2;
    const s = U.rand(0.11, 0.16);
    d.scale.set(s, s, 1);
    d.visible = true;

    const now = performance.now();
    if (now - lastImpactSound > 45) {
      lastImpactSound = now;
      FPS.Audio.playAt('impact', px, py, pz, 0.8);
    }
  };

  /* ---------- 命中角色 ---------- */
  E.blood = function (px, py, pz, dx, dy, dz, head) {
    const n = head ? 12 : 7;
    for (let i = 0; i < n; i++) {
      const sp = U.rand(1.2, 4.2);
      puffs.spawn(
        px,
        py,
        pz,
        dx * sp + U.rand(-1.3, 1.3),
        dy * sp + U.rand(-0.4, 1.8),
        dz * sp + U.rand(-1.3, 1.3),
        U.rand(0.3, 0.6),
        U.rand(0.05, 0.09),
        0.72,
        0.04,
        0.04,
        0.95,
        9,
        1.2,
        0,
        false
      );
    }
    puffs.spawn(px, py, pz, dx * 0.6, 0.3, dz * 0.6, 0.28, 0.3, 0.6, 0.05, 0.05, 0.5, 0, 2, 1.6, false);
  };

  /* ---------- 爆炸（破片手雷） ----------
   * radius: 爆炸半径（米）。表现：中心强闪光 + 火星四射 + 灰烟扩散 + 点光 + 震屏。
   */
  E.explosion = function (px, py, pz, radius) {
    const r = radius || 6;
    // 中心闪光（加色粒子团）
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = U.rand(1, 5);
      sparks.spawn(
        px, py, pz,
        Math.cos(a) * sp, U.rand(0.5, 5), Math.sin(a) * sp,
        U.rand(0.08, 0.2), U.rand(0.08, 0.16),
        3.2, 2.4, 0.9, 1, 6, 3, 0.4, false
      );
    }
    // 火星四射
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = U.rand(-0.4, 1.1);
      const sp = U.rand(4, 12) * (r / 6);
      sparks.spawn(
        px, py, pz,
        Math.cos(a) * sp * Math.cos(e), Math.sin(e) * sp, Math.sin(a) * sp * Math.cos(e),
        U.rand(0.25, 0.6), U.rand(0.03, 0.06),
        3.4, 1.8, 0.5, 1, 12, 1.2, 0, false
      );
    }
    // 灰烟扩散
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = U.rand(0.6, 3.2);
      puffs.spawn(
        px + Math.cos(a) * 0.3, py + U.rand(0, 0.6), pz + Math.sin(a) * 0.3,
        Math.cos(a) * sp, U.rand(0.6, 2.4), Math.sin(a) * sp,
        U.rand(0.8, 1.6), U.rand(0.25, 0.55),
        0.42, 0.4, 0.38, 0.65, 1.2, 2.2, 2.6, false
      );
    }
    // 点光与震屏
    E.flashLight(px, py, pz, 90);
    E.shake(0.35);
  };

  /* ---------- 抛壳 ---------- */
  E.casing = function (px, py, pz, vx, vy, vz) {
    puffs.spawn(px, py, pz, vx, vy, vz, 0.9, 0.02, 1.6, 1.25, 0.5, 1, 13, 0.2, 0, true);
  };

  /* ---------- AI 枪口火光 ---------- */
  E.muzzleFlash = function (px, py, pz, scale) {
    let f = null;
    for (let i = 0; i < flashes.length; i++) {
      if (flashes[i].life <= 0) {
        f = flashes[i];
        break;
      }
    }
    if (!f) f = flashes[0];
    f.life = 0.05;
    f.sprite.position.set(px, py, pz);
    const s = U.rand(0.55, 0.8) * scale;
    f.sprite.scale.set(s, s, 1);
    f.sprite.material.rotation = Math.random() * Math.PI * 2;
    f.sprite.visible = true;
  };

  /* ---------- 玩家枪口照明 ---------- */
  E.flashLight = function (x, y, z, intensity) {
    flashLight.position.set(x, y, z);
    lightLevel = intensity;
    flashLight.intensity = intensity;
  };

  /* ---------- 镜头震动 ---------- */
  E.shake = function (amount) {
    trauma = Math.min(1, trauma + amount);
  };

  E.shakeOffset = function () {
    const a = trauma * trauma;
    if (a <= 0.0001) return { pitch: 0, yaw: 0, roll: 0 };
    const t = shakeT;
    return {
      pitch: a * 0.045 * Math.sin(t * 47.3 + 1.3),
      yaw: a * 0.045 * Math.sin(t * 39.1 + 4.1),
      roll: a * 0.06 * Math.sin(t * 53.7 + 2.2),
    };
  };

  E.muzzleWorld = function (camera, out) {
    // 视角模型枪口在世界中大致位置：相机前方偏右下
    tmpV.set(0.17, -0.13, -0.75).applyQuaternion(camera.quaternion);
    out.copy(camera.position).add(tmpV);
    return out;
  };
})();
