/* 真 GLB 角色模型：与 FPS.CharacterModel 同接口的骨骼动画实现。
 * 默认启用；?actor=proc 关闭；模板加载/解析失败一律自动回退到程序化角色。
 * 注意：枪械挂点、队伍色标记、朝向偏移均为「待校准」参数，见 CFG 注释，不是已验收结论。 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});
  const GL = FPS.GLB;
  const U = FPS.U;
  const A = (FPS.GLBActor = {});

  const P = new URLSearchParams(location.search);
  const num = (k, d) => { const v = parseFloat(P.get(k)); return isFinite(v) ? v : d; };

  /* 待校准参数（通过 URL 覆盖，便于实测扫参，不要当成已确定的契约）：
   * gscale 模型整体缩放；gyaw 模型内容额外旋转；gyoff 脚底高度补偿；
   * guny/gunz 枪械挂点在 root 局部坐标（+Z 为正前方），需与骨骼手部位置对齐。 */
  const CFG = {
    scale: num('gscale', 1),
    yaw: num('gyaw', 0),
    yOffset: num('gyoff', 0),
    gunY: num('guny', 1.20),
    gunZ: num('gunz', 0.24),
    // ?hold=0 关闭持枪 IK（对照用）；默认开启，双手贴到枪的握把/护木上
    hold: num('hold', 1) !== 0,
    // 队伍色方案（?gteam=）：0 不染色 / 1 整模低饱和 / 2 分区（对齐现有角色的臂章+盔带约定）
    // / 3 明显主体色块。默认 2 是「按项目既有约定选的建议值」，待用户确认后固定。
    teamScheme: num('gteam', 2),
    // ?gtex=1 启用另一套机制：重做队伍配色贴图（保留迷彩明度斑块、整体换色相），不改顶点色
    teamTex: P.get('gtex') === '1',
    // 队伍色装备识别件（背心前板/背板/肩带/臂章/头盔侧片）：独立 SkinnedMesh 共享骨架，+1 draw call。
    // 默认开启；?ggear=0 可关掉回退到无装备层。
    teamGear: P.get('ggear') !== '0',
  };
  A.CFG = CFG;

  const MODEL_URL = P.get('gmodel') || 'shots/tmp/models/grab3d-soldier-rigged.glb';
  const TEAM_COLOR = [0x2f6fd0, 0xd0412f];
  let TPL = null;
  let STATUS = 'off';   // off | ready | error
  let ERR = '';

  A.info = function () {
    return {
      status: STATUS, error: ERR, url: MODEL_URL, cfg: CFG,
      bones: TPL ? TPL.bones.length : 0,
      animations: TPL ? TPL.animations.map((c) => c.name + '(' + c.duration.toFixed(2) + 's)') : [],
      skinnedMeshes: TPL ? TPL.skinnedMeshes.length : 0,
    };
  };

  /** 只有 URL 明确要求、且模板已就绪时才接管；其它情况一律走原角色，保证默认行为不变 */
  /** GLB 角色默认启用；?actor=proc / 0 关闭回退到程序化角色。加载失败仍自动回退。 */
  function actorRequested() {
    const v = P.get('actor');
    return v !== 'proc' && v !== '0' && v !== 'off';
  }
  A.enabled = function () { return actorRequested() && STATUS === 'ready'; };

  /** 供自检/压测页注入外部解析好的模板（页面相对路径与游戏根目录不同时使用） */
  A.setTemplate = function (t) {
    if (!t || !t.skinnedMeshes || !t.skinnedMeshes.length) throw new Error('无效模板：缺少 SkinnedMesh');
    TPL = t; STATUS = 'ready'; ERR = '';
  };

  /* ---- 队伍色：按主导骨骼给顶点分区，生成 color attribute 与贴图相乘 ----
   * 不增加 draw call；每个 (队伍, 方案) 只生成一份 geometry，同队 Bot 共享。
   * 乘算色 1 = 保持原数码迷彩，向队伍色靠拢 = 染色。 */
  const TEAM_SCHEMES = ['none', 'tint', 'accent', 'body'];
  A.teamSchemes = TEAM_SCHEMES;
  const geoCache = {};

  function partOf(name) {
    if (/^(Hips|Spine|Spine01|Spine02)$/i.test(name)) return 'torso';
    if (/^(neck|Head|head_end|headfront)$/i.test(name)) return 'helmet';
    if (/^(Left|Right)(Shoulder|Arm)$/i.test(name)) return 'upperArm';
    if (/^(Left|Right)(ForeArm|Hand)$/i.test(name)) return 'arm';
    return 'legs';
  }
  /** 各方案按部位给出「向队伍色靠拢」的比例 t */
  function schemeT(scheme, part) {
    if (scheme === 1) return 0.18;                       // 整模低饱和
    if (scheme === 2) {                                  // 对齐现有角色：纯色留给臂章/盔带区
      if (part === 'upperArm') return 0.85;
      if (part === 'torso') return 0.22;
      if (part === 'helmet') return 0.10;
      return 0.05;
    }
    if (scheme === 3) {                                  // 明显主体色块
      if (part === 'torso' || part === 'upperArm') return 0.55;
      if (part === 'helmet' || part === 'arm') return 0.35;
      return 0.18;
    }
    return 0;
  }

  A.teamGeometry = function (team, scheme) {
    const key = team + '_' + scheme;
    if (geoCache[key]) return geoCache[key];
    if (!TPL || !TPL.skinnedMeshes.length) throw new Error('模板未就绪');
    if (scheme <= 0) { geoCache[key] = null; return null; }
    const g = TPL.skinnedMeshes[0].geometry.clone();
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    if (!si || !sw) throw new Error('缺少 skinIndex / skinWeight，无法分区染色');
    const boneNames = (TPL.skeletons[0] || { bones: [] }).bones.map((b) => partOf(b.name));
    const col = new Float32Array(si.count * 3);
    const white = new THREE.Color(0xffffff);
    const teamColor = new THREE.Color(TEAM_COLOR[team] || TEAM_COLOR[0]);
    const c = new THREE.Color();
    for (let i = 0; i < si.count; i++) {
      // 取权重最大的骨骼作为该顶点的部位归属
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) { bw = w; best = si.getComponent(i, k); }
      }
      c.copy(white).lerp(teamColor, schemeT(scheme, boneNames[best] || 'legs'));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geoCache[key] = g;
    return g;
  };

  /* ---- 另一套机制：重做队伍配色贴图 ----
   * 保留内嵌数码迷彩的明度斑块结构，把色相整体换成蓝灰 / 红棕，
   * 等于两队穿两套不同配色的作战服，而不是在原贴图上乘一层颜色（乘算会发暗发脏）。
   * 贴图异步解码完成后才可用；Model.update() 会在就绪后自动补上。 */
  const texCache = {};
  const TEAM_HUE = [0.60, 0.035]; // 蓝 / 红橙
  A.teamTexture = function (team) {
    if (texCache[team]) return texCache[team];
    const m = TPL && TPL.skinnedMeshes[0] && TPL.skinnedMeshes[0].material;
    const src = m && m.map;
    const img = src && src.image;
    if (!img || !img.complete || !img.width) return null; // 未解码完
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    let d;
    try { d = g.getImageData(0, 0, c.width, c.height); } catch (e) { return null; }
    const a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const r = a[i] / 255, gg = a[i + 1] / 255, b = a[i + 2] / 255;
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      const L = (mx + mn) / 2;
      const dl = mx - mn;
      let S = dl === 0 ? 0 : dl / (1 - Math.abs(2 * L - 1));
      const H = TEAM_HUE[team] + (L - 0.5) * 0.02;
      S = Math.min(0.46, S * 0.85 + 0.10);
      const c1 = (1 - Math.abs(2 * L - 1)) * S;
      const x = c1 * (1 - Math.abs((H * 6) % 2 - 1));
      const hp = H * 6;
      let r2 = 0, g2 = 0, b2 = 0;
      if (hp < 1) { r2 = c1; g2 = x; }
      else if (hp < 2) { r2 = x; g2 = c1; }
      else if (hp < 3) { g2 = c1; b2 = x; }
      else if (hp < 4) { g2 = x; b2 = c1; }
      else if (hp < 5) { r2 = x; b2 = c1; }
      else { r2 = c1; b2 = x; }
      const m2 = L - c1 / 2;
      a[i] = Math.round((r2 + m2) * 255);
      a[i + 1] = Math.round((g2 + m2) * 255);
      a[i + 2] = Math.round((b2 + m2) * 255);
    }
    g.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = src.flipY;
    t.wrapS = src.wrapS; t.wrapT = src.wrapT;
    texCache[team] = t;
    return t;
  };

  /* ---- 第三套机制：纯队伍色装备识别件（推荐方向，2026-12-12）----
   * 与「在原迷彩上乘颜色」不同，这是几何层面的独立队服识别件：背心前板、两条肩带、
   * 左右臂章、头盔带。做法是把若干基础几何的顶点烘到一个非索引 BufferGeometry，
   * 每个顶点带 skinIndex/skinWeight 指向对应骨骼，再用一个独立 SkinnedMesh 共享同一
   * Skeleton —— 因此识别件会随骨骼动画一起动，且整身只多 1 个 draw call（+1 阴影 pass）。
   *
   * 坐标依据（shots/glb-bone-probe.html 实测，GLB 场景空间 / idle bind pose）：
   *   身高 1.798m、正面 +Z；胸带 y[1.20,1.42] 正面 z≈+0.217；
   *   头部 y[1.55,1.80] x±0.122、z[-0.107,0.170]；Head 位于 (0,1.578,0.014)。
   *   已验证：position 直接用 GLB 世界坐标、skinWeight=1 时 applyBoneTransform 误差 0.0000
   *   （官方 GLTFLoader 用 bind(skeleton, identity)，bindMatrixInverse 抵消 mesh.matrixWorld）。 */
  const GEAR_BONES = { spine: 'Spine', larm: 'LeftArm', rarm: 'RightArm', head: 'Head' };
  A.gearBones = GEAR_BONES;
  const gearGeoCache = {}, gearMatCache = {};

  function mat4(x, y, z, rx, ry, rz, sx, sy, sz) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx || 1, sy || 1, sz || 1));
  }

  /** 识别件几何按队伍共享（几何本身与队伍色无关，颜色在材质里） */
  A.teamGearGeometry = function () {
    if (gearGeoCache.g) return gearGeoCache.g;
    if (!TPL || !TPL.skeletons.length) throw new Error('模板未就绪');
    const names = TPL.skeletons[0].bones.map((b) => b.name);
    const bi = {};
    for (const k in GEAR_BONES) bi[k] = names.indexOf(GEAR_BONES[k]);
    for (const k in bi) if (bi[k] < 0) throw new Error('缺少骨骼 ' + GEAR_BONES[k]);

    const P = [], N = [], SI = [], SW = [];
    let parts = 0;
    function add(geom, m, bone) {
      const g = geom.index ? geom.toNonIndexed() : geom;
      const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
      const nm = new THREE.Matrix3().getNormalMatrix(m);
      const v = new THREE.Vector3(), n = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z);
        SI.push(bone, 0, 0, 0); SW.push(1, 0, 0, 0);
      }
      parts++;
    }
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    /* 近景校准（2026-12-12，shots/tmp/team-gear-near.png）：
     * 初版 0.30×0.26 前板盖住枪、0.30 长肩带压到肩、1.665 水平盔环正好横过眼睛，
     * 故全部小件化，并把头盔识别件挪到盔侧，避免挡脸与「荧光头箍」。 */
    // 胸前识别板：只占胸口上部，不遮枪与弹匣袋
    add(box(0.20, 0.15, 0.026), mat4(0, 1.365, 0.218), bi.spine);
    // 两条短肩带
    add(box(0.042, 0.20, 0.030), mat4(-0.095, 1.395, 0.213), bi.spine);
    add(box(0.042, 0.20, 0.030), mat4(0.095, 1.395, 0.213), bi.spine);
    /* 背部识别件（用户要求正反面都能区分队伍）：贴在后背表面 z≈-0.229。
     * 与胸前板同高、同宽，色块在背面同样明显；两条竖向束带连到肩部，侧面也可见。 */
    add(box(0.20, 0.15, 0.026), mat4(0, 1.365, -0.222), bi.spine);
    add(box(0.042, 0.20, 0.030), mat4(-0.095, 1.395, -0.216), bi.spine);
    add(box(0.042, 0.20, 0.030), mat4(0.095, 1.395, -0.216), bi.spine);
    // 左右臂章：贴在上臂外侧，挂 LeftArm / RightArm 骨骼随摆臂移动
    add(box(0.085, 0.085, 0.022), mat4(0.230, 1.345, 0.070), bi.larm);
    add(box(0.085, 0.085, 0.022), mat4(-0.235, 1.345, 0.070), bi.rarm);
    // 盔侧识别贴片（两侧），不绕头、不挡脸
    add(box(0.022, 0.055, 0.065), mat4(0.112, 1.695, 0.035), bi.head);
    add(box(0.022, 0.055, 0.065), mat4(-0.112, 1.695, 0.035), bi.head);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(SI), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(SW), 4));
    g.computeBoundingSphere();
    gearGeoCache.g = g;
    gearGeoCache.info = { parts: parts, vertices: P.length / 3, triangles: P.length / 9, bones: bi };
    return g;
  };

  A.teamGearMaterial = function (team) {
    if (gearMatCache[team]) return gearMatCache[team];
    const m = new THREE.MeshStandardMaterial({
      color: TEAM_COLOR[team] || TEAM_COLOR[0],
      roughness: 0.92, metalness: 0, side: THREE.DoubleSide,
    });
    gearMatCache[team] = m;
    return m;
  };

  A.teamGearInfo = function () {
    if (!gearGeoCache.info) return null;
    return gearGeoCache.info;
  };

  /* ---- 持枪 IK ----
   * 原模型只有走/跑两条动画，双臂自然下垂摆动，枪只是挂在 root 上 → 枪悬浮、手不握枪。
   * 这里在每帧 mixer.update() 之后，用两关节解析 IK 覆盖左右臂 4 根骨骼的 local quaternion：
   * 目标点 = 枪局部坐标里的握把(R) / 护木(L) 两点，随枪一起走；
   * 肘部弯向身体外侧偏下（pole），得到自然「端枪」姿态，且腿部步态动画不受影响。 */
  const IK_BONES = {
    rUpper: 'RightArm', rLower: 'RightForeArm', rHand: 'RightHand',
    lUpper: 'LeftArm', lLower: 'LeftForeArm', lHand: 'LeftHand',
  };
  const _ik = {
    S: new THREE.Vector3(), C: new THREE.Vector3(), E: new THREE.Vector3(), T: new THREE.Vector3(),
    pole: new THREE.Vector3(), dir: new THREE.Vector3(), cur: new THREE.Vector3(),
    q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(),
    dq: new THREE.Quaternion(), scale: new THREE.Vector3(),
  };
  // 肘弯方向（root 局部，+X 为角色左）：持枪时双肘向下、略外张
  const _POLE_R = new THREE.Vector3(-0.55, -1.0, 0.20).normalize();
  const _POLE_L = new THREE.Vector3(0.55, -1.0, 0.20).normalize();

  /** 把骨骼 b 旋转，使其子骨 child 的世界位置指向目标点 target。
   * 做法：用「当前 S→child 方向」旋到「目标 S→target 方向」得到世界增量四元数，
   * 左乘到骨骼当前世界四元数上，再换回 local。不依赖骨骼局部轴的约定。 */
  function aimBone(b, child, target) {
    b.getWorldPosition(_ik.S);
    child.getWorldPosition(_ik.C);
    _ik.cur.subVectors(_ik.C, _ik.S).normalize();
    _ik.dir.subVectors(target, _ik.S).normalize();
    if (_ik.cur.lengthSq() < 1e-8 || _ik.dir.lengthSq() < 1e-8) return;
    _ik.dq.setFromUnitVectors(_ik.cur, _ik.dir);
    b.getWorldQuaternion(_ik.qw);
    _ik.q.copy(_ik.dq).multiply(_ik.qw);       // 新世界四元数
    b.parent.getWorldQuaternion(_ik.qp);
    _ik.qp.invert();
    b.quaternion.copy(_ik.qp.multiply(_ik.q)); // 换回 local
    b.updateMatrixWorld(true);
  }

  /** 两关节 IK：upper/lower/hand 为一条臂的三根骨；T=手目标世界点；poleLocal=肘弯方向（root 局部）。
   * 骨长按当前世界缩放折算。腿部动画照常播放，只覆盖手臂。 */
  function solveArm(upper, lower, hand, T, poleLocal, rootQuat) {
    upper.getWorldPosition(_ik.S);
    upper.getWorldScale(_ik.scale);
    const s = _ik.scale.x || 1;
    const u = lower.position.length() * s; // 上臂长
    const f = hand.position.length() * s;  // 前臂长
    let d = _ik.dir.subVectors(T, _ik.S).length();
    const maxD = (u + f) * 0.995, minD = Math.abs(u - f) + 0.005;
    d = Math.max(minD, Math.min(maxD, d));
    _ik.dir.normalize();
    const a = (u * u - f * f + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, u * u - a * a));
    // pole 从 root 局部旋到世界，再去掉在 S→T 上的投影 → 垂直弯肘方向
    _ik.pole.copy(poleLocal).applyQuaternion(rootQuat);
    _ik.pole.addScaledVector(_ik.dir, -_ik.pole.dot(_ik.dir)).normalize();
    _ik.E.copy(_ik.S).addScaledVector(_ik.dir, a).addScaledVector(_ik.pole, h);
    aimBone(upper, lower, _ik.E);
    lower.getWorldPosition(_ik.E);
    aimBone(lower, hand, T);
  }

  /** 同步取二进制：document 上下文的同步 XHR 不允许设 responseType，
   * 用 x-user-defined 覆盖 MIME 后从 responseText 逐字节还原 ArrayBuffer。 */
  A.loadBuffer = function (url) {
    const x = new XMLHttpRequest();
    x.open('GET', url, false);
    x.overrideMimeType('text/plain; charset=x-user-defined');
    x.send();
    if (x.status !== 200 && x.status !== 0) throw new Error('HTTP ' + x.status);
    const s = x.responseText;
    if (!s || s.length < 1000) throw new Error('空响应 / ' + (s && s.length));
    const buf = new ArrayBuffer(s.length);
    const v = new Uint8Array(buf);
    for (let i = 0; i < s.length; i++) v[i] = s.charCodeAt(i) & 0xff;
    return buf;
  };

  /* 同步加载：只在开关打开时执行，避免异步竞态与 file:// 下 fetch 失败的不确定性。
   * file:// 下 XHR 会抛错 → STATUS=error → 自动回退，不影响正常游戏。 */
  function init() {
    if (!actorRequested()) return;
    STATUS = 'error';
    try {
      TPL = GL.parse(A.loadBuffer(MODEL_URL));
      if (!TPL.skinnedMeshes.length || !TPL.animations.length) throw new Error('模板缺少骨骼或动画');
      STATUS = 'ready';
    } catch (e) {
      ERR = String(e && (e.stack || e.message) || e).slice(0, 400);
      console.warn('[FPS.GLBActor] 模板加载失败，回退程序化角色：' + ERR);
    }
  }

  function nameTag(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(28, 10, 200, 44);
    g.fillStyle = color; g.fillRect(28, 10, 6, 44);
    g.font = 'bold 28px "Microsoft YaHei", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 134, 33);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.2, 0.3, 1); sp.position.y = 2.08;
    return sp;
  }

  /** 与 CharacterModel 同接口；几何/贴图共享，材质逐实例克隆以便 flash/受击染色互不影响 */
  function Model(team, name, showTag, opts) {
    this.team = team;
    this.root = new THREE.Group();
    this.tilt = new THREE.Group();
    this.root.add(this.tilt);

    this.content = GL.cloneSkinned(TPL.scene);
    this.content.scale.setScalar(CFG.scale);
    this.content.rotation.y = CFG.yaw;
    this.content.position.y = CFG.yOffset;
    this.tilt.add(this.content);

    this.mats = [];
    this.content.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      o.material = o.material.clone();
      this.mats.push(o.material);
      o.castShadow = true;
      o.receiveShadow = true;
    });
    /* 队伍色：顶点色分区（默认）或重做配色贴图（?gtex=1），两者互斥不叠加 */
    const useTex = (opts && opts.teamTex != null) ? opts.teamTex : CFG.teamTex;
    const scheme = useTex ? 0 : ((opts && opts.scheme != null) ? opts.scheme : CFG.teamScheme);
    const tg = A.teamGeometry(team, scheme);
    if (tg) this.content.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      o.geometry = tg;
      o.material.vertexColors = true;
      o.material.needsUpdate = true;
    });
    this.teamScheme = scheme;
    if (useTex) {
      const t = A.teamTexture(team);
      if (t) this._applyTeamTex(t);
      else this._texPending = true; // 贴图异步解码，update() 里补
    }
    /* 装备识别件：独立 SkinnedMesh，共享本实例重绑定后的骨架（bind 单位阵） */
    this.gear = null;
    this.gearMat = null;
    const useGear = (opts && opts.teamGear != null) ? opts.teamGear : CFG.teamGear;
    if (useGear) {
      let skel = null;
      this.content.traverse((o) => { if (!skel && o.isSkinnedMesh) skel = o.skeleton; });
      if (skel) {
        // 材质逐实例克隆：flash/受击染色互不影响；geometry 仍全队共享
        this.gear = new THREE.SkinnedMesh(A.teamGearGeometry(), A.teamGearMaterial(team).clone());
        this.gear.name = 'TeamGear';
        this.content.add(this.gear);
        this.gear.updateWorldMatrix(true, false);
        this.gear.bind(skel, new THREE.Matrix4());
        this.gear.castShadow = true;
        this.gear.receiveShadow = true;
        this.gearMat = this.gear.material;
      }
    }

    this.mixer = new THREE.AnimationMixer(this.content);
    this.actions = {};
    TPL.animations.forEach((clip) => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.setEffectiveWeight(0);
      this.actions[clip.name.toLowerCase()] = a;
    });
    this.walk = this.actions.walk || null;
    this.run = this.actions.run || null;
    this.state = 'idle';
    this.phase = 0;

    /* 枪械：复用现有真实 GLB 枪模；挂点参数待与骨骼手部位置校准 */
    this.gun = new THREE.Group();
    this.gun.position.set(0, CFG.gunY, CFG.gunZ);
    this.root.add(this.gun);
    this.muzzle = new THREE.Object3D();
    this.gun.add(this.muzzle);

    /* 持枪 IK：从本实例重绑定后的骨骼里取左右臂，目标点挂在 gun 组上随枪移动 */
    this.bones = {};
    this.content.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.gripR = new THREE.Object3D();
    this.gripL = new THREE.Object3D();
    // 枪臂坐标：this.gun 组无旋转，+Z 为角色正前方。握把在原点略下，护木在 +Z 前方。
    this.gripR.position.set(0, -0.045, 0.02);
    this.gripL.position.set(0, -0.030, 0.18);
    this.gun.add(this.gripR);
    this.gun.add(this.gripL);
    this.handTargetR = new THREE.Vector3();
    this.handTargetL = new THREE.Vector3();

    this.tag = null;
    if (showTag) {
      this.tag = nameTag(name, team === 0 ? '#4d9bff' : '#ff5a48');
      this.root.add(this.tag);
    }
    /* 临时敌我识别：头顶队伍色小球。共享材质不可直接染色，故用独立标记，待替换为正式方案 */
    this.mark = null;
    if (team === 0 || team === 1) {
      this.mark = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 6),
        new THREE.MeshBasicMaterial({ color: TEAM_COLOR[team] })
      );
      this.mark.position.y = 1.98;
      this.root.add(this.mark);
    }

    this.flashV = 0;
    this.flinchV = 0;
    this.dead = false;
    this.deathT = 0;
    this.disposed = false;
    this.setWeapon('ak47');
  }
  A.Model = Model;

  /* ---- 第一人称手臂：从同一具 GLB 士兵按骨骼权重抽出双臂，复用真实袖子/手套/手指 ----
   * 原来第一人称是两根等粗圆柱 + 方盒手掌，观感很假。这里不新增美术资产：
   * 用与 Bot 完全相同的蒙皮网格（只保留上臂/前臂/手骨骼权重 > 0.55 的三角形），
   * 共享其骨架与材质，再用本文件已有的持枪 IK 让双手锁在 VM 枪的握把/护木上。 */
  let armGeoCache = null;
  A.armGeometry = function (skel) {
    if (armGeoCache) return armGeoCache;
    if (!TPL || !TPL.skeletons.length || !TPL.skinnedMeshes.length) throw new Error('模板未就绪');
    const src = TPL.skinnedMeshes[0].geometry;
    const si = src.getAttribute('skinIndex'), sw = src.getAttribute('skinWeight');
    if (!si || !sw || !src.index) throw new Error('源网格缺少蒙皮属性或索引');
    const bones = (skel && skel.bones) || TPL.skeletons[0].bones;
    if (bones[0]) bones[0].updateWorldMatrix(true, true);
    const wp = bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
    // 用原始（已 sanitize 冒号的）骨骼名，不能用 partOf()——它把 LeftArm 映射成 upperArm 了
    const san = (s) => (THREE.PropertyBinding && THREE.PropertyBinding.sanitizeNodeName)
      ? THREE.PropertyBinding.sanitizeNodeName(s) : s;
    const names = bones.map((b) => san(b.name));
    const keep = new Set();
    // 第一人称只保留手（含手套/短袖口）；前臂在贴近镜头时会被放大成迷彩团并盖住枪。
    ['LeftHand', 'RightHand'].forEach((n) => {
      const i = names.indexOf(n);
      if (i >= 0) keep.add(i);
    });
    if (keep.size < 2) throw new Error('模板缺少手骨骼');
    // 只按权重会把胸甲/肩带也吸进来（它们常绑在 Arm 骨上）。再按「到骨骼段的距离」过滤。
    const segs = [];
    ['LeftHand', 'RightHand'].forEach((n) => {
      const i = names.indexOf(n); if (i < 0) return;
      const pi = bones[i].parent ? bones.indexOf(bones[i].parent) : -1;
      if (pi < 0) return;
      // 以手掌骨为起点，沿手腕向前臂方向取一小段做短袖口
      const dir = new THREE.Vector3().subVectors(wp[i], wp[pi]).normalize();
      segs.push({ a: wp[i], b: wp[i].clone().addScaledVector(dir, 0.055), r: 0.125 });
    });
    const srcPos = src.getAttribute('position');
    const _ab = new THREE.Vector3(), _ap = new THREE.Vector3(), _v = new THREE.Vector3(), _pt = new THREE.Vector3();
    const near = new Uint8Array(si.count);
    for (let i = 0; i < si.count; i++) {
      let wsum = 0;
      for (let k = 0; k < 4; k++) if (keep.has(si.getComponent(i, k))) wsum += sw.getComponent(i, k);
      if (wsum <= 0.6) continue;
      _v.fromBufferAttribute(srcPos, i);
      for (let s = 0; s < segs.length; s++) {
        const sg = segs[s];
        _ab.subVectors(sg.b, sg.a);
        const len2 = _ab.lengthSq();
        const t = len2 > 1e-9 ? Math.max(0, Math.min(1, _ap.subVectors(_v, sg.a).dot(_ab) / len2)) : 0;
        _pt.copy(sg.a).addScaledVector(_ab, t);
        if (_v.distanceTo(_pt) < sg.r) { near[i] = 1; break; }
      }
    }
    const idx = src.index, tri = [];
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (near[a] && near[b] && near[c]) tri.push(a, b, c);
    }
    if (!tri.length) throw new Error('抽不到手臂三角形');
    const out = new THREE.BufferGeometry();
    Object.keys(src.attributes).forEach((k) => {
      const att = src.attributes[k];
      const arr = new Float32Array(tri.length * att.itemSize);
      for (let i = 0; i < tri.length; i++) {
        const s = tri[i] * att.itemSize, d = i * att.itemSize;
        for (let j = 0; j < att.itemSize; j++) arr[d + j] = att.array[s + j];
      }
      out.setAttribute(k, new THREE.BufferAttribute(arr, att.itemSize));
    });
    out.computeBoundingSphere();
    armGeoCache = out;
    return out;
  };

  /** 造一具「只显示双臂」的角色实例，供第一人称视角使用；失败返回 null 由调用方回退。 */
  A.buildViewArms = function (team) {
    if (STATUS !== 'ready') return null;
    const m = new A.Model(team || 0, '', false, { scheme: 0, teamGear: false, teamTex: false });
    let body = null;
    m.content.traverse((o) => { if (!body && o.isSkinnedMesh) body = o; });
    if (!body) { m.dispose(); return null; }
    let arms;
    try {
      arms = new THREE.SkinnedMesh(A.armGeometry(body.skeleton), body.material);
    } catch (e) { m.dispose(); return null; }
    arms.name = 'ViewArms';
    m.content.add(arms);
    arms.updateWorldMatrix(true, false);
    arms.bind(body.skeleton, new THREE.Matrix4());
    arms.frustumCulled = false;
    body.visible = false;              // 身体不渲染，但骨架要留在场景图里驱动手臂
    if (m.gear) m.gear.visible = false;
    if (m.mark) m.mark.visible = false;
    m.gun.visible = false;             // 枪的 transform 仍作为 IK 目标，但不渲染（VM 已有真枪）
    /* 短袖口：只补手腕到前臂的一小截深色袖管，避免真手悬空；
     * 骨骼局部 +Y 指向子骨（手），故袖口沿 local +Y 摆放。 */
    const cuffMat = new THREE.MeshStandardMaterial({ color: 0x303a34, roughness: 0.96, metalness: 0 });
    m.cuffs = [];
    ['LeftForeArm', 'RightForeArm'].forEach((n) => {
      const b = m.bones[n];
      if (!b) return;
      const len = b.children.find((c) => c.isBone) ? b.children.find((c) => c.isBone).position.length() : 0.26;
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.058, 0.13, 10, 1, true), cuffMat);
      cuff.position.y = Math.max(0.08, len - 0.075);
      cuff.rotation.x = 0;
      b.add(cuff);
      m.cuffs.push(cuff);
    });
    return m;
  };

  Model.prototype._applyTeamTex = function (t) {
    for (let i = 0; i < this.mats.length; i++) {
      this.mats[i].map = t;
      this.mats[i].needsUpdate = true;
    }
  };

  Model.prototype.setWeapon = function (id) {
    const g = this.gun;
    for (let i = g.children.length - 1; i >= 0; i--) {
      const old = g.children[i];
      if (old === this.muzzle || old === this.gripR || old === this.gripL) continue;
      g.remove(old);
    }
    const gun = FPS.Guns.instantiate(id);
    if (!gun) return;
    gun.group.rotation.y = Math.PI; // 枪模默认朝 -Z，角色本地 +Z 为正前方
    g.add(gun.group);
    this.muzzle.position.set(-gun.muzzle.x, gun.muzzle.y, -gun.muzzle.z);
  };

  /** 骨骼动画接管手臂，保留空实现以兼容接口 */
  Model.prototype.applyHold = function () {};

  Model.prototype.setInfected = function (on) {
    for (let i = 0; i < this.mats.length; i++) {
      this.mats[i].color.setHex(on ? 0x8a5a48 : 0xffffff);
    }
    this.setWeapon(on ? 'infected' : 'ak47');
  };

  Model.prototype.dispose = function () {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.content);
    for (let i = 0; i < this.mats.length; i++) this.mats[i].dispose();
    if (this.gearMat) this.gearMat.dispose(); // 逐实例克隆的队伍色材质；共享 geometry 不 dispose
    if (this.tag) {
      if (this.tag.material.map) this.tag.material.map.dispose();
      this.tag.material.dispose();
    }
    if (this.mark) { this.mark.geometry.dispose(); this.mark.material.dispose(); }
    if (this.root.parent) this.root.parent.remove(this.root);
  };

  /** 只有 run / walk 两段 clip：静止时把 walk 停在第 0 帧保持站姿，避免回到 bind pose */
  Model.prototype._anim = function (state) {
    if (state === this.state) return;
    this.state = state;
    const idle = state === 'idle';
    const target = (state === 'run' ? this.run : this.walk) || this.walk || this.run;
    Object.keys(this.actions).forEach((k) => {
      const a = this.actions[k];
      const w = (a === target ? 1 : 0);
      a.setEffectiveWeight(w);
      a.paused = idle && a === target;
      a.timeScale = state === 'run' ? 1 : 1;
    });
    if (idle && target) target.time = 0;
  };

  Model.prototype.update = function (dt, speed, pitch) {
    if (this._texPending) {
      const t = A.teamTexture(this.team);
      if (t) { this._applyTeamTex(t); this._texPending = false; }
    }
    if (this.flashV > 0) {
      this.flashV = Math.max(0, this.flashV - dt * 9);
      const f = this.flashV * 0.85;
      for (let i = 0; i < this.mats.length; i++) this.mats[i].emissive.setScalar(f);
      if (this.gearMat) this.gearMat.emissive.setScalar(f);
    }
    if (this.flinchV !== 0) {
      this.flinchV = U.damp(this.flinchV, 0, 12, dt);
      if (Math.abs(this.flinchV) < 0.002) this.flinchV = 0;
      this.tilt.rotation.z = this.flinchV;
    }
    if (this.dead) {
      this.deathT = Math.min(1, this.deathT + dt * 3.2);
      const e = 1 - (1 - this.deathT) * (1 - this.deathT);
      this.tilt.rotation.x = -e * 1.5;
      this.tilt.position.y = e * 0.16;
      return;
    }
    const k = Math.min(1, speed / 4.5);
    this._anim(k > 0.6 ? 'run' : k > 0.05 ? 'walk' : 'idle');
    this.mixer.update(dt);
    /* 动画跑完后覆盖双臂：腿照样走/跑，手固定在枪的握把/护木上。
     * renderer 每帧会 updateMatrixWorld 并 skeleton.update()，这里改 local quaternion 即可生效。 */
    if (CFG.hold && this.bones[IK_BONES.rUpper]) {
      this.root.updateWorldMatrix(true, true);
      this.gripR.getWorldPosition(this.handTargetR);
      this.gripL.getWorldPosition(this.handTargetL);
      this.root.getWorldQuaternion(_ik.q);
      solveArm(this.bones[IK_BONES.rUpper], this.bones[IK_BONES.rLower], this.bones[IK_BONES.rHand],
        this.handTargetR, _POLE_R, _ik.q);
      solveArm(this.bones[IK_BONES.lUpper], this.bones[IK_BONES.lLower], this.bones[IK_BONES.lHand],
        this.handTargetL, _POLE_L, _ik.q);
    }
  };

  Model.prototype.flash = function () { this.flashV = 1; };
  Model.prototype.flinch = function () { this.flinchV = (Math.random() < 0.5 ? -1 : 1) * U.rand(0.25, 0.45); };
  Model.prototype.die = function () {
    this.dead = true; this.deathT = 0;
    this.mixer.stopAllAction();
  };
  Model.prototype.revive = function () {
    this.dead = false; this.deathT = 0;
    this.tilt.rotation.x = 0; this.tilt.rotation.z = 0; this.tilt.position.y = 0;
    this.flinchV = 0; this.flashV = 0;
    for (let i = 0; i < this.mats.length; i++) this.mats[i].emissive.setScalar(0);
    if (this.gearMat) this.gearMat.emissive.setScalar(0);
    this.state = '';
    Object.keys(this.actions).forEach((k) => { this.actions[k].reset().play(); this.actions[k].setEffectiveWeight(0); });
  };
  Model.prototype.sync = function (c) {
    this.root.position.copy(c.pos);
    this.root.rotation.y = c.yaw + Math.PI;
  };
  Model.prototype.muzzleWorld = function (out) {
    this.root.updateWorldMatrix(true, true);
    return this.muzzle.getWorldPosition(out);
  };

  init();
})();
