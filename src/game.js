/* 对局主流程：渲染、输入、开始界面、伤害结算、胜负判定与重开 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const E = FPS.Effects;
  const P = FPS.PLAYER;
  const R = FPS.RULES;
  const DEG = Math.PI / 180;
  const $ = (id) => document.getElementById(id);

  const G = (FPS.Game = {});
  /** 调试参数 ?nolock：无需指针锁定即可运行（用于自动化测试） */
  const NOLOCK = new URLSearchParams(location.search).has('nolock');

  let renderer = null;
  let canvas = null;
  let state = 'menu'; // menu | playing | paused | ended
  let last = 0;
  let menuAngle = 0.6;
  let menuCam = { rx: 50, rz: 38, h: 22, ty: 1.5 };
  let mapDef = null;
  let armorySlot = 0;
  const cfg = Object.assign({}, FPS.DEFAULTS);
  const input = { keys: {}, fire: false, firePressed: false, rmb: false, jump: false, dx: 0, dy: 0 };
  const _m = new THREE.Vector3();

  G.time = 0;
  G.clock = 0;
  G.score = [0, 0];
  G.timeLeft = 0;
  G.fov = P.fov;
  G.fovPunch = 0;
  G.diff = FPS.DIFFICULTY.normal;
  G.combatants = [];
  G.bots = [];
  G.player = null;
  G.headshots = 0;
  G.earned = 0;

  /* ---------- 画质与后期 ---------- */
  /** pr 为像素比上限，shadow 为阴影贴图边长，gtao 为环境光遮蔽分辨率比例（0 为关闭） */
  const TIERS = {
    low: { label: '低', pr: 1, shadow: 1024, gtao: 0, bloom: false, smaa: false, msaa: 0, detail: false },
    medium: { label: '中', pr: 1.25, shadow: 2048, gtao: 0, bloom: true, smaa: true, msaa: 0, detail: true },
    high: { label: '高', pr: 1.5, shadow: 2048, gtao: 0.5, bloom: true, smaa: true, msaa: 0, detail: true },
    ultra: { label: '极致', pr: 2, shadow: 4096, gtao: 1, bloom: true, smaa: true, msaa: 4, detail: true },
  };
  const SUN_DIR = new THREE.Vector3(-0.55, 0.68, 0.48).normalize();
  const FOG_COLOR = new THREE.Color().setRGB(0.7, 0.81, 0.92);
  const FOG_DENSITY = 0.0035;

  let composer = null;
  let gradePass = null;
  let vmPass = null;
  let sun = null;
  let sky = null;

  /** 调色：色差、饱和度、S 曲线、暗角与胶片颗粒（在色调映射之后的显示空间执行） */
  const GradeShader = {
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uVignette: { value: 0.3 },
      uGrain: { value: 0.03 },
    },
    vertexShader: 'varying vec2 vUv;\nvoid main() {\n  vUv = uv;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: [
      'uniform sampler2D tDiffuse;',
      'uniform float uTime;',
      'uniform float uVignette;',
      'uniform float uGrain;',
      'varying vec2 vUv;',
      'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
      'void main() {',
      '  vec2 d = vUv - 0.5;',
      '  float r2 = dot(d, d);',
      '  vec3 c = texture2D(tDiffuse, vUv).rgb;',
      '  c.r = texture2D(tDiffuse, vUv + d * r2 * 0.006).r;',
      '  c.b = texture2D(tDiffuse, vUv - d * r2 * 0.006).b;',
      '  float l = dot(c, vec3(0.299, 0.587, 0.114));',
      '  c = mix(vec3(l), c, 1.12);',
      '  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);',
      '  c *= 1.0 - uVignette * smoothstep(0.1, 0.8, r2 * 1.7);',
      '  c += (hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 61.0) - 0.5) * uGrain;',
      '  gl_FragColor = vec4(c, 1.0);',
      '}',
    ].join('\n'),
  };

  /** 环境光遮蔽：额外隐藏粒子、精灵与贴花，避免它们写入法线/深度缓冲 */
  class GtaoPass extends THREE.GTAOPass {
    _overrideVisibility() {
      const cache = this._visibilityCache;
      this.scene.traverse((o) => {
        if (o.visible && (o.isPoints || o.isLine || o.isSprite || o.userData.noAO)) {
          o.visible = false;
          cache.push(o);
        }
      });
    }
  }

  /** 第一人称枪模：在世界画面之上清深度后叠加渲染 */
  class VmPass extends THREE.Pass {
    constructor(scene, camera) {
      super();
      this.scene = scene;
      this.camera = camera;
      this.needsSwap = false;
    }
    render(r, writeBuffer, readBuffer) {
      const old = r.autoClear;
      r.autoClear = false;
      r.setRenderTarget(this.renderToScreen ? null : readBuffer);
      r.clearDepth();
      r.render(this.scene, this.camera);
      r.autoClear = old;
    }
  }

  function buildComposer() {
    const t = TIERS[cfg.quality] || TIERS.ultra;
    if (composer) {
      composer.passes.forEach((p) => p.dispose && p.dispose());
      composer.dispose();
    }
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: t.msaa });
    composer = new THREE.EffectComposer(renderer, rt);
    composer.addPass(new THREE.RenderPass(G.scene, G.camera));
    if (t.gtao > 0) {
      const gtao = new GtaoPass(G.scene, G.camera, 4, 4);
      gtao.updateGtaoMaterial({
        radius: 0.8,
        distanceExponent: 1.4,
        thickness: 1.2,
        scale: 1.1,
        samples: 16,
        distanceFallOff: 1,
        screenSpaceRadius: false,
      });
      gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 16 });
      if (t.gtao < 1) {
        const base = gtao.setSize.bind(gtao);
        gtao.setSize = (w, h) => base(Math.max(1, Math.round(w * t.gtao)), Math.max(1, Math.round(h * t.gtao)));
      }
      composer.addPass(gtao);
    }
    vmPass = new VmPass(G.weapons.vmScene, G.weapons.vmCamera);
    composer.addPass(vmPass);
    if (t.bloom) composer.addPass(new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.6, 1.4));
    composer.addPass(new THREE.OutputPass());
    gradePass = new THREE.ShaderPass(GradeShader);
    composer.addPass(gradePass);
    if (t.smaa) composer.addPass(new THREE.SMAAPass());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
  }

  /** 让阴影相机刚好包住地图区域，最大化阴影分辨率 */
  function fitShadow() {
    const b = G.map.bounds;
    const pad = 2;
    const x0 = b.x0 - pad;
    const x1 = b.x1 + pad;
    const z0 = b.z0 - pad;
    const z1 = b.z1 + pad;
    let top = 4;
    for (let i = 0; i < G.map.colliders.length; i++) {
      const c = G.map.colliders[i];
      if (c.kind === 'floor' || c.kind === 'bound') continue;
      top = Math.max(top, Math.min(c.max.y, 14));
    }
    const tmp = new THREE.OrthographicCamera();
    tmp.position.copy(sun.position);
    tmp.lookAt(sun.target.position);
    tmp.updateMatrixWorld();
    const inv = tmp.matrixWorldInverse.copy(tmp.matrixWorld).invert();
    const v = new THREE.Vector3();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? x1 : x0, i & 2 ? top : -0.5, i & 4 ? z1 : z0).applyMatrix4(inv);
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
    }
    const sc = sun.shadow.camera;
    sc.left = minX;
    sc.right = maxX;
    sc.bottom = minY;
    sc.top = maxY;
    sc.near = Math.max(0.5, -maxZ - 2);
    sc.far = -minZ + 2;
    sc.updateProjectionMatrix();
  }

  /** 释放地图几何体（材质多为共享缓存，保留以免影响其他地图） */
  function disposeMap(group) {
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }

  /** 载入地图：重建场景、天空、光照与寻路网格 */
  function loadMap(id) {
    const def = FPS.MAPS.find((m) => m.id === id) || FPS.MAPS[0];
    mapDef = def;
    menuCam = def.menu;

    if (G.map) {
      G.scene.remove(G.map.group);
      disposeMap(G.map.group);
      G.map = null;
    }
    if (sky) {
      G.scene.remove(sky);
      sky.geometry.dispose();
      sky.material.dispose();
    }
    sky = FPS.Gfx.buildSky(def.sunDir, def.skyPreset);
    G.scene.add(sky);
    if (G.scene.environment) G.scene.environment.dispose();
    G.scene.environment = FPS.Gfx.buildEnvironment(renderer, sky);
    G.scene.environmentIntensity = def.env;
    G.scene.fog.color.copy(def.fogColor);
    G.scene.fog.density = def.fogDensity;
    renderer.toneMappingExposure = def.exposure;

    SUN_DIR.copy(def.sunDir);
    sun.position.copy(def.sunDir).multiplyScalar(60);
    sun.color.setHex(def.sun.color);
    sun.intensity = def.sun.intensity;

    G.map = def.build({
      sunDir: def.sunDir,
      fogColor: def.fogColor,
      fogDensity: def.fogDensity,
      sky: def.skyPreset,
    });
    G.scene.add(G.map.group);
    G.grid = FPS.Nav.build(G.map.colliders, G.map.bounds, 0.5, 0.45);
    fitShadow();
    if (G.weapons) G.weapons.vmScene.environment = G.scene.environment;
  }

  function applyQuality() {
    const t = TIERS[cfg.quality] || TIERS.ultra;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, t.pr));
    sun.shadow.mapSize.set(t.shadow, t.shadow);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    G.map.detail.visible = t.detail;
    buildComposer();
    resize();
  }

  /* ---------- 初始化 ---------- */
  G.init = function () {
    canvas = $('game');
    const q = new URLSearchParams(location.search).get('q');
    if (q && TIERS[q]) cfg.quality = q;
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.autoClear = false;

    const scene = (G.scene = new THREE.Scene());
    scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

    const camera = (G.camera = new THREE.PerspectiveCamera(P.fov, 1, 0.05, 1000));
    camera.rotation.order = 'YXZ';

    sun = new THREE.DirectionalLight(0xfff1dc, 5.0);
    sun.position.copy(SUN_DIR).multiplyScalar(60);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    scene.add(sun, sun.target);

    E.init(scene);
    G.weapons = new FPS.Weapons(G);
    loadMap(cfg.map);
    FPS.HUD.init(G);
    G.player = new FPS.Player(G);

    bindUI();
    bindInput();
    window.addEventListener('resize', resize);
    applyQuality();
    requestAnimationFrame(loop);
  };

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    G.camera.aspect = w / h;
    G.camera.updateProjectionMatrix();
    G.weapons.resize(w / h);
    if (composer) composer.setSize(w, h);
  }

  /* ---------- 开始界面 ---------- */
  function renderMenu() {
    $('blueVal').textContent = cfg.blue;
    $('redVal').textContent = cfg.red;
    $('totalVal').textContent = cfg.blue + cfg.red + ' / ' + R.maxTotal;
    $('bluePlus').disabled = cfg.blue + cfg.red >= R.maxTotal;
    $('redPlus').disabled = cfg.blue + cfg.red >= R.maxTotal;
    document.querySelectorAll('[data-blue]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.blue === cfg.blue && +el.dataset.red === cfg.red);
    });
    document.querySelectorAll('[data-kill]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.kill === cfg.killTarget);
    });
    document.querySelectorAll('[data-diff]').forEach((el) => {
      el.classList.toggle('active', el.dataset.diff === cfg.difficulty);
    });
    document.querySelectorAll('[data-q]').forEach((el) => {
      el.classList.toggle('active', el.dataset.q === cfg.quality);
    });
    document.querySelectorAll('[data-map]').forEach((el) => {
      el.classList.toggle('active', el.dataset.map === cfg.map);
    });
    document.querySelectorAll('[data-time]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.time === cfg.timeLimit);
    });
    document.querySelectorAll('[data-mode]').forEach((el) => {
      el.classList.toggle('active', el.dataset.mode === cfg.mode);
    });
    document.querySelectorAll('[data-respawn]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.respawn === cfg.respawnDelay);
    });
    const rs = $('respawnRow');
    if (rs) rs.classList.toggle('disabled', cfg.mode === 'combat');
    const md = $('modeDesc');
    if (md) {
      const m = FPS.MODES.find((x) => x.id === cfg.mode);
      md.textContent = m ? m.desc : '';
    }
    const def = FPS.MAPS.find((m) => m.id === cfg.map) || FPS.MAPS[0];
    const desc = $('mapDesc');
    if (desc) desc.textContent = def.desc;
    updateCoins();
  }

  function updateCoins() {
    const c = FPS.Store.coins();
    const el = $('coinVal');
    if (el) el.textContent = c;
    const el2 = $('armoryCoins');
    if (el2) el2.textContent = c;
  }

  /* ---------- 武器库与背包 ---------- */
  function openArmory() {
    armorySlot = 0;
    renderArmory();
    $('armory').classList.remove('hidden');
    $('menu').classList.add('hidden');
  }

  function closeArmory() {
    $('armory').classList.add('hidden');
    $('menu').classList.remove('hidden');
    renderMenu();
  }

  function renderArmory() {
    const bag = FPS.Store.bag();
    const slots = [];
    for (let i = 0; i < FPS.BAG_SLOTS; i++) {
      const id = bag[i];
      const w = id ? FPS.WEAPONS[id] : null;
      slots.push(
        '<div class="slot' + (i === armorySlot ? ' active' : '') + (w ? '' : ' empty') + '" data-slot="' + i + '">' +
          '<span class="sn">' + (i + 1) + '</span>' +
          '<span class="sw">' + (w ? w.name : '空槽位') + '</span>' +
          (w ? '<button class="slotx" data-act="unequip" data-slot="' + i + '" title="卸下">✕</button>' : '') +
          '</div>'
      );
    }
    $('armorySlots').innerHTML = slots.join('');

    const coins = FPS.Store.coins();
    const cards = FPS.WEAPON_ORDER.map((id) => {
      const w = FPS.WEAPONS[id];
      const owned = FPS.Store.owns(id);
      const equipped = bag.indexOf(id) >= 0;
      let btn;
      if (owned) {
        btn = '<button class="mini' + (equipped ? ' on' : '') + '" data-act="equip" data-id="' + id + '">' +
          (equipped ? '已装备' : '装备到槽位 ' + (armorySlot + 1)) + '</button>';
      } else {
        btn = '<button class="mini buy" data-act="buy" data-id="' + id + '"' + (coins < w.price ? ' disabled' : '') + '>' +
          w.price + ' 金币解锁</button>';
      }
      return (
        '<div class="wcard' + (owned ? ' owned' : '') + '">' +
        '<div class="wname">' + w.name + '<em>' + w.cls + '</em></div>' +
        '<div class="wstats"><span>伤害 ' + w.damage + (w.pellets ? '×' + w.pellets : '') + '</span>' +
        '<span>射速 ' + w.rpm + '</span><span>弹匣 ' + w.magSize + '</span></div>' +
        '<div class="wbuy">' + btn + '</div>' +
        '</div>'
      );
    }).join('');
    $('armoryList').innerHTML = cards;
    $('armoryCoins').textContent = coins;
  }

  function bindUI() {
    const click = (el, fn) =>
      el.addEventListener('click', () => {
        FPS.Audio.init();
        FPS.Audio.play('ui', 0.8);
        fn();
      });
    document.querySelectorAll('[data-blue]').forEach((el) =>
      click(el, () => {
        cfg.blue = +el.dataset.blue;
        cfg.red = +el.dataset.red;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-kill]').forEach((el) =>
      click(el, () => {
        cfg.killTarget = +el.dataset.kill;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-diff]').forEach((el) =>
      click(el, () => {
        cfg.difficulty = el.dataset.diff;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-q]').forEach((el) =>
      click(el, () => {
        cfg.quality = el.dataset.q;
        applyQuality();
        renderMenu();
      })
    );
    document.querySelectorAll('[data-map]').forEach((el) =>
      click(el, () => {
        cfg.map = el.dataset.map;
        loadMap(cfg.map);
        renderMenu();
      })
    );
    document.querySelectorAll('[data-time]').forEach((el) =>
      click(el, () => {
        cfg.timeLimit = +el.dataset.time;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-mode]').forEach((el) =>
      click(el, () => {
        cfg.mode = el.dataset.mode;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-respawn]').forEach((el) =>
      click(el, () => {
        if (cfg.mode === 'combat') return;
        cfg.respawnDelay = +el.dataset.respawn;
        renderMenu();
      })
    );
    const step = (id, team, d) =>
      click($(id), () => {
        const next = cfg[team] + d;
        if (next < 1 || cfg.blue + cfg.red + d > R.maxTotal) return;
        cfg[team] = next;
        renderMenu();
      });
    step('blueMinus', 'blue', -1);
    step('bluePlus', 'blue', 1);
    step('redMinus', 'red', -1);
    step('redPlus', 'red', 1);
    click($('btnStart'), startMatch);
    click($('btnRestart'), startMatch);
    click($('btnMenu'), toMenu);
    click($('btnArmory'), openArmory);
    click($('btnArmoryBack'), closeArmory);

    // 武器库：槽位选择 / 购买 / 装备 / 卸下
    $('armory').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      if (act) {
        FPS.Audio.init();
        const id = act.dataset.id;
        if (act.dataset.act === 'buy') {
          if (FPS.Store.buy(id)) {
            FPS.Audio.play('buy', 0.9);
            // 仅当目标槽位为空时自动装上，避免覆盖已装备的武器
            if (!FPS.Store.bag()[armorySlot]) FPS.Store.setSlot(armorySlot, id);
          } else {
            FPS.Audio.play('deny', 0.8);
          }
        } else if (act.dataset.act === 'equip') {
          FPS.Store.setSlot(armorySlot, id);
          FPS.Audio.play('ui', 0.8);
        } else if (act.dataset.act === 'unequip') {
          if (FPS.Store.setSlot(+act.dataset.slot, null)) FPS.Audio.play('ui', 0.8);
          else FPS.Audio.play('deny', 0.8);
        }
        renderArmory();
        updateCoins();
        return;
      }
      const slot = e.target.closest('[data-slot]');
      if (slot) {
        FPS.Audio.init();
        FPS.Audio.play('ui', 0.8);
        armorySlot = +slot.dataset.slot;
        renderArmory();
      }
    });

    $('pause').addEventListener('click', () => {
      FPS.Audio.init();
      requestLock();
    });
    renderMenu();
  }

  /* ---------- 输入 ---------- */
  function requestLock() {
    if (NOLOCK) {
      if (state === 'paused') resume();
      return;
    }
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {
      /* 忽略：保持暂停，等待再次点击 */
    }
  }

  function resetInput() {
    input.keys = {};
    input.fire = false;
    input.firePressed = false;
    input.rmb = false;
    input.jump = false;
    input.dx = 0;
    input.dy = 0;
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    resetInput();
    $('pause').classList.remove('hidden');
  }

  function resume() {
    state = 'playing';
    $('pause').classList.add('hidden');
    last = performance.now();
  }

  function bindInput() {
    window.addEventListener('keydown', (e) => {
      if (state !== 'playing') return;
      input.keys[e.code] = true;
      switch (e.code) {
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
          G.weapons.selectSlot(+e.code.slice(5) - 1);
          break;
        case 'KeyR':
          G.weapons.reload();
          break;
        case 'KeyQ':
          G.weapons.selectBag(G.weapons.last);
          break;
        case 'Space':
          input.jump = true; // 锁存，保证快速点按也不会漏跳
          e.preventDefault();
          break;
        case 'Tab':
          e.preventDefault();
          break;
      }
    });
    window.addEventListener('keyup', (e) => {
      input.keys[e.code] = false;
    });
    window.addEventListener('blur', () => {
      input.keys = {};
      input.fire = false;
      input.rmb = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (state !== 'playing') return;
      FPS.Audio.init();
      if (!NOLOCK && document.pointerLockElement !== canvas) {
        requestLock();
        return;
      }
      if (e.button === 0) {
        input.fire = true;
        input.firePressed = true;
      } else if (e.button === 2) {
        input.rmb = true;
        G.weapons.toggleScope();
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) input.fire = false;
      else if (e.button === 2) input.rmb = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (state !== 'playing') return;
      if (NOLOCK || document.pointerLockElement === canvas) {
        input.dx += e.movementX || 0;
        input.dy += e.movementY || 0;
      }
    });
    window.addEventListener(
      'wheel',
      (e) => {
        if (state === 'playing') G.weapons.nextBag(e.deltaY > 0 ? 1 : -1);
      },
      { passive: true }
    );
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === canvas) {
        if (state === 'paused') resume();
      } else if (!NOLOCK) {
        pause();
      }
    });
    document.addEventListener('pointerlockerror', () => {
      if (!NOLOCK) pause();
    });
  }

  /* ---------- 对局生命周期 ---------- */
  function clearBots() {
    G.bots.forEach((b) => G.scene.remove(b.model.root));
    G.bots = [];
    G.combatants = [];
  }

  function addBot(team, i) {
    const name = FPS.BOT_NAMES[team][i % FPS.BOT_NAMES[team].length];
    const b = new FPS.Bot(G, team, name);
    G.bots.push(b);
    G.combatants.push(b);
  }

  function spawn(c) {
    const pts = G.map.spawns[c.team];
    let best = pts[0];
    let bestScore = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let s = Math.random() * 2;
      for (let j = 0; j < G.combatants.length; j++) {
        const o = G.combatants[j];
        if (o === c || !o.alive) continue;
        const d = U.dist2D(p.x, p.z, o.pos.x, o.pos.z);
        if (d < 1.3) s -= 100;
        if (o.team !== c.team) s += Math.min(d, 20) * 0.2;
      }
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    }
    c.pos.set(best.x, 0, best.z);
    c.vel.set(0, 0, 0);
    c.yaw = best.yaw;
    c.pitch = 0;
    c.health = P.health;
    c.alive = true;
    c.spawnProtect = R.spawnProtect;
    if (c.isPlayer) {
      G.weapons.reset();
      c.weapon = G.weapons.def;
      c.onGround = true;
      c.dip = 0;
      c.dipVel = 0;
      FPS.Audio.play('spawn', 0.8);
    } else {
      c.onSpawn();
    }
  }

  function startMatch() {
    FPS.Audio.init();
    FPS.Audio.play('start', 0.9);
    clearBots();
    G.player = new FPS.Player(G);
    G.combatants.push(G.player);
    for (let i = 0; i < cfg.blue - 1; i++) addBot(0, i);
    for (let i = 0; i < cfg.red; i++) addBot(1, i);

    G.diff = FPS.DIFFICULTY[cfg.difficulty];
    G.score = [0, 0];
    G.time = 0;
    G.timeLeft = cfg.timeLimit;
    G.headshots = 0;
    G.earned = 0;
    G.weapons.applyBag();
    G.fov = P.fov;
    G.fovPunch = 0;
    for (let i = 0; i < G.combatants.length; i++) spawn(G.combatants[i]);

    E.clear();
    FPS.HUD.reset(cfg);
    FPS.HUD.show(true);
    $('menu').classList.add('hidden');
    $('end').classList.add('hidden');
    $('pause').classList.add('hidden');
    resetInput();
    state = 'playing';
    last = performance.now();
    FPS.HUD.banner('战斗开始', '', 1.6);
    requestLock();
  }

  function toMenu() {
    state = 'menu';
    clearBots();
    E.clear();
    FPS.HUD.show(false);
    $('end').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('menu').classList.remove('hidden');
    G.camera.fov = P.fov;
    G.camera.updateProjectionMatrix();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function endMatch(winner) {
    if (state !== 'playing') return;
    state = 'ended';
    resetInput();
    // 金币结算：击杀 + 爆头加成 + 胜负奖励
    const eco = FPS.ECONOMY;
    let coins = G.player.kills * eco.kill + G.headshots * eco.headshot;
    coins += winner === 0 ? eco.win : winner === -1 ? eco.draw : eco.lose;
    G.earned = coins;
    FPS.Store.addCoins(coins);
    FPS.Store.recordMatch(G.player.kills, winner === 0);
    updateCoins();
    FPS.HUD.showEnd(winner, G.score, G.combatants, coins);
    const opt = FPS.TIME_OPTIONS.find((t) => t.sec === cfg.timeLimit);
    const em = $('endMode');
    if (em) {
      em.textContent =
        (cfg.mode === 'combat' ? '竞技模式' : '团队竞技') + ' · ' + (opt ? opt.label : cfg.timeLimit + ' 秒');
    }
    $('end').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    FPS.Audio.play(winner === 0 ? 'win' : 'lose', 0.9);
  }

  G.startMatch = startMatch;
  G.getState = () => state;
  G.getConfig = () => cfg;

  /* ---------- 伤害结算 ---------- */
  /** 发射一发子弹：场景与角色命中检测、命中表现、曳光 */
  G.fireBullet = function (shooter, ox, oy, oz, dx, dy, dz, def) {
    const hit = FPS.Physics.raycast(ox, oy, oz, dx, dy, dz, 220, G.map.colliders);
    let bestT = hit ? hit.t : 220;
    let victim = null;
    let zone = null;
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (!c.alive || c.team === shooter.team) continue;
      const h = FPS.Physics.rayHitActor(ox, oy, oz, dx, dy, dz, bestT, c.pos, c.isPlayer ? c.crouch : 0);
      if (h && h.t < bestT) {
        bestT = h.t;
        victim = c;
        zone = h.zone;
      }
    }
    const px = ox + dx * bestT;
    const py = oy + dy * bestT;
    const pz = oz + dz * bestT;
    if (victim) {
      const mul = zone === 'head' ? def.headMul : zone === 'leg' ? def.legMul : 1;
      G.damage(victim, shooter, def.damage * mul, zone, px, py, pz, dx, dy, dz);
    } else if (hit) {
      E.impact(px, py, pz, hit.nx, hit.ny, hit.nz, hit.box.kind);
    }
    if (shooter.isPlayer) E.muzzleWorld(G.camera, _m);
    else shooter.model.muzzleWorld(_m);
    E.tracer(_m.x, _m.y, _m.z, px, py, pz, def.tracerColor);
  };

  G.damage = function (victim, attacker, amount, zone, px, py, pz, dx, dy, dz) {
    if (!victim.alive || victim.spawnProtect > 0) return;
    const head = zone === 'head';
    if (!attacker.isPlayer && victim.isPlayer) amount *= G.diff.damageMul;
    victim.health -= amount;
    E.blood(px, py, pz, dx, dy, dz, head);
    if (attacker.isPlayer) {
      FPS.HUD.hitMarker(head, victim.health <= 0);
      FPS.Audio.play(head ? 'headshot' : 'hit', 0.8);
      FPS.HUD.damageNumber(px, py, pz, amount, head);
    }
    if (victim.isPlayer) victim.onDamaged(amount, attacker.pos.x, attacker.pos.z);
    else victim.onDamaged(attacker, amount);
    if (victim.health <= 0) G.kill(victim, attacker, head);
  };

  G.kill = function (victim, attacker, head) {
    victim.health = 0;
    victim.alive = false;
    victim.deaths++;
    victim.respawnTimer = cfg.mode === 'combat' ? Infinity : cfg.respawnDelay;
    victim.killedBy = attacker.name;
    attacker.kills++;
    if (head && attacker.isPlayer) G.headshots++;
    G.score[attacker.team]++;
    if (victim.model) victim.model.die();
    FPS.HUD.killFeed(attacker.name, victim.name, attacker.weapon.name, head, attacker.team, victim.team);
    if (attacker.isPlayer) {
      FPS.Audio.play('kill', 0.9);
      FPS.HUD.killPopup(victim.name, head);
    } else if (!victim.isPlayer) {
      FPS.Audio.playAt('death', victim.pos.x, victim.pos.y + 1, victim.pos.z, 0.9);
    }
    if (G.score[attacker.team] >= cfg.killTarget) endMatch(attacker.team);
  };

  /* ---------- 主循环 ---------- */
  function update(dt) {
    G.time += dt;
    G.timeLeft -= dt;
    const p = G.player;

    p.update(dt, input);
    G.camera.updateMatrixWorld();
    p.weapon = G.weapons.def;
    if (p.alive) p.spawnProtect = Math.max(0, p.spawnProtect - dt);
    G.weapons.update(dt, input);

    for (let i = 0; i < G.bots.length; i++) G.bots[i].update(dt);

    // 重生
    let respawnText = '';
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (c.alive) continue;
      if (cfg.mode === 'combat') {
        // 竞技模式：阵亡后不复活
        if (c.isPlayer) respawnText = '已阵亡 · 观战至本局结束';
        continue;
      }
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) spawn(c);
      else if (c.isPlayer) respawnText = '被 ' + c.killedBy + ' 击杀 · ' + Math.ceil(c.respawnTimer) + ' 秒后重生';
    }
    FPS.HUD.respawn(respawnText);

    // 竞技模式：一方全灭即分出胜负
    if (cfg.mode === 'combat') {
      let blue = 0;
      let red = 0;
      for (let i = 0; i < G.combatants.length; i++) {
        const c = G.combatants[i];
        if (!c.alive) continue;
        if (c.team === 0) blue++;
        else red++;
      }
      if (blue === 0 || red === 0) {
        endMatch(blue === 0 && red === 0 ? -1 : blue === 0 ? 1 : 0);
      }
    }

    // 视野：开镜缩放 + 开火瞬间的视野冲击
    const w = G.weapons;
    const scope = w.def.scope;
    const e = w.scopeT * w.scopeT * (3 - 2 * w.scopeT);
    G.fov = scope ? U.lerp(P.fov, scope.fov, e) : P.fov;
    G.fovPunch = U.damp(G.fovPunch, 0, 14, dt);
    G.camera.fov = G.fov + G.fovPunch;
    G.camera.updateProjectionMatrix();

    E.setViewport(renderer.domElement.height, G.camera.fov * DEG);
    G.map.update(G.clock);
    E.update(dt);
    FPS.Audio.setListener(G.camera.position.x, G.camera.position.y, G.camera.position.z, p.yaw);
    FPS.HUD.update(dt);

    input.dx = 0;
    input.dy = 0;
    input.firePressed = false;
    input.jump = false;

    if (state === 'playing' && G.timeLeft <= 0) {
      endMatch(G.score[0] === G.score[1] ? -1 : G.score[0] > G.score[1] ? 0 : 1);
    }
  }

  function render() {
    if (vmPass) vmPass.enabled = state !== 'menu';
    sky.position.copy(G.camera.position);
    sky.material.uniforms.uTime.value = G.clock;
    if (gradePass) gradePass.uniforms.uTime.value = G.clock;
    composer.render();
  }

  function loop(t) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.033, Math.max(0, (t - last) / 1000));
    last = t;
    G.clock += dt;
    if (state === 'playing') {
      update(dt);
    } else if (state === 'menu') {
      // 开始界面：镜头环绕当前地图
      menuAngle += dt * 0.07;
      const mc = menuCam;
      G.camera.position.set(Math.cos(menuAngle) * mc.rx, mc.h, Math.sin(menuAngle) * mc.rz);
      G.camera.lookAt(0, mc.ty, 0);
      G.map.update(G.clock);
      E.update(dt);
    }
    render();
  }

  window.addEventListener('DOMContentLoaded', G.init);
})();
