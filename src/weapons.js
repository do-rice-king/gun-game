/* 玩家武器系统：固定背包预设与切换、后坐力、准星扩散、开镜、第一人称枪械模型与动画 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const DEG = Math.PI / 180;
  const BASE_POS = new THREE.Vector3(0.2, -0.2, -0.62);
  const G = FPS.Gfx;

  /** 第一人称枪械模型（枪口朝 -Z）+ 双臂，返回 { group, muzzle, mag, magY } */
  function buildViewModel(id) {
    const gun = G.buildGun(id, 1);
    const g = new THREE.Group();
    g.add(gun.group);
    g.add(G.buildArms(gun.handZ));
    g.rotation.y = 0.05; // 枪口略微指向准星
    return { group: g, muzzle: gun.muzzle, mag: gun.mag, magY: gun.mag.position.y };
  }

  function Weapons(game) {
    this.game = game;
    this.bags = [];
    this.models = {};
    this.infectedModel = null;
    this.infected = false;

    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
    const sun = new THREE.DirectionalLight(0xfff4e0, 3.4);
    sun.position.set(-1.5, 3, 2);
    this.vmScene.add(sun);

    this.root = new THREE.Group();
    this.vmScene.add(this.root);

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

  /** 按当前存档重建背包槽位（槽位号 = 数字键 1–5） */
  Weapons.prototype.applyBag = function () {
    const ids = FPS.Store.bag();
    this.bags = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!id || !FPS.WEAPONS[id]) continue;
      this.bags.push({ def: FPS.WEAPONS[id], slot: i, ammo: FPS.WEAPONS[id].magSize, reserve: FPS.WEAPONS[id].reserve });
      this._ensureModel(id);
    }
    if (this.cur >= this.bags.length) this.cur = 0;
    if (this.last >= this.bags.length) this.last = 0;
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
    this.switchT = -1;
    this.pending = -1;
    this.reloadT = -1;
    this.boltT = -1;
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
      b.ammo = b.def.magSize;
      b.reserve = b.def.reserve;
    });
    this.cur = 0;
    this.last = 0;
    this.pending = -1;
    this.switchT = -1;
    this.reloadT = -1;
    this.reloadDur = 0;
    this.reloadStage = 0;
    this.cooldown = 0;
    this.scoped = false;
    this.scopeT = 0;
    this.bloom = 0;
    this.recoilT = { pitch: 0, yaw: 0 };
    this.recoilC = { pitch: 0, yaw: 0 };
    this.shotIndex = 0;
    this.sinceShot = 9;
    this.flashT = 0;
    this.boltT = -1;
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
    get: function () { return this.switchT >= 0 || this.reloadT >= 0; },
  });

  Weapons.prototype.selectBag = function (i) {
    if (i < 0 || i >= this.bags.length) return;
    if (i === this.cur && this.pending < 0) return;
    if (i === this.pending) return;
    this.pending = i;
    if (this.switchT < 0) this.switchT = 0;
    this.reloadT = -1;
    this.scoped = false;
    this.boltT = -1;
    FPS.Audio.play('switch', 0.8);
  };

  /** 按槽位号（0 起）切换武器，对应数字键 1–5 */
  Weapons.prototype.selectSlot = function (slot) {
    for (let i = 0; i < this.bags.length; i++) {
      if (this.bags[i].slot === slot) {
        this.selectBag(i);
        return;
      }
    }
  };

  Weapons.prototype.nextBag = function (dir) {
    if (!this.bags.length) return;
    const base = this.pending >= 0 ? this.pending : this.cur;
    this.selectBag((base + dir + this.bags.length) % this.bags.length);
  };

  Weapons.prototype.reload = function () {
    const b = this.bag;
    if (this.reloadT >= 0 || this.switchT >= 0) return;
    if (b.ammo >= b.def.magSize || b.reserve <= 0) return;
    this.reloadT = 0;
    this.reloadDur = b.def.reloadTime;
    this.reloadStage = 0;
    this.scoped = false;
  };

  Weapons.prototype.toggleScope = function () {
    if (!this.def.scope || this.busy) return;
    this.scoped = !this.scoped;
    FPS.Audio.play('scope', 0.9);
  };

  /** 当前扩散角（度） */
  Weapons.prototype.spreadDeg = function () {
    const p = this.game.player;
    const d = this.def;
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
    this.cooldown = 60 / d.rpm;
    p.spawnProtect = 0;
    p.lastShotTime = g.time;

    // 弹道方向：在当前视角（含后坐偏移）基础上叠加扩散；霰弹枪一次发射多枚弹丸
    const cam = g.camera;
    const pellets = d.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      const spread = Math.tan(this.spreadDeg() * DEG) * Math.sqrt(Math.random());
      const ang = Math.random() * Math.PI * 2;
      _dir.set(Math.cos(ang) * spread, Math.sin(ang) * spread, -1).normalize().applyQuaternion(cam.quaternion);
      g.fireBullet(p, cam.position.x, cam.position.y, cam.position.z, _dir.x, _dir.y, _dir.z, d);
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

  Weapons.prototype.update = function (dt, input) {
    const g = this.game;
    const p = g.player;
    const b = this.bag;
    const d = b.def;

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

    this.cooldown = Math.max(0, this.cooldown - dt);
    this.sinceShot += dt;
    if (this.sinceShot > 0.32) this.shotIndex = 0;

    // 切枪
    if (this.switchT >= 0) {
      const prev = this.switchT;
      this.switchT += dt / 0.42;
      if (prev < 0.5 && this.switchT >= 0.5 && this.pending >= 0) {
        this.last = this.cur;
        this.cur = this.pending;
        this.pending = -1;
        this.bloom = 0;
        this._showModel();
      }
      if (this.switchT >= 1) this.switchT = -1;
    }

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

    // 开火
    if (!input.fire) this.dryClicked = false;
    if (p.alive && this.switchT < 0 && this.reloadT < 0 && this.cooldown <= 0) {
      const want = d.auto ? input.fire : input.firePressed;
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

    // 开镜
    const scope = this.def.scope;
    const target = this.scoped && scope && p.alive ? 1 : 0;
    if (scope) {
      this.scopeT = U.clamp(this.scopeT + ((target ? 1 : -1) * dt) / scope.time, 0, 1);
    } else {
      this.scopeT = 0;
    }

    // 扩散与后坐恢复
    this.bloom = Math.max(0, this.bloom - d.spreadRecover * dt * (0.25 + this.bloom));
    const rec = Math.exp(-d.recoilRecover * dt);
    this.recoilT.pitch *= rec;
    this.recoilT.yaw *= rec;
    this.recoilC.pitch = U.damp(this.recoilC.pitch, this.recoilT.pitch, 30, dt);
    this.recoilC.yaw = U.damp(this.recoilC.yaw, this.recoilT.yaw, 30, dt);

    // 枪模弹簧
    this.kickVel += (-300 * this.kickZ - 22 * this.kickVel) * dt;
    this.kickZ += this.kickVel * dt;
    this.kickRotVel += (-300 * this.kickRot - 22 * this.kickRotVel) * dt;
    this.kickRot += this.kickRotVel * dt;

    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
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
    if (this.reloadT >= 0) {
      const r = this.reloadT / this.reloadDur;
      const s = Math.sin(Math.PI * r);
      drop = s * 0.13;
      tilt = s * 0.42;
      roll = s * 0.25;
      const m = this.models[this.def.id];
      const out = r < 0.15 ? 0 : r < 0.35 ? (r - 0.15) / 0.2 : r < 0.5 ? 1 : r < 0.7 ? 1 - (r - 0.5) / 0.2 : 0;
      m.mag.position.y = m.magY - out * 0.22;
    }
    if (this.switchT >= 0) {
      const s = 1 - Math.abs(2 * this.switchT - 1);
      drop += s * 0.32;
      tilt -= s * 0.5;
    }

    this.root.position.set(
      BASE_POS.x + bobX + this.swayX,
      BASE_POS.y + bobY + this.swayY - drop - (p.crouch || 0) * 0.1,
      BASE_POS.z + this.kickZ
    );
    this.root.rotation.set(this.kickRot + tilt - this.swayY * 1.5, this.swayX * 2, roll - this.swayX * 2);
    this.root.visible = p.alive && this.scopeT < 0.5;
  };

  Weapons.prototype.resize = function (aspect) {
    this.vmCamera.aspect = aspect;
    this.vmCamera.updateProjectionMatrix();
  };

  FPS.Weapons = Weapons;
})();
