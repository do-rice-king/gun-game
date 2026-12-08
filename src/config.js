/* 全局命名空间、工具函数与可调参数 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});

  FPS.TEAM_BLUE = 0;
  FPS.TEAM_RED = 1;
  FPS.TEAM_NAME = ['蓝队', '红队'];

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
  };

  /** 武器库展示顺序 */
  FPS.WEAPON_ORDER = ['ak47', 'm4a1', 'mp5', 'awm', 'g18', 'm870', 'vector', 'mk14', 'm249', 'svd'];

  /** 背包槽位数量（对应数字键 1–5） */
  FPS.BAG_SLOTS = 5;

  /** 金币：击杀 / 爆头击杀 / 胜负结算 / 生存波次，start 为新存档初始金币 */
  FPS.ECONOMY = { start: 600, kill: 10, headshot: 5, win: 60, draw: 30, lose: 20, wave: 15 };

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
   */
  FPS.MODES = [
    { id: 'respawn', label: '团队竞技', desc: '阵亡后按复活时间重生，时间到按队伍比分判定' },
    { id: 'combat', label: '竞技模式', desc: '阵亡后不复活，歼灭一方即获胜' },
    { id: 'ffa', label: '个人竞技', desc: '各自为战互相击杀，时间到按击杀数排名' },
    { id: 'survival', label: '生存模式', desc: '独自面对一波波敌人，撑过更多波次' },
    { id: 'bomb', label: '爆破模式', desc: '进攻方安放 C4，防守方拆除，先胜 5 回合者获胜' },
  ];

  /** 各模式的专属参数 */
  FPS.MODE_RULES = {
    respawn: {},
    combat: {},
    ffa: {},
    survival: {
      firstWave: 3, // 首波敌人数量
      perWave: 1, // 每波递增数量
      maxWave: 8, // 同屏敌人上限
      breakTime: 4, // 波次之间的休整时间
    },
    bomb: {
      roundTime: 100, // 单回合时间（秒）
      bombTime: 40, // C4 引爆倒计时
      plantTime: 3, // 玩家安放 C4 所需时间
      defuseTime: 5, // 防守方拆除 C4 所需时间
      roundsToWin: 5, // 先胜回合数
      intermission: 4, // 回合之间的休整时间
      siteRadius: 3.2, // 安放点半径
      autoPlantDelay: 6, // 玩家阵亡后队友代为安放的延迟
    },
  };

  /** 可选复活时间（秒） */
  FPS.RESPAWN_OPTIONS = [
    { sec: 0, label: '立即' },
    { sec: 3, label: '3 秒' },
    { sec: 5, label: '5 秒' },
    { sec: 10, label: '10 秒' },
  ];

  FPS.DEFAULTS = {
    blue: 5,
    red: 5,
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
