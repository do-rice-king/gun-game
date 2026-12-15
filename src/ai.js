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
    // ?actor=glb 且模板就绪时启用真 GLB 角色；否则（含加载失败）一律用原程序化角色
    const Actor = FPS.GLBActor && FPS.GLBActor.enabled() ? FPS.GLBActor.Model : FPS.CharacterModel;
    this.model = new Actor(team, name, !ffa && team === FPS.TEAM_BLUE);
    game.scene.add(this.model.root);
    this.cooldown = 0;
    this.reloadT = -1;
    this.blind = 0; // 闪光弹致盲剩余时间（秒）
    this.bombTask = null; // 'plant' | 'defuse' | 'guard' | 'post' | 'flank'
    this.guardSite = null; // 分点驻守时负责的安放点 {x,z,name}
    this.postPos = null; // 进攻方占点站位 {x,z}
    this.flankPos = null; // 进攻方外围游走点 {x,z}
    this.flankT = 0; // 游走到点后的停留计时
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
    this.guardSite = null;
    this.postPos = null;
    this.flankPos = null;
    this.flankT = 0;
    this.postRef = null;
    this.postStuckT = 0;
    this.postMarkD = 1e9;
    this.postMarkT = 2;
    this.postPushIn = false;
    this.postStage = null;
    this.postFallback = false;
    this.flankStuckT = 0;
    this.flankLastD = 1e9;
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
    // 投掷物：每条命每种 1 枚，低频投掷（参数集中在 FPS.NADE.bot）
    const nb = FPS.NADE.bot || {};
    const stock = nb.stock != null ? nb.stock : 1;
    this.nadeStock = { frag: stock, flash: stock, smoke: stock };
    const fd = nb.firstDelay || [4, 10];
    this.nadeCd = U.rand(fd[0], fd[1]);
    this.nadeSeq = this.nadeSeq || 0; // 跨出生保留轮换序号，避免每条命总扔同一种
    this.nadeDanger = null;
  };

  /** 出生：随机分配枪械 */
  Bot.prototype.onSpawn = function () {
    if (this.infected) {
      this.weapon = FPS.INFECTED_WEAPON;
      this.model.setInfected(true);
    } else {
      // AI 只用枪械，不使用近战武器
      const ids = FPS.WEAPON_ORDER.filter((id) => FPS.WEAPONS[id].slot !== 'melee');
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
    const g = this.game;
    if (!this.alive) {
      this.model.update(dt, 0, 0);
      return;
    }
    this.spawnProtect = Math.max(0, this.spawnProtect - dt);
    this.alertT = Math.max(0, this.alertT - dt);
    this.stagger = Math.max(0, this.stagger - dt);
    if (this.blind > 0) this.blind = Math.max(0, this.blind - dt);
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.12;
      this.perceive();
    }
    this.decide(dt);
    this.aimAndShoot(dt);
    this.considerNade(dt);
    // 躲开自己刚扔出的投掷物预计爆点（不自杀）
    if (this.nadeDanger) {
      const nd = this.nadeDanger;
      if (g.time >= nd.until) {
        this.nadeDanger = null;
      } else {
        const dx = this.pos.x - nd.x;
        const dz = this.pos.z - nd.z;
        const d = Math.hypot(dx, dz);
        if (d < nd.r) {
          const l = d || 1;
          this.wantX = dx / l;
          this.wantZ = dz / l;
          this.speedMul = 1.25;
          this.path = null;
        }
      }
    }
    this.move(dt);
    this.model.sync(this);
    this.model.update(dt, Math.hypot(this.vel.x, this.vel.z), this.pitch);
  };

  /* ---------- 感知：视野 + 视线遮挡 + 听觉 ---------- */
  Bot.prototype.perceive = function () {
    const g = this.game;
    // 闪光弹致盲：看不见也听不见，直接丢掉目标（不再追击）
    if (this.blind > 0) {
      this.target = null;
      this.targetVisible = false;
      return;
    }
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
      // 视线遮挡：墙挡住，或烟云挡住（身体与头都被挡才算看不见）；
      // 可穿透木箱与子弹穿透同一口径：按当前武器 penMax 层内不算遮挡
      const penMax = (this.weapon && this.weapon.penMax) || 0;
      const bodyBlocked =
        !FPS.Physics.los(ex, ey, ez, c.pos.x, c.pos.y + 1.2, c.pos.z, col, penMax) ||
        (FPS.SMOKE.blocksBotVision &&
          FPS.Effects.smokeBlocksLine(ex, ey, ez, c.pos.x, c.pos.y + 1.2, c.pos.z));
      const headBlocked =
        !FPS.Physics.los(ex, ey, ez, c.pos.x, c.pos.y + 1.56, c.pos.z, col, penMax) ||
        (FPS.SMOKE.blocksBotVision &&
          FPS.Effects.smokeBlocksLine(ex, ey, ez, c.pos.x, c.pos.y + 1.56, c.pos.z));
      if (bodyBlocked && headBlocked) {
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
  // 缺省重寻路节奏（老地图保持不变）；大图可在 map.nav 里声明 repath / repathDist 做节流
  const DEFAULT_REPATH = [0.8, 1.4];
  const DEFAULT_REPATH_DIST = 1.5;

  Bot.prototype.navOpt = function () {
    const m = this.game.map;
    return (m && m.nav) || null;
  };

  Bot.prototype.setPath = function (x, z) {
    const g = this.game;
    this.path = FPS.Nav.findPath(g.grid, this.pos.x, this.pos.z, x, z);
    this.pathIdx = 0;
    this.goalX = x;
    this.goalZ = z;
    const nav = this.navOpt();
    const rr = nav && nav.repath ? nav.repath : DEFAULT_REPATH;
    this.repathT = U.rand(rr[0], rr[1]);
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
    const nav = this.navOpt();
    const md = nav && nav.repathDist ? nav.repathDist : DEFAULT_REPATH_DIST;
    if (!this.path || (this.repathT <= 0 && U.dist2D(x, z, this.goalX, this.goalZ) > md)) this.setPath(x, z);
    return this.followPath();
  };

  /** 选巡逻点：从地图给的巡逻点里挑一个离自己不太近的，避免全队挤在同一处 */
  function pickPatrol(bot, pts) {
    let fallback = null;
    for (let k = 0; k < 5; k++) {
      const p = pts[(Math.random() * pts.length) | 0];
      const d = U.dist2D(bot.pos.x, bot.pos.z, p.x, p.z);
      if (!fallback || d > fallback.d) fallback = { p: p, d: d };
      if (d > 12) return p;
    }
    return fallback.p;
  }

  /** 进攻方外围游走点：安放点周边的可通行位置（默认 16~30 m；大图可用 map.bombFlank 指定半径带） */
  function pickFlankSpot(bot) {
    const g = bot.game;
    const site = g.bomb && g.bomb.site;
    if (!site) return null;
    const ring = (g.map && g.map.bombFlank) || null;
    const rMin = ring ? ring[0] : 16;
    const rMax = ring ? ring[1] : 30;
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = rMin + Math.random() * (rMax - rMin);
      const x = site.x + Math.cos(a) * r;
      const z = site.z + Math.sin(a) * r;
      if (!g.grid || FPS.Nav.isFree(g.grid, x, z)) return { x: x, z: z };
    }
    return { x: site.x, z: site.z };
  }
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

    // 爆破模式开局集结（地图声明 bombPushDelay 秒）：蓝方这段时间原地待命，不领任务也不前压，
    // 集结结束后再执行安放/占位/掩护；红方驻守与玩家都不受影响。未声明的地图/模式直接跳过。
    if (g.mode && g.mode.bomb && this.team === FPS.TEAM_BLUE && !this.infected &&
        g.map.bombPushDelay && g.time < g.map.bombPushDelay) {
      this.path = null;
      return;
    }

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
    // 爆破模式：防守方分点驻守（多安放点时避免全部挤在同一个点）
    if (this.bombTask === 'guard' && g.bomb && !g.bomb.planted && this.guardSite) {
      if (!this.targetVisible) {
        // 没有可交战的敌人 → 前往驻守点
        const gs = this.guardSite;
        const d = U.dist2D(this.pos.x, this.pos.z, gs.x, gs.z);
        if (d > 4.5) {
          this.navigate(gs.x, gs.z, dt);
          this.taskProgress = 0;
        } else {
          this.path = null; // 已到位，原地架枪
        }
        return;
      }
      // 发现敌人 → 让给战斗逻辑，不阻塞交火
    }

    // 爆破模式：进攻方占点 / 游走掩护（多安放点地图，安放手之外的蓝方 Bot 各有分工）
    // 原则：先占住自己的位置，发现敌人也不追人；到位后原地架枪
    if (this.bombTask === 'post' && g.bomb && !g.bomb.planted && this.postPos) {
      // 换了站位 → 重置卡住计时
      if (this.postRef !== this.postPos) {
        this.postRef = this.postPos;
        this.postStuckT = 0;
        this.postMarkD = 1e9;
        this.postMarkT = 2;
        this.postFallback = false;
      }
      {
        const p = this.postPos;
        const site = g.bomb.site;
        const dPost = U.dist2D(this.pos.x, this.pos.z, p.x, p.z);
        const dSite = site ? U.dist2D(this.pos.x, this.pos.z, site.x, site.z) : 0;
        // 推进条件：安放手已经进点 / 阵亡 / 时间不多 → 占位 Bot 推进到自己的站位
        if (this.postStage && !this.postPushIn) {
          const planter = g.bomb.planter;
          const dPS = planter && planter.alive ? U.dist2D(planter.pos.x, planter.pos.z, site.x, site.z) : 0;
          if (!planter || !planter.alive || dPS <= 8 || g.bomb.timer <= 25) this.postPushIn = true;
        }
        // 目标：默认先占住「前进位」，安放手进点后再推进到自己的站位
        let goal = p;
        let holding = false;
        if (this.postStage && !this.postPushIn) {
          goal = this.postStage;
          if (U.dist2D(this.pos.x, this.pos.z, goal.x, goal.z) <= 2.5) holding = true;
        }
        // 卡住检测：以 2 s 为窗口比较距离，窗口内没有靠近才算卡住
        this.postMarkT -= dt;
        if (this.postMarkT <= 0) {
          const dg = U.dist2D(this.pos.x, this.pos.z, goal.x, goal.z);
          if (dg > this.postMarkD - 0.5) this.postStuckT += 2;
          else this.postStuckT = 0;
          this.postMarkD = dg;
          this.postMarkT = 2;
        }
        // 卡住兜底：还远离安放点时改为直接压向安放点（走近了就老老实实去站位，不再来回横跳）
        if (this.postStuckT > 4 && !this.postFallback && dSite > 9) {
          this.postFallback = true;
          this.postStuckT = 0;
        }
        if (this.postFallback) {
          if (dSite <= 9) {
            this.postFallback = false;
            this.postStuckT = 0;
            goal = p;
          } else goal = site;
        }
        if (dPost <= 2.2) {
          this.path = null; // 已到位，原地架枪
          this.postStuckT = 0;
        } else if (holding) {
          this.path = null;
          this.postStuckT = 0;
        } else {
          // 一路推进到站位（开火由瞄准逻辑自动处理），途中不追人
          this.navigate(goal.x, goal.z, dt);
        }
        return;
      }
    }
    if (this.bombTask === 'flank' && g.bomb && !g.bomb.planted) {
      // 敌人靠近 → 停下来打（不追人）
      if (this.targetVisible && this.target) {
        const dT = Math.hypot(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
        if (dT < 13) {
          this.path = null;
          return;
        }
      }
      if (!this.flankPos) this.flankPos = pickFlankSpot(this);
      const p = this.flankPos;
      if (p) {
        const d = U.dist2D(this.pos.x, this.pos.z, p.x, p.z);
        if (d > 1.8) {
          this.navigate(p.x, p.z, dt);
          if (d < this.flankLastD - 0.15) this.flankStuckT = 0;
          else this.flankStuckT += dt;
          this.flankLastD = d;
          if (this.flankStuckT > 3) {
            this.flankStuckT = 0;
            this.flankLastD = 1e9;
            this.flankPos = pickFlankSpot(this); // 换个点再试
          }
        } else {
          this.path = null; // 到了游走点，短暂停留后换点
          this.flankStuckT = 0;
          this.flankLastD = d;
          this.flankT -= dt;
          if (this.flankT <= 0) {
            this.flankT = U.rand(2.5, 5);
            this.flankPos = pickFlankSpot(this);
          }
        }
        return;
      }
    }

    if (this.targetVisible && this.target) {
      const t = this.target;
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const penMax = (this.weapon && this.weapon.penMax) || 0;
      const los = FPS.Physics.los(this.pos.x, this.pos.y + EYE, this.pos.z, t.pos.x, t.pos.y + 1.2, t.pos.z, g.map.colliders, penMax) &&
        !(FPS.SMOKE.blocksBotVision &&
          FPS.Effects.smokeBlocksLine(this.pos.x, this.pos.y + EYE, this.pos.z, t.pos.x, t.pos.y + 1.2, t.pos.z));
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
      // 巡逻：地图给了巡逻点就按点游走（覆盖三路与 A/B 点，双方 Bot 都会进场）；
      // 没有巡逻点的地图沿用旧逻辑——向任意敌人的大致位置推进，保证对局不会僵持
      this.patrolT -= dt;
      if (!this.path && this.patrolT <= 0) {
        this.patrolT = U.rand(0.4, 1.6);
        // 大图可按半场给两套巡逻点（map.patrolPointsByTeam）：各自守/推自己那半边，
        // 避免双方开局就横穿整张图对跑；map.openingPoints / openingTime 再给一个开局窗口
        // （前 N 秒只走自家半场的集结位）。未声明这些字段的地图、以及个人竞技 / 波次 / 感染
        // 这些没有「半场」概念的模式，仍走共用巡逻点，行为不变。
        const mo = g.mode;
        const splitOk = mo && !mo.ffa && !mo.waves && !mo.infection;
        const byTeam = splitOk ? g.map.patrolPointsByTeam : null;
        const opening = splitOk && g.map.openingPoints && g.time < (g.map.openingTime || 0)
          ? g.map.openingPoints[this.team] : null;
        const pts = (opening && opening.length) ? opening
          : (byTeam && byTeam[this.team] && byTeam[this.team].length) ? byTeam[this.team]
          : g.map.patrolPoints;
        if (pts && pts.length) {
          const p = pickPatrol(this, pts);
          this.setPath(p.x, p.z);
        } else {
          let pick = null;
          let n = 0;
          for (let i = 0; i < g.combatants.length; i++) {
            const c = g.combatants[i];
            if (c.alive && g.hostile(c, this) && Math.random() * ++n < 1) pick = c;
          }
          if (pick) this.setPath(pick.pos.x + U.rand(-4, 4), pick.pos.z + U.rand(-4, 4));
        }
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
    // 闪光弹致盲：丢失目标、不开火；同时把稳定度归零并放大瞄准误差，
    // 恢复瞬间的第一枪会明显偏离（既有误差机制：settle<1 时误差 ×2.6）
    if (this.blind > 0) {
      this.target = null;
      this.targetVisible = false;
      this.settle = 0;
      this.aimErrGoal.set(U.rand(-3.5, 3.5), U.rand(-1.6, 1.6), U.rand(-3.5, 3.5));
      this.aimErr.copy(this.aimErrGoal);
      this.cooldown = Math.max(this.cooldown, 0.3);
      return;
    }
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
      // 瞄准点 = 目标真实受击盒身体盒上的同一条比例线（站立 1.00 / 下蹲 0.72）
      // + 瞄准误差；收脚/下蹲时跟着受击盒走，不再用硬编码高度
      const ax = t.pos.x + this.aimErr.x - ox;
      const ay = FPS.Physics.aimY(t.pos, t.crouch) + this.aimErr.y - oy; // 瞄腹胸之间，避免 AI 频繁爆头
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

  /* ---------- 投掷物（沿用 FPS.Throwables 同一套飞行/爆炸/结算） ---------- */
  Bot.prototype.considerNade = function (dt) {
    const g = this.game;
    const nb = FPS.NADE.bot || {};
    if (this.nadeCd > 0) this.nadeCd = Math.max(0, this.nadeCd - dt);
    if (this.nadeCd > 0) return;
    if (this.infected || this.blind > 0 || !this.target || !this.targetVisible) return;
    if (g.prepLeft > 0 || (g.mode && g.mode.throwables === false)) return;
    if (!this.weapon || this.weapon.melee) return;
    if (!this.nadeStock) return;
    const t = this.target;
    const dist = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    if (!(dist > 0.001)) return;
    // 全局节流：任意 Bot 两次投掷至少间隔 globalGap 秒
    const gap = nb.globalGap != null ? nb.globalGap : 3.5;
    if (g.botNadeAt == null || g.time < g.botNadeAt) g.botNadeAt = -99;
    if (g.time - g.botNadeAt < gap) return;
    const margin = nb.safetyMargin != null ? nb.safetyMargin : 1.5;
    const maxRange = nb.maxRange != null ? nb.maxRange : 18;
    const types = FPS.THROWABLE_ORDER || Object.keys(FPS.THROWABLES);
    const avail = [];
    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      const def = FPS.THROWABLES[type];
      if (!def || !(this.nadeStock[type] > 0)) continue;
      const safeR = (def.blastRadius || 0) + margin;
      // 不自杀 / 不误伤队友：自身与同队存活 Bot 都在预计爆点安全半径之外
      if (dist < safeR || dist > maxRange) continue;
      let safe = true;
      for (let j = 0; j < g.combatants.length; j++) {
        const c = g.combatants[j];
        if (!c.alive || c === this || g.hostile(c, this)) continue;
        if (Math.hypot(c.pos.x - t.pos.x, c.pos.z - t.pos.z) < safeR) {
          safe = false;
          break;
        }
      }
      if (!safe) continue;
      avail.push(type);
    }
    if (!avail.length) {
      this.nadeCd = U.rand(0.8, 1.6); // 时机不安全，稍后再尝试
      return;
    }
    // 在可用种类中轮换，避免总扔同一种（可用列表已按当次时机与安全半径过滤）
    const type = avail[(this.nadeSeq || 0) % avail.length];
    this.nadeSeq = (this.nadeSeq || 0) + 1;
    if (this.launchNade(type, t, dist)) {
      this.nadeDanger = { x: t.pos.x, z: t.pos.z, r: (FPS.THROWABLES[type].blastRadius || 0) + margin + 0.5, until: g.time + FPS.THROWABLES[type].fuse + 0.1 };
      this.nadeStock[type]--;
      const cd = nb.cooldown || [16, 30];
      this.nadeCd = U.rand(cd[0], cd[1]);
      g.botNadeAt = g.time;
    } else {
      this.nadeCd = U.rand(0.8, 1.6);
    }
  };

  /** 沿抛物线瞄向目标投出投掷物；出手方向前方被挡时放弃，避免反弹回脚下 */
  Bot.prototype.launchNade = function (type, target, dist) {
    const g = this.game;
    const def = FPS.THROWABLES[type];
    if (!def) return false;
    const ox = this.pos.x;
    const oy = this.pos.y + EYE;
    const oz = this.pos.z;
    const dx = target.pos.x - ox;
    const dz = target.pos.z - oz;
    if (Math.hypot(dx, dz) < 1e-4) return false;
    const ux = dx / dist;
    const uz = dz / dist;
    const h = Math.max(0.2, oy - target.pos.y);
    const A = (def.gravity * dist * dist) / (2 * def.speed * def.speed);
    const disc = dist * dist - 4 * A * (A - h);
    let tanT;
    if (disc >= 0) tanT = (dist - Math.sqrt(disc)) / (2 * A);
    else tanT = 1; // 超出直接落点射程时按 45° 抛出，靠反弹靠近
    tanT = Math.max(0, Math.min(1.2, tanT));
    // throwNade 会先归一化方向再加 tan(def.up)，这里反解入参 y 使最终仰角正好是 atan(tanT)
    const k = Math.tan(def.up * DEG);
    let y0 = 0;
    const omk2 = 1 - k * k;
    if (omk2 > 1e-6) {
      const inner = Math.max(0, 1 + tanT * tanT - k * k);
      y0 = (tanT - k * Math.sqrt(inner)) / omk2;
    }
    // 出手方向前 2.5 m 内若有遮挡则放弃（防止贴墙反弹）
    const cosT = 1 / Math.sqrt(1 + tanT * tanT);
    const hit = FPS.Physics.raycast(ox, oy, oz, ux * cosT, Math.sin(Math.atan(tanT)), uz * cosT, 2.5, g.map.colliders);
    if (hit) return false;
    FPS.Throwables.throwNade(type, this, ox, oy - 0.15, oz, { x: ux, y: y0, z: uz });
    return true;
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
