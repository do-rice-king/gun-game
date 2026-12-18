/* 玩家：第一人称移动、视角、镜头表现 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const P = FPS.PLAYER;
  const DEG = Math.PI / 180;

  function Player(game) {
    FPS.Combatant.call(this, game, FPS.TEAM_BLUE, '你', true);
    this.onGround = true;
    this.lookDX = 0;
    this.lookDY = 0;
    this.stepDist = 0;
    this.dip = 0;
    this.dipVel = 0;
    this.deathT = 0;
    this.bobT = 0;
    this.crouch = 0; // 0 站立 ~ 1 完全下蹲
    this.footLift = 0; // 收脚量：碰撞体下沿（脚底）相对模型脚底抬起的高度
    this.tuckAllowed = 0; // 是否允许收脚（只有在空中按下蹲键才置位）
    this.crouchHeld = 0; // 上一帧蹲键是否按住
    this.groundY = null; // 贴地时碰撞体下沿（地面）高度
    this.modelFootY = 0; // 模型脚底（视觉脚底）：贴地时对齐实际站立面 groundY
    FPS.Physics.setHitLift(this.pos, 0); // 受击盒收脚量：初始为 0，每帧在 update 里同步
  }
  Player.prototype = Object.create(FPS.Combatant.prototype);
  Player.prototype.constructor = Player;

  Player.prototype.update = function (dt, input) {
    const g = this.game;
    const E = FPS.Effects;
    const cam = g.camera;

    if (!this.alive) {
      // 死亡镜头：倒地并侧倾
      this.deathT = Math.min(1, this.deathT + dt * 2.2);
      const e = 1 - (1 - this.deathT) * (1 - this.deathT);
      cam.position.set(this.pos.x, this.pos.y + P.eye - e * 1.25, this.pos.z);
      cam.rotation.set(this.pitch * (1 - e) + e * 0.25, this.yaw, e * 0.55);
      this.lookDX = 0;
      this.lookDY = 0;
      this.modelFootY = this.pos.y;
      FPS.Physics.setHitLift(this.pos, 0); // 阵亡时清掉收脚量，避免复活首帧用旧值判定
      return;
    }
    this.deathT = 0;

    // 下蹲：按住 C 或 Z 切换，松开自动起身（不用 Ctrl，避免 Ctrl+W 关标签页）
    const k0 = input.keys;
    const wantCrouch = k0.KeyC || k0.KeyZ ? 1 : 0;
    this.crouch = U.damp(this.crouch, wantCrouch, P.crouchLerp, dt);
    if (this.crouch < 0.002) this.crouch = 0;
    else if (this.crouch > 0.998) this.crouch = 1;
    const eye = U.lerp(P.eye, P.crouchEye, this.crouch);

    // 跳蹲上箱：只有「离地后在空中按下蹲键」才收脚，地面按住蹲键再跳不触发
    const crouchHeld = wantCrouch;
    if (crouchHeld && !this.crouchHeld) this.tuckAllowed = this.onGround ? 0 : 1;
    if (!crouchHeld) this.tuckAllowed = 0;
    this.crouchHeld = crouchHeld;
    const wantTuck = crouchHeld && this.tuckAllowed && !this.onGround ? P.tuckLift : 0;
    const prevLift = this.footLift;
    this.footLift = U.damp(this.footLift, wantTuck, P.tuckLerp, dt);
    if (this.footLift < 0.002) this.footLift = 0;
    else if (this.footLift > P.tuckLift - 0.002) this.footLift = P.tuckLift;
    // 空中放脚保护：脚底正压着障碍顶面时，碰撞盒下沿不能掉到顶面以下，只能停在顶面上方。
    // 否则本帧 moveActor 先做 X/Z 轴扫描时碰撞盒已与障碍竖直重叠，pushOutAxis 会按最近端面
    // 把玩家推到障碍另一侧（长墙端面/箱侧，甚至推出地图）。不影响正常落地收脚与行走。
    if (!this.onGround && this.footLift < prevLift) {
      const oldBottom = this.pos.y + prevLift;
      const newBottom = this.pos.y + this.footLift;
      const liftEps = 1e-4;
      const r = P.radius;
      const colliders = g.map.colliders;
      for (let i = 0; i < colliders.length; i++) {
        const b = colliders[i];
        if (
          this.pos.x + r > b.min.x &&
          this.pos.x - r < b.max.x &&
          this.pos.z + r > b.min.z &&
          this.pos.z - r < b.max.z &&
          b.max.y <= oldBottom + liftEps &&
          b.max.y > newBottom
        ) {
          const need = b.max.y + liftEps - this.pos.y;
          if (need > this.footLift) this.footLift = Math.min(P.tuckLift, need);
        }
      }
    }

    // 视角
    const zoom = g.fov / P.fov;
    this.lookDX = input.dx;
    this.lookDY = input.dy;
    this.yaw -= input.dx * P.sensitivity * zoom;
    this.pitch = U.clamp(this.pitch - input.dy * P.sensitivity * zoom, -1.5, 1.5);

    // 移动
    const k = input.keys;
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const r = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    let wx = -sy * f + cy * r;
    let wz = -cy * f - sy * r;
    const wl = Math.hypot(wx, wz);
    const w = g.weapons;
    const wdef = this.infected ? FPS.INFECTED_WEAPON : w.def;
    let speed = P.speed * wdef.speedMul;
    speed *= U.lerp(1, P.crouchSpeed, this.crouch);
    if (!this.infected && w.scopeT > 0.5 && wdef.scope) speed *= wdef.scope.moveMul;
    if (wl > 0) {
      wx = (wx / wl) * speed;
      wz = (wz / wl) * speed;
    }
    const accel = this.onGround ? 14 : 2.5;
    this.vel.x = U.damp(this.vel.x, wx, accel, dt);
    this.vel.z = U.damp(this.vel.z, wz, accel, dt);

    if (input.jump && this.onGround) {
      this.vel.y = P.jumpVel;
      this.onGround = false;
      FPS.Audio.play('jump', 0.7);
    }
    // 竖直方向用速度 Verlet 积分，跳跃高度不随帧率变化
    const vy0 = this.vel.y;
    this.vel.y = Math.max(-25, this.vel.y - P.gravity * dt);
    const dy = (vy0 + this.vel.y) * 0.5 * dt;

    // 贴地时脚底粘回地面：收脚解除后脚底平滑抬起，避免半个身子陷进箱体
    if (this.onGround && this.groundY !== null) {
      const target = this.groundY - this.footLift;
      if (Math.abs(target - this.pos.y) < 0.6) {
        if (this.footLift < prevLift) {
          // 头顶有障碍时无法完全站起，保留部分收脚
          const footY = this.groundY - this.footLift;
          const room = headRoom(this.pos.x, footY, this.pos.z, g.map.colliders, footY + (P.height - this.footLift));
          const minLift = Math.max(0, P.height - room);
          if (this.footLift < minLift) this.footLift = minLift;
        }
        this.pos.y = this.groundY - this.footLift;
      } else {
        this.groundY = null; // 位置被外部重置（复活/传送），等下一次落地重新同步
      }
    }

    // 碰撞盒：站立时高 P.height；收脚时下沿（脚底）抬高 footLift，头顶高度不变
    const hy = (P.height - this.footLift) / 2;
    const c = _center.set(this.pos.x, this.pos.y + this.footLift + hy, this.pos.z);
    const res = FPS.Physics.moveActor(c, P.radius, hy, P.radius, this.vel.x * dt, dy, this.vel.z * dt, g.map.colliders);
    this.pos.set(c.x, c.y - hy - this.footLift, c.z);
    // 甲板边界硬约束：跳蹲收脚可让碰撞盒下沿越过矮围墙顶面，必须兜底防止被推出围墙掉下船
    const bd = g.map.bounds;
    if (bd) {
      const edge = 0.02; // 留出余量，避免浮点数误差让脚底正好卡在围墙顶面
      const minX = bd.x0 + P.radius + edge;
      const maxX = bd.x1 - P.radius - edge;
      const minZ = bd.z0 + P.radius + edge;
      const maxZ = bd.z1 - P.radius - edge;
      const px = U.clamp(this.pos.x, minX, maxX);
      const pz = U.clamp(this.pos.z, minZ, maxZ);
      if (px !== this.pos.x) {
        this.pos.x = px;
        this.vel.x = 0;
        this.groundY = null;
      }
      if (pz !== this.pos.z) {
        this.pos.z = pz;
        this.vel.z = 0;
        this.groundY = null;
      }
    }
    if (res.hitX) this.vel.x = 0;
    if (res.hitZ) this.vel.z = 0;
    if (res.ceil && this.vel.y > 0) this.vel.y = 0;
    if (res.ground) {
      if (!this.onGround && this.vel.y < -5) {
        FPS.Audio.play('land', Math.min(1, -this.vel.y / 12));
        this.dipVel -= Math.min(1.6, -this.vel.y * 0.12);
      }
      this.vel.y = 0;
      this.groundY = c.y - hy; // 贴地高度（碰撞体下沿）
    }
    this.onGround = res.ground;
    // 落地后按住蹲键再跳不再收脚
    if (res.ground) this.tuckAllowed = 0;
    // 同步收脚量到物理层：受击盒下沿与移动碰撞盒下沿保持一致（Bot 不登记，判定不变）
    FPS.Physics.setHitLift(this.pos, this.footLift);

    // 脚步声
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 1) {
      this.stepDist += hs * dt;
      if (this.stepDist > 2.2) {
        this.stepDist = 0;
        FPS.Audio.play('step', 0.55, U.rand(0.9, 1.1));
      }
    }

    // 落地下沉弹簧 + 行走晃动
    this.dipVel += (-160 * this.dip - 18 * this.dipVel) * dt;
    this.dip += this.dipVel * dt;
    const amt = this.onGround ? Math.min(1, hs / P.speed) : 0;
    this.bobT += dt * (3 + hs * 1.7);
    const bob = Math.sin(this.bobT * 2) * 0.022 * amt;

    // 模型脚底（视觉脚底）对齐实际站立面：贴地时脚底就是支撑面 groundY，
    // 而不是收脚补偿后的 pos.y（否则落箱顶瞬间模型/镜头会比箱顶低 footLift ≈ 0.45 m）。
    // 碰撞盒与受击盒仍由 pos / footLift 计算，行为不变。
    this.modelFootY = this.onGround && this.groundY !== null ? this.groundY : this.pos.y;
    // 镜头：基础视角 + 后坐偏移 + 震动
    const sh = E.shakeOffset();
    cam.position.set(this.pos.x, this.modelFootY + eye + this.dip + bob, this.pos.z);
    cam.rotation.set(
      this.pitch + w.recoilC.pitch * DEG + sh.pitch,
      this.yaw + w.recoilC.yaw * DEG + sh.yaw,
      sh.roll
    );
  };

  /** 受击：震屏、方向指示、音效；source 为攻击者名字（P1-66 来源提示） */
  Player.prototype.onDamaged = function (amount, fromX, fromZ, source) {
    const g = this.game;
    FPS.Effects.shake(0.3 + amount / 90);
    FPS.Audio.play('hurt', 0.9);
    const dx = fromX - this.pos.x;
    const dz = fromZ - this.pos.z;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const ang = Math.atan2(dx * cy - dz * sy, -dx * sy - dz * cy);
    FPS.HUD.damageFrom(ang, amount, source);
    this.pitch += U.rand(-0.012, 0.02);
    this.yaw += U.rand(-0.012, 0.012);
    FPS.HUD.vignette = Math.min(1, FPS.HUD.vignette + 0.35 + amount / 80);
  };

  const _center = new THREE.Vector3();

  /** 脚底之上的净空高度：只统计底面高于头顶的碰撞体（真正的天花板，同高度的墙不算） */
  function headRoom(x, footY, z, colliders, headY) {
    let room = P.height;
    const r = P.radius;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (x + r > b.min.x && x - r < b.max.x && z + r > b.min.z && z - r < b.max.z) {
        if (b.min.y > headY - 0.05 && b.min.y - footY < room) room = b.min.y - footY;
      }
    }
    return room;
  }

  FPS.Player = Player;
})();
