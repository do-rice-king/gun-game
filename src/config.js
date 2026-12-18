/* 全局命名空间、工具函数与可调参数 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});

  FPS.TEAM_BLUE = 0;
  FPS.TEAM_RED = 1;
  FPS.TEAM_NAME = ['蓝队', '红队'];

  /* ---------- 感染模式共用参数 ---------- */
  FPS.INFECTION_RULES = {
    prepTime: 15, // 开局准备期（秒）：期间可按 F 一次性承诺成为首名感染者
    // P0-21：原 boostChance=0.5 的「概率加成」已废弃。承诺制下按 F 必定成为首名感染者，
    // 不按 F 则玩家被排除出首名抽取池，形成「保命 vs 赌一把」的真实取舍。
    infectedRespawn: 4, // 感染者阵亡后复活延迟（秒）；原 1 秒造成清不掉的无尽拉锯
    meleeRange: 1.8, // 感染者近战判定距离
    meleeCooldown: 0.8, // 近战判定间隔（秒）
  };

  /** 感染体近战“武器”：不进入武器库/背包，仅给 AI、HUD 与移动参数使用 */
  FPS.INFECTED_WEAPON = {
    id: 'infected', name: '感染体 · 利爪', cls: '近战', price: 0,
    damage: 100, rpm: 75, auto: true,
    magSize: 1, reserve: 0, reloadTime: 0,
    spreadBase: 0, spreadMove: 0, spreadAir: 0, spreadShot: 0, spreadMax: 0, spreadRecover: 0,
    recoilPitch: 0, recoilYaw: 0, recoilRecover: 0,
    vmKick: 0, vmRot: 0, speedMul: 1, fovPunch: 0, shake: 0,
    scope: null,
    sound: 'infect', tracerColor: 0xff4a3a, flashScale: 0,
    ai: { near: 1.8, far: 80, burst: [1, 1], pause: [0, 0] },
  };

  /* ---------- 工具函数 ---------- */
  const U = (FPS.U = {});
  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.rand = (a, b) => a + Math.random() * (b - a);
  U.randInt = (a, b) => Math.floor(U.rand(a, b + 1));
  U.pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  U.sign = (v) => (v < 0 ? -1 : 1);
  /** 与帧率无关的指数趋近 */
  U.damp = (cur, target, lambda, dt) => target + (cur - target) * Math.exp(-lambda * dt);
  U.wrapAngle = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };
  U.turnToward = (cur, target, maxStep) => {
    const d = U.wrapAngle(target - cur);
    return cur + U.clamp(d, -maxStep, maxStep);
  };
  U.dist2D = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  U.fmtTime = (sec) => {
    const s = Math.max(0, Math.ceil(sec));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  };

  /* ---------- 玩家 ---------- */
  FPS.PLAYER = {
    health: 100,
    speed: 5.4,
    jumpVel: 7.0,
    gravity: 22,
    eye: 1.62,
    radius: 0.38,
    height: 1.8,
    sensitivity: 0.0022,
    fov: 75,
    // 下蹲：视点高度、移速倍率与散布倍率
    crouchEye: 1.08,
    crouchSpeed: 0.45,
    crouchSpread: 0.55,
    crouchLerp: 9,
    // 跳蹲上箱：离地后在空中按住蹲键把脚收起来，碰撞体下沿（脚底）随之抬高，
    // 于是能落到普通跳跃够不到的箱顶。地面按住蹲键再跳不触发。
    tuckLift: 0.45, // 收脚时脚底最大抬升高度（米）
    tuckLerp: 16, // 收脚 / 放脚的跟随速度
  };

  /* ---------- 武器 ----------
   * 角度单位：度。spread* 为准星扩散，recoil* 为镜头后坐。
   * scope 非空表示右键开镜；boltTime 为拉栓时间（仅栓动狙击需要，期间自动退镜）。
   * pellets 为单次击发的弹丸数（霰弹枪），damage 为每颗弹丸的伤害。
   * price 为武器库解锁价格，0 表示初始自带。
   */
  FPS.WEAPONS = {
    ak47: {
      id: 'ak47', name: 'AK-47', cls: '步枪', price: 0,
      damage: 36, headMul: 4, legMul: 0.75,
      rpm: 600, auto: true,
      magSize: 30, reserve: 90, reloadTime: 2.3,
      spreadBase: 0.22, spreadMove: 1.4, spreadAir: 3.0,
      spreadShot: 0.36, spreadMax: 2.6, spreadRecover: 6.0,
      recoilPitch: 1.15, recoilYaw: 0.5, recoilRecover: 7.5,
      vmKick: 0.07, vmRot: 0.045,
      speedMul: 0.93, fovPunch: 0.8, shake: 0.1,
      scope: null,
      sound: 'ak47', tracerColor: 0xffd98a, flashScale: 1.0,
      ai: { near: 7, far: 28, burst: [3, 7], pause: [0.35, 0.8] },
    },
    m4a1: {
      id: 'm4a1', name: 'M4A1', cls: '步枪', price: 0,
      damage: 30, headMul: 4, legMul: 0.75,
      rpm: 680, auto: true,
      magSize: 30, reserve: 90, reloadTime: 2.1,
      spreadBase: 0.18, spreadMove: 1.2, spreadAir: 2.8,
      spreadShot: 0.26, spreadMax: 2.0, spreadRecover: 7.0,
      recoilPitch: 0.82, recoilYaw: 0.36, recoilRecover: 8.5,
      vmKick: 0.055, vmRot: 0.035,
      speedMul: 0.95, fovPunch: 0.6, shake: 0.07,
      scope: null,
      sound: 'm4a1', tracerColor: 0xfff0b8, flashScale: 0.85,
      ai: { near: 7, far: 30, burst: [4, 8], pause: [0.3, 0.7] },
    },
    awm: {
      id: 'awm', name: 'AWM', cls: '狙击枪', price: 0,
      damage: 110, headMul: 4, legMul: 0.75,
      rpm: 41, auto: false,
      magSize: 10, reserve: 20, reloadTime: 3.0,
      spreadBase: 3.2, spreadMove: 2.0, spreadAir: 5.0,
      spreadShot: 1.5, spreadMax: 5.0, spreadRecover: 3.0,
      recoilPitch: 3.6, recoilYaw: 0.8, recoilRecover: 5.0,
      vmKick: 0.16, vmRot: 0.12,
      speedMul: 0.82, fovPunch: 2.2, shake: 0.3,
      scope: { fov: 18, spread: 0.02, moveMul: 0.45, time: 0.16 },
      boltTime: 0.32,
      sound: 'awm', tracerColor: 0xffffff, flashScale: 1.5,
      ai: { near: 14, far: 60, burst: [1, 1], pause: [1.2, 2.0] },
    },
    mp5: {
      id: 'mp5', name: 'MP5', cls: '冲锋枪', price: 0,
      damage: 24, headMul: 4, legMul: 0.75,
      rpm: 800, auto: true,
      magSize: 30, reserve: 120, reloadTime: 2.0,
      spreadBase: 0.4, spreadMove: 0.7, spreadAir: 2.0,
      spreadShot: 0.2, spreadMax: 2.4, spreadRecover: 8.0,
      recoilPitch: 0.6, recoilYaw: 0.42, recoilRecover: 9.5,
      vmKick: 0.04, vmRot: 0.028,
      speedMul: 1.0, fovPunch: 0.45, shake: 0.05,
      scope: null,
      sound: 'mp5', tracerColor: 0xffe2a0, flashScale: 0.7,
      ai: { near: 3, far: 18, burst: [5, 12], pause: [0.3, 0.6] },
    },
    g18: {
      id: 'g18', name: 'G18', cls: '手枪', price: 300,
      damage: 22, headMul: 4, legMul: 0.75,
      rpm: 380, auto: false,
      magSize: 17, reserve: 68, reloadTime: 1.6,
      spreadBase: 0.35, spreadMove: 0.9, spreadAir: 2.2,
      spreadShot: 0.5, spreadMax: 3.0, spreadRecover: 9.0,
      recoilPitch: 1.3, recoilYaw: 0.5, recoilRecover: 9.0,
      vmKick: 0.05, vmRot: 0.06,
      speedMul: 1.0, fovPunch: 0.5, shake: 0.05,
      scope: null,
      sound: 'g18', tracerColor: 0xffe2a0, flashScale: 0.6,
      ai: { near: 3, far: 16, burst: [2, 5], pause: [0.3, 0.6] },
    },
    m870: {
      id: 'm870', name: 'M870', cls: '霰弹枪', price: 800,
      damage: 16, pellets: 9, headMul: 2, legMul: 0.8,
      rpm: 68, auto: false,
      magSize: 6, reserve: 30, reloadTime: 3.2,
      spreadBase: 3.4, spreadMove: 0.6, spreadAir: 1.5,
      spreadShot: 0.8, spreadMax: 5.5, spreadRecover: 4.0,
      recoilPitch: 4.2, recoilYaw: 1.2, recoilRecover: 5.0,
      vmKick: 0.16, vmRot: 0.14,
      speedMul: 0.95, fovPunch: 2.0, shake: 0.28,
      scope: null,
      sound: 'm870', tracerColor: 0xffc880, flashScale: 1.4,
      ai: { near: 3, far: 14, burst: [1, 1], pause: [0.8, 1.3] },
    },
    vector: {
      id: 'vector', name: 'Vector', cls: '冲锋枪', price: 900,
      damage: 21, headMul: 4, legMul: 0.75,
      rpm: 1050, auto: true,
      magSize: 33, reserve: 132, reloadTime: 2.1,
      spreadBase: 0.5, spreadMove: 0.6, spreadAir: 2.0,
      spreadShot: 0.16, spreadMax: 2.2, spreadRecover: 9.0,
      recoilPitch: 0.5, recoilYaw: 0.5, recoilRecover: 10.0,
      vmKick: 0.035, vmRot: 0.025,
      speedMul: 1.02, fovPunch: 0.4, shake: 0.045,
      scope: null,
      sound: 'vector', tracerColor: 0xffe2a0, flashScale: 0.65,
      ai: { near: 3, far: 15, burst: [6, 14], pause: [0.3, 0.6] },
    },
    mk14: {
      id: 'mk14', name: 'MK14', cls: '精确射手步枪', price: 1500,
      damage: 52, headMul: 3, legMul: 0.75,
      rpm: 260, auto: false,
      magSize: 20, reserve: 60, reloadTime: 2.6,
      spreadBase: 0.5, spreadMove: 2.2, spreadAir: 4.5,
      spreadShot: 1.2, spreadMax: 4.0, spreadRecover: 5.0,
      recoilPitch: 2.2, recoilYaw: 0.6, recoilRecover: 6.0,
      vmKick: 0.11, vmRot: 0.08,
      speedMul: 0.88, fovPunch: 1.4, shake: 0.18,
      scope: { fov: 34, spread: 0.05, moveMul: 0.6, time: 0.14 },
      sound: 'mk14', tracerColor: 0xfff0b8, flashScale: 1.2,
      ai: { near: 10, far: 45, burst: [1, 3], pause: [0.5, 1.0] },
    },
    m249: {
      id: 'm249', name: 'M249', cls: '轻机枪', price: 1800,
      damage: 27, headMul: 4, legMul: 0.75,
      rpm: 750, auto: true,
      magSize: 100, reserve: 200, reloadTime: 4.6,
      spreadBase: 0.7, spreadMove: 2.4, spreadAir: 4.0,
      spreadShot: 0.22, spreadMax: 3.2, spreadRecover: 5.0,
      recoilPitch: 0.75, recoilYaw: 0.55, recoilRecover: 6.0,
      vmKick: 0.05, vmRot: 0.03,
      speedMul: 0.82, fovPunch: 0.6, shake: 0.08,
      scope: null,
      sound: 'm249', tracerColor: 0xffd98a, flashScale: 1.1,
      ai: { near: 6, far: 30, burst: [8, 20], pause: [0.5, 1.0] },
    },
    svd: {
      id: 'svd', name: 'SVD', cls: '连狙', price: 2200,
      damage: 68, headMul: 3.2, legMul: 0.75,
      rpm: 150, auto: false,
      magSize: 10, reserve: 40, reloadTime: 2.8,
      spreadBase: 1.6, spreadMove: 2.4, spreadAir: 5.0,
      spreadShot: 1.4, spreadMax: 4.5, spreadRecover: 4.0,
      recoilPitch: 2.6, recoilYaw: 0.7, recoilRecover: 5.5,
      vmKick: 0.13, vmRot: 0.09,
      speedMul: 0.85, fovPunch: 1.8, shake: 0.22,
      scope: { fov: 22, spread: 0.03, moveMul: 0.5, time: 0.15 },
      sound: 'svd', tracerColor: 0xffffff, flashScale: 1.3,
      ai: { near: 12, far: 55, burst: [1, 2], pause: [0.7, 1.2] },
    },
    scar: {
      id: 'scar', name: 'SCAR-H', cls: '步枪', price: 1200,
      damage: 34, headMul: 4, legMul: 0.75,
      rpm: 620, auto: true,
      magSize: 30, reserve: 90, reloadTime: 2.4,
      spreadBase: 0.2, spreadMove: 1.3, spreadAir: 2.9,
      spreadShot: 0.3, spreadMax: 2.3, spreadRecover: 6.5,
      recoilPitch: 1.0, recoilYaw: 0.42, recoilRecover: 7.8,
      vmKick: 0.06, vmRot: 0.04,
      speedMul: 0.92, fovPunch: 0.7, shake: 0.09,
      scope: null,
      sound: 'scar', tracerColor: 0xffd98a, flashScale: 1.0,
      ai: { near: 7, far: 30, burst: [4, 8], pause: [0.3, 0.7] },
    },
    g3: {
      id: 'g3', name: 'G3', cls: '步枪', price: 1300,
      damage: 40, headMul: 4, legMul: 0.75,
      rpm: 500, auto: true,
      magSize: 20, reserve: 80, reloadTime: 2.6,
      spreadBase: 0.24, spreadMove: 1.5, spreadAir: 3.1,
      spreadShot: 0.35, spreadMax: 2.5, spreadRecover: 6.0,
      recoilPitch: 1.35, recoilYaw: 0.55, recoilRecover: 7.0,
      vmKick: 0.075, vmRot: 0.05,
      speedMul: 0.88, fovPunch: 0.9, shake: 0.12,
      scope: null,
      sound: 'g3', tracerColor: 0xffd98a, flashScale: 1.05,
      ai: { near: 8, far: 32, burst: [3, 6], pause: [0.35, 0.75] },
    },
    m24: {
      id: 'm24', name: 'M24', cls: '狙击枪', price: 1600,
      damage: 105, headMul: 4, legMul: 0.75,
      rpm: 45, auto: false,
      magSize: 5, reserve: 25, reloadTime: 3.0,
      spreadBase: 3.0, spreadMove: 1.8, spreadAir: 4.8,
      spreadShot: 1.3, spreadMax: 4.8, spreadRecover: 3.2,
      recoilPitch: 3.4, recoilYaw: 0.75, recoilRecover: 4.8,
      vmKick: 0.15, vmRot: 0.11,
      speedMul: 0.82, fovPunch: 2.0, shake: 0.28,
      scope: { fov: 18, spread: 0.02, moveMul: 0.45, time: 0.16 },
      boltTime: 0.45,
      sound: 'm24', tracerColor: 0xffffff, flashScale: 1.4,
      ai: { near: 16, far: 65, burst: [1, 1], pause: [1.2, 2.0] },
    },
    barrett: {
      id: 'barrett', name: 'Barrett', cls: '狙击枪', price: 2600,
      damage: 150, headMul: 4, legMul: 0.8,
      rpm: 28, auto: false,
      magSize: 5, reserve: 15, reloadTime: 3.6,
      spreadBase: 3.6, spreadMove: 2.2, spreadAir: 5.4,
      spreadShot: 1.6, spreadMax: 5.4, spreadRecover: 2.8,
      recoilPitch: 4.6, recoilYaw: 1.1, recoilRecover: 4.0,
      vmKick: 0.2, vmRot: 0.15,
      speedMul: 0.7, fovPunch: 2.8, shake: 0.38,
      scope: { fov: 14, spread: 0.015, moveMul: 0.38, time: 0.2 },
      boltTime: 0.55,
      sound: 'barrett', tracerColor: 0xffe8b0, flashScale: 1.8,
      ai: { near: 20, far: 80, burst: [1, 1], pause: [1.6, 2.6] },
    },
    ump45: {
      id: 'ump45', name: 'UMP45', cls: '冲锋枪', price: 500,
      damage: 28, headMul: 4, legMul: 0.75,
      rpm: 650, auto: true,
      magSize: 25, reserve: 100, reloadTime: 2.1,
      spreadBase: 0.3, spreadMove: 0.8, spreadAir: 2.1,
      spreadShot: 0.22, spreadMax: 2.3, spreadRecover: 7.5,
      recoilPitch: 0.7, recoilYaw: 0.46, recoilRecover: 9.0,
      vmKick: 0.045, vmRot: 0.032,
      speedMul: 0.98, fovPunch: 0.5, shake: 0.06,
      scope: null,
      sound: 'ump45', tracerColor: 0xffe2a0, flashScale: 0.75,
      ai: { near: 3, far: 20, burst: [4, 9], pause: [0.3, 0.6] },
    },
    p90: {
      id: 'p90', name: 'P90', cls: '冲锋枪', price: 1100,
      damage: 22, headMul: 4, legMul: 0.75,
      rpm: 900, auto: true,
      magSize: 50, reserve: 150, reloadTime: 2.5,
      spreadBase: 0.45, spreadMove: 0.7, spreadAir: 2.0,
      spreadShot: 0.14, spreadMax: 2.0, spreadRecover: 8.5,
      recoilPitch: 0.45, recoilYaw: 0.4, recoilRecover: 10.0,
      vmKick: 0.03, vmRot: 0.025,
      speedMul: 1.0, fovPunch: 0.4, shake: 0.05,
      scope: null,
      sound: 'p90', tracerColor: 0xffe2a0, flashScale: 0.65,
      ai: { near: 3, far: 18, burst: [7, 14], pause: [0.25, 0.55] },
    },
    deagle: {
      id: 'deagle', name: '沙漠之鹰', cls: '手枪', price: 600,
      damage: 48, headMul: 4, legMul: 0.75,
      rpm: 300, auto: false,
      magSize: 7, reserve: 35, reloadTime: 1.9,
      spreadBase: 0.55, spreadMove: 1.2, spreadAir: 2.6,
      spreadShot: 0.8, spreadMax: 3.2, spreadRecover: 7.0,
      recoilPitch: 2.4, recoilYaw: 0.8, recoilRecover: 7.0,
      vmKick: 0.09, vmRot: 0.07,
      speedMul: 0.98, fovPunch: 0.8, shake: 0.12,
      scope: null,
      sound: 'deagle', tracerColor: 0xffd98a, flashScale: 1.1,
      ai: { near: 4, far: 18, burst: [1, 2], pause: [0.5, 0.9] },
    },
    usp: {
      id: 'usp', name: 'USP', cls: '手枪', price: 400,
      damage: 26, headMul: 4, legMul: 0.75,
      rpm: 400, auto: false,
      magSize: 12, reserve: 48, reloadTime: 1.7,
      spreadBase: 0.32, spreadMove: 0.9, spreadAir: 2.2,
      spreadShot: 0.45, spreadMax: 2.8, spreadRecover: 8.5,
      recoilPitch: 1.1, recoilYaw: 0.42, recoilRecover: 8.5,
      vmKick: 0.045, vmRot: 0.05,
      speedMul: 1.02, fovPunch: 0.5, shake: 0.06,
      scope: null,
      sound: 'usp', tracerColor: 0xffe2a0, flashScale: 0.6,
      ai: { near: 3, far: 16, burst: [2, 4], pause: [0.4, 0.8] },
    },
    aa12: {
      id: 'aa12', name: 'AA-12', cls: '霰弹枪', price: 2000,
      damage: 14, pellets: 10, headMul: 2, legMul: 0.8,
      rpm: 240, auto: true,
      magSize: 8, reserve: 40, reloadTime: 3.6,
      spreadBase: 3.0, spreadMove: 0.7, spreadAir: 1.6,
      spreadShot: 0.7, spreadMax: 5.2, spreadRecover: 4.2,
      recoilPitch: 3.6, recoilYaw: 1.0, recoilRecover: 4.8,
      vmKick: 0.14, vmRot: 0.12,
      speedMul: 0.88, fovPunch: 1.8, shake: 0.25,
      scope: null,
      sound: 'aa12', tracerColor: 0xffc880, flashScale: 1.3,
      ai: { near: 3, far: 14, burst: [1, 3], pause: [0.7, 1.2] },
    },
    spas12: {
      id: 'spas12', name: 'SPAS-12', cls: '霰弹枪', price: 1200,
      damage: 18, pellets: 8, headMul: 2, legMul: 0.8,
      rpm: 75, auto: false,
      magSize: 8, reserve: 32, reloadTime: 3.4,
      spreadBase: 3.2, spreadMove: 0.7, spreadAir: 1.6,
      spreadShot: 0.85, spreadMax: 5.4, spreadRecover: 4.0,
      recoilPitch: 4.0, recoilYaw: 1.1, recoilRecover: 4.8,
      vmKick: 0.15, vmRot: 0.13,
      speedMul: 0.93, fovPunch: 2.0, shake: 0.27,
      scope: null,
      sound: 'spas12', tracerColor: 0xffc880, flashScale: 1.35,
      ai: { near: 3, far: 14, burst: [1, 1], pause: [0.8, 1.3] },
    },
    sks: {
      id: 'sks', name: 'SKS', cls: '精确射手步枪', price: 1000,
      damage: 48, headMul: 3, legMul: 0.75,
      rpm: 300, auto: false,
      magSize: 10, reserve: 60, reloadTime: 2.5,
      spreadBase: 0.6, spreadMove: 2.0, spreadAir: 4.2,
      spreadShot: 1.0, spreadMax: 3.6, spreadRecover: 5.5,
      recoilPitch: 2.0, recoilYaw: 0.55, recoilRecover: 6.2,
      vmKick: 0.1, vmRot: 0.075,
      speedMul: 0.9, fovPunch: 1.2, shake: 0.16,
      scope: { fov: 40, spread: 0.08, moveMul: 0.65, time: 0.14 },
      sound: 'sks', tracerColor: 0xfff0b8, flashScale: 1.1,
      ai: { near: 8, far: 40, burst: [1, 3], pause: [0.6, 1.1] },
    },
    qbu: {
      id: 'qbu', name: 'QBU-88', cls: '精确射手步枪', price: 1700,
      damage: 60, headMul: 3.2, legMul: 0.75,
      rpm: 250, auto: false,
      magSize: 10, reserve: 50, reloadTime: 2.7,
      spreadBase: 0.55, spreadMove: 2.2, spreadAir: 4.5,
      spreadShot: 1.2, spreadMax: 4.0, spreadRecover: 5.0,
      recoilPitch: 2.4, recoilYaw: 0.6, recoilRecover: 6.0,
      vmKick: 0.12, vmRot: 0.085,
      speedMul: 0.86, fovPunch: 1.5, shake: 0.2,
      scope: { fov: 32, spread: 0.05, moveMul: 0.55, time: 0.15 },
      sound: 'qbu', tracerColor: 0xffffff, flashScale: 1.2,
      ai: { near: 10, far: 48, burst: [1, 2], pause: [0.7, 1.2] },
    },
    rpk: {
      id: 'rpk', name: 'RPK', cls: '轻机枪', price: 1600,
      damage: 29, headMul: 4, legMul: 0.75,
      rpm: 650, auto: true,
      magSize: 75, reserve: 150, reloadTime: 4.2,
      spreadBase: 0.65, spreadMove: 2.2, spreadAir: 3.8,
      spreadShot: 0.2, spreadMax: 3.0, spreadRecover: 5.2,
      recoilPitch: 0.72, recoilYaw: 0.52, recoilRecover: 6.2,
      vmKick: 0.05, vmRot: 0.032,
      speedMul: 0.8, fovPunch: 0.6, shake: 0.08,
      scope: null,
      sound: 'rpk', tracerColor: 0xffd98a, flashScale: 1.05,
      ai: { near: 6, far: 30, burst: [8, 18], pause: [0.5, 1.0] },
    },
    mg4: {
      id: 'mg4', name: 'MG4', cls: '轻机枪', price: 2400,
      damage: 26, headMul: 4, legMul: 0.75,
      rpm: 850, auto: true,
      magSize: 100, reserve: 200, reloadTime: 4.8,
      spreadBase: 0.75, spreadMove: 2.5, spreadAir: 4.0,
      spreadShot: 0.24, spreadMax: 3.3, spreadRecover: 4.8,
      recoilPitch: 0.68, recoilYaw: 0.58, recoilRecover: 5.8,
      vmKick: 0.055, vmRot: 0.035,
      speedMul: 0.76, fovPunch: 0.7, shake: 0.09,
      scope: null,
      sound: 'mg4', tracerColor: 0xffd98a, flashScale: 1.15,
      ai: { near: 6, far: 32, burst: [10, 22], pause: [0.45, 0.9] },
    },
    m110: {
      id: 'm110', name: 'M110', cls: '连狙', price: 1800,
      damage: 56, headMul: 3, legMul: 0.75,
      rpm: 280, auto: false,
      magSize: 20, reserve: 80, reloadTime: 2.7,
      spreadBase: 0.6, spreadMove: 2.1, spreadAir: 4.4,
      spreadShot: 1.1, spreadMax: 3.8, spreadRecover: 5.2,
      recoilPitch: 2.1, recoilYaw: 0.6, recoilRecover: 6.2,
      vmKick: 0.11, vmRot: 0.08,
      speedMul: 0.85, fovPunch: 1.4, shake: 0.18,
      scope: { fov: 30, spread: 0.04, moveMul: 0.6, time: 0.15 },
      sound: 'm110', tracerColor: 0xfff0b8, flashScale: 1.15,
      ai: { near: 10, far: 46, burst: [1, 3], pause: [0.6, 1.1] },
    },
    psg1: {
      id: 'psg1', name: 'PSG-1', cls: '连狙', price: 2100,
      damage: 62, headMul: 3.2, legMul: 0.75,
      rpm: 220, auto: false,
      magSize: 10, reserve: 40, reloadTime: 2.8,
      spreadBase: 0.5, spreadMove: 2.2, spreadAir: 4.6,
      spreadShot: 1.3, spreadMax: 4.2, spreadRecover: 5.0,
      recoilPitch: 2.5, recoilYaw: 0.65, recoilRecover: 5.8,
      vmKick: 0.12, vmRot: 0.09,
      speedMul: 0.83, fovPunch: 1.6, shake: 0.2,
      scope: { fov: 26, spread: 0.035, moveMul: 0.55, time: 0.16 },
      sound: 'psg1', tracerColor: 0xffffff, flashScale: 1.2,
      ai: { near: 12, far: 52, burst: [1, 2], pause: [0.7, 1.2] },
    },

    /* ---------- 近战武器 ----------
     * 只有 melee 三项：判定距离（米）、命中伤害、挥击冷却（秒）。
     * 没有弹药 / 换弹 / 开镜 / 后坐 / 穿透，命中不分部位。
     */
    knife: {
      id: 'knife', name: '战术匕首', cls: '近战', price: 0,
      melee: { range: 1.8, damage: 50, cooldown: 0.5 },
      speedMul: 1.05,
    },
    machete: {
      id: 'machete', name: '砍刀', cls: '近战', price: 600,
      melee: { range: 2.0, damage: 75, cooldown: 0.8 },
      speedMul: 1.02,
    },
    hammer: {
      id: 'hammer', name: '破拆锤', cls: '近战', price: 1200,
      melee: { range: 1.9, damage: 100, cooldown: 1.2 },
      speedMul: 0.98,
    },
  };

  /* ---------- 子弹穿透木箱（按枪械分别配置） ----------
   * max: 最多能穿透几层木箱（0 = 打不穿，木箱照常挡子弹）
   * keep: 每穿过一层后伤害保留比例（0~1，逐层相乘）
   * 取值原则：口径/威力越大穿得越多、衰减越小；小口径与霰弹不穿透。
   * 只对木箱（Builder.crate 建的木箱）生效，墙/集装箱/油桶/管道/矿车照常挡子弹。
   */
  FPS.PENETRATION = {
    // 手枪
    g18: { max: 0, keep: 0.45 },
    usp: { max: 0, keep: 0.45 },
    deagle: { max: 1, keep: 0.4 },
    // 冲锋枪
    mp5: { max: 0, keep: 0.45 },
    vector: { max: 0, keep: 0.45 },
    ump45: { max: 0, keep: 0.45 },
    p90: { max: 0, keep: 0.45 },
    // 步枪
    ak47: { max: 1, keep: 0.55 },
    m4a1: { max: 1, keep: 0.55 },
    scar: { max: 1, keep: 0.6 },
    g3: { max: 1, keep: 0.6 },
    // 霰弹枪
    m870: { max: 0, keep: 0.35 },
    spas12: { max: 0, keep: 0.35 },
    aa12: { max: 0, keep: 0.35 },
    // 精确射手步枪
    mk14: { max: 2, keep: 0.7 },
    sks: { max: 1, keep: 0.6 },
    qbu: { max: 2, keep: 0.7 },
    // 狙击枪
    awm: { max: 3, keep: 0.8 },
    m24: { max: 3, keep: 0.8 },
    barrett: { max: 3, keep: 0.85 },
    // 连狙
    svd: { max: 2, keep: 0.75 },
    m110: { max: 2, keep: 0.75 },
    psg1: { max: 2, keep: 0.75 },
    // 轻机枪
    m249: { max: 1, keep: 0.55 },
    rpk: { max: 1, keep: 0.55 },
    mg4: { max: 1, keep: 0.6 },
  };

  // 穿透参数写进各枪械定义（表里没列的枪械默认不穿透）
  for (const wid in FPS.WEAPONS) {
    const w = FPS.WEAPONS[wid];
    const p = FPS.PENETRATION[wid];
    w.penMax = p ? p.max : 0;
    w.penKeep = p ? p.keep : 0.5;
  }

  /* ---------- 槽位与举枪时长 ----------
   * 方案 = 主武器 + 副武器 + 近战，各 1 把；武器能进哪个槽位由类别决定。
   * 举枪时长：近战最快，手枪次之，长枪按类别落在 0.30~0.42 秒。
   */
  FPS.SLOT_KEYS = ['primary', 'secondary', 'melee'];
  FPS.SLOT_LABEL = { primary: '主武器', secondary: '副武器', melee: '近战' };
  FPS.SLOT_CLASSES = {
    primary: ['步枪', '冲锋枪', '霰弹枪', '狙击枪', '精确射手步枪', '连狙', '轻机枪'],
    secondary: ['手枪'],
    melee: ['近战'],
  };
  FPS.DRAW_TIME = {
    近战: 0.18, 手枪: 0.22,
    冲锋枪: 0.30, 步枪: 0.34, 霰弹枪: 0.36,
    精确射手步枪: 0.38, 连狙: 0.40, 狙击枪: 0.42, 轻机枪: 0.42,
  };
  for (const wid in FPS.WEAPONS) {
    const w = FPS.WEAPONS[wid];
    w.slot = FPS.SLOT_KEYS.find((k) => FPS.SLOT_CLASSES[k].indexOf(w.cls) >= 0) || null;
    w.drawTime = FPS.DRAW_TIME[w.cls] || 0.3;
  }

  /** 武器库展示顺序 */
  FPS.WEAPON_ORDER = [
    'ak47', 'm4a1', 'scar', 'g3',
    'mp5', 'vector', 'ump45', 'p90',
    'g18', 'usp', 'deagle',
    'm870', 'spas12', 'aa12',
    'awm', 'm24', 'barrett',
    'mk14', 'sks', 'qbu',
    'm249', 'rpk', 'mg4',
    'svd', 'm110', 'psg1',
    'knife', 'machete', 'hammer',
  ];

  /** 仓库里最多保存几套方案 */
  FPS.MAX_BAGS = 5;
  /** 方案名最大长度 */
  FPS.BAG_NAME_MAX = 12;

  /* ---------- 爆头与连杀播报（纯反馈，不含任何奖励） ----------
   * window: 连杀窗口（秒）。两次击杀间隔超过它 → 连杀计数归零。
   * tiers:  播报档位，按连杀数取「不超过该数的最后一档」。
   *         at=连杀数, text=播报文案, cls=样式类, dur=显示时长（秒）,
   *         color=文字色, size=字号（px）, sound=音效名, vol=音量。
   * headTag: 爆头击杀时追加在文案后的金色后缀。
   * botFeed: 击杀信息栏里给 Bot 连杀加的灰色角标样式类。
   * playerFeed: 击杀信息栏里给玩家连杀加的角标样式类（比 Bot 的更醒目）。
   */
  FPS.BROADCAST = {
    window: 6,
    tiers: [
      { at: 2, text: '双杀', cls: 's2', dur: 1.4, color: '#9fd3ff', size: 30, sound: 'streak2', vol: 0.7 },
      { at: 3, text: '三连杀', cls: 's3', dur: 1.6, color: '#ffd166', size: 36, sound: 'streak3', vol: 0.75 },
      { at: 4, text: '四连杀', cls: 's4', dur: 1.8, color: '#ff9f43', size: 42, sound: 'streak4', vol: 0.8 },
      { at: 5, text: '五连杀', cls: 's5', dur: 2.0, color: '#ff6b4a', size: 46, sound: 'streak5', vol: 0.85 },
      { at: 6, text: '暴走', cls: 's6', dur: 2.0, color: '#ff4d3d', size: 52, sound: 'streak6', vol: 0.9 },
    ],
    headTag: '· 爆头',
    botFeed: 'sb',
    playerFeed: 'sp',
    feedMinStreak: 2,
  };
  /** 按连杀数取档位（返回不超过该连杀数的最后一档；不足 2 连返回 null） */
  FPS.broadcastTier = function (streak) {
    const ts = FPS.BROADCAST.tiers;
    for (let i = ts.length - 1; i >= 0; i--) if (streak >= ts[i].at) return ts[i];
    return null;
  };

  /* ---------- 投掷物（第一版：破片手雷） ----------
   * frag 为破片手雷：抛物线飞行 → 落地/触墙反弹 → 引信到时爆炸 → 范围伤害。
   * 数值全部集中在这里，改这一处即可调平衡。
   */
  FPS.THROWABLES = {
    frag: {
      id: 'frag', name: '破片手雷', cls: '投掷物', price: 600,
      count: 2, // 每局携带数量（解锁后）
      speed: 16, // 出手初速（米/秒）
      up: 12, // 出手时向上抬角（度）
      spread: 3, // 出手随机扰动（度）
      gravity: 20, // 重力（米/秒²）
      drag: 0.06, // 空气阻力（每秒衰减比例）
      radius: 0.12, // 碰撞半径（米）
      restitution: 0.35, // 法向反弹保留比例
      friction: 0.8, // 切向保留比例
      restSpeed: 0.6, // 低于此速度视为静止
      fuse: 3.0, // 引信（秒，含飞行时间）
      blastRadius: 6.0, // 爆炸半径（米）
      blastDamage: 120, // 中心伤害
      wallFactor: 0.35, // 视线被墙挡住时的伤害系数
      shockRadius: 2.2, // 冲击波视觉半径
    },
    /** 闪光弹：无直接伤害，改为强光 + 致盲（正对最久，侧向仍有基础时长） */
    flash: {
      id: 'flash', name: '闪光弹', cls: '投掷物', price: 900,
      count: 2, // 每局携带数量（解锁后）
      speed: 16, // 出手初速（米/秒）
      up: 12, // 出手时向上抬角（度）
      spread: 3, // 出手随机扰动（度）
      gravity: 20, // 重力（米/秒²）
      drag: 0.06, // 空气阻力（每秒衰减比例）
      radius: 0.12, // 碰撞半径（米）
      restitution: 0.35, // 法向反弹保留比例
      friction: 0.8, // 切向保留比例
      restSpeed: 0.6, // 低于此速度视为静止
      fuse: 1.6, // 引信（秒，含飞行时间）
      blastRadius: 12.0, // 有效致盲半径（米）
      blastDamage: 0, // 闪光弹不造成直接伤害
      wallFactor: 1, // 闪光不因遮挡衰减
      flash: true, // 标记为闪光类（走强光 + 致盲分支，不走范围伤害）
      lightIntensity: 320, // 爆闪点光峰值强度
      lightDuration: 0.4, // 爆闪点光持续时间（秒）
      maxBlind: 3.0, // 正面近距离的最大致盲时长（秒）
      sideBlind: 1.0, // 侧向（背对爆炸点）的基础致盲时长（秒）
      botBlindMin: 1.2, // Bot 致盲时长下限（秒）
      botBlindMax: 2.5, // Bot 致盲时长上限（秒）
    },
    /** 烟雾弹：不造成伤害，落地后生成持续烟雾云 */
    smoke: {
      id: 'smoke', name: '烟雾弹', cls: '投掷物', price: 700,
      count: 2, // 每局携带数量（解锁后）
      speed: 16, // 出手初速（米/秒）
      up: 12, // 出手时向上抬角（度）
      spread: 3, // 出手随机扰动（度）
      gravity: 20, // 重力（米/秒²）
      drag: 0.06, // 空气阻力（每秒衰减比例）
      radius: 0.12, // 碰撞半径（米）
      restitution: 0.35, // 法向反弹保留比例
      friction: 0.8, // 切向保留比例
      restSpeed: 0.6, // 低于此速度视为静止
      fuse: 1.5, // 引信（秒，含飞行时间）
      blastRadius: 3.5, // 烟云半径（米）
      blastDamage: 0, // 烟雾弹不造成直接伤害
      wallFactor: 1, // 烟雾不因遮挡衰减
      smoke: true, // 标记为烟雾类（走烟云分支，不走范围伤害）
    },
  };
  /** 投掷物展示顺序 */
  FPS.THROWABLE_ORDER = ['frag', 'flash', 'smoke'];

  /**
   * 烟雾的全局口径配置。
   * 设计报告默认口径是「只对 Bot 生效」：Bot 看不见穿烟的玩家，玩家只是视野被烟挡住，
   * 但玩家自己的射击/视线判定不受影响。用户尚未拍板是否做成双向，所以做成可改配置项，
   * 改这里即可切换口径，不需要改逻辑代码。
   */
  FPS.SMOKE = {
    blocksBotVision: true, // Bot 的视线被烟切断
    blocksPlayerVision: false, // 玩家的视线判定不被烟影响（仅视觉遮挡）
    cloudDuration: 18, // 烟云持续时间（秒）
    cloudRadius: 3.5, // 烟云半径（米）
    cloudHeight: 1.6, // 烟云中心离地高度（米）
    particleRate: 16, // 每秒生成的烟尘粒子数
    cloudSprites: 3, // 每团烟云用几团大尺度软云表现
  };

  /**
   * 闪光弹规则配置（改这里即可切换口径，不需要改逻辑代码）。
   * friendlyFlash: false = 只致盲敌对目标与投掷者本人，同队队友不受影响（默认）；
   *                true  = 沿用旧口径，有效半径内不分敌友全部致盲。
   */
  FPS.FLASH = {
    friendlyFlash: false,
  };

  /** 投掷物通用规则 */
  FPS.NADE = {
    maxActive: 8, // 同屏最多存在的手雷数
    /** 队友伤害：false = 手雷不伤队友（伤害 0、击杀不计入投掷者），true = 按 teamDamage 折算 */
    friendlyFire: false,
    teamDamage: 0.5, // friendlyFire = true 时队友承受的伤害比例（击杀仍不计入投掷者）
    /** Bot 投掷物节奏与安全口径（沿用同一套 Throwables 飞行/爆炸/结算） */
    bot: {
      stock: 1, // 每条命每种投掷物携带数量
      firstDelay: [6, 14], // 出生后首次尝试投掷的冷却范围（秒）
      cooldown: [20, 36], // 同一 Bot 两次投掷之间的冷却范围（秒）
      globalGap: 8, // 任意 Bot 两次投掷之间的最小间隔（秒），避免同时乱扔
      maxRange: 18, // 可尝试的最远投掷距离（米）
      safetyMargin: 1.5, // 预计爆点与自身/队友安全半径的额外余量（米）
    },
  };

  /** 金币：击杀 / 爆头击杀 / 胜负结算 / 生存波次，start 为新存档初始金币 */
  // P0-17：原 start=999999 让解锁经济完全空转。新档给 2000，够首局买一把中档枪。
  FPS.ECONOMY = { start: 2000, kill: 15, headshot: 5, win: 100, draw: 50, lose: 40, wave: 20 };

  // P0-17：付费枪原始总价约 32400，按每局约 200 金币计算需 160 局，成长曲线过长。
  // 统一按 0.45 缩放并取整到 50，总价约 14500，目标 40–60 局解锁主线枪；各枪相对关系不变。
  (function scalePrices() {
    for (const wid in FPS.WEAPONS) {
      const w = FPS.WEAPONS[wid];
      if (w.price > 0) w.price = Math.max(100, Math.round((w.price * 0.45) / 50) * 50);
    }
  })();

  /** 可选对局时长（秒） */
  FPS.TIME_OPTIONS = [
    { sec: 180, label: '3 分钟' },
    { sec: 300, label: '5 分钟' },
    { sec: 600, label: '10 分钟' },
    { sec: 900, label: '15 分钟' },
  ];

  FPS.RULES = {
    maxTotal: 10,
    respawnDelay: 3,
    spawnProtect: 2,
  };

  /**
   * 对局模式（参考 CF 的模式划分）：
   * respawn  团队竞技：阵亡复活，时间到按队伍比分判定
   * combat   竞技模式：阵亡不复活，歼灭一方即获胜
   * ffa      个人竞技：各自为战，时间到按个人击杀排名
   * survival 生存模式：独自面对一波波敌人，阵亡即结束
   * bomb     爆破模式：进攻方安放 C4，防守方阻止引爆，先胜 N 回合者获胜
   * infection_classic 经典感染：玩家固定人类，AI 中随机 1 名转为感染者
   * infection         感染模式：玩家可能被选中；准备期按 F 可将自己变身概率提高到 50%
   * infection_defense 感染防守：人类小队对抗波次感染者，人类按复活时间重生
   */
  FPS.MODES = [
    { id: 'respawn', label: '团队竞技', desc: '阵亡后按复活时间重生，时间到按队伍比分判定' },
    { id: 'combat', label: '竞技模式', desc: '限时计分，歼灭一方获胜可提前结束；阵亡后不复活' },
    { id: 'ffa', label: '个人竞技', desc: '各自为战互相击杀，时间到按击杀数排名' },
    { id: 'survival', label: '生存模式', desc: '独自面对一波波敌人，撑过更多波次' },
    { id: 'bomb', label: '爆破模式', desc: '进攻方安放 C4，防守方拆除，先胜 5 回合者获胜' },
    { id: 'infection_classic', label: '经典感染', desc: '15 秒后出现 1 名感染者；玩家固定人类，被感染者近战击倒后转感染方' },
    { id: 'infection', label: '感染模式', desc: '准备期按 F 自愿成为首名感染者（近战一击转化、复活更快）；不按则不会被抽中，但需躲避感染体' },
    { id: 'infection_defense', label: '感染防守', desc: '15 秒后感染者成波来袭；每名人类有 2 次倒地机会，全员被感染即失败，撑到时间结束即胜' },
  ];

  /** 各模式的专属参数 */
  FPS.MODE_RULES = {
    respawn: { throwables: true },
    combat: { throwables: true },
    ffa: { throwables: true },
    survival: {
      throwables: true,
      firstWave: 3, // 首波敌人数量
      perWave: 1, // 每波递增数量
      maxWave: 8, // 同屏敌人上限
      breakTime: 4, // 波次之间的休整时间
    },
    bomb: {
      throwables: true,
      roundTime: 100, // 单回合时间（秒）
      bombTime: 40, // C4 引爆倒计时
      plantTime: 3, // 玩家安放 C4 所需时间
      defuseTime: 5, // 防守方拆除 C4 所需时间
      roundsToWin: 5, // 先胜回合数
      intermission: 4, // 回合之间的休整时间
      siteRadius: 3.2, // 安放点半径
      autoPlantDelay: 6, // 玩家阵亡后队友代为安放的延迟
    },
    infection_classic: Object.assign({}, FPS.INFECTION_RULES, { initialInfected: 1, throwables: true }),
    infection: Object.assign({}, FPS.INFECTION_RULES, { initialInfected: 1, throwables: true }),
    infection_defense: Object.assign({}, FPS.INFECTION_RULES, {
      throwables: true,
      firstWave: 3,
      perWave: 1,
      maxWave: 8,
      breakTime: 4,
      humanRevives: 2, // P0-18：每名人类 2 次倒地机会，用完才被真正感染
    }),
  };

  /**
   * 菜单配置适用性 + 模式专属规则摘要。
   * 全部从 MODE_RULES / INFECTION_RULES 派生，避免界面文案与实际逻辑脱节。
   * level: 'on' 生效 | 'partial' 部分生效 | 'off' 不适用
   */
  FPS.modeDetails = function (id) {
    const r = FPS.MODE_RULES[id] || {};
    const key = String(id || '');
    const inf = key.indexOf('infection') === 0;
    const configs = {
      time: key === 'bomb'
        ? { level: 'off', note: '爆破模式采用回合制，单回合 ' + r.roundTime + ' 秒；总时长设置不生效。' }
        : { level: 'on', note: '' },
      respawn: key === 'combat'
        ? { level: 'off', note: '竞技模式阵亡后不复活。' }
        : key === 'survival'
        ? { level: 'off', note: '生存模式阵亡即结束本局。' }
        : key === 'bomb'
        ? { level: 'off', note: '爆破模式阵亡后等待下一回合，复活时间设置不生效。' }
        : inf
        ? { level: 'off', note: '感染模式下人类被近战命中即转化，不走复活时间；感染者固定 ' + r.infectedRespawn + ' 秒复活。' }
        : { level: 'on', note: '' },
      people: key === 'survival'
        ? { level: 'off', note: '生存模式按波次投放敌人，双方人数设置不生效。' }
        : key === 'ffa'
        ? { level: 'partial', note: '个人竞技无固定阵营：对手数量单独设置，蓝/红配色仅用于区分外观。' }
        : key === 'infection_defense'
        ? { level: 'partial', note: '仅队友数量生效（玩家 + 队友 = 人类总数）；感染体按波次投放，敌方人数不生效。' }
        : inf
        ? { level: 'partial', note: '开局全员人类，人数决定参战总数；准备期后随机出现感染者，无固定敌我人数。' }
        : key === 'bomb'
        ? { level: 'on', note: '蓝队为进攻方（含你），红队为防守方。' }
        : { level: 'on', note: '' },
    };
    const rules = [];
    if (inf) {
      rules.push({ k: '准备期', v: r.prepTime + ' 秒' });
      if (key === 'infection') rules.push({ k: 'F 键', v: '承诺制：按 F 必定成为首名感染者' });
      if (r.initialInfected) rules.push({ k: '初始感染者', v: r.initialInfected + ' 名' });
      rules.push({ k: '感染者复活', v: r.infectedRespawn + ' 秒' });
      rules.push({ k: '近战范围', v: r.meleeRange + ' 米' });
      if (key === 'infection_defense') {
        rules.push({ k: '倒地机会', v: r.humanRevives + ' 次 / 人' });
        rules.push({ k: '首波感染者', v: r.firstWave + ' 名' });
        rules.push({ k: '每波递增', v: '+' + r.perWave });
        rules.push({ k: '同屏上限', v: r.maxWave + ' 名' });
      }
    } else if (key === 'bomb') {
      rules.push({ k: '胜利回合', v: r.roundsToWin + ' 回合' });
      rules.push({ k: '单回合时间', v: r.roundTime + ' 秒' });
      rules.push({ k: 'C4 倒计时', v: r.bombTime + ' 秒' });
      rules.push({ k: '安放 / 拆除', v: r.plantTime + ' / ' + r.defuseTime + ' 秒' });
    } else if (key === 'survival') {
      rules.push({ k: '首波敌人', v: r.firstWave + ' 名' });
      rules.push({ k: '每波递增', v: '+' + r.perWave });
      rules.push({ k: '同屏上限', v: r.maxWave + ' 名' });
      rules.push({ k: '波间休整', v: r.breakTime + ' 秒' });
    }
    return { configs: configs, rules: rules };
  };

  /** 可选复活时间（秒） */
  FPS.RESPAWN_OPTIONS = [
    { sec: 0, label: '立即' },
    { sec: 3, label: '3 秒' },
    { sec: 5, label: '5 秒' },
    { sec: 10, label: '10 秒' },
  ];

  /** 画质档位顺序（与 game.js 的 TIERS 键一致） */
  FPS.QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];

  FPS.DEFAULTS = {
    blue: 5,
    red: 5,
    bots: 9, // P0-22：个人竞技专用，各自为战时的对手总数（1–9）
    difficulty: 'normal',
    quality: 'ultra',
    timeLimit: 300,
    map: 'ship',
    mode: 'respawn',
    respawnDelay: 3,
  };

  /** AI 难度：反应时间(秒)、瞄准误差倍率、转向速度(弧度/秒)、对玩家伤害倍率 */
  FPS.DIFFICULTY = {
    easy: { label: '简单', reaction: [0.7, 1.2], aimErr: 1.7, turn: 4.5, damageMul: 0.55 },
    normal: { label: '普通', reaction: [0.45, 0.85], aimErr: 1.0, turn: 6.5, damageMul: 0.8 },
    hard: { label: '困难', reaction: [0.25, 0.5], aimErr: 0.7, turn: 9.0, damageMul: 1.0 },
  };

  FPS.BOT_NAMES = [
    ['阿尔法', '布拉沃', '查理', '德尔塔', '回声', '狐步', '高尔夫', '旅馆', '印度'],
    ['红隼', '赤狐', '夜枭', '铁砧', '蝰蛇', '火鸦', '黑鲨', '毒蝎', '灰狼'],
  ];
})();
