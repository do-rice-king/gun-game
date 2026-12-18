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
  const cfg = Object.assign({}, FPS.DEFAULTS);
  const input = { keys: {}, fire: false, firePressed: false, rmb: false, jump: false, dx: 0, dy: 0 };
  const _m = new THREE.Vector3();
  /** 近战判定锥形半角（±45°）的余弦 */
  const COS_HALF = Math.cos(45 * DEG);
  /** 菜单页：主菜单 / 新建游戏 / 仓库（选项面板单独控制） */
  const MENU_PAGES = ['menu', 'newgame', 'armory'];
  /** 军械库里当前选中的槽位 / 分类 / 搜索词 / 预览武器 */
  let armorySlot = 'primary';
  let armoryFilter = 'all';
  let armorySearch = '';
  let armorySelected = null;
  /** 军械库里当前选中的投掷物（null = 当前选中的是武器） */
  let armoryNade = null;
  /** 局内选包：面板是否打开、本次出生是否已开火 */
  let loadoutOpen = false;
  let attacked = false;

  /* ---------- 通用小工具 ---------- */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  /** HTML 转义：方案名等玩家输入会写进 innerHTML */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  }
  // 菜单结构由 index.html 提供；元素缺失时静默跳过，避免整个对局脚本因缺项而崩溃
  const setText = (id, text) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  const toggleHidden = (id, hidden) => {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !!hidden);
  };
  const on = (id, evt, fn) => {
    const el = $(id);
    if (el) el.addEventListener(evt, fn);
  };

  /* ---------- 视野 FOV 持久化 ----------
   * Store.saveSettings 的字段校正表里没有 fov，这里单独用一个键保存，避免丢失。
   */
  const FOV_KEY = 'fps.settings.fov.v1';
  let fovMem = null;
  /** 读取已保存的 FOV；未保存过返回 0 */
  function loadFov() {
    if (fovMem !== null) return fovMem;
    let v = NaN;
    try {
      v = parseFloat(window.localStorage.getItem(FOV_KEY));
    } catch (e) {
      v = NaN; // 隐私模式等场景：仅保留内存值
    }
    fovMem = Number.isFinite(v) ? U.clamp(Math.round(v), 65, 110) : 0;
    return fovMem;
  }
  function saveFov(v) {
    fovMem = U.clamp(Math.round(v), 65, 110);
    try {
      window.localStorage.setItem(FOV_KEY, String(fovMem));
    } catch (e) {
      /* 隐私模式：仅保留内存值 */
    }
  }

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
  G.prepLeft = 0;
  G.infectionStarted = false;
  G.waveKills = 0;
  G.waveTarget = 0;

  /* ---------- 投掷物 ---------- */
  /** 玩家当前投掷物：{ type: 种类 id, count: 剩余数量 } */
  G.nade = { type: null, count: 0 };
  /** 玩家已解锁的投掷物种类 */
  G.nadeUnlocked = [];
  /** 当前模式是否允许投掷物（感染体形态一律不可用） */
  G.nadeAllowed = true;

  /* ---------- 帧率监控与自动降档 ---------- */
  const AUTO_FPS_MIN = 40;
  let fpsFrames = 0;
  let fpsAccum = 0;
  let lowFpsSeconds = 0;
  let autoQualityCooldown = 0;

  /* ---------- 模式 ---------- */
  /** 当前模式的能力开关，由 cfg.mode 决定 */
  let MODE = resolveMode();
  function resolveMode() {
    const id = cfg.mode;
    return {
      id: id,
      teams: id !== 'ffa', // 是否有敌我阵营
      respawn: id === 'respawn' || id === 'ffa' || id.indexOf('infection') === 0, // 阵亡后是否复活
      ffa: id === 'ffa', // 个人竞技：各自为战
      waves: id === 'survival' || id === 'infection_defense', // 波次敌人
      bomb: id === 'bomb', // 爆破模式：回合制 C4
      wipeEnds: id === 'combat', // 一方全灭即分胜负
      infection: id === 'infection_classic' || id === 'infection' || id === 'infection_defense',
      infectionClassic: id === 'infection_classic',
      infectionPlayer: id === 'infection',
      infectionDefense: id === 'infection_defense',
      rules: FPS.MODE_RULES[id] || {},
      // 投掷物开关：默认允许，模式可用 MODE_RULES[id].throwables = false 关闭
      throwables: (FPS.MODE_RULES[id] || {}).throwables !== false,
    };
  }
  /** 两人之间是否互为敌人 */
  G.hostile = function (a, b) {
    if (!a || !b || a === b) return false;
    return MODE.ffa ? true : a.team !== b.team;
  };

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
  let menuDisabledPasses = [];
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
    menuDisabledPasses = [];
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
      menuDisabledPasses.push(gtao);
    }
    vmPass = new VmPass(G.weapons.vmScene, G.weapons.vmCamera);
    composer.addPass(vmPass);
    if (t.bloom) {
      const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.6, 1.4);
      composer.addPass(bloom);
      menuDisabledPasses.push(bloom);
    }
    composer.addPass(new THREE.OutputPass());
    gradePass = new THREE.ShaderPass(GradeShader);
    composer.addPass(gradePass);
    if (t.smaa) {
      const smaa = new THREE.SMAAPass();
      composer.addPass(smaa);
      menuDisabledPasses.push(smaa);
    }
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

  /** 释放地图资源：几何体与材质均为每次建图独占；贴图来自 gfx.js 缓存，不在此释放 */
  function disposeMap(group) {
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (let i = 0; i < mats.length; i++) mats[i].dispose();
      }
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
    G.map.detail.visible = (TIERS[cfg.quality] || TIERS.ultra).detail;
    // 导航网格精度：大图可以在地图里声明 nav.cell / nav.radius 降精度省 CPU；缺省沿用 0.5 m 细网格
    const navOpt = G.map.nav || {};
    G.grid = FPS.Nav.build(G.map.colliders, G.map.bounds, navOpt.cell || 0.5, navOpt.radius || 0.45);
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

  /** 从本地设置恢复对局参数、鼠标灵敏度、主音量与视野 */
  function applySettings() {
    const s = FPS.Store.settings();
    for (const k in cfg) {
      if (Object.prototype.hasOwnProperty.call(s, k)) cfg[k] = s[k];
    }
    FPS.PLAYER.sensitivity = s.sensitivity;
    FPS.Audio.setVolume(s.volume);
    const f = loadFov();
    if (f > 0) FPS.PLAYER.fov = f;
    G.fov = FPS.PLAYER.fov;
    MODE = resolveMode();
  }

  /* ---------- 初始化 ---------- */
  G.init = function () {
    // GtaoPass 依赖 three r187 的私有成员（_overrideVisibility / _visibilityCache），升级前务必回归验证
    if (THREE.REVISION !== '187') {
      console.warn('[FPS] three.js 版本为 r' + THREE.REVISION + '，本项目锁定 r187：GtaoPass 可能失效。');
    }
    canvas = $('game');
    applySettings();
    const q = new URLSearchParams(location.search).get('q');
    if (q && TIERS[q]) cfg.quality = q;
    syncOptionsUI();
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
    FPS.Throwables.init(G);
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
    MODE = resolveMode();
    G.mode = MODE; // 与本地 MODE 保持同一份引用，避免菜单切模式后 HUD 读到旧值
    $('blueVal').textContent = cfg.blue;
    $('redVal').textContent = cfg.red;
    $('totalVal').textContent = cfg.blue + cfg.red + ' / ' + R.maxTotal;
    $('bluePlus').disabled = cfg.blue + cfg.red >= R.maxTotal;
    $('redPlus').disabled = cfg.blue + cfg.red >= R.maxTotal;
    document.querySelectorAll('[data-blue]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.blue === cfg.blue && +el.dataset.red === cfg.red);
    });
    document.querySelectorAll('[data-diff]').forEach((el) => {
      el.classList.toggle('active', el.dataset.diff === cfg.difficulty);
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
    document.querySelectorAll('[data-bots]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.bots === cfg.bots);
    });
    // 按模式标注选项适用性：文案与判定都来自 modeDetails，避免与实际规则脱节
    // 不适用的配置整块隐藏（数值保留不清空，切回别的模式后原值还在）；部分生效的保留并给一行备注
    const details = FPS.modeDetails(cfg.mode);
    const applyCfg = (rowId, noteId, meta) => {
      const row = $(rowId);
      if (row) {
        row.classList.toggle('hidden', meta.level === 'off');
        row.classList.toggle('partial', meta.level === 'partial');
      }
      const note = $(noteId);
      if (note) note.textContent = meta.level === 'on' ? '' : meta.note;
    };
    applyCfg('timeRow', 'timeNote', details.configs.time);
    applyCfg('respawnRow', 'respawnNote', details.configs.respawn);
    applyCfg('peopleRow', 'peopleNote', details.configs.people);
    // P0-22/P0-23/P1-96：按模式切换人数区标题与控件，消除「个人竞技几 v 几」「感染防守敌方人数」的误导
    const peopleTitle = $('peopleTitle');
    const steppers = $('peopleSteppers');
    const presets = $('peoplePresets');
    const ffaRow = $('ffaRow');
    const redStepper = $('redStepper');
    const blueWho = $('blueWho');
    const redWho = $('redWho');
    if (peopleTitle) {
      peopleTitle.textContent = MODE.ffa
        ? '对手数量（各自为战）'
        : MODE.infectionDefense
        ? '队友数量'
        : MODE.infection
        ? '参战人数（开局全员人类）'
        : MODE.bomb
        ? '进攻方（含你）/ 防守方'
        : '双方人数（总人数上限 10）';
    }
    if (steppers) toggleHidden(steppers, MODE.ffa);
    if (presets) toggleHidden(presets, MODE.ffa || MODE.infectionDefense);
    if (ffaRow) toggleHidden(ffaRow, !MODE.ffa);
    if (redStepper) toggleHidden(redStepper, MODE.infectionDefense);
    if (blueWho) blueWho.textContent = MODE.infectionDefense ? '队友' : MODE.bomb ? '进攻' : MODE.infection ? '人数' : '我方';
    if (redWho) redWho.textContent = MODE.bomb ? '防守' : '敌方';
    const rulesEl = $('modeRules');
    if (rulesEl) {
      rulesEl.innerHTML = details.rules
        .map(
          (r) =>
            '<div><span class="k">' + r.k + '</span><span class="v' + (MODE.infection ? ' infected' : '') + '">' + r.v + '</span></div>'
        )
        .join('');
    }
    const md = $('modeDesc');
    if (md) {
      const m = FPS.MODES.find((x) => x.id === cfg.mode);
      md.textContent = m ? m.desc : '';
    }
    const def = FPS.MAPS.find((m) => m.id === cfg.map) || FPS.MAPS[0];
    const desc = $('mapDesc');
    if (desc) desc.textContent = def.desc;
    setText('ngSummary', summaryText(details));
    // 菜单里改动的对局参数随每次刷新落盘；灵敏度 / 音量 / FOV 由选项面板单独保存
    FPS.Store.saveSettings(cfg);
    updateCoins();
  }

  /** 本局摘要：模式 · 地图 · 人数 · 时长 · 复活 · 难度（不适用的项给出模式专属说明） */
  function summaryText(details) {
    const mode = FPS.MODES.find((m) => m.id === cfg.mode);
    const map = FPS.MAPS.find((m) => m.id === cfg.map) || FPS.MAPS[0];
    const c = details.configs;
    const time = FPS.TIME_OPTIONS.find((t) => t.sec === cfg.timeLimit);
    const resp = FPS.RESPAWN_OPTIONS.find((t) => t.sec === cfg.respawnDelay);
    const diff = FPS.DIFFICULTY[cfg.difficulty];
    // P0-22/P0-23/P1-90：摘要按模式语义输出，不再一律「blue v red」
    let peopleText;
    if (MODE.ffa) peopleText = '共 ' + (cfg.bots + 1) + ' 人各自为战';
    else if (MODE.infectionDefense) peopleText = '人类 ' + cfg.blue + ' 人 · 波次感染体';
    else if (MODE.infection) peopleText = '参战 ' + (cfg.blue - 1 + cfg.red) + ' 人 · 随机出现感染者';
    else if (MODE.bomb) peopleText = '进攻 ' + cfg.blue + ' · 防守 ' + cfg.red;
    else if (c.people.level === 'off') peopleText = '波次敌人';
    else peopleText = cfg.blue + ' v ' + cfg.red;
    let respawnText;
    if (c.respawn.level === 'off') {
      respawnText = MODE.bomb
        ? '回合内不复活'
        : MODE.infection
        ? '感染者固定 ' + FPS.INFECTION_RULES.infectedRespawn + ' 秒复活'
        : MODE.waves
        ? '阵亡即结束'
        : '阵亡不复活';
    } else {
      respawnText = '复活 ' + (resp ? resp.label : cfg.respawnDelay + ' 秒');
    }
    return [
      mode ? mode.label : cfg.mode,
      map.name,
      peopleText,
      c.time.level === 'off' ? '回合制' : time ? time.label : cfg.timeLimit + ' 秒',
      respawnText,
      diff ? diff.label : cfg.difficulty,
    ].join(' · ');
  }

  /** 切换菜单页；传 null 时全部隐藏（进入对局） */
  function showPage(name) {
    MENU_PAGES.forEach((id) => toggleHidden(id, id !== name));
  }

  /** 新建游戏：左导航切换右侧内容面板 */
  function setTab(tab) {
    document.querySelectorAll('#newgame [data-tab]').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === tab);
    });
    const panes = { mode: 'tabMode', map: 'tabMap', rules: 'tabRules' };
    for (const k in panes) toggleHidden(panes[k], k !== tab);
  }

  function updateCoins() {
    const c = FPS.Store.coins();
    const el = $('coinVal');
    if (el) el.textContent = c;
    const el2 = $('armoryCoins');
    if (el2) el2.textContent = c;
  }

  /* ---------- 军械库：方案列表 / 槽位 / 分类筛选 / 3D 预览 ---------- */
  function openArmory() {
    renderArmory();
    showPage('armory');
    if (FPS.ArmoryPreview) {
      FPS.ArmoryPreview.init($('previewCanvas'));
      FPS.ArmoryPreview.setActive(true);
      // 投掷物没有枪模预览：选中投掷物时保留上一把武器的模型
      FPS.ArmoryPreview.show(armoryNade ? armorySelected || FPS.WEAPON_ORDER[0] : armorySelected || FPS.WEAPON_ORDER[0]);
    }
  }

  function closeArmory() {
    if (FPS.ArmoryPreview) FPS.ArmoryPreview.setActive(false);
    showPage('menu');
  }

  /** 槽位补丁：{ 槽位: 武器 id }（槽位名是变量，不能直接写字面量） */
  function slotPatch(slot, id) {
    const p = {};
    p[slot] = id;
    return p;
  }

  /** 槽位盒：序号 + 槽位名 + 武器名；副武器可卸下；当前选中的槽位高亮 */
  function slotBox(key, bag) {
    const w = bag[key] ? FPS.WEAPONS[bag[key]] : null;
    return (
      '<div class="slot' + (key === armorySlot ? ' active' : '') + (w ? '' : ' empty') + '" data-act="slot" data-slot="' + key + '">' +
      '<span class="sn">' + (FPS.SLOT_KEYS.indexOf(key) + 1) + '</span>' +
      '<span class="sw">' + FPS.SLOT_LABEL[key] + '：' + (w ? esc(w.name) : '空') + '</span>' +
      (key === 'secondary' && w ? '<button class="slotx" data-act="unequip" title="卸下">✕</button>' : '') +
      '</div>'
    );
  }

  /** 属性条：把数值压到 0~1 再画成渐变进度条 */
  function statBar(label, value, max) {
    const pct = Math.round(U.clamp(value / max, 0.04, 1) * 100);
    return '<div class="statline"><span>' + label + '</span><div class="statbar"><i style="width:' + pct + '%"></i></div></div>';
  }

  /** 武器数值摘要（近战与枪械字段不同） */
  function weaponStats(w) {
    if (w.melee) return { dmg: w.melee.damage, rpm: Math.round(60 / w.melee.cooldown), mag: 0, reload: 0, spread: 0 };
    return {
      dmg: w.damage * (w.pellets || 1),
      rpm: w.rpm,
      mag: w.magSize,
      reload: w.reloadTime,
      spread: w.spreadBase,
    };
  }

  /** 武器卡：点击选中进详情面板；按钮独立触发购买 / 装备 */
  function weaponCard(id, bag, coins) {
    const w = FPS.WEAPONS[id];
    const owned = FPS.Store.owns(id);
    const equipped = bag[w.slot] === id;
    const s = weaponStats(w);
    const btn = owned
      ? '<button class="mini' + (equipped ? ' on' : '') + '" data-act="equip" data-id="' + id + '">' +
        (equipped ? '已装备' : '装备到' + FPS.SLOT_LABEL[w.slot]) + '</button>'
      : '<button class="mini buy" data-act="buy" data-id="' + id + '"' + (coins < w.price ? ' disabled' : '') + '>' +
        w.price + ' 金币解锁</button>';
    return (
      '<div class="wcard' + (owned ? ' owned' : ' locked') + (equipped ? ' equipped' : '') +
      (id === armorySelected ? ' selected' : '') + '" data-act="select" data-id="' + id + '">' +
      '<div class="wname">' + esc(w.name) + '<span class="badge">' + esc(w.cls) + '</span>' +
      '<span class="price' + (owned ? ' owned' : '') + '">' + (owned ? (equipped ? '出战中' : '已拥有') : '¥' + w.price) + '</span></div>' +
      '<div class="wstats">' + statBar('伤害', s.dmg, 120) + statBar('射速', s.rpm, 1100) +
      (s.mag ? statBar('弹匣', s.mag, 60) : statBar('范围', w.melee.range, 3)) + '</div>' +
      '<div class="wbuy">' + btn + '</div></div>'
    );
  }

  /** 投掷物卡：与武器卡并列展示，点击选中进详情面板，按钮解锁 */
  function nadeCard(id, coins) {
    const t = FPS.THROWABLES[id];
    const owned = FPS.Store.ownsNade(id);
    const btn = owned
      ? '<button class="mini on" data-act="nade-owned" data-id="' + id + '">已解锁</button>'
      : '<button class="mini buy" data-act="nade-buy" data-id="' + id + '"' + (coins < t.price ? ' disabled' : '') + '>' +
        t.price + ' 金币解锁</button>';
    const stats = t.flash
      ? statBar('致盲时长', t.maxBlind, 3) + statBar('有效半径', t.blastRadius, 12) + statBar('引信', t.fuse, 5)
      : t.smoke
      ? statBar('持续时间', FPS.SMOKE.cloudDuration, 20) + statBar('烟云半径', t.blastRadius, 10) + statBar('引信', t.fuse, 5)
      : statBar('爆炸伤害', t.blastDamage, 150) + statBar('爆炸半径', t.blastRadius, 10) + statBar('引信', t.fuse, 5);
    return (
      '<div class="wcard' + (owned ? ' owned' : ' locked') + (id === armoryNade ? ' selected' : '') +
      '" data-act="nade-select" data-id="' + id + '">' +
      '<div class="wname">' + esc(t.name) + '<span class="badge">' + esc(t.cls) + '</span>' +
      '<span class="price' + (owned ? ' owned' : '') + '">' + (owned ? '已解锁' : '¥' + t.price) + '</span></div>' +
      '<div class="wstats">' + stats + '</div>' +
      '<div class="wbuy">' + btn + '</div></div>'
    );
  }

  /** 投掷物详情面板（无 3D 预览，用数值说明代替） */
  function renderNadePanel(id) {
    const t = FPS.THROWABLES[id];
    if (!t) return;
    const owned = FPS.Store.ownsNade(id);
    const coins = FPS.Store.coins();
    const cell = (k, v) => '<div><span class="k">' + k + '</span><span class="v">' + v + '</span></div>';
    const btn = owned
      ? '<div class="detail-action"><button class="mini on" disabled>已解锁 · 每局携带 ' + t.count + ' 个</button></div>'
      : '<div class="detail-action"><button class="mini buy" data-act="nade-buy" data-id="' + id + '"' +
        (coins < t.price ? ' disabled' : '') + '>' + t.price + ' 金币解锁</button></div>';
    $('previewInfo').innerHTML =
      '<div class="detail-name">' + esc(t.name) + '</div>' +
      '<div class="detail-class">' + esc(t.cls) + ' · 局内用 G 键投掷，4 键切换种类</div>' +
      '<div class="detail-desc">' + (t.flash
        ? '落地后引信 ' + t.fuse + ' 秒爆开强光，正对爆炸点最多致盲 ' + t.maxBlind +
          ' 秒，有效半径 ' + t.blastRadius + ' 米。不造成伤害，只让视野短暂失效。'
        : t.smoke
        ? '落地后引信 ' + t.fuse + ' 秒爆开一团烟雾，持续 ' + FPS.SMOKE.cloudDuration +
          ' 秒，半径 ' + t.blastRadius + ' 米。不造成伤害，但 Bot 看不见穿烟的你。'
        : '抛物线飞行，落地后引信 ' + t.fuse + ' 秒爆炸，爆炸半径 ' + t.blastRadius +
          ' 米。伤害随距离线性衰减，被墙遮挡时大幅削弱。') + '</div>' +
      '<div class="detail-stats">' + (t.flash
        ? cell('致盲时长', t.maxBlind + ' s') + cell('有效半径', t.blastRadius + ' m') +
          cell('引信', t.fuse + ' s') + cell('每局携带', t.count + ' 个')
        : t.smoke
        ? cell('持续时间', FPS.SMOKE.cloudDuration + ' s') + cell('烟云半径', t.blastRadius + ' m') +
          cell('引信', t.fuse + ' s') + cell('每局携带', t.count + ' 个')
        : cell('爆炸伤害', t.blastDamage) + cell('爆炸半径', t.blastRadius + ' m') +
          cell('引信', t.fuse + ' s') + cell('每局携带', t.count + ' 个')) + '</div>' + btn;
  }

  /** 右侧详情：3D 预览下方的完整数值与操作 */
  function renderPreviewPanel(bag, coins) {
    const id = armorySelected;
    if (!id || !FPS.WEAPONS[id]) {
      $('previewInfo').innerHTML = '<div class="detail-name">选择一把武器</div><div class="detail-desc">点击左侧卡片查看模型与详细属性。</div>';
      return;
    }
    const w = FPS.WEAPONS[id];
    const s = weaponStats(w);
    const owned = FPS.Store.owns(id);
    const equipped = bag[w.slot] === id;
    const btn = owned
      ? '<button class="mini' + (equipped ? ' on' : '') + '" data-act="equip" data-id="' + id + '">' +
        (equipped ? '已装备' : '装备到' + FPS.SLOT_LABEL[w.slot]) + '</button>'
      : '<button class="mini buy" data-act="buy" data-id="' + id + '"' + (coins < w.price ? ' disabled' : '') + '>' +
        w.price + ' 金币解锁</button>';
    const cell = (k, v) => '<div><span class="k">' + k + '</span><span class="v">' + v + '</span></div>';
    $('previewInfo').innerHTML =
      '<div class="detail-name">' + esc(w.name) + '</div>' +
      '<div class="detail-class">' + esc(w.cls) + ' · ' + esc(FPS.SLOT_LABEL[w.slot]) + '</div>' +
      '<div class="detail-desc">' + (w.melee
        ? '近战武器，命中范围 ' + w.melee.range + ' 米，冷却 ' + w.melee.cooldown + ' 秒。'
        : '射速 ' + w.rpm + ' 发/分，换弹 ' + w.reloadTime + ' 秒，基础散布 ' + w.spreadBase + '°，' +
          (w.scope ? '支持开镜。' : '机械瞄具。')) + '</div>' +
      '<div class="detail-stats">' +
      cell('单发伤害', s.dmg) + cell('射速', s.rpm) + cell('弹匣', s.mag || '—') +
      cell('换弹', s.reload ? s.reload + 's' : '—') + cell('头部倍率', w.headMul || w.melee.headMul || '—') +
      cell('价格', w.price ? w.price + ' 金币' : '免费') + '</div>' +
      '<div class="detail-action">' + btn + '</div>';
  }

  /** 分类标签与武器网格（搜索只重绘网格，不吞掉输入框焦点） */
  function renderShopTabs() {
    const classes = [];
    FPS.WEAPON_ORDER.forEach((id) => {
      const cls = FPS.WEAPONS[id].cls;
      if (classes.indexOf(cls) < 0) classes.push(cls);
    });
    // 投掷物独立成一个分类（不进武器槽位）
    const tabs = ['all'].concat(classes).concat(['投掷物']);
    $('shopTabs').innerHTML = tabs
      .map((c) => '<button class="shop-tab' + (c === armoryFilter ? ' active' : '') +
        '" data-act="filter" data-filter="' + esc(c) + '">' + (c === 'all' ? '全部' : esc(c)) + '</button>')
      .join('');
  }

  function renderShopList() {
    // 投掷物分类：单独渲染，不混入武器网格
    if (armoryFilter === '投掷物') {
      const coins = FPS.Store.coins();
      const q = armorySearch.trim().toLowerCase();
      const ids = FPS.THROWABLE_ORDER.filter((id) => {
        const t = FPS.THROWABLES[id];
        if (!q) return true;
        return (t.name + ' ' + t.cls + ' ' + id).toLowerCase().indexOf(q) >= 0;
      });
      $('armoryList').innerHTML = ids.length
        ? ids.map((id) => nadeCard(id, coins)).join('')
        : '<div class="shop-empty">没有匹配的投掷物</div>';
      return;
    }
    const bag = FPS.Store.bag();
    const coins = FPS.Store.coins();
    const q = armorySearch.trim().toLowerCase();
    const ids = FPS.WEAPON_ORDER.filter((id) => {
      const w = FPS.WEAPONS[id];
      if (armoryFilter !== 'all' && w.cls !== armoryFilter) return false;
      if (!q) return true;
      return (w.name + ' ' + w.cls + ' ' + id).toLowerCase().indexOf(q) >= 0;
    });
    $('armoryList').innerHTML = ids.length
      ? ids.map((id) => weaponCard(id, bag, coins)).join('')
      : '<div class="shop-empty">没有匹配的武器</div>';
  }

  function renderArmory() {
    const bags = FPS.Store.bags();
    const active = FPS.Store.active();
    const bag = bags[active];
    const coins = FPS.Store.coins();
    if (!armorySelected || !FPS.WEAPONS[armorySelected]) armorySelected = FPS.WEAPON_ORDER[0];
    $('bagList').innerHTML = bags
      .map(
        (b, i) =>
          '<div class="slot' + (i === active ? ' active' : '') + '" data-act="bag" data-bag="' + i + '">' +
          '<span class="sn">' + (i + 1) + '</span><span class="sw">' + esc(b.name) + '</span>' +
          (bags.length > 1 ? '<button class="slotx" data-act="bag-remove" data-bag="' + i + '" title="删除">✕</button>' : '') +
          '</div>'
      )
      .join('');
    $('btnBagAdd').disabled = bags.length >= FPS.MAX_BAGS;
    $('bagName').value = bag.name;
    $('slotPrimary').innerHTML = slotBox('primary', bag);
    $('slotSecondary').innerHTML = slotBox('secondary', bag);
    $('slotMelee').innerHTML = slotBox('melee', bag);
    renderShopTabs();
    $('shopSearch').value = armorySearch;
    renderShopList();
    if (armoryNade) renderNadePanel(armoryNade);
    else renderPreviewPanel(bag, coins);
    updateCoins();
  }

  /** 提交方案名（失焦或回车）：就地改左侧列表，避免重建 DOM 吞掉正在进行的点击 */
  function commitBagName() {
    const el = $('bagName');
    if (el.value === FPS.Store.bag().name) return;
    if (!FPS.Store.setBag(FPS.Store.active(), { name: el.value })) FPS.Audio.play('deny', 0.8);
    const name = FPS.Store.bag().name;
    const cur = $('bagList').querySelector('.slot.active .sw');
    if (cur) cur.textContent = name;
    el.value = name;
  }

  function bindUI() {
    const click = (el, fn) =>
      el.addEventListener('click', () => {
        FPS.Audio.init();
        FPS.Audio.play('ui', 0.8);
        fn();
      });
    const cfgAllows = (key) => FPS.modeDetails(cfg.mode).configs[key].level !== 'off';
    document.querySelectorAll('[data-blue]').forEach((el) =>
      click(el, () => {
        if (!cfgAllows('people') && !MODE.ffa) return;
        cfg.blue = +el.dataset.blue;
        cfg.red = +el.dataset.red;
        renderMenu();
      })
    );
    // P0-22：个人竞技的对手数量独立于 blue/red，避免「几 v 几」语义
    document.querySelectorAll('[data-bots]').forEach((el) =>
      click(el, () => {
        cfg.bots = +el.dataset.bots;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-diff]').forEach((el) =>
      click(el, () => {
        cfg.difficulty = el.dataset.diff;
        renderMenu();
      })
    );
    // 选项面板：画质 / 灵敏度 / FOV / 音量 / 返回 / 退出
    document.querySelectorAll('#optQuality [data-optq]').forEach((el) =>
      click(el, () => {
        cfg.quality = el.dataset.optq;
        lowFpsSeconds = 0;
        autoQualityCooldown = 10; // 手动选择后 10 秒内不自动降档
        applyQuality();
        FPS.Store.saveSettings({ quality: cfg.quality });
        syncOptionsUI();
      })
    );
    $('optSens').addEventListener('input', (e) => {
      const v = +e.target.value;
      P.sensitivity = v / 10000;
      $('optSensVal').textContent = v;
      FPS.Store.saveSettings({ sensitivity: P.sensitivity });
    });
    $('optFov').addEventListener('input', (e) => {
      const v = +e.target.value;
      P.fov = v;
      G.fov = v;
      G.camera.fov = v;
      G.camera.updateProjectionMatrix();
      $('optFovVal').textContent = v;
      saveFov(v);
    });
    $('optVol').addEventListener('input', (e) => {
      const v = +e.target.value;
      FPS.Audio.setVolume(v);
      $('optVolVal').textContent = Math.round(v * 100) + '%';
      FPS.Store.saveSettings({ volume: v });
    });
    $('optResume').addEventListener('click', () => {
      FPS.Audio.init();
      closeOptions(false);
      if (state === 'paused') requestResume();
    });
    $('optMenu').addEventListener('click', () => {
      FPS.Audio.init();
      closeOptions(true);
    });
    $('optBack').addEventListener('click', () => {
      FPS.Audio.init();
      closeOptions(false);
    });
    document.querySelectorAll('[data-map]').forEach((el) =>
      click(el, () => {
        cfg.map = el.dataset.map;
        loadMap(cfg.map);
        renderMenu();
      })
    );
    document.querySelectorAll('[data-time]').forEach((el) =>
      click(el, () => {
        if (!cfgAllows('time')) return;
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
        if (!cfgAllows('respawn')) return;
        cfg.respawnDelay = +el.dataset.respawn;
        renderMenu();
      })
    );
    const step = (id, team, d) =>
      click($(id), () => {
        if (!cfgAllows('people')) return;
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
    // P1-71：结算页「换模式」→ 直接进入新建游戏面板
    click($('btnChangeMode'), () => {
      toMenu();
      showPage('newgame');
      renderMenu();
    });
    click($('btnMenu'), toMenu);
    // 主菜单三入口：新建游戏 / 仓库 / 设置
    click($('btnNewGame'), () => {
      showPage('newgame');
      renderMenu();
    });
    click($('btnNewGameBack'), () => showPage('menu'));
    click($('btnArmory'), openArmory);
    click($('btnArmoryBack'), closeArmory);
    click($('btnSettings'), openOptions);
    // 新建游戏：左导航切换内容面板
    document.querySelectorAll('#newgame [data-tab]').forEach((el) => click(el, () => setTab(el.dataset.tab)));

    // 军械库：方案 / 分类 / 搜索结果 / 选中预览 / 购买 / 装备 / 卸下
    $('armory').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      if (!act) return;
      FPS.Audio.init();
      const kind = act.dataset.act;
      const id = act.dataset.id;
      if (kind === 'filter') {
        armoryFilter = act.dataset.filter;
        FPS.Audio.play('ui', 0.8);
        renderShopTabs();
        renderShopList();
        return;
      }
      if (kind === 'select') {
        if (armorySelected === id) return;
        armorySelected = id;
        armoryNade = null;
        FPS.Audio.play('ui', 0.8);
        renderShopList();
        renderPreviewPanel(FPS.Store.bag(), FPS.Store.coins());
        if (FPS.ArmoryPreview) FPS.ArmoryPreview.show(id);
        return;
      }
      if (kind === 'nade-select') {
        if (armoryNade === id) return;
        armoryNade = id;
        FPS.Audio.play('ui', 0.8);
        renderShopList();
        renderNadePanel(id);
        return;
      }
      if (kind === 'nade-buy') {
        const ok = FPS.Store.buyNade(id);
        FPS.Audio.play(ok ? 'buy' : 'deny', 0.8);
        renderArmory();
        renderNadePanel(id);
        return;
      }
      if (kind === 'nade-owned') {
        FPS.Audio.play('ui', 0.8);
        return;
      }
      const active = FPS.Store.active();
      let ok = true;
      if (kind === 'buy') {
        ok = FPS.Store.buy(id);
        if (ok) {
          const slot = FPS.WEAPONS[id].slot;
          if (!FPS.Store.bag()[slot]) ok = FPS.Store.setBag(active, slotPatch(slot, id));
          armorySlot = slot;
        }
      } else if (kind === 'equip') {
        const slot = FPS.WEAPONS[id].slot;
        ok = FPS.Store.setBag(active, slotPatch(slot, id));
        armorySlot = slot;
      } else if (kind === 'unequip') {
        ok = FPS.Store.setBag(active, { secondary: null });
      } else if (kind === 'bag') {
        ok = FPS.Store.setActive(+act.dataset.bag);
      } else if (kind === 'bag-remove') {
        ok = FPS.Store.removeBag(+act.dataset.bag);
      } else if (kind === 'slot') {
        armorySlot = act.dataset.slot;
      }
      FPS.Audio.play(!ok ? 'deny' : kind === 'buy' ? 'buy' : 'ui', 0.8);
      if (id && FPS.WEAPONS[id]) armorySelected = id;
      renderArmory();
      if (FPS.ArmoryPreview && armorySelected) FPS.ArmoryPreview.show(armorySelected);
    });
    $('shopSearch').addEventListener('input', (e) => {
      armorySearch = e.target.value;
      renderShopList();
    });
    $('btnBagAdd').addEventListener('click', () => {
      FPS.Audio.init();
      FPS.Audio.play(FPS.Store.addBag() < 0 ? 'deny' : 'ui', 0.8);
      renderArmory();
    });
    $('bagName').addEventListener('blur', commitBagName);
    $('bagName').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      commitBagName();
      e.target.blur();
    });

    $('pauseResume').addEventListener('click', () => {
      FPS.Audio.init();
      requestResume();
    });
    $('pauseOptions').addEventListener('click', () => {
      FPS.Audio.init();
      openOptions();
    });
    $('pauseMenu').addEventListener('click', () => {
      FPS.Audio.init();
      toMenu();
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

  /** 从暂停菜单继续：必须在用户手势中请求指针锁定，浏览器可能拒绝（此时保持暂停） */
  function requestResume() {
    if (state !== 'paused' || optionsOpen) return;
    requestLock();
  }

  function resetInput() {
    input.keys = {};
    input.fire = false;
    input.firePressed = false;
    input.rmb = false;
    input.jump = false;
    input.dx = 0;
    input.dy = 0;
    FPS.HUD.showScoreboard(false);
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    resetInput();
    resetLoadout();
    $('pause').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /* ---------- 选项面板（主菜单与局内 Esc 共用） ---------- */
  let optionsOpen = false;
  let optionsFromGame = false;
  /** 打开选项面板：局内先暂停对局；主菜单里只显示「返回主菜单」 */
  function openOptions() {
    if (optionsOpen) return;
    const inGame = state === 'playing' || state === 'paused';
    if (!inGame && state !== 'menu') return;
    if (state === 'playing') pause();
    optionsFromGame = inGame;
    $('pause').classList.add('hidden');
    optionsOpen = true;
    toggleHidden('optResume', !inGame);
    toggleHidden('optMenu', !inGame);
    toggleHidden('optBack', inGame);
    $('options').classList.remove('hidden');
    syncOptionsUI();
  }
  /** 关闭选项面板：backToMenu=true 时退出到主菜单，否则局内回到暂停菜单；主菜单里打开的只收起面板 */
  function closeOptions(backToMenu) {
    if (!optionsOpen) return;
    optionsOpen = false;
    $('options').classList.add('hidden');
    if (state === 'menu') {
      showPage('menu');
      return;
    }
    if (backToMenu) {
      toMenu();
      return;
    }
    if (optionsFromGame) $('pause').classList.remove('hidden');
  }
  /** 把当前设置同步到面板控件 */
  function syncOptionsUI() {
    document.querySelectorAll('#optQuality [data-optq]').forEach((el) => {
      el.classList.toggle('active', el.dataset.optq === cfg.quality);
    });
    const sens = $('optSens');
    const fov = $('optFov');
    const vol = $('optVol');
    if (sens) {
      sens.value = Math.round(P.sensitivity * 10000);
      $('optSensVal').textContent = sens.value;
    }
    if (fov) {
      fov.value = Math.round(P.fov);
      $('optFovVal').textContent = Math.round(P.fov);
    }
    if (vol) {
      const v = FPS.Store.settings().volume;
      vol.value = v;
      $('optVolVal').textContent = Math.round(v * 100) + '%';
    }
  }

  function resume() {
    state = 'playing';
    $('pause').classList.add('hidden');
    last = performance.now();
  }

  /* ---------- 局内选包（B 键） ---------- */
  /** 本次出生是否还能换包：活着、是人类、还没开过火；感染三模式只在准备期内 */
  function loadoutLocked() {
    const p = G.player;
    if (!p || !p.alive || p.infected || attacked) return true;
    return MODE.infection && G.infectionStarted;
  }

  /** 刷新选包提示与横条（每帧调用；HUD 只在内容变化时重建 DOM） */
  function syncLoadout() {
    const p = G.player;
    if (!p) return;
    const locked = loadoutLocked();
    FPS.HUD.loadoutTip(locked ? '' : '按 B 选择背包（开枪后锁定）');
    if (!loadoutOpen) return;
    const bags = FPS.Store.bags();
    let hint;
    if (p.infected) hint = '感染者没有背包';
    else if (!p.alive) hint = '阵亡后无法更换背包';
    else if (attacked) hint = '本次出生已开火 · 背包已锁定';
    else if (MODE.infection && G.infectionStarted) hint = '准备期已结束 · 背包已锁定';
    else if (bags.length > 1) hint = '按数字键 1–' + bags.length + ' 选择方案 · B / Esc / 鼠标左键关闭';
    else hint = 'B / Esc / 鼠标左键关闭';
    FPS.HUD.setLoadout(bags, { active: FPS.Store.active(), disabled: locked, infected: !!p.infected, hint: hint });
  }

  function closeLoadout() {
    loadoutOpen = false;
    FPS.HUD.showLoadout(false);
  }

  function toggleLoadout() {
    if (loadoutOpen) {
      closeLoadout();
      return;
    }
    loadoutOpen = true;
    G.weapons.clearLatch(); // 面板打开期间不开火：丢弃举枪途中锁存的开火意图
    FPS.HUD.showLoadout(true);
    syncLoadout();
    FPS.Audio.play('ui', 0.8);
  }

  /** 收面板并清提示（暂停 / 结算 / 回菜单 / 开局时调用） */
  function resetLoadout() {
    closeLoadout();
    FPS.HUD.loadoutTip('');
  }

  /** 数字键选方案：立即换包并刷新 HUD 槽位条；越界或已锁定时拒绝 */
  function pickLoadout(i) {
    if (i >= FPS.Store.bags().length || loadoutLocked()) {
      FPS.Audio.play('deny', 0.8);
      return;
    }
    FPS.Store.setActive(i);
    G.weapons.applyBag();
    G.weapons.reset();
    G.weapons.raise();
    FPS.HUD.buildBags();
    FPS.Audio.play('switch', 0.8);
    syncLoadout();
  }

  function bindInput() {
    window.addEventListener('keydown', (e) => {
      // Esc：关闭选包 / 收选项面板 / 暂停（浏览器退出指针锁定时也会触发暂停菜单）
      if (e.code === 'Escape') {
        e.preventDefault();
        if (loadoutOpen) closeLoadout();
        else if (optionsOpen) closeOptions(false);
        else if (state === 'playing') pause();
        else if (state === 'paused') requestResume();
        return;
      }
      if (state !== 'playing') return;
      // B：开 / 关局内选包面板（不暂停、不释放鼠标锁定）
      if (e.code === 'KeyB') {
        if (!e.repeat) toggleLoadout();
        return;
      }
      // P1-62：H 关闭 / 重新呼出本局目标卡（不写入 input.keys，避免影响移动/开火）
      if (e.code === 'KeyH') {
        if (!e.repeat) FPS.HUD.toggleObjective(objectiveData(), 8);
        return;
      }
      // 面板打开期间是模态的：数字键 1–5 选方案（不切枪），其余操作不响应，移动与视角照常
      if (loadoutOpen) {
        if (!e.repeat && /^Digit[1-5]$/.test(e.code)) pickLoadout(+e.code.slice(5) - 1);
        input.keys[e.code] = true;
        return;
      }
      // P0-21：F 键改为一次性承诺——按了就必定成为首名感染者，不可取消；不按则排除出抽取池
      if (e.code === 'KeyF' && !input.keys.KeyF) {
        if (MODE.infectionPlayer && G.prepLeft > 0 && G.player.alive && !G.player.infectionBoost) {
          G.player.infectionBoost = true;
          FPS.Audio.play('start', 1.0);
          FPS.HUD.banner('已承诺：你将成为首名感染者', 'danger', 2);
          FPS.HUD.prompt('已承诺 · 近战一击转化，复活 ' + FPS.INFECTION_RULES.infectedRespawn + ' 秒 · ' + Math.ceil(G.prepLeft) + 's', true);
        }
      }
      input.keys[e.code] = true;
      // 被闪光弹致盲期间禁止切换武器 / 投掷物与投掷（移动在 update 里屏蔽）
      const flashed = FPS.HUD.isFlashed();
      switch (e.code) {
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
          if (!flashed) G.weapons.requestSlot(+e.code.slice(5) - 1);
          break;
        case 'KeyR':
          G.weapons.reload();
          break;
        case 'KeyQ':
          if (!flashed) G.weapons.requestPrev();
          break;
        case 'KeyG':
          if (!e.repeat && !flashed) G.throwNade();
          break;
        case 'Digit4':
          if (!e.repeat && !flashed) G.cycleNade();
          break;
        case 'Space':
          input.jump = true; // 锁存，保证快速点按也不会漏跳
          e.preventDefault();
          break;
        case 'Tab':
          e.preventDefault(); // 阻止浏览器默认的焦点切换，避免页面焦点被切走
          FPS.HUD.showScoreboard(true);
          break;
      }
    });
    window.addEventListener('keyup', (e) => {
      input.keys[e.code] = false;
      if (e.code === 'Tab') {
        e.preventDefault();
        FPS.HUD.showScoreboard(false);
      }
    });
    window.addEventListener('blur', () => {
      input.keys = {};
      input.fire = false;
      input.rmb = false;
      FPS.HUD.showScoreboard(false);
    });
    canvas.addEventListener('mousedown', (e) => {
      if (state !== 'playing') return;
      FPS.Audio.init();
      if (!NOLOCK && document.pointerLockElement !== canvas) {
        requestLock();
        return;
      }
      if (loadoutOpen) {
        // 面板打开时开火键只负责关面板，关闭时不开火
        if (e.button === 0) closeLoadout();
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
        // 面板打开期间滚轮不切枪；致盲期间也不能切枪
        if (state === 'playing' && !loadoutOpen && !FPS.HUD.isFlashed()) G.weapons.requestCycle(e.deltaY > 0 ? 1 : -1);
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
    teardownBomb();
    G.bots.forEach((b) => b.model.dispose());
    G.bots = [];
    G.combatants = [];
  }

  function addBot(team, i) {
    const name = FPS.BOT_NAMES[team][i % FPS.BOT_NAMES[team].length];
    const b = new FPS.Bot(G, team, name);
    G.bots.push(b);
    G.combatants.push(b);
  }

  /* ---------- 复活选点统计（?debug 测量用） ---------- */
  const spawnLog = [];
  /** 记录一次复活：到最近存活敌人的距离、到玩家的距离、是否被敌人看见 */
  function logSpawn(c, p, kind) {
    let dHost = Infinity;
    let dPlayer = Infinity;
    let seen = false;
    for (let j = 0; j < G.combatants.length; j++) {
      const o = G.combatants[j];
      if (o === c || !o.alive) continue;
      const dd = U.dist2D(p.x, p.z, o.pos.x, o.pos.z);
      if (o.isPlayer) dPlayer = Math.min(dPlayer, dd);
      if (G.hostile(o, c)) {
        if (dd < dHost) dHost = dd;
        if (!seen && FPS.Physics.los(o.pos.x, o.pos.y + 1.5, o.pos.z, p.x, 1.2, p.z, G.map.colliders)) seen = true;
      }
    }
    spawnLog.push({ kind: kind || 'respawn', mode: MODE.id, isPlayer: !!c.isPlayer, dHost: dHost, dPlayer: dPlayer, seen: seen });
    if (spawnLog.length > 4000) spawnLog.shift();
  }
  /** 汇总复活距离分布（只返回结论，不返回原始明细） */
  function spawnSummary(filter) {
    const rows = filter ? spawnLog.filter((r) => r.kind === filter) : spawnLog;
    const n = rows.length;
    if (!n) return { n: 0 };
    const fin = (v) => v.filter((x) => isFinite(x)).sort((a, b) => a - b);
    const hosts = fin(rows.map((r) => r.dHost));
    const players = fin(rows.map((r) => r.dPlayer));
    const q = (arr, k) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * k))] : null);
    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    return {
      n: n,
      dHost: { mean: avg(hosts), min: hosts[0], p10: q(hosts, 0.1), p50: q(hosts, 0.5) },
      dPlayer: { mean: avg(players), min: players[0], p50: q(players, 0.5) },
      hostUnder8: hosts.filter((v) => v < 8).length,
      hostUnder5: hosts.filter((v) => v < 5).length,
      playerUnder8: players.filter((v) => v < 8).length,
      playerUnder5: players.filter((v) => v < 5).length,
      visible: rows.filter((r) => r.seen).length,
    };
  }

  /* ---------- 复活选点 ---------- */
  /** 选点算法：new = 远离敌人/避开视线；old = 旧版加权（仅供 ?debug 对比测量） */
  let spawnAlgo = 'new';
  /** 与存活敌人小于该距离的候选点直接排除（米） */
  const SPAWN_SAFE_DIST = 12;
  /** 无点满足安全距离时放宽到的下限 */
  const SPAWN_SAFE_DIST_MIN = 6;
  /** 期望距离，超过后不再额外加分 */
  const SPAWN_PREF_DIST = 22;
  /** 与友军至少保持的距离，避免叠在一起 */
  const SPAWN_ALLY_CLEAR = 4;
  /** 视线内选点的惩罚 */
  const SPAWN_SEEN_PENALTY = 25;

  /** 旧版选点算法（仅用于 ?debug 前后对比测量） */
  function pickSpawnPointOld(c, pts) {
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
        if (G.hostile(o, c)) s += Math.min(d, 20) * 0.2;
      }
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    }
    return best;
  }

  /**
   * 扩展候选点：除了原始出生点，还在出生点周围取若干可通行偏移点。
   * 这样敌人逼近某个固定出生点时仍有别处可选，避免退化成"贴脸复活"。
   */
  function expandCandidates(pts) {
    const out = [];
    // 个人竞技：全图随机可通行点位（不再局限在两个重生点附近）
    if (MODE.ffa) {
      const b = G.map.bounds;
      const tries = G.map.bounds.x1 - G.map.bounds.x0 > 60 ? 240 : 120;
      for (let k = 0; k < tries; k++) {
        const x = b.x0 + Math.random() * (b.x1 - b.x0);
        const z = b.z0 + Math.random() * (b.z1 - b.z0);
        if (!G.grid || FPS.Nav.isFree(G.grid, x, z)) out.push({ x: x, z: z, yaw: Math.random() * Math.PI * 2 });
      }
      // 原出生点保留作兜底（极端情况下地图无可通行点）
      for (let i = 0; i < pts.length; i++) out.push(pts[i]);
      return out;
    }
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      out.push(p);
      if (!G.grid) continue;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.4;
        for (let r = 0; r < 2; r++) {
          const rad = r === 0 ? 3 : 6;
          const x = p.x + Math.cos(a) * rad;
          const z = p.z + Math.sin(a) * rad;
          if (FPS.Nav.isFree(G.grid, x, z)) out.push({ x: x, z: z, yaw: p.yaw });
        }
      }
    }
    return out;
  }

  /**
   * 在候选出生点中挑一个尽量远离存活敌人、且不在敌人视线内的点。
   * 逐级放宽候选条件，保证任何情况下都能选到点（不会卡住）。
   * 排序键：距离（超线性权重，远处优先）→ 视线（不可见优先）→ 少量随机。
   */
  function pickSpawnPoint(c, pts) {
    if (!pts || !pts.length) return null;
    const hostiles = [];
    const allies = [];
    for (let j = 0; j < G.combatants.length; j++) {
      const o = G.combatants[j];
      if (o === c || !o.alive) continue;
      if (G.hostile(o, c)) hostiles.push(o);
      else allies.push(o);
    }
    const info = expandCandidates(pts).map((p) => {
      let dHost = Infinity;
      let dAlly = Infinity;
      let seen = false;
      for (let k = 0; k < hostiles.length; k++) {
        const o = hostiles[k];
        const d = U.dist2D(p.x, p.z, o.pos.x, o.pos.z);
        if (d < dHost) dHost = d;
        if (!seen && FPS.Physics.los(o.pos.x, o.pos.y + 1.5, o.pos.z, p.x, 1.2, p.z, G.map.colliders)) seen = true;
      }
      for (let k = 0; k < allies.length; k++) {
        const d = U.dist2D(p.x, p.z, allies[k].pos.x, allies[k].pos.z);
        if (d < dAlly) dAlly = d;
      }
      return { p: p, dHost: dHost, dAlly: dAlly, seen: seen };
    });
    // 逐级放宽距离要求，避免规则太严导致无点可选
    let pool = info.filter((x) => x.dHost >= SPAWN_SAFE_DIST && x.dAlly >= SPAWN_ALLY_CLEAR);
    if (!pool.length) pool = info.filter((x) => x.dHost >= SPAWN_SAFE_DIST);
    if (!pool.length) pool = info.filter((x) => x.dHost >= SPAWN_SAFE_DIST_MIN);
    if (!pool.length) pool = info;
    // 池内若存在敌人看不见的点，优先用这些点
    const hidden = pool.filter((x) => !x.seen);
    if (hidden.length) pool = hidden;
    let best = pool[0];
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const x = pool[i];
      // 距离用超线性权重：近处的差别被放大，远处的差别被压缩
      let s = Math.pow(Math.min(x.dHost, SPAWN_PREF_DIST), 1.5);
      if (x.dAlly < SPAWN_ALLY_CLEAR) s -= (SPAWN_ALLY_CLEAR - x.dAlly) * 8;
      s += Math.random() * 2; // 保留少量随机性，避免总是同一点
      if (s > bestScore) {
        bestScore = s;
        best = x;
      }
    }
    return best.p;
  }

  function spawn(c, at, kind) {
    const pts = at ? [at] : MODE.ffa ? G.map.spawns[0].concat(G.map.spawns[1]) : G.map.spawns[c.team];
    if (!pts || !pts.length) return;
    const best = at ? at : (spawnAlgo === 'old' ? pickSpawnPointOld(c, pts) : pickSpawnPoint(c, pts)) || pts[0];
    logSpawn(c, best, kind || 'respawn');
    c.pos.set(best.x, 0, best.z);
    c.vel.set(0, 0, 0);
    c.yaw = best.yaw != null ? best.yaw : Math.random() * Math.PI * 2;
    c.pitch = 0;
    c.health = P.health;
    c.alive = true;
    // P0-20：感染者复活不再拿 2 秒出生保护，否则近战压制形同虚设、形成无限拉锯
    c.spawnProtect = c.infected ? 0 : R.spawnProtect;
    // 出生即连杀归零（开局 / 回合重置 / 重生都走这里）
    c.streak = 0;
    c.streakT = -99;
    // 出生即解除闪光弹致盲
    c.blind = 0;
    if (c.isPlayer) {
      // P1-67：重生后收起死亡信息卡
      FPS.HUD.hideDeathCard();
      // 本次出生重新解锁背包；感染模式准备期结束后重生也不再解锁
      if (!(MODE.infection && G.infectionStarted)) attacked = false;
      G.weapons.reset();
      c.weapon = G.weapons.def;
      c.onGround = true;
      c.dip = 0;
      c.dipVel = 0;
      // 重生补满投掷物数量（与子弹按槽位补满同理）
      if (G.nade.type) G.nade.count = FPS.THROWABLES[G.nade.type].count;
      FPS.HUD.nadeRow();
      FPS.Audio.play('spawn', 0.8);
    } else {
      c.onSpawn();
    }
    if (c.infected) {
      if (c.isPlayer) {
        G.weapons.setInfected(true);
        c.weapon = FPS.INFECTED_WEAPON;
      } else {
        c.setInfected(true);
      }
    }
  }

  /** P1-62：开局目标卡内容（模式目标 + 操作提示 + 当前关键状态） */
  function objectiveData() {
    const md = FPS.MODES.find((x) => x.id === cfg.mode);
    const r = MODE.rules || {};
    const tOpt = FPS.TIME_OPTIONS.find((t) => t.sec === cfg.timeLimit);
    const timeTxt = tOpt ? tOpt.label : cfg.timeLimit + ' 秒';
    const mode = cfg.mode;
    let goal = '';
    let state = '';
    if (mode === 'respawn') {
      goal = '与队友协作击杀敌人，时间到时分高者获胜；阵亡后按复活时间重生。';
      state = '复活 ' + cfg.respawnDelay + ' 秒 · 蓝队 ' + cfg.blue + ' 人 vs 红队 ' + cfg.red + ' 人 · 时长 ' + timeTxt;
    } else if (mode === 'combat') {
      goal = '限时计分，歼灭任意一方立即获胜；阵亡后不复活。';
      state = '蓝队 ' + cfg.blue + ' 人 vs 红队 ' + cfg.red + ' 人 · 时长 ' + timeTxt;
    } else if (mode === 'ffa') {
      goal = '各自为战：击杀其他所有选手，时间到按击杀数排名。';
      state = '对手 ' + cfg.bots + ' 名 · 复活 ' + cfg.respawnDelay + ' 秒 · 时长 ' + timeTxt;
    } else if (mode === 'survival') {
      goal = '独自迎战一波波敌人：清完波次或撑到时间结束。';
      state = '首波 ' + r.firstWave + ' 名 · 每波 +' + r.perWave + ' · 同屏上限 ' + r.maxWave;
    } else if (mode === 'bomb') {
      goal = '在安放点内按住 E 安放 C4 并守到引爆，或消灭防守方；先胜 ' + r.roundsToWin + ' 回合获胜。';
      state = '本回合安放点：' + (siteLabel() || '见雷达') + ' · 单回合 ' + r.roundTime + ' 秒 · C4 倒计时 ' + r.bombTime + ' 秒';
    } else if (mode === 'infection_classic') {
      goal = '你是人类：坚持到时间结束；被感染体近战命中会转入感染方。';
      state = '准备 ' + r.prepTime + ' 秒 · 初始感染者 ' + (r.initialInfected || 1) + ' 名 · 感染者复活 ' + r.infectedRespawn + ' 秒';
    } else if (mode === 'infection') {
      goal = '准备期按 F 承诺成为首名感染者（近战一击转化、复活更快）；不按则不会被抽中，躲避感染体直到时间结束。';
      state = '准备 ' + r.prepTime + ' 秒 · 感染者复活 ' + r.infectedRespawn + ' 秒 · 近战范围 ' + r.meleeRange + ' 米';
    } else if (mode === 'infection_defense') {
      goal = '与队友守住阵线直到时间结束；每名人类有 ' + r.humanRevives + ' 次倒地机会，全员被感染即失败。';
      state = '准备 ' + r.prepTime + ' 秒 · 首波 ' + r.firstWave + ' 名 · 每波 +' + r.perWave + ' · 同屏上限 ' + r.maxWave;
    }
    const keys = [
      { k: ['W', 'A', 'S', 'D'], t: '移动' },
      { k: ['鼠标'], t: '瞄准 / 右键开镜' },
      { k: ['左键'], t: '开火' },
      { k: ['R'], t: '换弹' },
      { k: ['空格'], t: '跳跃 · C / Z 下蹲（空中收脚上箱）' },
      { k: ['B'], t: '出战背包 · Tab 按住看战绩' },
      { k: ['Esc'], t: '暂停 / 选项' },
    ];
    if (mode === 'bomb') keys.push({ k: ['E'], t: '按住安放 C4（安放点内）' });
    if (mode === 'infection') keys.push({ k: ['F'], t: '承诺成为首名感染者（准备期）' });
    if (G.nadeAllowed && G.nade && G.nade.type) {
      keys.push({ k: ['G', '4'], t: '投掷 ' + FPS.THROWABLES[G.nade.type].name + ' / 切换投掷物' });
    }
    keys.push({ k: ['H'], t: '关闭 / 再次呼出本卡' });
    return { title: md ? md.label : '目标', goal: goal, state: state, keys: keys };
  }

  function startMatch() {
    FPS.Audio.init();
    FPS.Audio.play('start', 0.9);
    // P1-95：开局按模式规范化配置，避免「先选 5v5 再切模式」的残留值影响人数
    const applicable = FPS.modeDetails(cfg.mode).configs;
    if (applicable.time.level === 'off') cfg.timeLimit = FPS.DEFAULTS.timeLimit;
    if (applicable.respawn.level === 'off') cfg.respawnDelay = FPS.DEFAULTS.respawnDelay;
    MODE = resolveMode();
    G.mode = MODE;
    clearBots();
    G.player = new FPS.Player(G);
    G.combatants.push(G.player);
    if (MODE.infection) {
      // 感染模式：准备期内所有人都还是人类；玩家是否被感染由准备期 F 键与开局判定决定
      G.player.team = FPS.TEAM_BLUE;
      G.player.infected = false;
      G.player.infectionBoost = false;
      G.prepLeft = MODE.rules.prepTime;
      G.infectionStarted = false;
      G.weapons.setInfected(false);
    }
    if (MODE.infectionDefense) {
      // 感染防守：玩家与 AI 队友守点，感染者按波次投放
      for (let i = 0; i < cfg.blue - 1; i++) addBot(FPS.TEAM_BLUE, i);
    } else if (MODE.infectionClassic || MODE.infectionPlayer) {
      // 经典/可变感染：开局全员蓝队人类，准备期结束后随机挑选感染者
      const total = cfg.blue - 1 + cfg.red;
      for (let i = 0; i < total; i++) addBot(FPS.TEAM_BLUE, i);
    } else if (MODE.waves) {
      // 生存模式：玩家独自作战，敌人由波次系统投放
      G.player.team = FPS.TEAM_BLUE;
    } else if (MODE.ffa) {
      // P0-22：个人竞技只按「对手数量」生成 Bot，队伍色仅用于外观配色
      for (let i = 0; i < cfg.bots; i++) addBot(i % 2, i);
    } else {
      for (let i = 0; i < cfg.blue - 1; i++) addBot(0, i);
      for (let i = 0; i < cfg.red; i++) addBot(1, i);
    }

    // P0-18：感染防守的倒地次数按参战人类初始化（包括玩家）
    if (MODE.infectionDefense) {
      const revives = MODE.rules.humanRevives || 0;
      for (let i = 0; i < G.combatants.length; i++) G.combatants[i].revivesLeft = revives;
    }

    G.diff = FPS.DIFFICULTY[cfg.difficulty];
    G.score = [0, 0];
    G.time = 0;
    G.timeLeft = cfg.timeLimit;
    G.headshots = 0;
    G.earned = 0;
    G.deathEndT = 0;
    // P1-71：本局命中统计（结算命中率用）：shots=开火次数，hits=至少命中一次的射击次数
    G.matchStats = { shots: 0, hits: 0, pendingHit: false };
    G.weapons.applyBag();
    G.fov = P.fov;
    G.fovPunch = 0;
    // 开局清零最高连杀（spawn 只清当前连杀，阵亡重生时最高连杀需保留）
    for (let i = 0; i < G.combatants.length; i++) G.combatants[i].maxStreak = 0;
    for (let i = 0; i < G.combatants.length; i++) spawn(G.combatants[i], null, 'init');
    // 投掷物：按商店解锁与模式刷新可用种类与数量
    G.resetNades();
    FPS.Throwables.reset();

    // 生存模式：波次状态
    if (MODE.waves) {
      G.wave = 0;
      G.wavesCleared = 0;
      G.waveActive = false;
      G.waveBreak = MODE.infectionDefense ? G.prepLeft : 3;
      G.waveKills = 0;
      G.waveTarget = 0;
      G.botSeq = 0;
    }
    // 爆破模式：回合状态与场景道具
    if (MODE.bomb) setupBomb();

    E.clear();
    FPS.HUD.reset(cfg);
    FPS.HUD.show(true);
    // P1-62：开局展示目标卡 8 秒（可按 H 提前关闭 / 再次呼出）
    FPS.HUD.showObjective(objectiveData(), 8);
    resetLoadout();
    showPage(null);
    $('end').classList.add('hidden');
    $('pause').classList.add('hidden');
    resetInput();
    state = 'playing';
    last = performance.now();
    FPS.HUD.banner(
      MODE.bomb
        ? '第 1 回合 · ' + (G.bomb && G.bomb.sites.length ? '本回合安放点：' + siteLabel() : '进攻方安放 C4')
        : MODE.infection
        ? '准备阶段 · 感染者即将出现'
        : '战斗开始',
      MODE.infection ? 'danger' : '',
      1.8
    );
    requestLock();
  }

  /* ---------- 生存模式：波次推进 ---------- */
  /** 在出生点附近找一个不会卡进障碍物的位置（保留朝向，避免 yaw 变成 undefined） */
  function freeSpot(x, z, yaw) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i === 0 ? 0 : 2.2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (FPS.Nav.isFree(G.grid, px, pz)) return { x: px, z: pz, yaw: yaw || 0 };
    }
    return { x: x, z: z, yaw: yaw || 0 };
  }

  function spawnWave() {
    const rules = MODE.rules;
    G.wave++;
    const count = Math.min(rules.maxWave, rules.firstWave + (G.wave - 1) * rules.perWave);
    const p = G.player;
    // 刷怪点：地图提供 waveSpawns 就用专用刷怪区，否则回落到红方出生点
    const custom = G.map.waveSpawns && G.map.waveSpawns.length ? G.map.waveSpawns : null;
    let sorted;
    if (custom) {
      // 专用刷怪区：先按「离玩家最远」排序，再按波次轮换起点 → 每波落在不同区域
      sorted = custom.slice().sort((a, b) => U.dist2D(b.x, b.z, p.pos.x, p.pos.z) - U.dist2D(a.x, a.z, p.pos.x, p.pos.z));
      const off = (G.wave - 1) % Math.max(1, sorted.length);
      sorted = sorted.slice(off).concat(sorted.slice(0, off));
    } else {
      const sp = G.map.spawns[FPS.TEAM_RED] || [];
      // 优先选离玩家最远的出生点
      sorted = sp.slice().sort((a, b) => U.dist2D(b.x, b.z, p.pos.x, p.pos.z) - U.dist2D(a.x, a.z, p.pos.x, p.pos.z));
    }
    for (let i = 0; i < count; i++) {
      const at = sorted[i % Math.max(1, sorted.length)];
      addBot(FPS.TEAM_RED, G.botSeq++);
      const b = G.bots[G.bots.length - 1];
      if (MODE.infectionDefense) b.setInfected(true);
      spawn(b, freeSpot(at.x, at.z, at.yaw), 'wave');
    }
    if (MODE.infectionDefense) {
      G.waveTarget = count;
      G.waveKills = 0;
    }
    G.waveActive = true;
    FPS.HUD.banner('第 ' + G.wave + ' 波来袭', 'danger', 2);
    FPS.Audio.play('spawn', 0.9);
  }

  function updateWaves(dt) {
    const rules = MODE.rules;
    if (MODE.infectionDefense) {
      if (G.prepLeft > 0) return;
      if (!G.waveActive) {
        G.waveBreak -= dt;
        if (G.waveBreak <= 0) spawnWave();
        return;
      }
      if (G.waveKills >= G.waveTarget) {
        G.waveActive = false;
        G.wavesCleared = G.wave;
        G.waveBreak = rules.breakTime;
        clearInfectedBots();
        FPS.HUD.banner('第 ' + G.wave + ' 波感染体肃清', 'good', 2);
        FPS.Audio.play('start', 0.8);
      }
      return;
    }
    if (!G.waveActive) {
      G.waveBreak -= dt;
      if (G.waveBreak <= 0) spawnWave();
      return;
    }
    let alive = 0;
    for (let i = 0; i < G.bots.length; i++) if (G.bots[i].alive) alive++;
    if (alive === 0) {
      G.waveActive = false;
      G.wavesCleared = G.wave;
      G.waveBreak = rules.breakTime;
      clearFallenBots();
      FPS.HUD.banner('第 ' + G.wave + ' 波肃清', 'good', 2);
      FPS.Audio.play('start', 0.8);
    }
  }

  /* ---------- 感染模式 ---------- */
  /** 将参战者转为感染者；attacker 为空表示开局随机变身 */
  G.infectCombatant = function (victim, attacker) {
    if (!victim || victim.infected || !victim.alive) return false;
    if (G.prepLeft > 0 && attacker) return false;
    // P0-18：感染防守给每名人类 2 次倒地机会，用完才真正转化
    if (MODE.infectionDefense && attacker && victim.revivesLeft > 0) {
      victim.revivesLeft--;
      victim.health = 35;
      victim.spawnProtect = 1.2;
      FPS.HUD.banner(
        victim.isPlayer
          ? '你被击倒！还剩 ' + victim.revivesLeft + ' 次机会'
          : victim.name + ' 倒地（剩 ' + victim.revivesLeft + ' 次）',
        'danger',
        1.8
      );
      if (victim.isPlayer) FPS.Audio.play('spawn', 0.9);
      return false;
    }
    victim.infected = true;
    victim.team = FPS.TEAM_RED;
    // P0-20：转化不再满血，保留当前血量（下限 45），避免一碰即满血滚雪球
    victim.health = Math.max(45, Math.round(victim.health));
    victim.alive = true;
    victim.spawnProtect = 0;
    victim.respawnTimer = 0;
    victim.deaths++;
    if (victim.isPlayer) {
      G.weapons.setInfected(true);
      FPS.HUD.nadeRow(); // 感染体形态不能投掷：隐藏投掷物行
    } else {
      victim.setInfected(true);
      victim.model.revive();
    }
    if (attacker) {
      attacker.kills++;
      G.score[attacker.team]++;
      FPS.HUD.killFeed(attacker.name, victim.name, FPS.INFECTED_WEAPON.name, false, attacker.team, victim.team);
      if (attacker.isPlayer) {
        FPS.Audio.play('kill', 0.9);
        FPS.HUD.killPopup(victim.name, false);
      }
    }
    FPS.Audio.play('infect', 0.9);
    FPS.HUD.banner(victim.isPlayer ? '你被感染了！' : victim.name + ' 被感染', 'danger', 1.8);
    return true;
  };

  /** 玩家感染体近战：命中最近的可见人类 */
  G.playerMelee = function () {
    const p = G.player;
    if (!p.infected || !p.alive || G.prepLeft > 0) return false;
    const dir = p.aimDir(_m);
    const ox = p.pos.x;
    const oy = p.pos.y + P.eye;
    const oz = p.pos.z;
    let target = null;
    let best = Infinity;
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (!c.alive || c.infected || !G.hostile(c, p)) continue;
      const dx = c.pos.x - ox;
      const dy = c.pos.y + 1.1 - oy;
      const dz = c.pos.z - oz;
      const along = dx * dir.x + dy * dir.y + dz * dir.z;
      if (along < 0 || along > FPS.INFECTION_RULES.meleeRange) continue;
      const d = Math.hypot(dx, dz);
      if (d > FPS.INFECTION_RULES.meleeRange || d >= best) continue;
      if (!FPS.Physics.los(ox, oy, oz, c.pos.x, c.pos.y + 1.1, c.pos.z, G.map.colliders)) continue;
      best = d;
      target = c;
    }
    return target ? G.infectCombatant(target, p) : false;
  };

  /** 玩家真正开火或挥出近战：本次出生的背包就此锁定 */
  G.playerAttacked = function () {
    if (attacked) return;
    attacked = true;
    syncLoadout();
  };

  /** 人类形态近战：视角前方 ±45° 锥形内、距离足够且无遮挡的最近一名敌人；命中不分部位 */
  G.meleeStrike = function (def) {
    const p = G.player;
    if (!def || !def.melee || !p || p.infected || !p.alive) return false;
    const range = def.melee.range;
    const dir = p.aimDir(_m);
    const ox = p.pos.x;
    const oy = p.pos.y + P.eye;
    const oz = p.pos.z;
    let target = null;
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (!c.alive || !G.hostile(c, p)) continue;
      const dx = c.pos.x - ox;
      const dy = c.pos.y + 1.1 - oy;
      const dz = c.pos.z - oz;
      const d = Math.hypot(dx, dy, dz);
      if (d > range || d >= best) continue;
      if (d > 1e-4 && (dx * dir.x + dy * dir.y + dz * dir.z) / d < COS_HALF) continue;
      if (!FPS.Physics.los(ox, oy, oz, c.pos.x, c.pos.y + 1.1, c.pos.z, G.map.colliders)) continue;
      best = d;
      target = c;
      bx = dx;
      by = dy;
      bz = dz;
    }
    if (!target) return false;
    const len = best > 1e-4 ? best : 1;
    G.damage(target, p, def.melee.damage, 'body', ox + bx, oy + by, oz + bz, bx / len, by / len, bz / len);
    return true;
  };

  /** 准备期结束：按承诺 / 随机挑选首名感染者，数量取 MODE.rules.initialInfected */
  function beginInfection() {
    if (G.infectionStarted) return;
    G.infectionStarted = true;
    G.prepLeft = 0;
    if (MODE.infectionDefense) {
      G.waveBreak = 0; // 准备期结束时立即投放第一波
      FPS.HUD.banner('感染者来袭', 'danger', 2);
      return;
    }
    const initial = Math.max(1, MODE.rules.initialInfected || 1); // P1-93：字段真正生效
    const chosen = [];
    // P0-21：按 F 承诺的玩家必定入选；未承诺的玩家不进入抽取池
    if (MODE.infectionPlayer && G.player.infectionBoost && G.player.alive) chosen.push(G.player);
    const pool = G.combatants.filter((c) => {
      if (c.infected || !c.alive) return false;
      if (c.isPlayer && (MODE.infectionClassic || MODE.infectionPlayer)) return false;
      return true;
    });
    while (chosen.length < initial && pool.length) {
      chosen.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    chosen.forEach((c) => G.infectCombatant(c, null));
    FPS.HUD.banner(
      chosen.indexOf(G.player) >= 0
        ? '你成为首名感染者！近战命中即转化'
        : chosen.length
        ? chosen.map((c) => c.name).join('、') + ' 成为感染者'
        : '感染者出现',
      'danger',
      2.4
    );
  }

  function clearInfectedBots() {
    for (let i = G.bots.length - 1; i >= 0; i--) {
      const b = G.bots[i];
      if (!b.infected) continue;
      b.model.dispose();
      G.bots.splice(i, 1);
      const ci = G.combatants.indexOf(b);
      if (ci >= 0) G.combatants.splice(ci, 1);
    }
  }

  /** 清掉上一波阵亡的 Bot：避免模型与角色列表无限累积（雷达、计分板与性能都受影响） */
  function clearFallenBots() {
    for (let i = G.bots.length - 1; i >= 0; i--) {
      const b = G.bots[i];
      if (b.alive) continue;
      b.model.dispose();
      G.bots.splice(i, 1);
      const ci = G.combatants.indexOf(b);
      if (ci >= 0) G.combatants.splice(ci, 1);
    }
  }

  /* ---------- 爆破模式：C4 回合 ---------- */
  let siteMarker = null;
  let c4Prop = null;

  /** 当前回合安放点的显示名（老地图没有 sites，返回空串） */
  function siteLabel() {
    const B = G.bomb;
    if (!B || !B.siteName) return '';
    return B.siteName + ' 点';
  }

  /** 每回合随机选一个安放点，选定后本回合内固定；场地标记同步移动 */
  function pickRoundSite() {
    const B = G.bomb;
    if (!B || !B.sites.length) return false;
    const s = B.sites[(Math.random() * B.sites.length) | 0];
    B.site = { x: s.x, z: s.z, name: s.name || '' };
    B.siteName = s.name || '';
    if (siteMarker) siteMarker.group.position.set(B.site.x, 0, B.site.z);
    return true;
  }

  function setupBomb() {
    const rules = MODE.rules;
    // 地图带 sites 字段 → 多安放点，每回合随机选一个；否则沿用旧逻辑（红方出生点里离中心最远的可通行位置）
    const mapSites = G.map.sites && G.map.sites.length ? G.map.sites : null;
    let site;
    if (mapSites) {
      site = { x: mapSites[0].x, z: mapSites[0].z };
    } else {
      const sp = G.map.spawns[FPS.TEAM_RED] || [];
      const b = G.map.bounds;
      const cx = (b.x0 + b.x1) / 2;
      const cz = (b.z0 + b.z1) / 2;
      let pick = sp[0] || { x: cx, z: cz };
      let far = -1;
      for (let i = 0; i < sp.length; i++) {
        const d = Math.hypot(sp[i].x - cx, sp[i].z - cz);
        if (d > far) {
          far = d;
          pick = sp[i];
        }
      }
      const dx = cx - pick.x;
      const dz = cz - pick.z;
      const len = Math.hypot(dx, dz) || 1;
      site = freeSpot(pick.x + (dx / len) * 2.6, pick.z + (dz / len) * 2.6);
    }
    G.bomb = {
      round: 1,
      score: [0, 0], // [进攻方回合数, 防守方回合数]
      phase: 'live',
      timer: rules.roundTime,
      bombTimer: rules.bombTime,
      planted: false,
      plantProg: 0,
      playerDeadT: 0,
      plantPos: null,
      site: site,
      siteName: '',
      sites: mapSites ? mapSites.map((s) => ({ x: s.x, z: s.z, name: s.name || '' })) : [],
      planter: null, // 进攻方安放手（Bot 引用）：回合内固定，阵亡/失效才重选
      posts: null, // 进攻方占位表：安放点周边 3~5 m 的分散站位（随本回合安放点变化）
      postsSite: '', // 占位表对应的安放点坐标键
      attackPlan: [], // 进攻方分工表：安放手之外的蓝方 Bot 各自负责的任务（回合内保持，阵亡才换人）
      rules: rules,
    };
    siteMarker = FPS.Gfx.buildSiteMarker(rules.siteRadius);
    siteMarker.group.position.set(site.x, 0, site.z);
    G.scene.add(siteMarker.group);
    pickRoundSite();
  }

  function teardownBomb() {
    if (siteMarker) {
      G.scene.remove(siteMarker.group);
      siteMarker = null;
    }
    if (c4Prop) {
      G.scene.remove(c4Prop.group);
      c4Prop = null;
    }
    G.bomb = null;
  }

  function startRound() {
    const B = G.bomb;
    const rules = MODE.rules;
    B.round++;
    B.phase = 'live';
    B.planted = false;
    B.plantProg = 0;
    B.playerDeadT = 0;
    B.timer = rules.roundTime;
    B.bombTimer = rules.bombTime;
    B.planter = null; // 每回合重新指定安放手
    B.attackPlan = []; // 每回合重新分配进攻方分工（安放手之外的人）
    B.posts = null; // 占位表随新安放点重算
    B.postsSite = '';
    pickRoundSite();
    for (let i = 0; i < G.combatants.length; i++) {
      G.combatants[i].maxStreak = 0; // 回合重置清零最高连杀
      spawn(G.combatants[i]);
    }
    // 回合重置：清空场上的手雷并补满玩家携带数量（回合规则本身不变）
    FPS.Throwables.reset();
    G.resetNades();
    for (let i = 0; i < G.bots.length; i++) {
      G.bots[i].bombTask = null;
      G.bots[i].taskProgress = 0;
      G.bots[i].guardSite = null;
      G.bots[i].postPos = null;
    }
    FPS.HUD.banner(
      '第 ' + B.round + ' 回合 · ' + (B.sites.length ? '本回合安放点：' + siteLabel() : '进攻方安放 C4'),
      '',
      1.8
    );
  }

  function endRound(winner, reason) {
    const B = G.bomb;
    const rules = MODE.rules;
    if (!B || B.phase !== 'live') return;
    B.phase = 'intermission';
    B.inter = rules.intermission;
    B.score[winner]++;
    if (c4Prop) {
      G.scene.remove(c4Prop.group);
      c4Prop = null;
    }
    for (let i = 0; i < G.bots.length; i++) {
      G.bots[i].bombTask = null;
      G.bots[i].taskProgress = 0;
      G.bots[i].guardSite = null;
      G.bots[i].postPos = null;
    }
    const atkWin = B.score[0] >= rules.roundsToWin;
    const defWin = B.score[1] >= rules.roundsToWin;
    if (atkWin || defWin) {
      endMatch(atkWin ? 0 : 1, {
        scoreHtml: '<span class="b">' + B.score[0] + '</span><i>:</i><span class="r">' + B.score[1] + '</span>',
        note: '进攻方 ' + B.score[0] + ' : ' + B.score[1] + ' 防守方',
      });
      return;
    }
    FPS.HUD.banner(reason + ' · ' + (winner === 0 ? '进攻方' : '防守方') + '拿下本回合', winner === 0 ? 'good' : 'danger', 2.4);
    FPS.Audio.play(winner === 0 ? 'win' : 'lose', 0.6);
  }

  G.plantBomb = function (by) {
    const B = G.bomb;
    if (!B || B.planted) return;
    B.planted = true;
    B.plantPos = new THREE.Vector3(by.pos.x, by.pos.y, by.pos.z);
    c4Prop = FPS.Gfx.buildC4();
    c4Prop.group.position.set(B.plantPos.x, B.plantPos.y + 0.02, B.plantPos.z);
    G.scene.add(c4Prop.group);
    FPS.HUD.banner('C4 已安放！', 'danger', 2);
    FPS.Audio.play('start', 0.9);
  };

  G.defuseBomb = function () {
    const B = G.bomb;
    if (!B || !B.planted) return;
    B.planted = false;
    if (c4Prop) {
      G.scene.remove(c4Prop.group);
      c4Prop = null;
    }
    endRound(1, 'C4 已被拆除');
  };

  /** 防守方分点驻守：多安放点时把红方 Bot 分散到各个点，避免全部挤在同一个点 */
  function assignGuardTasks() {
    const B = G.bomb;
    if (!B.sites.length) return;
    const reds = [];
    for (let i = 0; i < G.bots.length; i++) {
      const b = G.bots[i];
      if (b.alive && b.team === FPS.TEAM_RED) reds.push(b);
    }
    if (!reds.length) return;
    // 驻守顺序：本回合的安放点优先，其余安放点依次轮换，保证本回合点位人多、别的点也有人
    const order = [];
    const active = B.site;
    order.push(active);
    for (let i = 0; i < B.sites.length; i++) {
      const s = B.sites[i];
      if (s.x !== active.x || s.z !== active.z) order.push(s);
    }
    for (let i = 0; i < reds.length; i++) {
      const b = reds[i];
      const slot = order[i % order.length];
      b.bombTask = 'guard';
      b.guardSite = { x: slot.x, z: slot.z, name: slot.name || '' };
    }
  }

  /** 进攻方占位表：在本回合安放点周围 3~5 m 生成若干个可站立的分散站位（避开障碍，互相也拉开距离，且与安放点连通） */
  function buildAttackPosts(site) {
    const posts = [];
    if (!site) return posts;
    // 进攻方向：安放点 → 蓝方出生区。站位摆在进点这一侧（安放手进点的路线上），
    // 两个站位左右分开，避免 4 个人挤在一个点上被集火。
    const sp = (G.map.spawns && G.map.spawns[FPS.TEAM_BLUE]) || [];
    let base = Math.random() * Math.PI * 2;
    if (sp.length) {
      let sx = 0;
      let sz = 0;
      for (let i = 0; i < sp.length; i++) {
        sx += sp[i].x;
        sz += sp[i].z;
      }
      sx /= sp.length;
      sz /= sp.length;
      base = Math.atan2(sz - site.z, sx - site.x);
    }
    const angles = [base + 0.55, base - 0.55, base + 1.15, base - 1.15, base + 2.2];
    for (let k = 0; k < angles.length && posts.length < 5; k++) {
      const a = angles[k];
      const radii = [4.0, 3.4, 4.6];
      for (let ri = 0; ri < radii.length; ri++) {
        const x = site.x + Math.cos(a) * radii[ri];
        const z = site.z + Math.sin(a) * radii[ri];
        if (!FPS.Nav.isFree(G.grid, x, z)) continue;
        // 与已选站位保持间距，避免两个人挤在同一个角落
        let clash = false;
        for (let p = 0; p < posts.length; p++) {
          if (U.dist2D(posts[p].x, posts[p].z, x, z) < 2.5) {
            clash = true;
            break;
          }
        }
        if (clash) break;
        // 必须与安放点连通，否则 Bot 会站在墙那边永远走不到
        if (G.grid && !FPS.Nav.findPath(G.grid, site.x, site.z, x, z)) break;
        posts.push({ x: x, z: z });
        break;
      }
    }
    if (!posts.length) posts.push({ x: site.x + 3.5, z: site.z });
    // 前进位（掩护位）：沿「安放点 → 蓝方出生区」的真实路线，离安放点约 25~35 m 的一带（中路交叉口）。
    // 占位 Bot 先在这里占住（离安放点更远、靠近进攻方来路，路上不容易被打掉），等安放手进点再推进到自己的站位。
    // 选点口径：① 必须走真实路线（沿 findPath 的路径细插值）② 离安放点 25~35 m
    //          ③ 优先开阔的交叉口位置（八方 2.2 m 内可通行方向多 → 视野好、退路多）
    //          ④ Nav 校验与安放点双向可达（走不到的点直接淘汰）。
    let approach = [];
    if (sp.length && G.grid) {
      let sx = 0;
      let sz = 0;
      for (let i = 0; i < sp.length; i++) {
        sx += sp[i].x;
        sz += sp[i].z;
      }
      sx /= sp.length;
      sz /= sp.length;
      const path = FPS.Nav.findPath(G.grid, site.x, site.z, sx, sz);
      if (path) {
        const COVER_MIN = 25; // 掩护位离安放点的距离区间（米）
        const COVER_MAX = 35;
        // 开阔度：八方 2.2 m 内可通行方向越多 → 越像交叉口
        const openDirs = (x, z) => {
          let n = 0;
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            if (FPS.Nav.isFree(G.grid, x + Math.cos(a) * 2.2, z + Math.sin(a) * 2.2)) n++;
          }
          return n;
        };
        // 候选点：沿真实路线逐段细插值（首段 site→path[0] 只有直线可通行时才用，避免切墙角）
        const cands = [];
        for (let i = 0; i < path.length; i++) {
          let ax, az, bx, bz;
          if (i === 0) {
            if (!FPS.Nav.lineFree(G.grid, site.x, site.z, path[0].x, path[0].z)) continue;
            ax = site.x;
            az = site.z;
            bx = path[0].x;
            bz = path[0].z;
          } else {
            ax = path[i - 1].x;
            az = path[i - 1].z;
            bx = path[i].x;
            bz = path[i].z;
          }
          const len = Math.hypot(bx - ax, bz - az);
          const steps = Math.max(1, Math.round(len / 0.5));
          for (let k = 0; k <= steps; k++) {
            const x = ax + (bx - ax) * (k / steps);
            const z = az + (bz - az) * (k / steps);
            const eu = Math.hypot(x - site.x, z - site.z);
            if (eu < COVER_MIN || eu > COVER_MAX) continue;
            if (!FPS.Nav.isFree(G.grid, x, z)) continue;
            cands.push({ x: x, z: z, d: eu, open: openDirs(x, z) });
          }
        }
        // 两个前进位：目标距离 ~27.5 / ~32.5 m，窗口内取最开阔的点，且彼此拉开 4 m 以上
        const targets = [27.5, 32.5];
        for (let ti = 0; ti < targets.length; ti++) {
          let best = null;
          for (let ci = 0; ci < cands.length; ci++) {
            const c = cands[ci];
            if (Math.abs(c.d - targets[ti]) > 2.5) continue;
            if (!best || c.open > best.open) best = c;
          }
          if (!best) continue;
          let clash = false;
          for (let pi = 0; pi < approach.length; pi++) {
            if (U.dist2D(approach[pi].x, approach[pi].z, best.x, best.z) < 4) {
              clash = true;
              break;
            }
          }
          if (clash) continue;
          // Nav 校验：与安放点双向可达
          if (!FPS.Nav.findPath(G.grid, site.x, site.z, best.x, best.z)) continue;
          if (!FPS.Nav.findPath(G.grid, best.x, best.z, site.x, site.z)) continue;
          approach.push({ x: best.x, z: best.z });
        }
      }
    }
    for (let i = 0; i < posts.length; i++) posts[i].stage = approach[i] || null;
    return posts;
  }

  /**
   * 进攻方任务分工（仅多安放点地图）：安放手之外的蓝方 Bot 两人占点（'post'）+ 一人外围游走掩护（'flank'），
   * 站位与安放点错开 3~5 m，避免 4 个人挤在一个点被集火。分工表回合内保持，只有 Bot 阵亡才换人补位。
   */
  function assignAttackTasks() {
    const B = G.bomb;
    if (!B.sites.length || !B.site) return;
    const planter = B.planter;
    // 占位表跟随本回合安放点（安放点回合内固定，占位表只需算一次）
    const siteKey = B.site.x + ',' + B.site.z;
    if (!B.posts || B.postsSite !== siteKey) {
      B.posts = buildAttackPosts(B.site);
      B.postsSite = siteKey;
      B.attackPlan = [];
    }
    const plan = B.attackPlan || (B.attackPlan = []);
    // 清理失效分工：阵亡 / 变成安放手 / 不再是蓝方
    for (let i = plan.length - 1; i >= 0; i--) {
      const e = plan[i];
      if (!e.bot.alive || e.bot.team !== FPS.TEAM_BLUE || e.bot === planter) plan.splice(i, 1);
    }
    // 给没有分工的存活蓝方 Bot 补位：优先补空出来的位置
    const used = {};
    for (let i = 0; i < plan.length; i++) used[plan[i].slot] = true;
    for (let i = 0; i < G.bots.length; i++) {
      const b = G.bots[i];
      if (!b.alive || b.team !== FPS.TEAM_BLUE || b === planter) continue;
      let has = false;
      for (let k = 0; k < plan.length; k++) {
        if (plan[k].bot === b) {
          has = true;
          break;
        }
      }
      if (has) continue;
      let slot = -1;
      for (let s = 0; s < B.posts.length; s++) {
        if (!used[s]) {
          slot = s;
          break;
        }
      }
      if (slot < 0) slot = plan.length % Math.max(1, B.posts.length); // 人多时循环复用外围位
      used[slot] = true;
      plan.push({ bot: b, slot: slot });
    }
    // 写回任务：前两个位置是定点占位（post），其余是外围游走掩护（flank）
    for (let i = 0; i < plan.length; i++) {
      const e = plan[i];
      const p = B.posts[e.slot % B.posts.length];
      if (!e.pos || e.pos.x !== p.x || e.pos.z !== p.z) e.pos = { x: p.x, z: p.z };
      e.bot.bombTask = e.slot < 2 ? 'post' : 'flank';
      e.bot.postPos = e.slot < 2 ? e.pos : null;
      e.bot.postStage = e.slot < 2 ? p.stage || null : null;
    }
  }

  /** 进攻方安放手选人：存活蓝方 Bot 里离「本回合安放点」最近的那个（老图无 sites，不走这里） */
  function pickPlanter() {
    const B = G.bomb;
    if (!B || !B.sites.length || !B.site) return null;
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < G.bots.length; i++) {
      const b = G.bots[i];
      if (!b.alive || b.team !== FPS.TEAM_BLUE) continue;
      const d = U.dist2D(b.pos.x, b.pos.z, B.site.x, B.site.z);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /** 玩家正在安放点按住 E → 玩家优先，安放 Bot 让位（只是暂缓执行，身份不变） */
  function playerPlanting() {
    const B = G.bomb;
    if (!B || !B.site || !G.player.alive) return false;
    if (!input.keys || !input.keys.KeyE) return false;
    return U.dist2D(G.player.pos.x, G.player.pos.z, B.site.x, B.site.z) < B.rules.siteRadius;
  }

  /** 分配炸弹任务：防守方拆包；进攻方安放（多安放点地图：安放手回合内固定，老图沿用玩家阵亡后队友代安放） */
  function assignBombTasks() {
    const B = G.bomb;
    if (!B) return;
    if (B.planted) {
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < G.bots.length; i++) {
        const b = G.bots[i];
        if (!b.alive || b.team !== FPS.TEAM_RED) continue;
        const d = U.dist2D(b.pos.x, b.pos.z, B.plantPos.x, B.plantPos.z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      for (let i = 0; i < G.bots.length; i++) {
        const b = G.bots[i];
        b.bombTask = b.team === FPS.TEAM_RED ? (b === best ? 'defuse' : null) : null;
      }
      return;
    }
    for (let i = 0; i < G.bots.length; i++) {
      G.bots[i].bombTask = null;
      G.bots[i].guardSite = null;
      G.bots[i].postPos = null;
    }
    // 多安放点：防守方分点驻守
    assignGuardTasks();
    // 进攻方安放任务
    if (B.sites.length) {
      // 大图可声明「进攻集结时间」bombPushDelay（秒）：这段时间里蓝方不领任务，
      // 按巡逻规律在自家半场走位，之后才执行安放/占位/掩护。未声明的地图 delay=0，行为不变。
      const pushDelay = (G.map && G.map.bombPushDelay) || 0;
      if (G.time < pushDelay) return;
      // 沙漠二号等多安放点地图：安放手回合内固定，只有安放手阵亡/失效时才重选（选人依据＝离本回合安放点最近）
      let planter = B.planter;
      if (!planter || !planter.alive || planter.team !== FPS.TEAM_BLUE) {
        planter = pickPlanter();
        B.planter = planter;
        if (planter) planter.taskProgress = 0;
      }
      // 玩家在安放点按住 E 时玩家优先，Bot 让位（安放手身份不变，回合内不会换人）
      if (planter && !playerPlanting()) {
        planter.bombTask = 'plant';
        planter.guardSite = null;
      }
      // 安放手之外的蓝方 Bot：占点 / 掩护分工（全部挂在 B.sites.length 之下，老图零影响）
      assignAttackTasks();
    } else if (!G.player.alive && B.playerDeadT >= B.rules.autoPlantDelay) {
      // 老图沿用原逻辑：玩家阵亡后延迟一段时间，由离玩家尸体最近的队友代为安放
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < G.bots.length; i++) {
        const b = G.bots[i];
        if (!b.alive || b.team !== FPS.TEAM_BLUE) continue;
        const d = U.dist2D(b.pos.x, b.pos.z, G.player.pos.x, G.player.pos.z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      if (best) {
        best.bombTask = 'plant';
        best.guardSite = null;
      }
    }
  }

  function updateBomb(dt) {
    const B = G.bomb;
    const rules = MODE.rules;
    if (!B) return;
    if (B.phase === 'intermission') {
      B.inter -= dt;
      if (B.inter <= 0) startRound();
      return;
    }
    B.timer -= dt;
    const p = G.player;
    // 玩家阵亡计时：用于队友代为安放的延迟
    if (p.alive) B.playerDeadT = 0;
    else B.playerDeadT += dt;
    // 道具表现：安放点呼吸、C4 红灯闪烁
    if (siteMarker) {
      const pulse = 0.4 + 0.25 * Math.sin(G.time * 3);
      siteMarker.ring.material.opacity = pulse;
      siteMarker.column.material.opacity = pulse * 0.09;
    }
    if (c4Prop) {
      const blink = 0.5 + 0.5 * Math.sin(G.time * 14);
      c4Prop.led.material.emissiveIntensity = 1.0 + blink * 3.4;
    }
    if (B.planted) {
      B.bombTimer -= dt;
      if (B.bombTimer <= 0) {
        endRound(0, 'C4 爆炸');
        return;
      }
    } else if (p.alive) {
      // 玩家在安放点按住 E 安放 C4
      const inSite = U.dist2D(p.pos.x, p.pos.z, B.site.x, B.site.z) < rules.siteRadius;
      if (inSite && input.keys.KeyE) {
        B.plantProg = Math.min(rules.plantTime, B.plantProg + dt);
        if (B.plantProg >= rules.plantTime) G.plantBomb(p);
      } else if (B.plantProg > 0) {
        B.plantProg = Math.max(0, B.plantProg - dt * 0.7);
      }
    }
    assignBombTasks();

    const alive = [0, 0];
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (c.alive) alive[c.team]++;
    }
    // 安放后进攻方全灭不结束回合：C4 继续倒计时，由爆炸（进攻方胜）或拆除（防守方胜）结算
    if (!B.planted && alive[0] === 0) {
      endRound(1, '进攻方全灭');
      return;
    }
    if (alive[1] === 0) {
      endRound(0, '防守方全灭');
      return;
    }
    if (!B.planted && B.timer <= 0) {
      endRound(1, '时间耗尽未安放');
      return;
    }
  }

  /** 感染模式结算：humansWin 是否人类阵营获胜 */
  function endInfection(humansWin, humans, infected) {
    const p = G.player;
    const playerWin = humansWin === !p.infected;
    endMatch(playerWin ? 0 : 1, {
      title: humansWin ? '人类幸存' : '感染蔓延',
      cls: playerWin ? 'win' : 'lose',
      scoreHtml: '人类 <b>' + humans + '</b> · 感染 <b>' + infected + '</b>',
      list: G.combatants,
    });
  }

  /** 生存模式结算 */
  function endSurvival(success) {
    const cleared = G.wavesCleared;
    const eco = FPS.ECONOMY;
    // P1-71：金币拆分明细（P1-36 口径：击杀 + 爆头 + 肃清波次 + 胜负奖励）
    const breakdown = [
      { label: '击杀 ×' + G.player.kills, value: G.player.kills * eco.kill },
      { label: '爆头 ×' + G.headshots, value: G.headshots * eco.headshot },
      { label: '肃清波次 ×' + cleared, value: cleared * eco.wave },
      { label: success ? '胜利奖励' : '失败奖励', value: success ? eco.win : eco.lose },
    ];
    const coins = breakdown.reduce((s, x) => s + x.value, 0);
    endMatch(success ? 0 : -1, {
      title: MODE.infectionDefense ? (success ? '防守成功' : '防守失败') : success ? '生存成功' : '生存结束',
      cls: success ? 'win' : 'lose',
      scoreHtml: '存活 ' + FPS.U.fmtTime(Math.max(0, cfg.timeLimit - G.timeLeft)) + ' · 肃清 ' + cleared + ' 波',
      list: [G.player],
      coins: coins,
      breakdown: breakdown,
    });
  }

  function toMenu() {
    state = 'menu';
    clearBots();
    E.clear();
    FPS.HUD.show(false);
    resetLoadout();
    $('end').classList.add('hidden');
    $('pause').classList.add('hidden');
    showPage('menu');
    G.camera.fov = P.fov;
    G.camera.updateProjectionMatrix();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function endMatch(winner, opt) {
    opt = opt || {};
    if (state !== 'playing') return;
    state = 'ended';
    resetInput();
    resetLoadout();
    teardownBomb();
    // 金币结算：击杀 + 爆头加成 + 胜负奖励（P1-71：拆分明细展示到结算页「我的本局」）
    const eco = FPS.ECONOMY;
    let breakdown = opt.breakdown;
    if (!breakdown) {
      breakdown = [
        { label: '击杀 ×' + G.player.kills, value: G.player.kills * eco.kill },
        { label: '爆头 ×' + G.headshots, value: G.headshots * eco.headshot },
        {
          label: winner === 0 ? '胜利奖励' : winner === -1 ? '平局奖励' : '失败奖励',
          value: winner === 0 ? eco.win : winner === -1 ? eco.draw : eco.lose,
        },
      ];
    }
    let coins = opt.coins != null ? opt.coins : breakdown.reduce((s, x) => s + x.value, 0);
    G.earned = coins;
    FPS.Store.addCoins(coins);
    FPS.Store.recordMatch(G.player.kills, winner === 0);
    updateCoins();
    const ms = G.matchStats || { shots: 0, hits: 0 };
    opt.me = {
      kills: G.player.kills,
      deaths: G.player.deaths,
      headshots: G.headshots,
      shots: ms.shots,
      hits: ms.hits,
      breakdown: breakdown,
    };
    FPS.HUD.showEnd(winner, G.score, opt.list || G.combatants, coins, opt);
    const timeOpt = FPS.TIME_OPTIONS.find((t) => t.sec === cfg.timeLimit);
    const m = FPS.MODES.find((x) => x.id === cfg.mode);
    const em = $('endMode');
    if (em) {
      em.textContent =
        (m ? m.label : '团队竞技') +
        ' · ' +
        (MODE.bomb ? '先胜 ' + MODE.rules.roundsToWin + ' 回合' : timeOpt ? timeOpt.label : cfg.timeLimit + ' 秒');
    }
    $('end').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    FPS.Audio.play(winner === 0 ? 'win' : 'lose', 0.9);
  }

  G.startMatch = startMatch;
  G.getState = () => state;
  G.getConfig = () => cfg;

  /* ---------- 伤害结算 ---------- */
  /**
   * 发射一发子弹：场景与角色命中检测、命中表现、曳光。
   * 木箱（碰撞体带 pen 标记）可被子弹穿透：每穿一层伤害按枪械配置衰减（def.penKeep），
   * 最多穿 def.penMax 层；墙/集装箱/油桶/管道/矿车等仍照常挡子弹。
   */
  G.fireBullet = function (shooter, ox, oy, oz, dx, dy, dz, def) {
    const MAX_T = 220;
    const penMax = def.penMax || 0;
    const penKeep = def.penKeep != null ? def.penKeep : 0.5;
    let t = 0; // 已推进距离
    let keep = 1; // 伤害系数（逐层相乘）
    let block = null; // 最终挡住子弹的场景盒体
    let bestT = MAX_T;
    let victim = null;
    let zone = null;
    // 逐段推进：每段先查「本段内有没有角色」，角色命中就停下（不再吃后面的木箱衰减）；
    // 否则看场景：木箱可穿透（衰减后继续），其它盒体挡住子弹。
    for (let seg = 0; seg <= penMax; seg++) {
      const h = FPS.Physics.raycast(ox + dx * t, oy + dy * t, oz + dz * t, dx, dy, dz, MAX_T - t, G.map.colliders);
      const segEnd = h ? t + h.t : MAX_T;
      // 本段内的角色命中
      let segVictim = null;
      let segZone = null;
      let segT = segEnd;
      for (let i = 0; i < G.combatants.length; i++) {
        const c = G.combatants[i];
        if (!c.alive || !G.hostile(c, shooter)) continue;
        const ah = FPS.Physics.rayHitActor(ox, oy, oz, dx, dy, dz, segEnd, c.pos, c.isPlayer ? c.crouch : 0);
        if (ah && ah.t < segT) {
          // 玩家的子弹若被烟云挡住则不命中角色（口径开关，默认关闭：只对 Bot 生效）
          if (shooter.isPlayer && FPS.SMOKE.blocksPlayerVision) {
            const sx = ox + dx * ah.t;
            const sy = oy + dy * ah.t;
            const sz = oz + dz * ah.t;
            if (FPS.Effects.smokeBlocksLine(ox, oy, oz, sx, sy, sz)) continue;
          }
          segT = ah.t;
          segVictim = c;
          segZone = ah.zone;
        }
      }
      if (segVictim) {
        victim = segVictim;
        zone = segZone;
        bestT = segT;
        break;
      }
      if (!h) {
        bestT = MAX_T;
        break;
      }
      if (h.box.pen && seg < penMax) {
        // 穿透木箱：出命中表现（木屑），伤害衰减，继续向后打
        const hx = ox + dx * (t + h.t);
        const hy = oy + dy * (t + h.t);
        const hz = oz + dz * (t + h.t);
        E.impact(hx, hy, hz, h.nx, h.ny, h.nz, h.box.kind);
        keep *= penKeep;
        t += h.t + 0.002;
        continue;
      }
      block = h;
      bestT = segEnd;
      break;
    }
    const px = ox + dx * bestT;
    const py = oy + dy * bestT;
    const pz = oz + dz * bestT;
    if (victim) {
      // P1-71：玩家子弹命中任意角色即标记本次开火为命中（多枚霰弹只计一次）
      if (shooter.isPlayer && G.matchStats) G.matchStats.pendingHit = true;
      const mul = zone === 'head' ? def.headMul : zone === 'leg' ? def.legMul : 1;
      G.damage(victim, shooter, def.damage * mul * keep, zone, px, py, pz, dx, dy, dz);
    } else if (block) {
      E.impact(px, py, pz, block.nx, block.ny, block.nz, block.kind);
    }
    if (shooter.isPlayer) E.muzzleWorld(G.camera, _m);
    else shooter.model.muzzleWorld(_m);
    E.tracer(_m.x, _m.y, _m.z, px, py, pz, def.tracerColor);
  };

  G.damage = function (victim, attacker, amount, zone, px, py, pz, dx, dy, dz, weaponName) {
    if (!victim.alive || victim.spawnProtect > 0) return;
    if (MODE.infection && G.prepLeft > 0) return;
    const head = zone === 'head';
    if (!attacker.isPlayer && victim.isPlayer) amount *= G.diff.damageMul;
    victim.health -= amount;
    E.blood(px, py, pz, dx, dy, dz, head);
    if (attacker.isPlayer) {
      FPS.HUD.hitMarker(head, victim.health <= 0);
      FPS.Audio.play(head ? 'headshot' : 'hit', 0.8);
      FPS.HUD.damageNumber(px, py, pz, amount, head);
    }
    if (victim.isPlayer) victim.onDamaged(amount, attacker.pos.x, attacker.pos.z, attacker.name);
    else victim.onDamaged(attacker, amount);
    if (victim.health <= 0) G.kill(victim, attacker, head, weaponName);
  };

  G.kill = function (victim, attacker, head, weaponName) {
    const BC = FPS.BROADCAST;
    victim.health = 0;
    victim.alive = false;
    victim.deaths++;
    victim.respawnTimer = MODE.respawn ? (victim.infected ? FPS.INFECTION_RULES.infectedRespawn : cfg.respawnDelay) : Infinity;
    victim.killedBy = attacker.name;
    // 自伤（自己炸自己）不记击杀、不记队伍分
    const selfKill = victim === attacker;
    if (!selfKill) {
      attacker.kills++;
      // 连杀计数：窗口内连续击杀累加，超时归零；被击杀者自己的连杀清零
      if (G.time - attacker.streakT > BC.window) attacker.streak = 0;
      attacker.streak++;
      attacker.streakT = G.time;
      if (attacker.streak > attacker.maxStreak) attacker.maxStreak = attacker.streak;
    }
    victim.streak = 0;
    if (head && attacker.isPlayer) G.headshots++;
    // 个人竞技不记队伍比分，改用个人击杀数排名
    if (!MODE.ffa && !selfKill) G.score[attacker.team]++;
    if (victim.infected && MODE.infectionDefense) G.waveKills++;
    if (victim.model) victim.model.die();
    FPS.HUD.killFeed(attacker.name, victim.name, weaponName || attacker.weapon.name, head, attacker.team, victim.team);
    // 连杀播报：玩家弹中央大字；Bot 不弹中央播报，只在击杀栏留一个角标
    const tier = FPS.broadcastTier(attacker.streak);
    if (attacker.isPlayer) {
      FPS.Audio.play('kill', 0.9);
      FPS.HUD.killPopup(victim.name, head);
      FPS.HUD.markFeedStreak(attacker.streak, BC.playerFeed);
      if (tier) {
        FPS.HUD.streak(tier, head);
        FPS.Audio.play(tier.sound, tier.vol);
      }
    } else {
      if (!victim.isPlayer) FPS.Audio.playAt('death', victim.pos.x, victim.pos.y + 1, victim.pos.z, 0.9);
      FPS.HUD.markFeedStreak(attacker.streak, BC.botFeed);
    }
    // P1-67：玩家阵亡时记录击杀者信息（方向 / 剩余血量 / 武器 / 是否爆头），供死亡信息卡展示
    if (victim.isPlayer) {
      let angle = 0;
      let dist = 0;
      if (!selfKill) {
        const dx = attacker.pos.x - victim.pos.x;
        const dz = attacker.pos.z - victim.pos.z;
        const sy = Math.sin(victim.yaw);
        const cy = Math.cos(victim.yaw);
        // 与受击方向同一口径：0 = 正前方，正 = 右侧
        angle = Math.atan2(dx * cy - dz * sy, -dx * sy - dz * cy);
        dist = Math.hypot(dx, dz);
      }
      FPS.HUD.deathCard({
        name: attacker.name,
        weapon: weaponName || (attacker.weapon && attacker.weapon.name) || '',
        head: !!head,
        hp: attacker.health,
        maxHp: P.health,
        angle: angle,
        dist: dist,
        self: selfKill,
      });
    }
    // 注意：不再以击杀数提前结束对局，统一由时间（或模式专属条件）判定
  };

  /* ---------- 投掷物爆炸：范围伤害与击杀归属 ----------
   * 由 FPS.Throwables 在引信到点时调用（throwables.js 通过 game.explodeNade 回调）。
   * 伤害走既有的 G.damage / G.kill 通道，因此继承出生保护、难度倍率、连杀计数等全部规则。
   * 队友伤害：FPS.NADE.friendlyFire 默认 false → 队友伤害为 0；true → 按 teamDamage 折算，
   *           且队友死亡不计入投掷者的击杀与队伍分（避免自伤刷分与队友误伤惩罚）。
   */
  G.explodeNade = function (x, y, z, owner, def) {
    if (!owner) return;
    // 闪光弹：不走范围伤害，改走强光 + 致盲分支
    if (def.flash) { G.flashBang(x, y, z, owner, def); return; }
    // 烟雾弹：不走范围伤害，改走烟云分支（表现由 throwables 调 effects 生成）
    if (def.smoke) { G.smokeBang(x, y, z, owner, def); return; }
    const N = FPS.NADE;
    const r = def.blastRadius;
    const name = def.name;
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (!c.alive) continue;
      const dx = c.pos.x - x;
      const dy = c.pos.y + 1.0 - y;
      const dz = c.pos.z - z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > r) continue;
      const hostile = G.hostile(c, owner);
      // 队友：默认不受伤
      if (!hostile) {
        if (!N.friendlyFire) continue;
      }
      // 线性衰减：中心满伤，边缘为 0
      let amount = def.blastDamage * (1 - d / r);
      // 视线被墙挡住 → 伤害打折
      if (!FPS.Physics.los(x, y, z, c.pos.x, c.pos.y + 1.0, c.pos.z, G.map.colliders)) {
        amount *= def.wallFactor;
      }
      if (!hostile) amount *= N.teamDamage;
      if (amount <= 0) continue;
      const len = d > 1e-4 ? d : 1;
      // 队友死亡不计入投掷者击杀：把 attacker 换成受害者自身（等价于自杀规则）
      const killer = hostile ? owner : c;
      G.damage(c, killer, amount, 'body', c.pos.x, c.pos.y + 1.0, c.pos.z, dx / len, dy / len, dz / len, name);
    }
  };

  /* ---------- 闪光弹爆炸 ---------- */
  /**
   * 闪光弹爆炸：强光表现由 effects 层的 E.flashBang 负责，这里结算致盲。
   * 致盲时长：侧向有 sideBlind 的基础时长，正对爆点时随距离线性加到 maxBlind。
   *   dur = sideBlind + (maxBlind - sideBlind) × (1 - d/radius) × facing
   * facing = 玩家视线与「看向爆点」方向的夹角余弦，背对爆点时为 0。
   * 本函数不产生任何伤害。
   */
  G.flashBang = function (x, y, z, owner, def) {
    G.flashLast = { x: x, y: y, z: z, def: def, owner: owner };
    const friendlyFlash = !!(FPS.FLASH && FPS.FLASH.friendlyFlash);
    const p = G.player;
    if (!p || !p.alive) return G.flashLast;
    // 水平距离与水平朝向：爆点在地面、相机在 1.6 m 高处，
    // 若按三维向量算，脚边爆炸会被误判成"没正对"，因此一律取水平投影。
    const dx = p.pos.x - x;
    const dz = p.pos.z - z;
    const d = Math.hypot(dx, dz);
    if (d > def.blastRadius) return G.flashLast;
    // 敌我口径：默认只致盲敌对目标与投掷者本人（G.hostile 对同一对象返回 false，需显式判本人）；
    // FPS.FLASH.friendlyFlash = true 时沿用旧口径，范围内不分敌友全部致盲。
    const pTarget = friendlyFlash || p === owner || G.hostile(p, owner);
    let dur = 0;
    if (pTarget) {
      // 朝向：视线方向与「看向爆点」方向的夹角余弦（水平投影）
      const cam = G.camera;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      let fh = Math.hypot(fwd.x, fwd.z);
      if (fh < 1e-6) fh = 1;
      const fx = fwd.x / fh;
      const fz = fwd.z / fh;
      const dh = d > 1e-6 ? d : 1;
      // dx/dz 是「爆点 → 玩家」，看向爆点的方向要取反
      let facing = (fx * (-dx / dh) + fz * (-dz / dh));
      if (facing < 0) facing = 0;
      const near = 1 - d / def.blastRadius;
      dur = def.sideBlind + (def.maxBlind - def.sideBlind) * near * facing;
      if (dur > 0.05) {
        FPS.HUD.flash(dur);
        FPS.Audio.play('flash', 1);
      }
    }
    // Bot 致盲：范围内全向生效，时长随距离线性从 botBlindMax 降到 botBlindMin
    for (let i = 0; i < G.bots.length; i++) {
      const c = G.bots[i];
      if (!c.alive) continue;
      if (!(friendlyFlash || c === owner || G.hostile(c, owner))) continue;
      const bd = Math.hypot(c.pos.x - x, c.pos.z - z);
      if (bd > def.blastRadius) continue;
      const k = 1 - bd / def.blastRadius;
      const bDur = def.botBlindMin + (def.botBlindMax - def.botBlindMin) * k;
      c.blind = Math.max(c.blind || 0, bDur);
    }
    G.flashLast.playerDur = +dur.toFixed(2);
    G.flashLast.dist = +d.toFixed(2);
    return G.flashLast;
  };

  /* ---------- 烟雾弹爆炸 ---------- */
  /** 记录爆点；烟云本体由 effects 层生成，本函数不产生任何伤害 */
  G.smokeBang = function (x, y, z, owner, def) {
    G.smokeLast = { x: x, y: y, z: z, def: def, owner: owner };
    return G.smokeLast;
  };

  /* ---------- 投掷物：局内状态与操作 ---------- */
  /** 依据商店解锁情况与当前模式，刷新玩家可用投掷物与数量 */
  G.resetNades = function () {
    const unlocked = (FPS.Store.nades() || []).filter(
      (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(FPS.THROWABLES, id)
    );
    G.nadeUnlocked = unlocked;
    const allowed = MODE.throwables !== false;
    G.nadeAllowed = allowed;
    if (!allowed || !unlocked.length) {
      G.nade.type = null;
      G.nade.count = 0;
    } else {
      const keep = G.nade.type && unlocked.indexOf(G.nade.type) >= 0 ? G.nade.type : unlocked[0];
      G.nade.type = keep;
      G.nade.count = FPS.THROWABLES[keep].count;
    }
    FPS.HUD.nadeRow();
  };

  /** 切换投掷物种类（已解锁的多种之间轮换） */
  G.cycleNade = function () {
    const list = G.nadeUnlocked;
    if (FPS.HUD.isFlashed()) {
      FPS.Audio.play('deny', 0.7);
      return;
    }
    if (!G.nadeAllowed || list.length < 2) {
      FPS.Audio.play('deny', 0.7);
      return;
    }
    const i = list.indexOf(G.nade.type);
    G.nade.type = list[(i + 1) % list.length];
    FPS.Audio.play('switch', 0.8);
    FPS.HUD.nadeRow();
  };

  /** 投掷当前投掷物 */
  G.throwNade = function () {
    const p = G.player;
    if (FPS.HUD.isFlashed()) {
      FPS.Audio.play('deny', 0.7);
      return false;
    }
    if (!G.nadeAllowed || !p || !p.alive || p.infected) {
      FPS.Audio.play('deny', 0.7);
      return false;
    }
    if (!G.nade.type || G.nade.count <= 0) {
      FPS.Audio.play('deny', 0.7);
      return false;
    }
    const def = FPS.THROWABLES[G.nade.type];
    // 从镜头位置沿视线方向出手
    const cam = G.camera;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    FPS.Throwables.throwNade(G.nade.type, p, cam.position.x, cam.position.y - 0.15, cam.position.z, dir);
    G.nade.count--;
    FPS.HUD.nadeRow();
    return true;
  };

  /* ---------- 主循环 ---------- */
  function update(dt) {
    G.time += dt;
    G.timeLeft -= dt;
    const p = G.player;

    // 被闪光弹致盲：致盲计时沿用 HUD 现有 flashLife（HUD.isFlashed），不另设计时。
    // 期间屏蔽移动键与跳跃；不改写 input.keys（保留按住状态），致盲结束当帧立即恢复。
    const flashed = FPS.HUD.isFlashed();
    if (flashed) {
      const keys = {};
      for (const k in input.keys) {
        if (
          k === 'KeyW' || k === 'KeyA' || k === 'KeyS' || k === 'KeyD' ||
          k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight'
        ) continue;
        keys[k] = input.keys[k];
      }
      p.update(dt, Object.assign({}, input, { keys: keys, jump: false }));
    } else {
      p.update(dt, input);
    }
    G.camera.updateMatrixWorld();
    p.weapon = p.infected ? FPS.INFECTED_WEAPON : G.weapons.def;
    if (p.alive) p.spawnProtect = Math.max(0, p.spawnProtect - dt);
    if (loadoutOpen) {
      // 面板打开期间武器不响应开火 / 开镜（开火键只负责关面板）
      input.fire = false;
      input.firePressed = false;
      input.rmb = false;
    }
    if (flashed) {
      // 被闪光弹致盲：期间不能开火 / 不能开镜
      input.fire = false;
      input.firePressed = false;
      input.rmb = false;
    }
    G.weapons.update(dt, input);

    // 投掷物推进（飞行 / 反弹 / 引信 / 爆炸）
    FPS.Throwables.update(dt);

    // 烟雾口径提示：玩家走进烟云时提示一次（每团烟只提示一次）
    if (FPS.SMOKE.blocksBotVision || FPS.SMOKE.blocksPlayerVision) {
      const clouds = FPS.Effects.smokeClouds();
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        if (c.hinted) continue;
        const dd = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
        if (dd > c.r * 0.8) continue;
        c.hinted = true;
        const txt = FPS.SMOKE.blocksBotVision && FPS.SMOKE.blocksPlayerVision
          ? '烟雾对双方都遮挡：谁都看不清谁'
          : FPS.SMOKE.blocksBotVision
            ? '烟雾能掩护你：Bot 看不见穿烟的你，但你自己也看不清他们'
            : '烟雾挡不住 Bot 的视线，你只是自己看不清';
        FPS.HUD.banner(txt, 'good', 3);
        break;
      }
    }

    if (MODE.infection && G.prepLeft > 0) {
      G.prepLeft = Math.max(0, G.prepLeft - dt);
      if (G.prepLeft <= 0) beginInfection();
    }

    for (let i = 0; i < G.bots.length; i++) G.bots[i].update(dt);

    // 重生
    let respawnText = '';
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (c.alive) continue;
      if (MODE.bomb) {
        // 爆破模式：回合内阵亡不复活，等待下一回合
        if (c.isPlayer) respawnText = '已阵亡 · 等待下一回合';
        continue;
      }
      if (!MODE.respawn) {
        if (c.isPlayer) respawnText = MODE.waves ? '已阵亡' : '已阵亡 · 观战至本局结束';
        continue;
      }
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) spawn(c);
      else if (c.isPlayer) respawnText = '被 ' + c.killedBy + ' 击杀 · ' + Math.ceil(c.respawnTimer) + ' 秒后重生';
    }
    FPS.HUD.respawn(respawnText);

    // 生存类模式：波次推进；普通生存模式玩家阵亡即结束，感染防守按复活时间重生
    if (MODE.waves) {
      updateWaves(dt);
      if (!MODE.infectionDefense && !p.alive) {
        G.deathEndT += dt;
        if (G.deathEndT > 1.2) {
          endSurvival(false);
          return;
        }
      }
    }
    // 爆破模式：回合流程
    if (MODE.bomb) {
      updateBomb(dt);
      const B = G.bomb;
      if (B && B.phase === 'live' && !B.planted && p.alive) {
        const inSite = U.dist2D(p.pos.x, p.pos.z, B.site.x, B.site.z) < B.rules.siteRadius;
        if (inSite) {
          const pct = Math.round((B.plantProg / B.rules.plantTime) * 100);
          FPS.HUD.prompt(B.siteName ? '按住 E 在' + siteLabel() + '安放 C4　' + pct + '%' : '按住 E 安放 C4　' + pct + '%');
        } else {
          FPS.HUD.prompt(B.sites.length ? '本回合安放点：' + siteLabel() : '');
        }
      } else {
        FPS.HUD.prompt('');
      }
    } else if (MODE.infection) {
      if (G.prepLeft > 0) {
        const sec = Math.ceil(G.prepLeft);
        if (MODE.infectionPlayer) {
          FPS.HUD.prompt(
            G.player.infectionBoost
              ? '已承诺成为首名感染者 · 近战一击转化 · ' + sec + 's'
              : '按 F 承诺成为首名感染者（近战一击转化 / 复活 ' + FPS.INFECTION_RULES.infectedRespawn + ' 秒）· 不按则不会被抽中 · ' + sec + 's',
            G.player.infectionBoost
          );
        } else {
          FPS.HUD.prompt('准备阶段 · 感染者将在 ' + sec + 's 后出现', true);
        }
      } else {
        FPS.HUD.prompt('');
      }
    } else {
      FPS.HUD.prompt('');
    }

    // 竞技模式：一方全灭即分出胜负
    if (MODE.wipeEnds) {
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

    // 感染模式：所有存活人类都被感染后，感染方获胜
    if (MODE.infection && !MODE.infectionDefense && G.infectionStarted) {
      let humans = 0;
      let infected = 0;
      for (let i = 0; i < G.combatants.length; i++) {
        const c = G.combatants[i];
        if (c.infected) infected++;
        else if (c.alive) humans++; // P0-20：胜负只统计存活人类
      }
      if (humans === 0) {
        endInfection(false, humans, infected);
        return;
      }
    }

    // P0-18：感染防守失败条件——人类全部被感染/阵亡即判负，时间到仍判防守成功
    if (MODE.infectionDefense && G.infectionStarted) {
      let humans = 0;
      for (let i = 0; i < G.combatants.length; i++) {
        const c = G.combatants[i];
        if (!c.infected && c.alive) humans++;
      }
      if (humans === 0) {
        endSurvival(false);
        return;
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
    syncLoadout();
    FPS.HUD.update(dt);

    input.dx = 0;
    input.dy = 0;
    input.firePressed = false;
    input.jump = false;

    // 结束判定：统一由时间驱动（爆破模式由回合分决定）
    if (state === 'playing' && G.timeLeft <= 0 && !MODE.bomb) {
      if (MODE.ffa) {
        // 个人竞技：按个人击杀数排名
        const sorted = G.combatants.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
        const me = G.player;
        const top = sorted[0];
        const winner = top === me ? 0 : top.kills === me.kills ? -1 : 1;
        const rank = sorted.indexOf(me) + 1;
        endMatch(winner, {
          list: sorted,
          title: '第 ' + rank + ' 名',
          cls: winner === 0 ? 'win' : winner === 1 ? 'lose' : 'draw',
          scoreHtml: '你的击杀 <b>' + me.kills + '</b> · 榜首 ' + top.kills,
        });
      } else if (MODE.infection && !MODE.infectionDefense) {
        let humans = 0;
        let infected = 0;
        for (let i = 0; i < G.combatants.length; i++) {
          const c = G.combatants[i];
          if (c.infected) infected++;
          else if (c.alive) humans++; // P0-20：只统计存活人类
        }
        endInfection(humans > 0, humans, infected);
      } else if (MODE.waves) {
        endSurvival(true);
      } else {
        endMatch(G.score[0] === G.score[1] ? -1 : G.score[0] > G.score[1] ? 0 : 1);
      }
    }
  }

  /** 每秒统计一次帧率；连续 3 秒低于 40fps 则自动降一档，10 秒冷却避免反复抖动 */
  function trackPerformance(dt) {
    if (state !== 'playing') return;
    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum < 1) return;
    const fps = fpsFrames / fpsAccum;
    fpsFrames = 0;
    fpsAccum = 0;
    if (autoQualityCooldown > 0) {
      autoQualityCooldown--;
      return;
    }
    if (fps >= AUTO_FPS_MIN) {
      lowFpsSeconds = 0;
      return;
    }
    lowFpsSeconds++;
    if (lowFpsSeconds < 3) return;
    lowFpsSeconds = 0;
    const order = FPS.QUALITY_ORDER;
    const i = order.indexOf(cfg.quality);
    if (i <= 0) return;
    cfg.quality = order[i - 1];
    applyQuality(); // 同步 detail.visible、阴影、后期管线与分辨率
    FPS.Store.saveSettings({ quality: cfg.quality });
    autoQualityCooldown = 10;
    FPS.HUD.banner('帧率偏低，画质已调至「' + TIERS[cfg.quality].label + '」', 'good', 2.5);
  }

  function render() {
    if (vmPass) vmPass.enabled = state !== 'menu';
    // 菜单只做轻量后期，暂停时由 loop 整体跳过渲染
    for (let i = 0; i < menuDisabledPasses.length; i++) menuDisabledPasses[i].enabled = state !== 'menu';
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
    trackPerformance(dt);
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
    // 暂停画面完全静止，无需重复渲染（DOM 暂停层已覆盖）
    if (state !== 'paused') render();
  }

  /* ---------- 调试钩子 ---------- */
  // 带 ?debug 参数时暴露内部状态，便于自动化脚本验证各模式的开始/结束/重开流程。
  if (new URLSearchParams(location.search).has('debug')) {
    window.FPS_DEBUG = {
      get state() { return state; },
      get mode() { return MODE; },
      get cfg() { return cfg; },
      G: G,
      input: input,
      startMatch: startMatch,
      endMatch: endMatch,
      /** 推进模拟时间（不渲染），用于快速跑到时间到 / 回合结束等边界 */
      advance(seconds, step) {
        step = step || 1 / 30;
        const n = Math.max(1, Math.round(seconds / step));
        for (let i = 0; i < n && state === 'playing'; i++) {
          G.clock += step;
          update(step);
        }
        return { state: state, timeLeft: G.timeLeft };
      },
      /** 复活选点测量：切换算法、读取距离统计 */
      spawnAlgo: {
        get() { return spawnAlgo; },
        set(v) { spawnAlgo = v === 'old' ? 'old' : 'new'; },
      },
      /** 切换地图（测量时遍历所有地图） */
      setMap(id) {
        loadMap(id);
        cfg.map = id;
        return FPS.MAPS.map((m) => m.id);
      },
      setMode(mode) {
        cfg.mode = mode;
        MODE = resolveMode();
        return MODE.id;
      },
      resetSpawnLog() { spawnLog.length = 0; },
      spawnSummary: spawnSummary,
      /** 模拟一次复活：把指定目标（默认随机存活者）放倒并立刻复活，统计其落点 */
      probeSpawn(count, team) {
        count = count || 30;
        for (let i = 0; i < count; i++) {
          const pool = G.combatants.filter((c) => c.alive && (team === undefined || c.team === team));
          if (!pool.length) break;
          const c = pool[(Math.random() * pool.length) | 0];
          c.alive = false;
          c.respawnTimer = 0;
          spawn(c);
        }
        return spawnSummary();
      },
      /** 敌人随机散布在地图上，用于制造"复活点离敌人很近"的极端场景 */
      scatterEnemies(n) {
        const b = G.map.bounds;
        const pool = G.combatants.filter((c) => c.alive && !c.isPlayer);
        for (let i = 0; i < pool.length && i < (n || pool.length); i++) {
          const c = pool[i];
          c.pos.set(
            b.x0 + Math.random() * (b.x1 - b.x0),
            0,
            b.z0 + Math.random() * (b.z1 - b.z0)
          );
        }
        return pool.length;
      },
    };
  }

  window.addEventListener('DOMContentLoaded', G.init);
})();
