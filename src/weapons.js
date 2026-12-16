/* 玩家武器系统：方案槽位与切枪状态机、近战挥击、后坐力、准星扩散、开镜、第一人称枪械模型与动画 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const DEG = Math.PI / 180;
  const BASE_POS = new THREE.Vector3(0.2, -0.2, -0.62);
  const G = FPS.Gfx;
  // 第一人称真手臂：把 GLB 士兵的 gun-local 坐标系对齐到 VM 枪模型。
  // gun-local 是 +Z 向前，VM 枪是 -Z 向前，故中间要转 180°。
  const _vmMat = new THREE.Matrix4();
  const _vmFlip = new THREE.Matrix4().makeRotationY(Math.PI);
  const _vmGunInv = new THREE.Matrix4();
  const QP = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');
  // ?arms=0：第一人称只显示精细枪模，不显示任何手臂。
  const NO_ARMS = QP.get('arms') === '0';
  // 第一人称 viewmodel（2026-12-13 定稿）：默认 CF/CSGO 风格——枪托落到相机后方不可见、
  // 不显示手臂，画面以枪为主角；?vm=classic 回退到旧的「迷彩手臂+完整枪」观感。
  // 可调参数（CF 模式）：s=枪缩放 fov=视角 x/y/z=枪位置 ry=枪口朝向 arm=1 显示程序化手臂
  const CF_VM = QP.get('vm') !== 'classic';
  const _cfnum = (k, d) => { const v = parseFloat(QP.get(k)); return isNaN(v) ? d : v; };
  const CF_NO_ARMS = (CF_VM && QP.get('arm') !== '1') || NO_ARMS;
  // 定稿（2026-12-13）：把枪沿 +Z 朝相机拉近到 z=-0.38，木枪托落到相机近裁剪面后方自动消失，
  // 只剩机匣/护木/枪管/弹匣，观感接近 CF/CSGO「枪托在相机后」。scale 0.52 配合控制枪身占比。
  const CF_VM_SCALE = _cfnum('s', 0.52);      // CF 枪模缩放（定稿 0.52）
  const CF_VM_FOV = _cfnum('fov', 52);         // viewmodel FOV（默认 55）
  const CF_BASE_POS = new THREE.Vector3(_cfnum('x', 0.20), _cfnum('y', -0.18), _cfnum('z', -0.38));
  let useGLBArms = false; // 由 Weapons 构造器在真手臂可用时置位；buildViewModel 据此决定是否加程序化手臂
  const LOWER_TIME = 0.16; // 收枪固定时长（秒）
  const WHEEL_THRESHOLD = 1; // 滚轮累计滚动量达到该值才触发一次切枪
  const WHEEL_COOLDOWN = 0.08; // 滚轮触发后的冷却（秒）
  /** 0~1 平滑过渡 */
  const ease = (t) => {
    t = U.clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  };

  /** 第一人称枪械模型（枪口朝 -Z）+ 双臂，返回 { group, muzzle, mag, magY } */
  function buildViewModel(id) {
    const gun = G.buildGun(id, 1);
    const g = new THREE.Group();
    g.add(gun.group);
    if (!CF_NO_ARMS && !useGLBArms) g.add(G.buildArms(gun.handZ));
    // 真实 GLB 枪模按米建模、尺寸比原程序化模型大：整体缩放并抬高。
    // CF 模式对【所有枪】统一按 s 缩放（程序化枪基准 1.0、GLB 枪基准 0.62），
    // 这样 s 越小枪在视野里占比越小；手臂隐藏后不再需要顾虑手与枪脱节。
    if (CF_VM) {
      g.scale.setScalar(CF_VM_SCALE);
      g.position.y += 0.08;
    } else if (gun.source === 'glb') {
      g.scale.setScalar(0.62);
      g.position.y += 0.1;
    }
    g.rotation.y = CF_VM ? _cfnum('ry', 0.05) : 0.05; // CF 模式可用 ry 调整枪口朝向（弧度）
    return { group: g, muzzle: gun.muzzle, mag: gun.mag, magY: gun.mag ? gun.mag.position.y : 0 };
  }

  function Weapons(game) {
    this.game = game;
    this.bags = [];
    this.models = {};
    this.infectedModel = null;
    this.infected = false;
    // 切枪状态机：phase = idle | lower | raise；off 0 = 举枪到位，1 = 枪完全离开视野
    this.cur = 0;
    this.last = 0;
    this.target = 0;
    this.phase = 'idle';
    this.off = 0;
    this.latch = null; // 举枪期间锁存的最新意图：'fire' | 'scope' | 'reload'
    this.wheelAcc = 0;
    this.wheelCool = 0;
    this.swingT = -1; // 近战挥击计时（<0 表示未在挥击）
    this.swingDur = 0.3;

    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(CF_VM ? CF_VM_FOV : 55, 1, 0.01, 10);
    const sun = new THREE.DirectionalLight(0xfff4e0, 3.4);
    sun.position.set(-1.5, 3, 2);
    this.vmScene.add(sun);

    this.root = new THREE.Group();
    this.vmScene.add(this.root);

    // 第一人称真手臂（GLB 模式默认开，?vmarms=0 可关；模板不可用则自动回退程序化手臂）
    this.viewArms = null;
    if (!CF_NO_ARMS && FPS.GLBActor && FPS.GLBActor.enabled() && QP.get('vmarms') === '1') {
      this.viewArms = FPS.GLBActor.buildViewArms(0);
      if (this.viewArms) {
        const cfg = FPS.GLBActor.CFG;
        _vmGunInv.makeTranslation(0, -cfg.gunY, -cfg.gunZ);
        this.root.add(this.viewArms.root);
        useGLBArms = true;
      }
    }

    // 枪口火光：两片交叉的纵向面 + 一片正对镜头
    const flashMat = new THREE.MeshBasicMaterial({
      map: FPS.Effects.flashTexture,
      color: new THREE.Color().setScalar(2.2),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.flash = new THREE.Group();
    const f1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flashMat);
    f1.rotation.y = Math.PI / 2;
    f1.position.z = -0.35;
    f1.scale.set(1.5, 0.55, 1);
    const f2 = f1.clone();
    f2.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    const f3 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flashMat);
    f3.scale.set(0.75, 0.75, 1);
    this.flash.add(f1, f2, f3);
    this.flash.visible = false;

    this.applyBag();
    this.reset();
  }

  /** 按当前方案的三个槽位重建武器列表（空槽位跳过；槽位号 = 数字键 1–3） */
  Weapons.prototype.applyBag = function () {
    const bag = FPS.Store.bag();
    this.bags = [];
    FPS.SLOT_KEYS.forEach((key, i) => {
      const id = bag[key];
      if (!id || !FPS.WEAPONS[id]) return;
      const def = FPS.WEAPONS[id];
      this.bags.push({
        def: def, slot: i,
        ammo: def.magSize || 0, reserve: def.reserve || 0,
        cd: 0, // 本槽位独立的射击 / 挥击冷却
        wantReload: false, // 换弹被切枪打断后，切回这把武器时自动接着换
      });
      this._ensureModel(id);
    });
    if (this.cur >= this.bags.length) this.cur = 0;
    if (this.last >= this.bags.length) this.last = 0;
    // 方案已重建：切枪 / 换弹 / 开镜 / 预输入全部归零，并显示当前武器模型
    this.target = this.cur;
    this.phase = 'idle';
    this.off = 0;
    this.latch = null;
    this.reloadT = -1;
    this.scoped = false;
    this.boltT = -1;
    this.swingT = -1;
    this._showModel();
  };

  /** 枪模按需创建并缓存，避免为未装备的武器白白生成网格 */
  Weapons.prototype._ensureModel = function (id) {
    if (this.models[id]) return this.models[id];
    const m = buildViewModel(id);
    m.group.visible = false;
    this.root.add(m.group);
    this.models[id] = m;
    return m;
  };

  /** 感染体专用第一人称模型（利爪），按需创建 */
  Weapons.prototype._ensureInfectedModel = function () {
    if (!this.infectedModel) {
      const m = buildViewModel('infected');
      m.group.visible = false;
      this.root.add(m.group);
      this.infectedModel = m;
    }
    return this.infectedModel;
  };

  /** 切换玩家感染状态：隐藏枪械、显示利爪，并清空换弹/开镜状态 */
  Weapons.prototype.setInfected = function (on) {
    on = !!on;
    if (this.infected === on) return;
    this.infected = on;
    this.scoped = false;
    this.scopeT = 0;
    this.phase = 'idle';
    this.off = 0;
    this.target = this.cur;
    this.latch = null;
    this.reloadT = -1;
    this.boltT = -1;
    this.swingT = -1;
    this.cooldown = 0;
    if (on) {
      for (const k in this.models) this.models[k].group.visible = false;
      const m = this._ensureInfectedModel();
      m.group.visible = true;
      this.flash.position.copy(m.muzzle);
      FPS.Audio.play('infect', 0.8);
    } else {
      if (this.infectedModel) this.infectedModel.group.visible = false;
      this._showModel();
    }
  };

  Weapons.prototype.reset = function () {
    this.infected = false;
    if (this.infectedModel) this.infectedModel.group.visible = false;
    this.bags.forEach((b) => {
      b.ammo = b.def.magSize || 0;
      b.reserve = b.def.reserve || 0;
      b.cd = 0;
      b.wantReload = false;
    });
    this.cur = 0;
    this.last = 0;
    this.target = 0;
    this.phase = 'idle';
    this.off = 0;
    this.latch = null;
    this.wheelAcc = 0;
    this.wheelCool = 0;
    this.reloadT = -1;
    this.reloadDur = 0;
    this.reloadStage = 0;
    this.cooldown = 0;
    this.scoped = false;
    this.scopeResume = false;
    this.scopeT = 0;
    this.bloom = 0;
    this.recoilT = { pitch: 0, yaw: 0 };
    this.recoilC = { pitch: 0, yaw: 0 };
    this.shotIndex = 0;
    this.sinceShot = 9;
    this.flashT = 0;
    this.flash.visible = false;
    this.boltT = -1;
    this.swingT = -1;
    this.dryClicked = false;
    this.kickZ = 0;
    this.kickVel = 0;
    this.kickRot = 0;
    this.kickRotVel = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.bobT = 0;
    this._showModel();
  };

  Weapons.prototype._showModel = function () {
    const id = this.def.id;
    this._ensureModel(id);
    for (const k in this.models) this.models[k].group.visible = k === id && !this.infected;
    if (this.infectedModel) this.infectedModel.group.visible = false;
    this.models[id].group.add(this.flash);
    this.flash.position.copy(this.models[id].muzzle);
  };

  Object.defineProperty(Weapons.prototype, 'bag', { get: function () { return this.bags[this.cur]; } });
  Object.defineProperty(Weapons.prototype, 'def', { get: function () { return this.bags[this.cur].def; } });
  Object.defineProperty(Weapons.prototype, 'busy', {
    get: function () { return this.phase !== 'idle' || this.reloadT >= 0; },
  });

  /**
   * 设定切枪目标（单值：最新一次覆盖旧的，不排队）。
   * 空闲 / 举枪途中 → 转回收枪阶段（从当前举枪进度折返，不瞬移）；
   * 收枪途中改回当前武器 → 直接折返举枪，不换模型。
   */
  Weapons.prototype._requestTarget = function (i) {
    if (this.infected) return;
    if (i < 0 || i >= this.bags.length) return;
    if (i === this.target) return; // 目标没变：不做任何动作
    // 换弹被切枪打断：进度作废、弹匣不变（不补弹），切回这把武器时自动接着换
    if (this.reloadT >= 0) {
      this.bag.wantReload = true;
      this.reloadT = -1;
    }
    this.target = i;
    this.latch = null; // 旧目标锁存的意图作废
    this.scoped = false;
    this.scopeResume = false;
    this.boltT = -1;
    this.swingT = -1; // 收枪 / 举枪期间不挥击
    if (this.phase === 'idle' || this.phase === 'raise') this.phase = 'lower';
    else if (i === this.cur) this.phase = 'raise';
    FPS.Audio.play('switch', 0.8); // 只在按下这一刻响一次
  };

  /** 数字键 1–3：切到对应槽位（空槽忽略，不做任何动作） */
  Weapons.prototype.requestSlot = function (slot) {
    for (let i = 0; i < this.bags.length; i++) {
      if (this.bags[i].slot === slot) {
        this._requestTarget(i);
        return;
      }
    }
  };

  /** Q：切到上一把 */
  Weapons.prototype.requestPrev = function () {
    this._requestTarget(this.last);
  };

  /** 滚轮：在非空槽之间循环；内部累计滚动量，触发后有冷却 */
  Weapons.prototype.requestCycle = function (dir) {
    if (this.wheelCool > 0) return; // 冷却中的滚动直接丢弃，避免滚轮风暴
    this.wheelAcc += dir < 0 ? -1 : 1;
    if (Math.abs(this.wheelAcc) < WHEEL_THRESHOLD) return;
    const step = U.sign(this.wheelAcc);
    this.wheelAcc = 0;
    this.wheelCool = WHEEL_COOLDOWN;
    const n = this.bags.length;
    if (n < 2) return;
    this._requestTarget((this.target + step + n) % n);
  };

  /** 播放一次举枪动画（从收枪位置抬起，时长取当前武器 def.drawTime），期间不能开火 */
  Weapons.prototype.raise = function () {
    if (this.infected) return;
    this.phase = 'raise';
    this.off = 1;
    this.target = this.cur;
    this.latch = null;
  };

  /** 切枪状态机推进：收枪（off 0→1）→ 换模型 → 举枪（off 1→0）→ 就绪 */
  Weapons.prototype._updateSwitch = function (dt) {
    if (this.phase === 'lower') {
      this.off = Math.min(1, this.off + dt / LOWER_TIME);
      if (this.off >= 1) {
        // 枪完全离开视野的那一刻换模型，并按新武器重新累计散布与后坐
        this.last = this.cur;
        this.cur = this.target;
        this.bloom = 0;
        this.shotIndex = 0;
        this.sinceShot = 9;
        this.recoilT.pitch = 0;
        this.recoilT.yaw = 0;
        this.recoilC.pitch = 0;
        this.recoilC.yaw = 0;
        this._showModel();
        this.phase = 'raise';
      }
    } else if (this.phase === 'raise') {
      // 举枪时长取正在抬起的这把武器的 drawTime（此时 cur 已是新武器）
      this.off = Math.max(0, this.off - dt / (this.def.drawTime || 0.3));
      if (this.off <= 0) {
        this.phase = 'idle';
        this.target = this.cur;
      }
    }
  };

  /** 丢弃举枪期间锁存的预输入（选包面板打开时用：面板打开期间不得开火） */
  Weapons.prototype.clearLatch = function () {
    this.latch = null;
  };

  Weapons.prototype.reload = function () {
    const b = this.bag;
    if (b.def.melee || this.reloadT >= 0) return;
    if (this.phase !== 'idle') {
      // 预输入：举枪期间锁存，举枪结束那一帧执行；收枪期间忽略
      if (this.phase === 'raise') this.latch = 'reload';
      return;
    }
    if (b.ammo >= b.def.magSize || b.reserve <= 0) return;
    this.reloadT = 0;
    this.reloadDur = b.def.reloadTime;
    this.reloadStage = 0;
    this.scoped = false;
    b.wantReload = false;
  };

  Weapons.prototype.toggleScope = function () {
    if (!this.def.scope) return;
    if (this.phase !== 'idle') {
      // 预输入：举枪期间锁存，举枪结束那一帧执行；收枪期间忽略
      if (this.phase === 'raise') this.latch = 'scope';
      return;
    }
    if (this.reloadT >= 0) return;
    this.scoped = !this.scoped;
    FPS.Audio.play('scope', 0.9);
  };

  /** 当前扩散角（度）；近战没有准星扩散 */
  Weapons.prototype.spreadDeg = function () {
    const p = this.game.player;
    const d = this.def;
    if (d.melee) return 0;
    const move = Math.min(1, Math.hypot(p.vel.x, p.vel.z) / FPS.PLAYER.speed);
    const crouchMul = U.lerp(1, FPS.PLAYER.crouchSpread, p.crouch || 0);
    if (this.scopeT > 0.9 && d.scope) {
      return (d.scope.spread + this.bloom + move * 0.6 + (p.onGround ? 0 : d.scope.spread * 20)) * crouchMul;
    }
    return (d.spreadBase + d.spreadMove * move + (p.onGround ? 0 : d.spreadAir) + this.bloom) * crouchMul;
  };

  Weapons.prototype.fire = function () {
    const g = this.game;
    const p = g.player;
    const b = this.bag;
    const d = b.def;
    if (b.ammo <= 0) return;
    b.ammo--;
    b.cd = 60 / d.rpm;
    p.spawnProtect = 0;
    p.lastShotTime = g.time;
    g.playerAttacked(); // 真正开出一枪的瞬间：锁定局内背包

    // 弹道方向：在当前视角（含后坐偏移）基础上叠加扩散；霰弹枪一次发射多枚弹丸
    const cam = g.camera;
    const pellets = d.pellets || 1;
    if (g.matchStats) g.matchStats.pendingHit = false; // P1-71：命中统计
    for (let i = 0; i < pellets; i++) {
      const spread = Math.tan(this.spreadDeg() * DEG) * Math.sqrt(Math.random());
      const ang = Math.random() * Math.PI * 2;
      _dir.set(Math.cos(ang) * spread, Math.sin(ang) * spread, -1).normalize().applyQuaternion(cam.quaternion);
      g.fireBullet(p, cam.position.x, cam.position.y, cam.position.z, _dir.x, _dir.y, _dir.z, d);
    }
    // P1-71：一次开火只要任意一枚弹丸命中角色，就计为一次命中
    if (g.matchStats) {
      g.matchStats.shots++;
      if (g.matchStats.pendingHit) g.matchStats.hits++;
    }

    // 后坐力：镜头目标偏移 + 枪模回弹
    const pat = 1 + Math.min(this.shotIndex, 8) * 0.07;
    const drift = Math.sin(this.shotIndex * 0.85) * 0.55;
    this.recoilT.pitch += d.recoilPitch * U.rand(0.85, 1.15) * pat;
    this.recoilT.yaw += d.recoilYaw * (U.rand(-1, 1) + drift);
    this.shotIndex++;
    this.sinceShot = 0;
    this.kickZ += d.vmKick;
    this.kickRot += d.vmRot;
    this.bloom = Math.min(d.spreadMax, this.bloom + d.spreadShot);

    // 枪口火光、照明、抛壳、音效、震屏
    this.flashT = 0.05;
    this.flash.visible = true;
    const fs = d.flashScale * U.rand(0.5, 0.7);
    this.flash.scale.set(fs, fs, fs);
    this.flash.rotation.z = Math.random() * Math.PI * 2;
    FPS.Effects.flashLight(cam.position.x, cam.position.y, cam.position.z, 55 * d.flashScale);
    _v.set(0.2, -0.14, -0.6).applyQuaternion(cam.quaternion).add(cam.position);
    _v2.set(U.rand(1.6, 2.6), U.rand(1.4, 2.4), U.rand(-0.3, 0.5)).applyQuaternion(cam.quaternion);
    FPS.Effects.casing(_v.x, _v.y, _v.z, _v2.x + p.vel.x, _v2.y, _v2.z + p.vel.z);
    FPS.Audio.play(d.sound, 0.9, U.rand(0.95, 1.05));
    FPS.Effects.shake(d.shake);
    g.fovPunch = Math.min(3.5, g.fovPunch + d.fovPunch);

    if (d.boltTime) {
      this.boltT = d.boltTime;
      this.scoped = false; // 拉栓期间自动退镜，拉栓结束后若仍按住右键则恢复
      this.scopeResume = true;
    }
  };

  const _dir = new THREE.Vector3();
  const _v = new THREE.Vector3();
  const _v2 = new THREE.Vector3();

  /** 近战挥出一击：冷却按槽位独立累计，判定交给 game.js，命中 / 未命中播放不同音效 */
  Weapons.prototype._swing = function () {
    const g = this.game;
    const b = this.bag;
    const d = b.def;
    b.cd = d.melee.cooldown;
    this.swingT = 0;
    this.swingDur = U.clamp(d.melee.cooldown * 0.55, 0.24, 0.5);
    const hit = g.meleeStrike(d);
    FPS.Audio.play(hit ? 'meleeHit' : 'swing', hit ? 0.9 : 0.8);
    g.playerAttacked(); // 真正挥出一击的瞬间：锁定局内背包
  };

  Weapons.prototype.update = function (dt, input) {
    const g = this.game;
    const p = g.player;

    if (this.wheelCool > 0) this.wheelCool = Math.max(0, this.wheelCool - dt);

    if (this.infected) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      if (p.alive && this.cooldown <= 0 && input.fire) {
        g.playerMelee();
        this.cooldown = FPS.INFECTION_RULES.meleeCooldown;
        this.kickVel -= 3.2;
        FPS.Audio.play('infect', 0.6);
      }
      this.kickVel += (-300 * this.kickZ - 22 * this.kickVel) * dt;
      this.kickZ += this.kickVel * dt;
      this._animate(dt, p);
      return;
    }

    // 预输入：举枪期间按下的开火锁存（开镜 / 换弹在各自入口锁存），只保留最新意图
    if (this.phase === 'raise' && input.firePressed) this.latch = 'fire';

    // 切枪状态机；举枪结束的那一帧执行锁存的最新意图
    const raising = this.phase === 'raise';
    this._updateSwitch(dt);
    const justReady = raising && this.phase === 'idle';
    let latch = null;
    if (justReady) {
      latch = this.latch;
      this.latch = null;
      if (latch === 'scope') this.toggleScope();
      else if (latch === 'reload') this.reload();
    }

    // 各槽位冷却独立计时（切走期间照常流逝，切回不会残留旧冷却）
    for (let i = 0; i < this.bags.length; i++) {
      this.bags[i].cd = Math.max(0, this.bags[i].cd - dt);
    }
    const b = this.bag;
    const d = b.def;
    this.sinceShot += dt;
    if (this.sinceShot > 0.32) this.shotIndex = 0;

    // 换弹
    if (this.reloadT >= 0) {
      this.reloadT += dt;
      const r = this.reloadT / this.reloadDur;
      if (this.reloadStage === 0 && r > 0.15) {
        this.reloadStage = 1;
        FPS.Audio.play('magOut', 0.9);
      } else if (this.reloadStage === 1 && r > 0.62) {
        this.reloadStage = 2;
        FPS.Audio.play('magIn', 0.9);
      } else if (this.reloadStage === 2 && r > 0.86) {
        this.reloadStage = 3;
        FPS.Audio.play('bolt', 0.7);
      }
      if (this.reloadT >= this.reloadDur) {
        const n = Math.min(d.magSize - b.ammo, b.reserve);
        b.ammo += n;
        b.reserve -= n;
        this.reloadT = -1;
      }
    }

    // 拉栓
    if (this.boltT >= 0) {
      this.boltT -= dt;
      if (this.boltT < 0) {
        FPS.Audio.play('bolt', 0.8);
        if (this.scopeResume && input.rmb && !this.busy) this.scoped = true;
        this.scopeResume = false;
      }
    }

    // 攻击：切枪 / 换弹期间不可用；近战按住左键挥击，枪械按弹匣 / 空仓击发
    if (!input.fire) this.dryClicked = false;
    const ready = p.alive && this.phase === 'idle' && this.reloadT < 0 && b.cd <= 0;
    if (d.melee) {
      if (ready && (input.fire || latch === 'fire')) this._swing();
    } else if (ready) {
      const want = latch === 'fire' || (d.auto ? input.fire : input.firePressed);
      if (want) {
        if (b.ammo > 0) {
          this.fire();
        } else if (!this.dryClicked) {
          this.dryClicked = true;
          FPS.Audio.play('dry', 0.8);
          this.reload();
        }
      }
    }

    // 换弹被切枪打断过：切回这把武器、举枪到位后自动接着换（玩家明确要开镜时让位）
    if (justReady && latch !== 'scope' && this.bag.wantReload) {
      this.bag.wantReload = false;
      if (this.reloadT < 0) this.reload();
    }

    // 开镜
    const scope = this.def.scope;
    const target = this.scoped && scope && p.alive ? 1 : 0;
    if (scope) {
      this.scopeT = U.clamp(this.scopeT + ((target ? 1 : -1) * dt) / scope.time, 0, 1);
    } else {
      this.scopeT = 0;
    }

    // 扩散与后坐恢复（近战武器没有这两项）
    if (d.melee) {
      this.bloom = 0;
      this.recoilT.pitch = 0;
      this.recoilT.yaw = 0;
      this.recoilC.pitch = 0;
      this.recoilC.yaw = 0;
    } else {
      this.bloom = Math.max(0, this.bloom - d.spreadRecover * dt * (0.25 + this.bloom));
      const rec = Math.exp(-d.recoilRecover * dt);
      this.recoilT.pitch *= rec;
      this.recoilT.yaw *= rec;
      this.recoilC.pitch = U.damp(this.recoilC.pitch, this.recoilT.pitch, 30, dt);
      this.recoilC.yaw = U.damp(this.recoilC.yaw, this.recoilT.yaw, 30, dt);
    }

    // 枪模弹簧
    this.kickVel += (-300 * this.kickZ - 22 * this.kickVel) * dt;
    this.kickZ += this.kickVel * dt;
    this.kickRotVel += (-300 * this.kickRot - 22 * this.kickRotVel) * dt;
    this.kickRot += this.kickRotVel * dt;

    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }

    if (this.swingT >= 0) {
      this.swingT += dt;
      if (this.swingT >= this.swingDur) this.swingT = -1;
    }

    this._animate(dt, p);
  };

  Weapons.prototype._animate = function (dt, p) {
    const speed = Math.hypot(p.vel.x, p.vel.z);
    const amt = Math.min(1, speed / FPS.PLAYER.speed) * (p.onGround ? 1 : 0.15);
    this.bobT += dt * (3 + speed * 1.7);
    const bobX = Math.cos(this.bobT) * 0.009 * amt;
    const bobY = -Math.abs(Math.sin(this.bobT)) * 0.013 * amt;

    this.swayX = U.damp(this.swayX, U.clamp(-p.lookDX * 0.0007, -0.035, 0.035), 9, dt);
    this.swayY = U.damp(this.swayY, U.clamp(p.lookDY * 0.0007, -0.03, 0.03), 9, dt);

    let drop = 0;
    let tilt = 0;
    let roll = 0;
    let ox = 0;
    let oy = 0;
    let oz = 0;
    let rx = 0;
    let ry = 0;
    let rz = 0;

    // 弹匣：换弹时下沉；换弹被打断后随状态自动归位
    let out = 0;
    if (this.reloadT >= 0) {
      const r = this.reloadT / this.reloadDur;
      const s = Math.sin(Math.PI * r);
      drop = s * 0.13;
      tilt = s * 0.42;
      roll = s * 0.25;
      out = r < 0.15 ? 0 : r < 0.35 ? (r - 0.15) / 0.2 : r < 0.5 ? 1 : r < 0.7 ? 1 - (r - 0.5) / 0.2 : 0;
    }
    const m = this.models[this.def.id];
    if (m && m.mag) m.mag.position.y = m.magY - out * 0.22;

    // 收枪 / 举枪：off 0 = 举枪到位，1 = 枪完全离开视野（换模型发生在 off = 1）
    if (this.off > 0) {
      const s = ease(this.off);
      drop += s * 0.36;
      tilt -= s * 0.55;
    }

    // 近战挥击：蓄力后拉到右上 → 斜向左下劈出 → 回位
    if (this.swingT >= 0) {
      const u = this.swingT / this.swingDur;
      const back = 1 - ease((u - 0.48) / 0.52); // 回位：0→1 逐渐抹平
      const wind = ease(u / 0.22) * back; // 蓄力
      const slash = ease((u - 0.22) / 0.26) * back; // 劈出
      ox += 0.07 * wind - 0.17 * slash;
      oy += 0.06 * wind - 0.08 * slash;
      oz += 0.04 * wind - 0.16 * slash;
      rx += 0.4 * wind - 0.75 * slash;
      ry += -0.4 * wind + 0.85 * slash;
      rz += -0.6 * wind + 1.1 * slash;
    }

    const bp = CF_VM ? CF_BASE_POS : BASE_POS;
    this.root.position.set(
      bp.x + bobX + this.swayX + ox,
      bp.y + bobY + this.swayY - drop - (p.crouch || 0) * 0.1 + oy,
      bp.z + this.kickZ + oz
    );
    this.root.rotation.set(
      this.kickRot + tilt + rx - this.swayY * 1.5,
      this.swayX * 2 + ry,
      roll + rz - this.swayX * 2
    );
    this.root.visible = p.alive && this.scopeT < 0.5;

    /* 真手臂对齐：每帧把角色实例的 gun-local 原点/朝向贴到当前 VM 枪组，
     * 再跑同一套持枪 IK。手因此始终贴在握把和护木上，且随枪的摆动/换弹一起动。 */
    if (this.viewArms) {
      const va = this.viewArms;
      const vm = this.models[this.def.id];
      const gunGroup = vm && vm.group;
      const show = !!gunGroup && !this.infected && this.root.visible && gunGroup.visible;
      if (show) {
        this.root.updateWorldMatrix(true, false);
        gunGroup.updateWorldMatrix(true, false);
        // root 局部下枪组的变换 = inverse(root.world) * gun.world
        _vmMat.copy(this.root.matrixWorld).invert().multiply(gunGroup.matrixWorld);
        // gun-local(+Z) → VM 枪(-Z)，再平移掉 gun 在角色身上的挂点
        _vmMat.multiply(_vmFlip).multiply(_vmGunInv);
        _vmMat.decompose(va.root.position, va.root.quaternion, va.root.scale);
        va.update(dt, speed);
      }
      va.root.visible = show;
    }
  };

  Weapons.prototype.resize = function (aspect) {
    this.vmCamera.aspect = aspect;
    this.vmCamera.updateProjectionMatrix();
  };

  FPS.Weapons = Weapons;
})();
