/* 投掷物：破片手雷（实体、飞行积分、碰撞反弹、引信、爆炸触发）
 *
 * 依赖 FPS.Config / FPS.Physics / FPS.Effects / FPS.Audio / FPS.Gfx（均在本文件之前加载）。
 * 不反向依赖 FPS.Game：对局逻辑通过 init(game) 传入 game，并用两个可选钩子接入：
 *   - game.explodeNade(x, y, z, owner, def)：范围伤害与击杀归属（B4 接入）
 * 表现层（E.explosion / Audio 'explode'）在 effects.js、audio.js 中提供。
 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const U = FPS.U;
  const T = (FPS.Throwables = {});
  const DEG = Math.PI / 180;

  let game = null;
  let root = null; // 手雷网格所在的场景组
  const models = {}; // 按种类缓存的模型模板（frag 破片手雷 / flash 闪光弹）
  const nades = []; // 存活的手雷实体

  /** 投掷物模型：球体 + 保险盖 + 拉环（程序化，不依赖外部资源）；按种类区分配色 */
  function buildModel(typeId) {
    const flash = typeId === 'flash';
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 10),
      new THREE.MeshStandardMaterial({
        color: flash ? 0xb9bec4 : 0x3a4a32,
        roughness: flash ? 0.4 : 0.75,
        metalness: flash ? 0.7 : 0.25,
      })
    );
    body.castShadow = true;
    g.add(body);
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.038, 0.05, 8),
      new THREE.MeshStandardMaterial({ color: flash ? 0x6b7076 : 0x8a8f72, roughness: 0.6, metalness: 0.5 })
    );
    cap.position.y = 0.078;
    g.add(cap);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.03, 0.008, 6, 12),
      new THREE.MeshStandardMaterial({ color: flash ? 0xff9f43 : 0x9aa0a6, roughness: 0.4, metalness: 0.8 })
    );
    ring.position.set(0.05, 0.075, 0);
    ring.rotation.y = Math.PI / 2;
    g.add(ring);
    return g;
  }

  T.init = function (g) {
    game = g;
    if (!root) {
      root = new THREE.Group();
      root.name = 'throwables';
      game.scene.add(root);
    }
  };

  /** 清空所有手雷（开局 / 回合重置时调用） */
  T.reset = function () {
    for (let i = 0; i < nades.length; i++) {
      if (nades[i].mesh) root.remove(nades[i].mesh);
    }
    nades.length = 0;
  };

  T.count = function () {
    return nades.length;
  };

  /** 存活手雷的只读快照，供调试与自动化验证使用 */
  T.list = function () {
    return nades.map((n) => ({
      type: n.type,
      x: +n.pos.x.toFixed(3),
      y: +n.pos.y.toFixed(3),
      z: +n.pos.z.toFixed(3),
      vx: +n.vel.x.toFixed(3),
      vy: +n.vel.y.toFixed(3),
      vz: +n.vel.z.toFixed(3),
      fuse: +n.fuse.toFixed(3),
      rest: n.rest,
    }));
  };

  /** 取（并缓存）某种类的模型模板 */
  function modelFor(typeId) {
    if (!models[typeId]) models[typeId] = buildModel(typeId);
    return models[typeId];
  }

  /**
   * 投出手雷。
   * typeId: FPS.THROWABLES 的键；owner: 投掷者（Combatant）；dir: 出手方向（已归一化）。
   */
  T.throwNade = function (typeId, owner, ox, oy, oz, dir) {
    const def = FPS.THROWABLES[typeId];
    if (!def || !root) return null;
    // 同屏上限：超出时把最早的一颗提前引爆
    while (nades.length >= FPS.NADE.maxActive) {
      const old = nades.shift();
      if (old.mesh) root.remove(old.mesh);
      explode(old.pos.x, old.pos.y, old.pos.z, old.owner, def);
    }
    const up = def.up * DEG;
    const sp = def.spread * DEG;
    // 出手方向 + 向上抬角 + 随机扰动
    const d = new THREE.Vector3(dir.x, dir.y, dir.z).normalize();
    d.y += Math.tan(up);
    d.normalize();
    d.x += (Math.random() - 0.5) * 2 * Math.tan(sp);
    d.z += (Math.random() - 0.5) * 2 * Math.tan(sp);
    d.normalize();

    const mesh = modelFor(typeId).clone(true);
    mesh.position.set(ox, oy, oz);
    root.add(mesh);
    const n = {
      type: typeId,
      def: def,
      owner: owner,
      pos: new THREE.Vector3(ox, oy, oz),
      vel: d.multiplyScalar(def.speed),
      fuse: def.fuse,
      rest: false,
      mesh: mesh,
      spin: new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3),
    };
    nades.push(n);
    FPS.Audio.play('nadeThrow', 0.8);
    return n;
  };

  /** 碰撞检测：从当前位置沿位移方向打一条射线，命中则反弹 */
  function collide(n, dt) {
    const col = game.map.colliders;
    const step = n.vel.clone().multiplyScalar(dt);
    const len = step.length();
    if (len < 1e-6) return;
    const dir = step.clone().divideScalar(len);
    const hit = FPS.Physics.raycast(n.pos.x, n.pos.y, n.pos.z, dir.x, dir.y, dir.z, len + n.def.radius, col);
    if (!hit) {
      n.pos.add(step);
      return;
    }
    // 推进到命中点前方（留出半径）
    const travel = Math.max(0, hit.t - n.def.radius);
    n.pos.addScaledVector(dir, travel);
    // 速度分解：法向反弹 + 切向保留
    const vn = n.vel.dot(new THREE.Vector3(hit.nx, hit.ny, hit.nz));
    const normal = new THREE.Vector3(hit.nx, hit.ny, hit.nz);
    const tangent = n.vel.clone().addScaledVector(normal, -vn);
    n.vel.copy(tangent.multiplyScalar(n.def.friction)).addScaledVector(normal, -vn * n.def.restitution);
    // 撞地后速度很小则视为静止
    if (hit.ny > 0.7 && n.vel.length() < n.def.restSpeed) {
      n.vel.set(0, 0, 0);
      n.rest = true;
    }
  }

  /** 爆炸：表现层 + 伤害钩子（闪光弹走强光分支，不产生范围伤害） */
  function explode(x, y, z, owner, def) {
    if (def.smoke) {
      if (FPS.Effects.smokeCloud) {
        FPS.Effects.smokeCloud(x, y, z, def.blastRadius, FPS.SMOKE.cloudDuration);
      }
      FPS.Audio.playAt('smoke', x, y, z, 1);
    } else if (def.flash) {
      if (FPS.Effects.flashBang) FPS.Effects.flashBang(x, y, z, def.lightIntensity, def.lightDuration);
      FPS.Audio.playAt('flashPop', x, y, z, 1);
    } else {
      if (FPS.Effects.explosion) FPS.Effects.explosion(x, y, z, def.blastRadius);
      FPS.Audio.playAt('explode', x, y, z, 1);
    }
    if (game && game.explodeNade) game.explodeNade(x, y, z, owner, def);
  }

  T.update = function (dt) {
    for (let i = nades.length - 1; i >= 0; i--) {
      const n = nades[i];
      const def = n.def;
      // 引信
      n.fuse -= dt;
      if (n.fuse <= 0) {
        const px = n.pos.x, py = n.pos.y, pz = n.pos.z;
        root.remove(n.mesh);
        nades.splice(i, 1);
        explode(px, py, pz, n.owner, def);
        continue;
      }
      // 飞行积分
      if (!n.rest) {
        n.vel.y -= def.gravity * dt;
        const k = Math.max(0, 1 - def.drag * dt);
        n.vel.multiplyScalar(k);
        collide(n, dt);
      }
      // 视觉：位置与旋转
      n.mesh.position.copy(n.pos);
      n.mesh.rotation.x += n.spin.x * dt;
      n.mesh.rotation.y += n.spin.y * dt;
      n.mesh.rotation.z += n.spin.z * dt;
      // 落地后轻微滚动
      if (n.rest && n.vel.lengthSq() > 0) {
        n.mesh.position.addScaledVector(n.vel, dt);
      }
    }
  };
})();
