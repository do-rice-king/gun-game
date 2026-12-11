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
  const cfg = Object.assign({}, FPS.DEFAULTS);
  const input = { keys: {}, fire: false, firePressed: false, rmb: false, jump: false, dx: 0, dy: 0 };
  const _m = new THREE.Vector3();

  G.time = 0;
  G.score = [0, 0];
  G.timeLeft = 0;
  G.fov = P.fov;
  G.fovPunch = 0;
  G.diff = FPS.DIFFICULTY.normal;
  G.combatants = [];
  G.bots = [];
  G.player = null;

  /* ---------- 初始化 ---------- */
  function buildSky() {
    const geo = new THREE.SphereGeometry(560, 24, 14);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const horizon = new THREE.Color(0xc4dcee);
    const zenith = new THREE.Color(0x3f8fdc);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = U.clamp(pos.getY(i) / 560, 0, 1);
      c.copy(horizon).lerp(zenith, Math.pow(t, 0.55));
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
    );
  }

  G.init = function () {
    canvas = $('game');
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.autoClear = false;

    const scene = (G.scene = new THREE.Scene());
    scene.fog = new THREE.Fog(0xc4dcee, 120, 540);
    scene.add(buildSky());

    const camera = (G.camera = new THREE.PerspectiveCamera(P.fov, 1, 0.05, 900));
    camera.rotation.order = 'YXZ';

    scene.add(new THREE.HemisphereLight(0xe2efff, 0x6d6255, 1.3));
    const sun = new THREE.DirectionalLight(0xfff0d2, 2.5);
    sun.position.set(-30, 46, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -46;
    sc.right = 46;
    sc.top = 46;
    sc.bottom = -46;
    sc.near = 1;
    sc.far = 140;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);

    G.map = FPS.Map.build();
    scene.add(G.map.group);
    G.grid = FPS.Nav.build(G.map.colliders, FPS.Map.DECK, 0.5, 0.45);

    E.init(scene);
    G.weapons = new FPS.Weapons(G);
    FPS.HUD.init(G);
    G.player = new FPS.Player(G);

    bindUI();
    bindInput();
    window.addEventListener('resize', resize);
    resize();
    requestAnimationFrame(loop);
  };

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    G.camera.aspect = w / h;
    G.camera.updateProjectionMatrix();
    G.weapons.resize(w / h);
  }

  /* ---------- 开始界面 ---------- */
  function renderMenu() {
    $('blueVal').textContent = cfg.blue;
    $('redVal').textContent = cfg.red;
    $('totalVal').textContent = cfg.blue + cfg.red + ' / ' + R.maxTotal;
    $('bluePlus').disabled = cfg.blue + cfg.red >= R.maxTotal;
    $('redPlus').disabled = cfg.blue + cfg.red >= R.maxTotal;
    document.querySelectorAll('[data-blue]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.blue === cfg.blue && +el.dataset.red === cfg.red);
    });
    document.querySelectorAll('[data-kill]').forEach((el) => {
      el.classList.toggle('active', +el.dataset.kill === cfg.killTarget);
    });
    document.querySelectorAll('[data-diff]').forEach((el) => {
      el.classList.toggle('active', el.dataset.diff === cfg.difficulty);
    });
  }

  function bindUI() {
    const click = (el, fn) =>
      el.addEventListener('click', () => {
        FPS.Audio.init();
        FPS.Audio.play('ui', 0.8);
        fn();
      });
    document.querySelectorAll('[data-blue]').forEach((el) =>
      click(el, () => {
        cfg.blue = +el.dataset.blue;
        cfg.red = +el.dataset.red;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-kill]').forEach((el) =>
      click(el, () => {
        cfg.killTarget = +el.dataset.kill;
        renderMenu();
      })
    );
    document.querySelectorAll('[data-diff]').forEach((el) =>
      click(el, () => {
        cfg.difficulty = el.dataset.diff;
        renderMenu();
      })
    );
    const step = (id, team, d) =>
      click($(id), () => {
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
    click($('btnMenu'), toMenu);
    $('pause').addEventListener('click', () => {
      FPS.Audio.init();
      requestLock();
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

  function resetInput() {
    input.keys = {};
    input.fire = false;
    input.firePressed = false;
    input.rmb = false;
    input.jump = false;
    input.dx = 0;
    input.dy = 0;
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    resetInput();
    $('pause').classList.remove('hidden');
  }

  function resume() {
    state = 'playing';
    $('pause').classList.add('hidden');
    last = performance.now();
  }

  function bindInput() {
    window.addEventListener('keydown', (e) => {
      if (state !== 'playing') return;
      input.keys[e.code] = true;
      switch (e.code) {
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
          G.weapons.selectBag(+e.code.slice(5) - 1);
          break;
        case 'KeyR':
          G.weapons.reload();
          break;
        case 'KeyQ':
          G.weapons.selectBag(G.weapons.last);
          break;
        case 'Space':
          input.jump = true; // 锁存，保证快速点按也不会漏跳
          e.preventDefault();
          break;
        case 'Tab':
          e.preventDefault();
          break;
      }
    });
    window.addEventListener('keyup', (e) => {
      input.keys[e.code] = false;
    });
    window.addEventListener('blur', () => {
      input.keys = {};
      input.fire = false;
      input.rmb = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (state !== 'playing') return;
      FPS.Audio.init();
      if (!NOLOCK && document.pointerLockElement !== canvas) {
        requestLock();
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
        if (state === 'playing') G.weapons.nextBag(e.deltaY > 0 ? 1 : -1);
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
    G.bots.forEach((b) => G.scene.remove(b.model.root));
    G.bots = [];
    G.combatants = [];
  }

  function addBot(team, i) {
    const name = FPS.BOT_NAMES[team][i % FPS.BOT_NAMES[team].length];
    const b = new FPS.Bot(G, team, name);
    G.bots.push(b);
    G.combatants.push(b);
  }

  function spawn(c) {
    const pts = G.map.spawns[c.team];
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
        if (o.team !== c.team) s += Math.min(d, 20) * 0.2;
      }
      if (s > bestScore) {
        bestScore = s;
        best = p;
      }
    }
    c.pos.set(best.x, 0, best.z);
    c.vel.set(0, 0, 0);
    c.yaw = best.yaw;
    c.pitch = 0;
    c.health = P.health;
    c.alive = true;
    c.spawnProtect = R.spawnProtect;
    if (c.isPlayer) {
      G.weapons.reset();
      c.weapon = G.weapons.def;
      c.onGround = true;
      c.dip = 0;
      c.dipVel = 0;
      FPS.Audio.play('spawn', 0.8);
    } else {
      c.onSpawn();
    }
  }

  function startMatch() {
    FPS.Audio.init();
    FPS.Audio.play('start', 0.9);
    clearBots();
    G.player = new FPS.Player(G);
    G.combatants.push(G.player);
    for (let i = 0; i < cfg.blue - 1; i++) addBot(0, i);
    for (let i = 0; i < cfg.red; i++) addBot(1, i);

    G.diff = FPS.DIFFICULTY[cfg.difficulty];
    G.score = [0, 0];
    G.time = 0;
    G.timeLeft = R.timeLimit;
    G.fov = P.fov;
    G.fovPunch = 0;
    for (let i = 0; i < G.combatants.length; i++) spawn(G.combatants[i]);

    E.clear();
    FPS.HUD.reset(cfg);
    FPS.HUD.show(true);
    $('menu').classList.add('hidden');
    $('end').classList.add('hidden');
    $('pause').classList.add('hidden');
    resetInput();
    state = 'playing';
    last = performance.now();
    FPS.HUD.banner('战斗开始', '', 1.6);
    requestLock();
  }

  function toMenu() {
    state = 'menu';
    clearBots();
    E.clear();
    FPS.HUD.show(false);
    $('end').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('menu').classList.remove('hidden');
    G.camera.fov = P.fov;
    G.camera.updateProjectionMatrix();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function endMatch(winner) {
    if (state !== 'playing') return;
    state = 'ended';
    resetInput();
    FPS.HUD.showEnd(winner, G.score, G.combatants);
    $('end').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    FPS.Audio.play(winner === 0 ? 'win' : 'lose', 0.9);
  }

  G.startMatch = startMatch;
  G.getState = () => state;
  G.getConfig = () => cfg;

  /* ---------- 伤害结算 ---------- */
  /** 发射一发子弹：场景与角色命中检测、命中表现、曳光 */
  G.fireBullet = function (shooter, ox, oy, oz, dx, dy, dz, def) {
    const hit = FPS.Physics.raycast(ox, oy, oz, dx, dy, dz, 220, G.map.colliders);
    let bestT = hit ? hit.t : 220;
    let victim = null;
    let zone = null;
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (!c.alive || c.team === shooter.team) continue;
      const h = FPS.Physics.rayHitActor(ox, oy, oz, dx, dy, dz, bestT, c.pos);
      if (h && h.t < bestT) {
        bestT = h.t;
        victim = c;
        zone = h.zone;
      }
    }
    const px = ox + dx * bestT;
    const py = oy + dy * bestT;
    const pz = oz + dz * bestT;
    if (victim) {
      const mul = zone === 'head' ? def.headMul : zone === 'leg' ? def.legMul : 1;
      G.damage(victim, shooter, def.damage * mul, zone, px, py, pz, dx, dy, dz);
    } else if (hit) {
      E.impact(px, py, pz, hit.nx, hit.ny, hit.nz, hit.box.kind);
    }
    if (shooter.isPlayer) E.muzzleWorld(G.camera, _m);
    else shooter.model.muzzleWorld(_m);
    E.tracer(_m.x, _m.y, _m.z, px, py, pz, def.tracerColor);
  };

  G.damage = function (victim, attacker, amount, zone, px, py, pz, dx, dy, dz) {
    if (!victim.alive || victim.spawnProtect > 0) return;
    const head = zone === 'head';
    if (!attacker.isPlayer && victim.isPlayer) amount *= G.diff.damageMul;
    victim.health -= amount;
    E.blood(px, py, pz, dx, dy, dz, head);
    if (attacker.isPlayer) {
      FPS.HUD.hitMarker(head, victim.health <= 0);
      FPS.Audio.play(head ? 'headshot' : 'hit', 0.8);
      FPS.HUD.damageNumber(px, py, pz, amount, head);
    }
    if (victim.isPlayer) victim.onDamaged(amount, attacker.pos.x, attacker.pos.z);
    else victim.onDamaged(attacker, amount);
    if (victim.health <= 0) G.kill(victim, attacker, head);
  };

  G.kill = function (victim, attacker, head) {
    victim.health = 0;
    victim.alive = false;
    victim.deaths++;
    victim.respawnTimer = R.respawnDelay;
    victim.killedBy = attacker.name;
    attacker.kills++;
    G.score[attacker.team]++;
    if (victim.model) victim.model.die();
    FPS.HUD.killFeed(attacker.name, victim.name, attacker.weapon.name, head, attacker.team, victim.team);
    if (attacker.isPlayer) {
      FPS.Audio.play('kill', 0.9);
      FPS.HUD.killPopup(victim.name, head);
    } else if (!victim.isPlayer) {
      FPS.Audio.playAt('death', victim.pos.x, victim.pos.y + 1, victim.pos.z, 0.9);
    }
    if (G.score[attacker.team] >= cfg.killTarget) endMatch(attacker.team);
  };

  /* ---------- 主循环 ---------- */
  function update(dt) {
    G.time += dt;
    G.timeLeft -= dt;
    const p = G.player;

    p.update(dt, input);
    G.camera.updateMatrixWorld();
    p.weapon = G.weapons.def;
    if (p.alive) p.spawnProtect = Math.max(0, p.spawnProtect - dt);
    G.weapons.update(dt, input);

    for (let i = 0; i < G.bots.length; i++) G.bots[i].update(dt);

    // 重生
    let respawnText = '';
    for (let i = 0; i < G.combatants.length; i++) {
      const c = G.combatants[i];
      if (c.alive) continue;
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) spawn(c);
      else if (c.isPlayer) respawnText = '被 ' + c.killedBy + ' 击杀 · ' + Math.ceil(c.respawnTimer) + ' 秒后重生';
    }
    FPS.HUD.respawn(respawnText);

    // 视野：开镜缩放 + 开火瞬间的视野冲击
    const w = G.weapons;
    const scope = w.def.scope;
    const e = w.scopeT * w.scopeT * (3 - 2 * w.scopeT);
    G.fov = scope ? U.lerp(P.fov, scope.fov, e) : P.fov;
    G.fovPunch = U.damp(G.fovPunch, 0, 14, dt);
    G.camera.fov = G.fov + G.fovPunch;
    G.camera.updateProjectionMatrix();

    E.setViewport(renderer.domElement.height, G.camera.fov * DEG);
    E.update(dt);
    FPS.Audio.setListener(G.camera.position.x, G.camera.position.y, G.camera.position.z, p.yaw);
    FPS.HUD.update(dt);

    input.dx = 0;
    input.dy = 0;
    input.firePressed = false;
    input.jump = false;

    if (state === 'playing' && G.timeLeft <= 0) {
      endMatch(G.score[0] === G.score[1] ? -1 : G.score[0] > G.score[1] ? 0 : 1);
    }
  }

  function render() {
    renderer.clear();
    renderer.render(G.scene, G.camera);
    if (state !== 'menu') {
      renderer.clearDepth();
      renderer.render(G.weapons.vmScene, G.weapons.vmCamera);
    }
  }

  function loop(t) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.033, Math.max(0, (t - last) / 1000));
    last = t;
    if (state === 'playing') {
      update(dt);
    } else if (state === 'menu') {
      // 开始界面：镜头环绕运输船
      menuAngle += dt * 0.07;
      G.camera.position.set(Math.cos(menuAngle) * 50, 22, Math.sin(menuAngle) * 38);
      G.camera.lookAt(0, 1.5, 0);
      E.update(dt);
    }
    render();
  }

  window.addEventListener('DOMContentLoaded', G.init);
})();
