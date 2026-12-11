# 项目文档（AI 速查）

> **用途**：让后续 AI / 开发者不必全盘扫描代码即可定位模块、理解依赖、找到改动入口。
> **准确性**：本文档基于 commit `efc90cc` 的实际代码核对生成，函数名、行号均已验证。
> **待办事项**：全部集中在 [`TODO.md`](./TODO.md)，本文档不重复记录待办。

---

## 目录

- [1. 项目概览](#1-项目概览)
- [2. 目录与文件清单](#2-目录与文件清单)
- [3. 运行方式与启动链路](#3-运行方式与启动链路)
- [4. 模块划分与职责](#4-模块划分与职责)
- [5. 依赖关系](#5-依赖关系)
- [6. 关键调用入口](#6-关键调用入口)
- [7. 核心数据结构与约定](#7-核心数据结构与约定)
- [8. 按主题快速检索](#8-按主题快速检索)
- [9. 注意事项与坑](#9-注意事项与坑)
- [10. 常见改动指南](#10-常见改动指南)

---

## 1. 项目概览

| 项目 | 值 |
| --- | --- |
| 类型 | 浏览器第一人称射击游戏（FPS） |
| 渲染库 | Three.js **r187**（`vendor/three.min.js`，861KB，本地内置，无 CDN） |
| 构建 | **无**。纯静态 HTML + 14 个按序加载的 `<script>`，无打包/无 npm |
| 代码量 | 8235 行（`src/*.js` 7754 行 + `index.html` 481 行） |
| 资源 | 场景/音效程序化生成；枪械为内嵌 GLB（fc-weapons，CC0/CC BY，见 docs/ASSET_CREDITS.md）|
| 命名空间 | 全局单例 `window.FPS`，各模块以 IIFE 挂载子对象 |
| 语言 | 原生 ES2020+ JavaScript（非模块），注释为中文 |

**规模**：6 张地图 / 5 种模式 / 10 把武器 / 4 档画质 / 3 档 AI 难度。

**地图**（`FPS.MAPS`，定义于 `src/maps.js:936`）：
`ship` 运输船（`map.js`）、`desert` 沙漠仓库、`night` 夜间港区、`ring` 环形雷达站、`canyon` 峡谷矿道、`plant` 装配厂房。

**模式**（`FPS.MODES`，定义于 `src/config.js:234`）：
`respawn` 团队竞技、`combat` 竞技模式（歼灭）、`ffa` 个人竞技、`survival` 生存模式（波次）、`bomb` 爆破模式（C4 回合制）。

**武器**（`FPS.WEAPONS`，定义于 `src/config.js:59`）：
`ak47` `m4a1` `mp5` `awm`（初始自带）· `g18` `m870` `vector` `mk14` `m249` `svd`（需金币解锁）。

---

## 2. 目录与文件清单

```
gun game/
├── index.html          481 行  页面骨架 + 全部 CSS（内联）+ 14 个 script 标签
├── src/
│   ├── config.js       295 行  全局命名空间、工具函数、全部可调参数（无逻辑）
│   ├── store.js        131 行  玩家存档：金币/已解锁武器/背包（localStorage）
│   ├── gfx.js         1164 行  程序化 PBR 贴图、材质、天空、枪械与手臂模型（含 GLB 优先回退）
│   ├── glb.js         轻量 GLB 解析器（内嵌贴图，无需 GLTFLoader / fetch）
│   ├── gunassets.js   内嵌 GLB 枪模（约 21 MB，13 个唯一模型）
│   ├── guns.js        武器 id → fc-weapons 模型映射、模板缓存与实例化
│   ├── armory.js      军械库详情面板的独立 WebGL 3D 预览
│   ├── audio.js        274 行  WebAudio 实时合成音效（无音频文件）
│   ├── map.js          554 行  「运输船」地图 + 地图构建工具
│   ├── maps.js        1016 行  Builder 工具类 + 其余 5 张地图 + 地图注册表
│   ├── physics.js      463 行  碰撞、射线检测、A* 寻路网格
│   ├── effects.js      495 行  曳光弹、枪口火光、粒子、弹孔、弹壳、镜头震动
│   ├── actor.js        452 行  Combatant（玩家与 AI 共用数据）+ 第三人称角色模型
│   ├── weapons.js      389 行  玩家武器系统：背包、切换、后坐力、开镜、第一人称枪模
│   ├── player.js       149 行  玩家第一人称移动与视角
│   ├── ai.js           533 行  Bot：感知、寻路、交战、射击、受击反应
│   ├── hud.js          462 行  HUD：准星、命中反馈、击杀信息、雷达、计分、结算
│   └── game.js        1377 行  对局主流程：渲染管线、输入、菜单、伤害结算、胜负、主循环
├── vendor/
│   └── three.min.js            Three.js r187 压缩版（唯一第三方依赖）
├── docs/
│   ├── ARCHITECTURE.md         本文档
│   └── TODO.md                 待办事项（唯一集中处）
├── releases/                   打包发布产物（未纳入 git）
├── shots/                      截图（未纳入 git）
└── .worktrees/modes/           废弃 worktree，停在 efc90cc（与 master 同一 commit）
```

---

## 3. 运行方式与启动链路

### 运行
直接用浏览器打开 `index.html`（`file://` 即可，无需服务器、无需构建）。

### 调试入口
- `index.html?q=low|medium|high|ultra` — URL 参数强制画质档位（`game.js:292`）。
- `index.html?debug` — 暴露 `window.FPS_DEBUG`（`game.js:1355`），含 `state` / `mode` / `cfg` / `G` / `input` / `startMatch()` / `endMatch()` / `advance(seconds, step)`。
  `advance()` **不渲染**地快进模拟时间，用于自动化验证各模式的开始/结束/重开边界。

### 启动链路
```
DOMContentLoaded
  └─> FPS.Game.init()                      game.js:290
       ├─ WebGLRenderer + Scene + Camera + DirectionalLight(sun)
       ├─ FPS.Effects.init(scene)          effects.js:204
       ├─ new FPS.Weapons(G)               weapons.js:20
       ├─ loadMap(cfg.map)                 game.js:235
       │    ├─ FPS.Gfx.buildSky()          gfx.js:1072
       │    ├─ FPS.Gfx.buildEnvironment()  gfx.js:1153  (PMREM 环境贴图)
       │    ├─ def.build({...})            map.js:113 / maps.js
       │    └─ FPS.Nav.build(colliders, bounds, 0.5, 0.45)   physics.js:242
       ├─ FPS.HUD.init(G)                  hud.js:22
       ├─ new FPS.Player(G)                player.js:10
       ├─ bindUI() / bindInput()
       ├─ applyQuality()                   game.js:276  (含 buildComposer)
       └─ requestAnimationFrame(loop)      game.js:1333
```

### 主循环（`game.js:1333` `loop(t)`）
`dt` 被夹在 `[0, 0.033]`。按 `state` 分支：
- `'playing'` → `update(dt)`（`game.js:1204`）
- `'menu'` → 镜头环绕当前地图 + `G.map.update()` + `E.update()`
- `'paused'` → **不更新也不渲染**；`'ended'` → 不更新但仍调用 `render()`

`render()` 末尾统一走 `composer.render()`（`game.js:1317`）。

### 状态机
`state` 取值（`game.js:18`）：`'menu' | 'playing' | 'paused' | 'ended'`。

---

## 4. 模块划分与职责

按加载顺序。**所有模块都是 IIFE，通过 `window.FPS` 互相访问，因此后加载的模块可引用先加载的，反之不行。**

### 4.1 `config.js` — 配置与工具（无依赖）
- `FPS.U`：工具函数 `clamp` `lerp` `rand` `randInt` `pick` `sign` `damp` `wrapAngle` `turnToward` `dist2D` `fmtTime`。
- 全部可调参数：`FPS.PLAYER`（移动/视角/下蹲）、`FPS.WEAPONS` / `FPS.WEAPON_ORDER` / `FPS.BAG_SLOTS`、`FPS.ECONOMY`、`FPS.RULES`、`FPS.MODES` / `FPS.MODE_RULES`、`FPS.TIME_OPTIONS`、`FPS.RESPAWN_OPTIONS`、`FPS.DEFAULTS`、`FPS.DIFFICULTY`、`FPS.BOT_NAMES`。
- `FPS.modeDetails(id)`：从 `MODE_RULES` / `INFECTION_RULES` 派生菜单配置适用性（`configs.time/respawn/people` 的 `level` 为 `on`/`partial`/`off` 与原因文案）和该模式的专属规则摘要（`rules` 数组）。菜单标注与点击拦截共用此函数；改规则数值会同步反映到界面，无需另改文案。
- 约定：`FPS.TEAM_BLUE = 0`、`FPS.TEAM_RED = 1`。
- **改数值只改这里**，不要散落到逻辑文件。

### 4.2 `store.js` — 玩家存档
- localStorage key：`fps.profile.v1`；不可用时退化为内存存档（`S.persisted()` 可查）。
- 接口：`S.get()` `S.coins()` `S.owns(id)` `S.bag()` `S.persisted()` `S.addCoins(n)` `S.buy(id)` `S.setSlot(i, id)` `S.recordMatch(kills, won)`。
- 存档 key `fps.profile.v1` 存金币/解锁/背包；另有 `fps.settings.v1` 存对局设置（画质、地图、模式、人数、难度、复活、灵敏度、音量）。

### 4.3 `gfx.js` — 图形资源工厂（最大的模块）
- 缓存机制：模块内 `cache` + `cached(key, fn)`；`G.tex` / `G.canvas` 是带缓存的贴图/画布工厂。
- 程序化贴图集（`G.pbr(set, opt)` 组合成 PBR 材质，**每次调用都 new 材质，不走缓存**）：
  `deckSet` `hullSet` `whiteSet` `crateSet` `concreteSet` `sandSet` `corrugatedSet`、`G.containerMats(hex)`、`G.logoTexture` `G.hazardTexture` `G.waterNormal` `G.fabric()`。
- 几何工具：`G.boxGeo` `G.rboxGeo` `G.rbox` `G.cylZ` `G.capsule` `G.containerGeo`。
- 模型：`G.buildGun(id, lod)`（lod 1 = 第一人称高精度，lod 0 = 第三人称简化）、`G.buildArms(handZ)`、`G.buildC4()`、`G.buildSiteMarker(radius)`。
- 天空与环境：`G.SKY_PRESETS` / `G.SKY_GLSL` / `G.skyUniforms` / `G.buildSky(sunDir, preset)` / `G.buildEnvironment(renderer, sky)`。
- 其他：`G.setAnisotropy`、`G.normalFromHeight`、`G.hash2`、`G.fbm`、`G.gunMats`。
- `G.buildGun` 优先返回 `FPS.Guns.instantiate(id, lod)` 的真实 GLB 枪模；无映射时回退 `G.buildGunProcedural`（旧程序化实现保留）。

### 4.3.1 `glb.js` / `gunassets.js` / `guns.js` — 枪械资产
- `FPS.GLB.parse(ArrayBuffer)` 解析 glTF 2.0 子集（静态网格 + PBR 贴图 + 节点层级），贴图以 data URI 内嵌，无需 `GLTFLoader`、ESM 或 HTTP，因此 `file://` 双击可用。
- 材质支持：baseColor / metallicRoughness / normal / occlusion（AO）/ emissive + `KHR_materials_emissive_strength`，以及 alphaMode（MASK/BLEND）、`TEXCOORD_1`、`COLOR_0` 顶点色。**emissive 必须按「factor × 贴图」处理**：若只应用 `emissiveFactor`（不少 Sketchfab 模型写 `[1,1,1]`）而不加载那张近乎全黑的 `emissiveTexture`，整把枪会被烧成纯白（曾影响 M870/SPAS12、MP5/Vector/UMP45、Deagle）。
- `FPS.GunAssets` 是 13 个唯一 GLB 的 base64；`FPS.Guns.MODEL_MAP` 把 26 把游戏武器映射到这些模型，多把枪共用同一模型以控制体积。
- `FPS.Guns.instantiate()` 返回与原 `buildGun` 相同的 `{ group, muzzle, mag, handZ }` 契约；`body/magazine/bolt` 节点保留，换弹与枪口火光接口不变。
- 素材授权见 `docs/ASSET_CREDITS.md`（CC0 + CC BY 4.0，需保留署名）。

### 4.3.2 `armory.js` — 军械库 3D 预览
- `FPS.ArmoryPreview.init(canvas)` / `show(id)` / `setActive(on)`；独立 WebGLRenderer，展示旋转的选中枪模。
- 只在军械库页面激活，返回主菜单时停止渲染。

### 4.4 `audio.js` — 音效
- 全部 WebAudio 实时合成。`A.init()` 需在用户手势后调用（`AudioContext` 限制）。
- 接口：`A.init()` `A.setListener(x, y, z, yaw)` `A.play(name, vol, pitch)` `A.playAt(name, x, y, z, vol)`（带空间衰减）。
- 主音量默认 0.7，可由 `A.setVolume(v)` 调整，菜单有滑块并持久化到 `fps.settings.v1`。

### 4.5 `map.js` — 运输船地图 + 构建工具
- `FPS.Map.DECK`：可活动甲板范围 `{ x0:-31, x1:31, z0:-12.5, z1:12.5 }`。
- `FPS.Map.build(opt)`（`map.js:113`）：`opt = { sunDir, fogColor, fogDensity, sky }`。
- 内部 `addCollider(x0,y0,z0,x1,y1,z1, kind, extra)` 生成轴对齐盒体碰撞体；`extra.noBullet` 表示不挡子弹（常用于边界墙 `'bound'`）。
- `detail` 组：低画质档位可整体隐藏的装饰物。

### 4.6 `maps.js` — Builder + 其余 5 张地图 + 注册表
- 内部 `Builder` 类（`new Builder()`）提供 `group` / `colliders` / `radarRects` / `detail` 及 `crate()` / `barrel()` / `crateMat` 等搭建方法。
- `buildDesert` / `buildNight` / `buildRing` / `buildCanyon` / `buildPlant`，各自 `return { group, colliders, spawns, radarRects, detail, bounds, update }`。
  **返回值结构必须与 `map.js` 一致**，`spawns` 为 `[[蓝队出生点...], [红队出生点...]]`，元素 `{ x, z, yaw }`。
- 注册表 `FPS.MAPS`（`maps.js:936`）：每项 `{ id, name, desc, build, sky, sun:{dir,color,intensity}, fog:{color,density}, env, exposure, menu:{rx,rz,h,ty} }`。
  尾部 `forEach` 派生 `sunDir` / `fogColor` / `fogDensity` / `skyPreset`，`loadMap()` 直接读取这些派生字段。

### 4.7 `physics.js` — 碰撞 / 射线 / 寻路
- `P.moveActor(pos, hx, hy, hz, dx, dy, dz, colliders)`（`physics.js:14`）：逐轴（X→Z→Y）移动 AABB 并推出重叠，返回 `{ ground, hitX, hitZ, ceil }`。
- `P.raycast(ox,oy,oz, dx,dy,dz, maxT, colliders)`（`physics.js:77`）：**线性遍历全部碰撞体**，返回 `{ t, nx, ny, nz, box }` 或 `null`。
- `P.los(ax,ay,az, bx,by,bz, colliders)`（`physics.js:167`）：视线判定。
- `P.rayHitActor(ox,oy,oz, dx,dy,dz, maxT, pos, crouch)`（`physics.js:186`）：对角色做头（球）/身+腿（AABB）命中，返回 `{ t, zone }`，`zone ∈ 'head'|'body'|'leg'`。
- 寻路 `FPS.Nav`（`physics.js:240`）：`N.build(colliders, bounds, cell, radius)` 生成网格 `{ cols, rows, cell, x0, z0, blocked, cost }`；`N.isFree` `N.nearestFree` `N.lineFree` `N.findPath`（A*，二叉堆）。
  网格 cell = 0.5、radius = 0.45（调用点 `game.js:271`）。

### 4.8 `effects.js` — 打击感特效
- `E.init(scene)` `E.setViewport(heightPx, fovRad)` `E.update(dt)` `E.clear()`。
- 事件型：`E.tracer(...)` `E.impact(px,py,pz, nx,ny,nz, kind)` `E.blood(...)` `E.casing(...)` `E.muzzleFlash(...)` `E.flashLight(...)` `E.shake(amount)` `E.shakeOffset()` `E.muzzleWorld(camera, out)`。
- impact 有 45ms 节流（`effects.js:409`）。

### 4.9 `actor.js` — 参战者数据 + 第三人称角色模型
- `FPS.Combatant(game, team, name, isPlayer)`（`actor.js:8`）：`pos` 为**脚底坐标**；`yaw/pitch` 约定 `forward = (-sin yaw, 0, -cos yaw)`；方法 `aimDir(out)` `chest(out)` `head(out)`。
- `FPS.CharacterModel(team, name, showTag)`（`actor.js:109`）：程序化士兵模型（装备、背心、头盔、护目镜等）。
  构造时创建 **13 个 `MeshStandardMaterial`**（收集在 `this.mats`）+ 60+ 几何体 + `nameTag` 的 CanvasTexture（`actor.js:84`）。
  方法：`applyHold(handZ, pistol)` `setWeapon(id)` `update(dt, speed, pitch)` `flash()` `flinch()` `die()` `revive()` `sync(c)` `muzzleWorld(out)`。
- `setWeapon()` 从 `sharedGuns` 缓存取枪模并 clone（共享几何体与材质），不再重复 `buildGun()`；`dispose()` 释放角色独占材质/几何体/nameTag 贴图，跳过缓存枪模几何体。

### 4.10 `weapons.js` — 玩家武器系统
- `buildViewModel(id)`（`weapons.js:11`）：第一人称枪模 + 双臂。
- `FPS.Weapons(game)`（`weapons.js:20`）：方法 `applyBag()` `reset()` `selectBag(i)` `selectSlot(slot)` `nextBag(dir)` `reload()` `toggleScope()` `spreadDeg()` `fire()` `update(dt, input)` `resize(aspect)`。
- 拥有独立的 `vmScene`（第一人称枪模场景），由 `VmPass` 叠加渲染。
- 背包 5 槽位，对应数字键 1–5（`FPS.BAG_SLOTS`）。

### 4.11 `player.js` — 玩家控制
- `FPS.Player(game)` 继承 `FPS.Combatant`；`update(dt, input)` 处理移动、下蹲、视角；`onDamaged(amount, fromX, fromZ)`。
- 视线高度 `P.eye = 1.62`，下蹲 `P.crouchEye = 1.08`。

### 4.12 `ai.js` — Bot
- `FPS.Bot(game, team, name)` 继承 `FPS.Combatant`。
- 方法：`resetBrain()` `onSpawn()` `update(dt)` `perceive()` `setPath(x,z)` `followPath()` `navigate(x,z,dt)` `decide(dt)` `aimAndShoot(dt)` `startReload()` `shoot()` `move(dt)` `startEscape()` `onDamaged(attacker)`。
- `onSpawn()`（`ai.js:69`）随机换枪 → 触发 `CharacterModel.setWeapon()` 重建枪模。
- `perceive()`（`ai.js:102`）每 0.12s 对视野内每个敌人打 2 条射线；`decide()`（`ai.js:197`）每帧再补 1 条。

### 4.13 `hud.js` — HUD
- `H.init(g)` `H.buildBags()` `H.show(v)` `H.reset(cfg)` `H.prompt(text, danger)` `H.hitMarker(head, kill)` `H.damageNumber(x,y,z, amount, head)` `H.damageFrom(angle, amount)` `H.killFeed(...)` `H.killPopup(name, head)` `H.banner(text, cls, dur)` `H.respawn(text)` `H.update(dt)` `H.showEnd(winner, score, list, coins, opt)`。
- `H.update(dt)` 对 `--gap` 与 vignette 做脏值判断，雷达约 30Hz 重绘；数值变化与动画仍逐帧更新。
- 雷达是 `<canvas id="radar" width=170 height=170>`。

### 4.14 `game.js` — 对局主流程（编排层）
- 导出 `G = FPS.Game`：`G.init` `G.startMatch` `G.getState` `G.getConfig` `G.hostile(a,b)` `G.fireBullet(...)` `G.damage(...)` `G.kill(...)` `G.plantBomb(by)` `G.defuseBomb()`。
- 内部主要函数：`resolveMode()` `buildComposer()` `fitShadow()` `disposeMap(group)` `loadMap(id)` `applyQuality()` `resize()` `renderMenu()` `openArmory()` `closeArmory()` `renderArmory()` `bindUI()` `bindInput()` `requestLock()` `resetInput()` `pause()` `resume()` `clearBots()` `addBot(team,i)` `spawn(c, at)` `startMatch()` `freeSpot(x,z,yaw)` `spawnWave()` `updateWaves(dt)` `clearFallenBots()` `setupBomb()` `teardownBomb()` `startRound()` `endRound(winner, reason)` `assignBombTasks()` `updateBomb(dt)` `endSurvival(success)` `toMenu()` `endMatch(winner, opt)` `update(dt)` `render()` `loop(t)`。
- 画质档位 `TIERS`（`game.js:65`）：

  | 档位 | 像素比上限 | 阴影贴图 | GTAO | Bloom | SMAA | MSAA | detail |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | low | 1 | 1024 | 关 | 关 | 关 | 0 | 隐藏 |
  | medium | 1.25 | 2048 | 关 | 开 | 开 | 0 | 显示 |
  | high | 1.5 | 2048 | 0.5 | 开 | 开 | 0 | 显示 |
  | ultra | 2 | 4096 | 1 | 开 | 开 | 4 | 显示 |

- 后期管线：自写 `GradeShader`（色差/饱和度/S 曲线/暗角/胶片颗粒）+ `GtaoPass`（继承 `THREE.GTAOPass`）+ `VmPass`（清深度后叠加第一人称枪模）。菜单状态禁用 GTAO/Bloom/SMAA；`trackPerformance()` 连续 3 秒低于 40fps 自动降一档（10 秒冷却）。
- `disposeMap()` 同时释放几何体与材质；贴图仍来自 `gfx.js` 共享缓存，不在切图时释放。
- 模式能力开关 `resolveMode()`（`game.js:44`）返回 `{ id, teams, respawn, ffa, waves, bomb, wipeEnds, rules }`，逻辑分支全部读这个对象而非直接比较 `cfg.mode`。

---

## 5. 依赖关系

### 5.1 加载顺序（`index.html:465-479`，**不可调换**）

```
vendor/three.min.js   →  window.THREE（唯一第三方依赖）
  ↓
config.js             →  FPS, FPS.U, 全部参数        （无内部依赖）
  ↓
store.js              →  FPS.Store                   依赖 FPS.WEAPON_ORDER / FPS.WEAPONS
  ↓
gfx.js                →  FPS.Gfx                     依赖 THREE
  ↓
glb.js                →  FPS.GLB                     依赖 THREE
  ↓
gunassets.js          →  FPS.GunAssets               依赖 FPS
  ↓
guns.js               →  FPS.Guns                    依赖 FPS.GLB / FPS.GunAssets（加载期即解析）
  ↓
audio.js              →  FPS.Audio                   依赖 THREE, FPS.U
  ↓
map.js                →  FPS.Map                     依赖 FPS.Gfx
  ↓
maps.js               →  FPS.MAPS                    依赖 FPS.Gfx, FPS.Map
  ↓
physics.js            →  FPS.Physics, FPS.Nav        （无内部依赖）
  ↓
effects.js            →  FPS.Effects                 依赖 THREE, FPS.U
  ↓
actor.js              →  FPS.Combatant, FPS.CharacterModel   依赖 FPS.U, FPS.Gfx
  ↓
weapons.js            →  FPS.Weapons                 依赖 FPS.Gfx, FPS.Physics, FPS.Effects, FPS.Audio, FPS.HUD*, FPS.Store
  ↓
player.js             →  FPS.Player                  依赖 FPS.Combatant, FPS.Physics, FPS.PLAYER
  ↓
ai.js                 →  FPS.Bot                     依赖 FPS.Combatant, FPS.CharacterModel, FPS.Physics, FPS.Nav
  ↓
hud.js                →  FPS.HUD                     依赖 FPS.Store（背包/金币显示）
  ↓
armory.js             →  FPS.ArmoryPreview           依赖 THREE / FPS.Gfx（预览建模）
  ↓
game.js               →  FPS.Game                    依赖以上全部
```

> \* 部分跨模块调用发生在**运行时**（函数体内），而非加载期，因此加载顺序不构成硬约束；但**顶层**引用必须满足上表顺序。

### 5.2 耦合热点
- `game.js` 是唯一编排层，引用全部模块。**不要在底层模块里反向引用 `FPS.Game`**（会造成循环依赖与时序问题），需要时通过传入的 `game` 参数访问。
- `gfx.js` 被 `map.js` / `maps.js` / `actor.js` / `weapons.js` / `game.js` 共用 —— 改 `G.pbr` / `G.buildGun` 签名会影响 4 个模块。
- `FPS.Physics.raycast` 的签名被 `game.js`（子弹）、`ai.js`（感知/决策）共用，改动需同步。

---

## 6. 关键调用入口

### 6.1 伤害链路（子弹从发射到击杀）
```
玩家：Weapons.fire()  weapons.js:186
Bot ：Bot.shoot()     ai.js:384
        ↓
FPS.Game.fireBullet(shooter, ox,oy,oz, dx,dy,dz, def)      game.js:1137
  ├─ FPS.Physics.raycast(...)            → 场景命中      physics.js:77
  ├─ 遍历 G.combatants，逐个
  │    FPS.Physics.rayHitActor(...)      → 角色命中分区  physics.js:186
  ├─ 命中角色 → G.damage(victim, attacker, amount, zone, ...)   game.js:1166
  │             ├─ Effects.blood / HUD.hitMarker / HUD.damageNumber / Audio
  │             └─ victim.health <= 0 → G.kill(victim, attacker, head)   game.js:1204
  │                   ├─ 记分（ffa 不记队伍分）、HUD.killFeed、Audio
  │                   └─ victim.model.die()
  └─ 命中场景 → Effects.impact(px,py,pz, nx,ny,nz, hit.box.kind)
        ↓
Effects.tracer(...) 曳光弹
```

### 6.2 对局生命周期
```
菜单 → FPS.Game.startMatch()          game.js:731
  ├─ 清场：clearBots() / Effects.clear() / HUD.reset(cfg)
  ├─ 按模式初始化：waves（生存）→ G.wave=0 …；bomb（爆破）→ setupBomb() / startRound()
  └─ 按 cfg.blue / cfg.red 调用 addBot(team, i) → new FPS.Bot
        ↓
loop() → update(dt)                  game.js:1204
  ├─ player.update / weapons.update / 各 bot.update
  ├─ 重生计时（MODE.respawn 决定是否复活）
  ├─ 生存：updateWaves(dt)            game.js:818   → spawnWave() / clearFallenBots()
  ├─ 爆破：updateBomb(dt)             game.js:1012  → plantBomb / defuseBomb / endRound
  ├─ 竞技：MODE.wipeEnds 全灭判定 → endMatch
  └─ 时间到 → endMatch(winner, opt)   game.js:1101
        ↓
endMatch → Store.addCoins / recordMatch → HUD.showEnd → 显示 #end
        ↓
toMenu()                             game.js:1088
```

### 6.3 地图切换
```
菜单点击 [data-map]            game.js:476
  └─ cfg.map = el.dataset.map
     loadMap(cfg.map)          game.js:235
       ├─ 移除旧地图 + disposeMap()（仅几何体）
       ├─ 重建 sky / environment / fog / sun / exposure
       ├─ def.build({...}) 新建地图
       ├─ FPS.Nav.build(...) 重建寻路网格
       └─ fitShadow()
     renderMenu()
```
`loadMap()` 末尾会重新应用画质档位的 `detail.visible`。

### 6.3.1 模式专属配置
`renderMenu()` 调 `FPS.modeDetails(cfg.mode)`：
- `configs.time/respawn/people` 的 `level`：`off` 用 `hidden` 整块隐藏，`partial` 加 `partial` 类并显示说明；原因写入 `#timeNote` / `#respawnNote` / `#peopleNote`。原 `.section.disabled` 规则是死 CSS（从未加过该类），已移除。
- 人数区按模式动态换标题与控件：ffa 显示独立的「对手数量 1–9」（`#ffaRow`）、感染防守隐藏 red、爆破改为「进攻/防守」、感染改「参战人数」。`cfg.bots` 由 `data-bots` 维护。
- `rules` 渲染到 `#modeRules`，展示该模式从 `MODE_RULES` 派生的专属参数。
- `bindUI()` 的 `cfgAllows(key)` 在点击处理器里再做一次拦截。三个感染模式的 `respawn` 已改为 `off`（`cfg.respawnDelay` 在感染模式不可达）。
- `startMatch()` 开头按 `modeDetails()` 规范化 cfg，清理切模式后的不适用项残留。

### 6.4 画质切换
```
菜单点击 [data-q]              game.js:470
  └─ cfg.quality = el.dataset.q
     applyQuality()            game.js:276
       ├─ renderer.setPixelRatio(min(devicePixelRatio, tier.pr))
       ├─ sun.shadow.mapSize + 强制重建 shadow map
       ├─ G.map.detail.visible = tier.detail
       ├─ buildComposer()      重建后期管线
       └─ resize()
```
或 URL 参数 `?q=low`（`game.js:292`，在 `init` 中生效）。

---

## 7. 核心数据结构与约定

### 7.1 坐标系与朝向
- Three.js 右手系，**Y 轴向上**，单位为米。
- 角色 `pos` 是**脚底坐标**（不是中心）。碰撞检测内部用半高 `HALF_H` 换算。
- `yaw/pitch` 约定：`forward = (-sin yaw, 0, -cos yaw)`，与相机一致（`actor.js:5` 注释）。
- 第一人称枪模枪口朝 **-Z**；第三人称角色模型朝 **+Z**，因此 `setWeapon` 里对枪模做了 `rotation.y = Math.PI`。

### 7.2 碰撞体
```js
{ min: {x,y,z}, max: {x,y,z}, kind: string, noBullet?: boolean }
```
全部为**轴对齐盒体（AABB）**。`kind` 用于决定命中特效（`Effects.impact` 的 kind 参数）。`noBullet: true` 的碰撞体挡人不挡子弹（如 `'bound'` 边界墙），寻路时也会被过滤。

### 7.3 地图返回值契约
```js
{
  group: THREE.Group,        // 场景根节点
  colliders: Array,          // AABB 列表
  spawns: [[{x,z,yaw}...], [{x,z,yaw}...]],   // [蓝队, 红队]
  radarRects: Array,         // 雷达底图矩形
  detail: THREE.Group,       // 低画质可隐藏的装饰组
  bounds: {x0,x1,z0,z1},     // 寻路网格范围
  update: function(time) {}  // 每帧动画（雷达旋转等），可为 no-op
}
```

### 7.4 参战者（`Combatant`）
主要字段：`game` `team` `name` `isPlayer` `pos` `yaw` `pitch` `health` `alive` `kills` `deaths` `weapon` `crouch` `spawnProtect` `respawnTimer` `killedBy` `model`。

### 7.5 武器定义字段（`FPS.WEAPONS[id]`）
`id` `name` `cls` `price` · `damage` `pellets` `headMul` `legMul` · `rpm` `auto` `boltTime` · `magSize` `reserve` `reloadTime` · `spreadBase/Move/Air/Shot/Max/Recover`（度） · `recoilPitch/Yaw/Recover` · `vmKick` `vmRot` `speedMul` `fovPunch` `shake` · `scope: null | { fov, spread, moveMul, time }` · `sound` `tracerColor` `flashScale` · `ai: { near, far, burst:[min,max], pause:[min,max] }`。

### 7.6 存档结构（`fps.profile.v1`）
`{ coins, owned: string[], bag: string[], ... }`（`store.js`，含 `recordMatch` 统计字段）。另有 `fps.settings.v1`：`{ blue, red, difficulty, quality, timeLimit, map, mode, respawnDelay, sensitivity, volume }`。

---

## 8. 按主题快速检索

| 我想改… | 去看 / 搜 |
| --- | --- |
| 武器数值、伤害、射速、后坐力 | `src/config.js` → `FPS.WEAPONS`（`:59`） |
| 新增一把武器 | `config.js` 加 `FPS.WEAPONS` 条目 + 加进 `FPS.WEAPON_ORDER`；枪模在 `gfx.js` → `G.buildGun(id, lod)`（`:773`）；音效在 `audio.js` 的 `A.play` 名称表 |
| 玩家移动速度、跳跃、重力、灵敏度、FOV | `src/config.js` → `FPS.PLAYER`（`:36`）；灵敏度在 `sensitivity: 0.0022` |
| AI 难度（反应、瞄准误差、伤害倍率） | `src/config.js` → `FPS.DIFFICULTY`（`:285`） |
| 模式规则参数（波次、C4 回合、经济） | `src/config.js` → `FPS.MODE_RULES` / `FPS.ECONOMY` / `FPS.RULES` |
| 新增游戏模式 | `config.js` 加 `FPS.MODES` + `FPS.MODE_RULES` → `game.js` `resolveMode()`（`:44`）加能力开关 → `update()` / `startMatch()` / `endMatch()` 加分支 |
| 地图布局、碰撞体 | `src/map.js`（运输船）、`src/maps.js`（其余 5 张） |
| 新增一张地图 | 在 `maps.js` 写 `buildXxx()`（用 `Builder`，返回契约见 §7.3）→ 推入 `FPS.MAPS`（`:936`） |
| 地图光照 / 雾 / 天空 / 曝光 | `src/maps.js` → `FPS.MAPS` 每项的 `sun` / `fog` / `sky` / `env` / `exposure`；天空着色器在 `gfx.js` → `SKY_PRESETS`（`:1016`） |
| 贴图、材质、PBR | `src/gfx.js` → `G.pbr`（`:160`）及各 `*Set()` 函数 |
| 枪械模型 | `src/gfx.js` → `G.buildGun`（`:773`）；第一人称包装在 `weapons.js` → `buildViewModel` |
| 角色（士兵）模型 | `src/actor.js` → `CharacterModel`（`:109`） |
| 碰撞 / 射线 / 寻路 | `src/physics.js`（`moveActor` / `raycast` / `rayHitActor` / `FPS.Nav`） |
| 特效（曳光、火光、弹孔、弹壳、震屏） | `src/effects.js` |
| 音效 | `src/audio.js`（`A.play` / `A.playAt`） |
| HUD、准星、雷达、击杀信息、结算界面 | `src/hud.js` + `index.html` 的 CSS/DOM |
| 菜单、武器库、设置界面 | `src/game.js` → `renderMenu` / `openArmory` / `renderArmory` / `bindUI`（`:338`–`:560`）+ `index.html` 的 `#menu` / `#armory` |
| 画质档位、后期管线 | `src/game.js` → `TIERS`（`:65`）/ `buildComposer`（`:144`）/ `applyQuality`（`:276`） |
| 输入（键鼠、指针锁定） | `src/game.js` → `bindInput`（`:597`）/ `requestLock`（`:561`）/ `resetInput`（`:574`） |
| 金币、武器解锁、背包 | `src/store.js` + `src/config.js` 的 `FPS.ECONOMY` |
| 伤害结算、击杀、胜负判定 | `src/game.js` → `fireBullet`（`:1137`）/ `damage`（`:1166`）/ `kill`（`:1182`）/ `endMatch`（`:1101`） |
| 生存模式波次 | `src/game.js` → `spawnWave`（`:800`）/ `updateWaves`（`:818`）/ `clearFallenBots`（`:838`） |
| 爆破模式 C4 | `src/game.js` → `setupBomb`（`:853`）/ `updateBomb`（`:1012`）/ `startRound` / `endRound` / `plantBomb` / `defuseBomb` / `assignBombTasks` |
| 主循环、帧时间 | `src/game.js` → `loop`（`:1333`）/ `update`（`:1204`）/ `render`（`:1325`） |
| 页面结构与样式 | `index.html`（全部 CSS 内联在 `<style>`） |
| 性能问题 / 资源泄漏 / 已知缺陷 | **`docs/TODO.md`** |

---

## 9. 注意事项与坑

### 9.1 架构约束
1. **无构建、无模块系统**：新增文件必须手动加到 `index.html` 的 `<script>` 列表，且位置需满足 §5.1 的依赖顺序。
2. **不要反向依赖 `FPS.Game`**：底层模块若需访问对局状态，用传入的 `game` / `G` 参数，不要在顶层引用 `FPS.Game`。
3. **`gfx.js` 是共享底座**：`G.pbr` / `G.buildGun` / `G.buildSky` 的签名变更会波及 `map.js`、`maps.js`、`actor.js`、`weapons.js`、`game.js`。
4. **材质不走缓存**：`G.pbr()` 每次调用都 `new MeshStandardMaterial`；`gfx.js` 内部的 `cache` 只缓存贴图集（`*Set()`），不缓存材质实例。
5. **配置持久化**：`cfg` 初始仍来自 `Object.assign({}, FPS.DEFAULTS)`，但 `applySettings()` 会在 `init()` 时用 `fps.settings.v1` 覆盖；URL `?q=` 优先级高于存档。

### 9.2 约定易错点
6. **`pos` 是脚底坐标**，不是中心 —— 计算碰撞盒、命中分区时勿重复加半高。
7. **角色模型朝 +Z，枪模朝 -Z** —— 装配时靠 `rotation.y = Math.PI` 对齐。
8. **`FPS.MAPS` 的 `fog` 是嵌套对象** `{ color, density }`，注册表尾部同时派生扁平的 `fogColor` 与 `fogDensity` 供 `loadMap()` 使用。
9. **模式判断读 `MODE.*` 能力开关**，不要直接比较 `cfg.mode` 字符串（`resolveMode()` 的返回值是唯一权威）。
10. **`noBullet` 碰撞体**挡人不挡子弹，寻路也会跳过它们 —— 加边界墙时注意别让 AI 以为能走出去。

### 9.3 资源与生命周期
11. **`CharacterModel.dispose()`** 释放 13 个材质、独占几何体与 nameTag CanvasTexture；缓存枪模几何体标记为 `userData.sharedGeometry` 并跳过。`clearBots()` / `clearFallenBots()` 会调用它。
12. **`disposeMap()` 释放几何体与材质**，但贴图仍来自 `gfx.js` 缓存；`windowTexture()` 已改为模块级缓存，切图不会累积新贴图。
13. **`setWeapon()` 从 `sharedGuns` 缓存取枪模并 clone**，几何体/材质由所有 Bot 共享，不再每次重建。
14. **`GtaoPass` 覆写了 three 私有 API**（`game.js:114`）：`_overrideVisibility()` 与 `_visibilityCache`。已锁定 r187 并在 `init()` 检查 `THREE.REVISION`；升级 three 前仍需回归验证。

### 9.4 性能敏感点
15. **`Physics.raycast` 使用懒建的 XZ 均匀网格**（`RAY_CELL = 6`，按 colliders 数组身份用 WeakMap 缓存）与 DDA 遍历，不再全量线性扫描。
16. **`rayHitActor` 改用标量局部变量**，不再每次分配 4 个数组。
17. **`Nav.findPath` 使用版本戳数组**代替每次 `fill` 三个网格数组。
18. **`HUD.update` 对 `--gap`/vignette 做脏值判断，雷达约 30Hz 重绘**。
19. **暂停状态跳过 `render()`**；菜单禁用 GTAO/Bloom/SMAA，但仍有基础渲染与调色 pass。
20. **音效有并发上限 24 与枪声 45ms 间隔节流**，但节点仍随播放创建（未做节点池）。

### 9.5 仓库卫生
21. `.gitignore` 已补充 `releases/` `shots/` `.worktrees/`。`.worktrees/modes` 是否可删除仍需人工确认。
22. `.worktrees/modes` 停在 `efc90cc`，与 master 同一 commit，**看起来是废弃 worktree** —— 删除前请确认。
23. 仓库无 `package.json` / 无 lint / 无测试。验证手段是 `?debug` + `window.FPS_DEBUG.advance()`。

### 9.6 感染模式与扩充武器
24. 感染模式共 3 个 id：`infection_classic` / `infection` / `infection_defense`。`resolveMode()` 产出 `infection` / `infectionClassic` / `infectionPlayer` / `infectionDefense` 开关；所有判断应读 `MODE.*`。
25. 感染流程：统一 15 秒准备期（`G.prepLeft`）→ `beginInfection()` 选人 → `G.infectCombatant()` 改阵营/武器/模型。仅 `infection` 模式读 `G.player.infectionBoost`：准备期按 F 是**一次性承诺**（必定成为首名感染者，不可取消），不按则玩家被排除出首名抽取池；初始感染者数量读 `MODE.rules.initialInfected`。经典感染候选池排除玩家。
26. 感染体是独立能力状态 `c.infected`，不是普通武器：玩家侧由 `Weapons.setInfected()` 切到利爪视图，Bot 侧由 `Bot.setInfected()` 换阵营/模型/近战 AI。感染体被枪杀走 `G.kill()`，复活固定 `FPS.INFECTION_RULES.infectedRespawn`（4 秒）且**不给出生保护**；人类被近战命中是「转化」而非死亡（`infectCombatant()` 直接 `alive=true`），不走菜单复活时间，因此三个感染模式的 `respawn` 配置标为 `off`。转化不再满血，保留当前血量（下限 45）。胜负只统计存活人类。
27. 感染防守复用 `MODE.waves` 的波次调度，清波条件是 `G.waveKills >= G.waveTarget`；人类队友按 `cfg.blue - 1` 生成，每名人类有 `humanRevives`（2 次）倒地机会，用完才真正转化；所有人类被感染/阵亡即判负，时间到仍判防守成功。
28. 武器从 10 把扩到 26 把。新增 16 把都在 `config.js` 的 `FPS.WEAPONS` / `FPS.WEAPON_ORDER`，外形由 `gfx.js` 的 `EXTRA_GUNS` 参数表程序化生成，枪声由 `audio.js` 的 `gunshot(o)` 工厂按参数合成。新增武器均为付费，初始背包不变。

---

## 10. 常见改动指南

### 新增一把武器
1. `config.js` → `FPS.WEAPONS` 加条目（字段见 §7.5），`price: 0` 表示初始自带。
2. `config.js` → 加进 `FPS.WEAPON_ORDER`（决定武器库展示顺序）。
3. `gfx.js` → 在 `EXTRA_GUNS` 参数表加一条，或在 `G.buildGun(id, lod)` 加专用分支；新表项会由 `buildExtraGun()` 程序化生成外形。
4. `audio.js` → 在 `SOUNDS` 加同名条目；差异化枪声优先用 `gunshot(o)` 工厂传参。
5. 武器库 UI 会自动从 `FPS.WEAPON_ORDER` 生成，无需改 HTML。

### 新增一张地图
1. `maps.js` → 写 `function buildXxx()`：`new Builder()`，摆放碰撞体与装饰，返回契约结构（§7.3）。
2. `maps.js` → 往 `FPS.MAPS` 推一项，填 `id` / `name` / `desc` / `build` / `sky` / `sun` / `fog` / `env` / `exposure` / `menu`。
3. 菜单地图列表由 `renderMenu()` 从 `FPS.MAPS` 生成，无需改 HTML。
4. 验证：切到该地图 → 确认出生点不在碰撞体内、寻路网格覆盖活动区、雷达矩形正确。

### 新增一种模式
1. `config.js` → `FPS.MODES` 加 `{ id, label, desc }`，`FPS.MODE_RULES` 加参数。
2. `game.js` → `resolveMode()`（`:44`）加能力开关字段。
3. `game.js` → `startMatch()`（`:731`）加初始化；`update()`（`:1204`）加每帧逻辑；`endMatch()`（`:1101`）加结算。
4. 复用 `MODE.*` 开关而非 `cfg.mode` 判断，保持一致性。

### 调整画质档位
只改 `game.js` 的 `TIERS` 表。`applyQuality()` 与 `buildComposer()` 会读取它；`loadMap()` 末尾也会重新应用 `detail.visible`，改动 `detail` 相关逻辑时需一并考虑。自动降档按 `FPS.QUALITY_ORDER` 顺序执行。

---

## 附：文档维护约定

- 本文档记录**当前代码的事实**（模块、路径、接口、约定）。**待办与缺陷统一写在 [`TODO.md`](./TODO.md)，不要散落到这里。**
- 修改架构（新增/删除模块、改变依赖顺序、变更关键接口签名）时，同步更新本文档对应章节。
- 行号会随改动漂移，文档中的行号仅作定位参考，**以函数名/符号名为准**。
