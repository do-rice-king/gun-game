/* AI 战斗系统：感知、寻路、交战、射击与受击反应 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const DEG = Math.PI / 180;
  const EYE = 1.5;
  const HALF_H = 0.9;
  const RADIUS = 0.35;
  const _v = new THREE.Vector3();
  const _c = new THREE.Vector3();

  function Bot(game, team, name) {
    FPS.Combatant.call(this, game, team, name, false);
    // 个人竞技里所有 AI 都是敌人，不显示友方名牌
    const ffa = !!(game.mode && game.mode.ffa);
    this.model = new FPS.CharacterModel(team, name, !ffa && team === FPS.TEAM_BLUE);
    game.scene.add(this.model.root);
    this.cooldown = 0;
    this.reloadT = -1;
    this.bombTask = null; // 'plant' | 'defuse'
    this.taskProgress = 0;
    this.resetBrain();
  }
  Bot.prototype = Object.create(FPS.Combatant.prototype);
  Bot.prototype.constructor = Bot;

  Bot.prototype.resetBrain = function () {
    this.target = null;
    this.targetVisible = false;
    this.attacker = null;
    this.lastSeen = new THREE.Vector3();
    this.lastSeenTime = -99;
    this.hasLastSeen = false;
    this.path = null;
    this.pathIdx = 0;
    this.goalX = 0;
    this.goalZ = 0;
    this.repathT = 0;
    this.thinkT = Math.random() * 0.12;
    this.reaction = 0;
    this.settle = 0;
    this.aimErr = new THREE.Vector3();
    this.aimErrGoal = new THREE.Vector3();
    this.aimErrT = 0;
    this.flinchErr = 0;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = 0;
    this.burstLeft = 0;
    this.burstShot = 0;
    this.pauseT = 0;
    this.stagger = 0;
    this.alertT = 0;
    this.wantX = 0;
    this.wantZ = 0;
    this.speedMul = 1;
    this.patrolT = 0;
    this.stuckT = 0;
    this.stuckX = 0;
    this.stuckZ = 0;
    this.stuckCount = 0;
    this.escapeT = 0;
    this.escapeX = 0;
    this.escapeZ = 0;
    this.stepDist = 0;
  };

  /** 出生：随机分配枪械 */
  Bot.prototype.onSpawn = function () {
    if (this.infected) {
      this.weapon = FPS.INFECTED_WEAPON;
      this.model.setInfected(true);
    } else {
      const ids = FPS.WEAPON_ORDER;
      this.weapon = FPS.WEAPONS[ids[Math.floor(Math.random() * ids.length)]];
      this.model.setWeapon(this.weapon.id);
    }
    this.ammo = this.weapon.magSize;
    this.reserve = 999;
    this.model.revive();
    this.cooldown = 0;
    this.reloadT = -1;
    this.resetBrain();
  };

  /** 转为感染者：换到感染方、使用近战模型与行为 */
  Bot.prototype.setInfected = function (on) {
    on = !!on;
    if (this.infected === on) return;
    this.infected = on;
    if (on) {
      this.team = FPS.TEAM_RED;
      this.weapon = FPS.INFECTED_WEAPON;
      this.model.setInfected(true);
      this.health = FPS.PLAYER.health;
      this.alive = true;
      this.respawnTimer = 0;
    }
    this.resetBrain();
  };

  Bot.prototype.update = function (dt) {
    if (!this.alive) {
      this.model.update(dt, 0, 0);
      return;
    }
    this.spawnProtect = Math.max(0, this.spawnProtect - dt);
    this.alertT = Math.max(0, this.alertT - dt);
    this.stagger = Math.max(0, this.stagger - dt);
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.12;
      this.perceive();
    }
    this.decide(dt);
    this.aimAndShoot(dt);
    this.move(dt);
    this.model.sync(this);
    this.model.update(dt, Math.hypot(this.vel.x, this.vel.z), this.pitch);
  };

  /* ---------- 感知：视野 + 视线遮挡 + 听觉 ---------- */
  Bot.prototype.perceive = function () {
    const g = this.game;
    const now = g.time;
    const col = g.map.colliders;
    const ex = this.pos.x;
    const ey = this.pos.y + EYE;
    const ez = this.pos.z;
    let best = null;
    let bestD = Infinity;
    let heard = null;
    let heardD = 45;
    for (let i = 0; i < g.combatants.length; i++) {
      const c = g.combatants[i];
      if (!c.alive || !g.hostile(c, this)) continue;
      const dx = c.pos.x - ex;
      const dz = c.pos.z - ez;
      const d = Math.hypot(dx, dz);
      if (d > 80) continue;
      const shotRecently = now - c.lastShotTime < 1.5;
      if (shotRecently && d < heardD) {
        heard = c;
        heardD = d;
      }
      const ang = Math.abs(U.wrapAngle(Math.atan2(-dx, -dz) - this.yaw));
      const aware = d < 7 || c === this.target || (this.alertT > 0 && c === this.attacker) || (shotRecently && d < 45);
      if (ang > 1.15 && !aware) continue;
      if (
        !FPS.Physics.los(ex, ey, ez, c.pos.x, c.pos.y + 1.2, c.pos.z, col) &&
        !FPS.Physics.los(ex, ey, ez, c.pos.x, c.pos.y + 1.56, c.pos.z, col)
      ) {
        continue;
      }
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) {
      if (best !== this.target || !this.targetVisible) {
        this.reaction = U.rand(g.diff.reaction[0], g.diff.reaction[1]) * (bestD > 25 ? 1.3 : 1);
        if (best !== this.target) this.settle = 0;
      }
      this.target = best;
      this.targetVisible = true;
      this.lastSeen.copy(best.pos);
      this.lastSeenTime = now;
      this.hasLastSeen = true;
    } else {
      this.targetVisible = false;
      if (this.target && !this.target.alive) this.target = null;
      // 听到枪声：前往声源附近搜索
      if (heard && now - this.lastSeenTime > 3) {
        this.lastSeen.set(heard.pos.x + U.rand(-2, 2), 0, heard.pos.z + U.rand(-2, 2));
        this.lastSeenTime = now - 2;
        this.hasLastSeen = true;
        this.path = null;
      }
    }
  };

  /* ---------- 寻路 ---------- */
  Bot.prototype.setPath = function (x, z) {
    const g = this.game;
    this.path = FPS.Nav.findPath(g.grid, this.pos.x, this.pos.z, x, z);
    this.pathIdx = 0;
    this.goalX = x;
    this.goalZ = z;
    this.repathT = U.rand(0.8, 1.4);
    return !!this.path;
  };

  Bot.prototype.followPath = function () {
    if (!this.path) return false;
    while (this.pathIdx < this.path.length) {
      const wp = this.path[this.pathIdx];
      if (U.dist2D(wp.x, wp.z, this.pos.x, this.pos.z) < 0.45) this.pathIdx++;
      else break;
    }
    if (this.pathIdx >= this.path.length) {
      this.path = null;
      return false;
    }
    const wp = this.path[this.pathIdx];
    this.wantX = wp.x - this.pos.x;
    this.wantZ = wp.z - this.pos.z;
    return true;
  };

  Bot.prototype.navigate = function (x, z, dt) {
    this.repathT -= dt;
    if (!this.path || (this.repathT <= 0 && U.dist2D(x, z, this.goalX, this.goalZ) > 1.5)) this.setPath(x, z);
    return this.followPath();
  };

  /* ---------- 决策：交战 / 追击 / 巡逻搜索 ---------- */
  Bot.prototype.decide = function (dt) {
    const g = this.game;
    const now = g.time;
    this.wantX = 0;
    this.wantZ = 0;
    this.speedMul = 1;
    if (this.escapeT > 0) {
      // 被卡住后的脱困移动优先于其他决策
      this.escapeT -= dt;
      this.wantX = this.escapeX;
      this.wantZ = this.escapeZ;
      return;
    }
    const ai = this.weapon.ai;

    // 感染者：始终追击最近目标，不使用枪械与炸弹任务
    if (this.infected) {
      if (this.target && this.targetVisible) {
        this.navigate(this.target.pos.x, this.target.pos.z, dt);
      } else if (this.hasLastSeen && now - this.lastSeenTime < 9) {
        if (!this.navigate(this.lastSeen.x, this.lastSeen.z, dt)) this.hasLastSeen = false;
      } else {
        this.patrolT -= dt;
        if (!this.path && this.patrolT <= 0) {
          this.patrolT = U.rand(0.4, 1.2);
          let pick = null;
          let n = 0;
          for (let i = 0; i < g.combatants.length; i++) {
            const c = g.combatants[i];
            if (c.alive && !c.infected && g.hostile(c, this) && Math.random() * ++n < 1) pick = c;
          }
          if (pick) this.setPath(pick.pos.x, pick.pos.z);
        }
        this.followPath();
      }
      return;
    }

    // 爆破模式：优先执行炸弹任务（进攻方安放 / 防守方拆包）
    if (this.bombTask === 'plant' && g.bomb && !g.bomb.planted) {
      const site = g.bomb.site;
      const d = U.dist2D(this.pos.x, this.pos.z, site.x, site.z);
      if (d > g.bomb.rules.siteRadius) {
        this.navigate(site.x, site.z, dt);
        this.taskProgress = 0;
      } else {
        this.path = null;
        this.taskProgress += dt;
        if (this.taskProgress >= g.bomb.rules.plantTime) g.plantBomb(this);
      }
      return;
    }
    if (this.bombTask === 'defuse' && g.bomb && g.bomb.planted) {
      const bp = g.bomb.plantPos;
      const d = U.dist2D(this.pos.x, this.pos.z, bp.x, bp.z);
      if (d > 1.8) {
        this.navigate(bp.x, bp.z, dt);
        this.taskProgress = 0;
      } else {
        this.path = null;
        this.taskProgress += dt;
        if (this.taskProgress >= g.bomb.rules.defuseTime) g.defuseBomb(this);
      }
      return;
    }

    if (this.targetVisible && this.target) {
      const t = this.target;
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const los = FPS.Physics.los(this.pos.x, this.pos.y + EYE, this.pos.z, t.pos.x, t.pos.y + 1.2, t.pos.z, g.map.colliders);
      if (d > ai.far || !los) {
        this.navigate(t.pos.x, t.pos.z, dt);
      } else {
        // 保持距离并左右横移
        this.path = null;
        const nx = dx / d;
        const nz = dz / d;
        const fwd = d < ai.near ? -0.8 : 0;
        this.strafeT -= dt;
        if (this.strafeT <= 0) {
          this.strafeT = U.rand(0.5, 1.5);
          this.strafeDir = Math.random() < 0.22 ? 0 : Math.random() < 0.5 ? -1 : 1;
        }
        let sx = -nz * this.strafeDir;
        let sz = nx * this.strafeDir;
        if (this.strafeDir && !FPS.Nav.isFree(g.grid, this.pos.x + sx * 0.9, this.pos.z + sz * 0.9)) {
          this.strafeDir = -this.strafeDir;
          this.strafeT = U.rand(0.5, 1.2);
          sx = -sx;
          sz = -sz;
        }
        this.wantX = nx * fwd + sx * 0.8;
        this.wantZ = nz * fwd + sz * 0.8;
        this.speedMul = 0.8;
      }
    } else if (this.hasLastSeen && now - this.lastSeenTime < 9) {
      // 丢失目标：赶往最后目击位置
      if (!this.navigate(this.lastSeen.x, this.lastSeen.z, dt)) this.hasLastSeen = false;
    } else {
      // 巡逻：向任意敌人的大致位置推进，保证对局不会僵持
      this.patrolT -= dt;
      if (!this.path && this.patrolT <= 0) {
        this.patrolT = U.rand(0.4, 1.6);
        let pick = null;
        let n = 0;
        for (let i = 0; i < g.combatants.length; i++) {
          const c = g.combatants[i];
          if (c.alive && g.hostile(c, this) && Math.random() * ++n < 1) pick = c;
        }
        if (pick) this.setPath(pick.pos.x + U.rand(-4, 4), pick.pos.z + U.rand(-4, 4));
      }
      this.followPath();
    }
  };

  /* ---------- 感染体近战 ---------- */
  Bot.prototype.infectedAttack = function (dt) {
    const g = this.game;
    const t = this.target;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (g.prepLeft > 0 || !t || !t.alive || !this.targetVisible) return;
    const dx = t.pos.x - this.pos.x;
    const dz = t.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const wantYaw = Math.atan2(-dx, -dz);
    this.yaw = U.turnToward(this.yaw, wantYaw, g.diff.turn * 1.2 * dt);
    this.pitch = U.turnToward(this.pitch, 0, g.diff.turn * dt);
    if (d > FPS.INFECTION_RULES.meleeRange || this.cooldown > 0) return;
    if (!FPS.Physics.los(this.pos.x, this.pos.y + EYE, this.pos.z, t.pos.x, t.pos.y + 1.1, t.pos.z, g.map.colliders)) return;
    if (g.infectCombatant(t, this)) this.cooldown = FPS.INFECTION_RULES.meleeCooldown;
  };

  /* ---------- 瞄准与射击 ---------- */
  Bot.prototype.aimAndShoot = function (dt) {
    const g = this.game;
    if (this.infected) {
      this.infectedAttack(dt);
      return;
    }
    if (g.prepLeft > 0) return;
    const diff = g.diff;
    const def = this.weapon;
    const t = this.target;
    const chasing = t && (this.targetVisible || g.time - this.lastSeenTime < 1.2);
    const ox = this.pos.x;
    const oy = this.pos.y + EYE;
    const oz = this.pos.z;
    let wantYaw = this.yaw;
    let wantPitch = 0;
    let aligned = false;

    if (chasing) {
      // 瞄准点 = 目标躯干（跟随下蹲姿态）+ 瞄准误差
      const ax = t.pos.x + this.aimErr.x - ox;
      const chest = t.crouch > 0.4 ? 0.72 : 1.0;
      const ay = t.pos.y + chest + this.aimErr.y - oy; // 瞄准腹部，避免 AI 频繁爆头
      const az = t.pos.z + this.aimErr.z - oz;
      wantYaw = Math.atan2(-ax, -az);
      wantPitch = Math.atan2(ay, Math.hypot(ax, az));
    } else if (Math.hypot(this.wantX, this.wantZ) > 0.01) {
      wantYaw = Math.atan2(-this.wantX, -this.wantZ);
    }
    const rate = diff.turn * (this.targetVisible ? 1 : 0.75);
    this.yaw = U.turnToward(this.yaw, wantYaw, rate * dt);
    this.pitch = U.turnToward(this.pitch, wantPitch, rate * dt);

    // 瞄准误差：目标移动越快、自身越不稳、刚发现目标时越大
    this.aimErrT -= dt;
    if (this.aimErrT <= 0) {
      this.aimErrT = U.rand(0.18, 0.4);
      let mag = 0.9 * diff.aimErr;
      if (t) mag *= 1 + Math.hypot(t.vel.x, t.vel.z) * 0.22;
      mag *= 1 + Math.hypot(this.vel.x, this.vel.z) * 0.12;
      mag *= this.settle < 1 ? 2.6 - 1.6 * this.settle : 1;
      mag += this.flinchErr;
      this.aimErrGoal.set(U.rand(-1, 1) * mag, U.rand(-0.45, 0.45) * mag, U.rand(-1, 1) * mag);
    }
    this.aimErr.lerp(this.aimErrGoal, 1 - Math.exp(-8 * dt));
    this.settle = Math.min(1.5, this.settle + dt * 1.1);
    this.flinchErr = U.damp(this.flinchErr, 0, 5, dt);

    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloadT >= 0) {
      this.reloadT -= dt;
      if (this.reloadT < 0) {
        this.ammo = def.magSize;
        this.reserve = 999;
      }
      return;
    }
    if (!this.targetVisible || !t) {
      this.burstLeft = 0;
      this.burstShot = 0;
      if (this.ammo < def.magSize * 0.4) this.startReload();
      return;
    }
    this.reaction -= dt;
    if (this.reaction > 0) return;

    const dist = Math.hypot(t.pos.x - ox, t.pos.z - oz);
    const tol = Math.atan2(0.9, dist) + 0.05;
    aligned =
      Math.abs(U.wrapAngle(wantYaw - this.yaw)) < tol && Math.abs(wantPitch - this.pitch) < tol * 1.5;
    if (!aligned) return;
    if (this.pauseT > 0) {
      this.pauseT -= dt;
      return;
    }
    if (this.burstLeft <= 0) this.burstLeft = U.randInt(def.ai.burst[0], def.ai.burst[1]);
    if (this.cooldown <= 0) {
      if (this.ammo <= 0) {
        this.startReload();
        return;
      }
      this.shoot();
      this.burstLeft--;
      this.cooldown = 60 / def.rpm;
      if (this.burstLeft <= 0) {
        this.pauseT = U.rand(def.ai.pause[0], def.ai.pause[1]);
        this.burstShot = 0;
      }
    }
  };

  Bot.prototype.startReload = function () {
    if (this.reloadT >= 0) return;
    this.reloadT = this.weapon.reloadTime;
    this.burstLeft = 0;
  };

  Bot.prototype.shoot = function () {
    const g = this.game;
    const def = this.weapon;
    this.ammo--;
    this.lastShotTime = g.time;
    this.spawnProtect = 0;
    this.burstShot++;

    const spread = (def.spreadBase * 0.6 + 0.6 + Math.min(this.burstShot, 8) * def.spreadShot * 0.7) * DEG;
    const pellets = def.pellets || 1;
    const ox = this.pos.x;
    const oy = this.pos.y + EYE;
    const oz = this.pos.z;
    for (let i = 0; i < pellets; i++) {
      const r = Math.tan(spread) * Math.sqrt(Math.random());
      const a = Math.random() * Math.PI * 2;
      const cp = Math.cos(this.pitch);
      _v.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
      // 在垂直于弹道的平面上偏移
      const rx = Math.cos(this.yaw);
      const rz = -Math.sin(this.yaw);
      const ux = -_v.y * rz;
      const uy = _v.z * rx - _v.x * rz;
      const uz = _v.y * rx;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      _v.x += rx * ca + ux * sa;
      _v.y += uy * sa;
      _v.z += rz * ca + uz * sa;
      _v.normalize();
      g.fireBullet(this, ox, oy, oz, _v.x, _v.y, _v.z, def);
    }
    this.model.muzzleWorld(_c);
    FPS.Effects.muzzleFlash(_c.x, _c.y, _c.z, def.flashScale);
    FPS.Audio.playAt(def.sound, ox, oy, oz, 0.9);
  };

  /* ---------- 移动 ---------- */
  Bot.prototype.move = function (dt) {
    const g = this.game;
    const def = this.weapon;
    let speed = FPS.PLAYER.speed * def.speedMul * this.speedMul;
    if (this.stagger > 0) speed *= 0.35;
    const len = Math.hypot(this.wantX, this.wantZ);
    let tx = 0;
    let tz = 0;
    if (len > 0.01) {
      tx = (this.wantX / len) * speed;
      tz = (this.wantZ / len) * speed;
    }
    this.vel.x = U.damp(this.vel.x, tx, 12, dt);
    this.vel.z = U.damp(this.vel.z, tz, 12, dt);
    const vy0 = this.vel.y;
    this.vel.y = Math.max(-25, this.vel.y - FPS.PLAYER.gravity * dt);
    const dy = (vy0 + this.vel.y) * 0.5 * dt;

    // 与其他角色保持间距
    for (let i = 0; i < g.combatants.length; i++) {
      const c = g.combatants[i];
      if (c === this || !c.alive) continue;
      const dx = this.pos.x - c.pos.x;
      const dz = this.pos.z - c.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.64 && d2 > 1e-6 && Math.abs(this.pos.y - c.pos.y) < 1.5) {
        const d = Math.sqrt(d2);
        const push = (0.8 - d) * 5;
        this.vel.x += (dx / d) * push;
        this.vel.z += (dz / d) * push;
      }
    }

    const c = _c.set(this.pos.x, this.pos.y + HALF_H, this.pos.z);
    const res = FPS.Physics.moveActor(c, RADIUS, HALF_H, RADIUS, this.vel.x * dt, dy, this.vel.z * dt, g.map.colliders);
    this.pos.set(c.x, c.y - HALF_H, c.z);
    if (res.ground) this.vel.y = 0;

    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (res.ground && hs > 1.5) {
      this.stepDist += hs * dt;
      if (this.stepDist > 2.4) {
        this.stepDist = 0;
        FPS.Audio.playAt('step', this.pos.x, this.pos.y, this.pos.z, 0.7);
      }
    }

    // 卡住检测：想走却没动，就重新寻路并换个方向
    this.stuckT += dt;
    if (this.stuckT > 1) {
      const moved = U.dist2D(this.pos.x, this.pos.z, this.stuckX, this.stuckZ);
      if (len > 0.01 && moved < 0.35) {
        this.path = null;
        this.repathT = 0;
        this.strafeDir = -this.strafeDir || 1;
        this.stuckCount++;
        if (this.stuckCount >= 2) this.startEscape();
      } else {
        this.stuckCount = 0;
      }
      this.stuckX = this.pos.x;
      this.stuckZ = this.pos.z;
      this.stuckT = 0;
    }
  };

  /** 脱困：朝任意一个可通行的方向走一小段 */
  Bot.prototype.startEscape = function () {
    const grid = this.game.grid;
    const base = Math.random() * Math.PI * 2;
    for (let i = 0; i < 8; i++) {
      const a = base + (i * Math.PI) / 4;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      if (FPS.Nav.isFree(grid, this.pos.x + dx * 1.3, this.pos.z + dz * 1.3)) {
        this.escapeX = dx;
        this.escapeZ = dz;
        this.escapeT = 0.8;
        this.stuckCount = 0;
        return;
      }
    }
  };

  /* ---------- 受击反应 ---------- */
  Bot.prototype.onDamaged = function (attacker) {
    const g = this.game;
    this.model.flash();
    this.model.flinch();
    this.flinchErr += 0.45 * g.diff.aimErr;
    this.stagger = 0.2;
    if (Math.random() < 0.6) {
      this.strafeDir = this.strafeDir === 0 ? 1 : -this.strafeDir;
      this.strafeT = U.rand(0.4, 1.0);
    }
    if (!this.targetVisible) {
      // 不知道子弹从哪来：转向攻击者并前往搜索
      this.attacker = attacker;
      this.alertT = 3;
      this.target = attacker;
      this.lastSeen.copy(attacker.pos);
      this.lastSeenTime = g.time;
      this.hasLastSeen = true;
      this.settle = 0.1;
      this.reaction = U.rand(0.2, 0.45);
      this.path = null;
      this.repathT = 0;
    }
  };

  FPS.Bot = Bot;
})();
