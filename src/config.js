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
  };

  /* ---------- 武器 ----------
   * 角度单位：度。spread* 为准星扩散，recoil* 为镜头后坐。
   * scope 非空表示右键开镜。
   */
  FPS.WEAPONS = {
    ak47: {
      id: 'ak47', name: 'AK-47', cls: '步枪',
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
      id: 'm4a1', name: 'M4A1', cls: '步枪',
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
      id: 'awm', name: 'AWM', cls: '狙击枪',
      damage: 110, headMul: 4, legMul: 0.75,
      rpm: 41, auto: false,
      magSize: 10, reserve: 20, reloadTime: 3.0,
      spreadBase: 3.2, spreadMove: 2.0, spreadAir: 5.0,
      spreadShot: 1.5, spreadMax: 5.0, spreadRecover: 3.0,
      recoilPitch: 3.6, recoilYaw: 0.8, recoilRecover: 5.0,
      vmKick: 0.16, vmRot: 0.12,
      speedMul: 0.82, fovPunch: 2.2, shake: 0.3,
      scope: { fov: 18, spread: 0.02, moveMul: 0.45, time: 0.16 },
      sound: 'awm', tracerColor: 0xffffff, flashScale: 1.5,
      ai: { near: 14, far: 60, burst: [1, 1], pause: [1.2, 2.0] },
    },
    mp5: {
      id: 'mp5', name: 'MP5', cls: '冲锋枪',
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
  };

  /** 固定背包预设：每个背包一把主武器，仅支持切换，不支持编辑 */
  FPS.LOADOUTS = [
    { slot: 1, tag: '突击', primary: 'ak47' },
    { slot: 2, tag: '狙击', primary: 'awm' },
    { slot: 3, tag: '稳定', primary: 'm4a1' },
    { slot: 4, tag: '机动', primary: 'mp5' },
  ];

  FPS.RULES = {
    maxTotal: 10,
    timeLimit: 300,
    respawnDelay: 3,
    spawnProtect: 1.5,
  };

  FPS.DEFAULTS = { blue: 5, red: 5, killTarget: 20, difficulty: 'normal', quality: 'ultra' };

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
