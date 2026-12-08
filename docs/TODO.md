# 待办事项

> **本文件是待办与已知缺陷的唯一集中处。** 其他文档（`ARCHITECTURE.md`）只描述代码事实，不记录待办。
> 基线 commit：`efc90cc`（2026-12-08 核对）。行号仅作定位参考，**以函数名/符号名为准**。
> 2026-12-08 实施记录：P0-1～P0-5、P1-6～P1-11、P2-12～P2-15 已修复（本工作区尚未提交）；P2-16 暂缓待确认。

---

## 目录

- [P0 — 会累积出问题的 / 真 bug](#p0--会累积出问题的--真-bug)
- [P1 — 性能](#p1--性能)
- [P2 — 体验与工程](#p2--体验与工程)
- [按模块归类索引](#按模块归类索引)
- [建议动手顺序](#建议动手顺序)

---

## P0 — 会累积出问题的 / 真 bug

### P0-1 Bot 模型资源泄漏（最严重） ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js` / `actor.js`
- **位置**：`clearBots()`（`game.js:679`）、`clearFallenBots()`（`game.js:838`）只做 `G.scene.remove(b.model.root)`，**没有 dispose 任何东西**。`CharacterModel`（`actor.js:109`）每个实例创建 13 个 `MeshStandardMaterial`（收集在 `this.mats`）、60+ 几何体，外加 `nameTag` 的 CanvasTexture（`actor.js:84`）。`CharacterModel` **本身没有 dispose 方法**。
- **影响**：生存模式最糟 —— `spawnWave()` 每波新建最多 8 个 Bot，尸体在波次肃清时才移除，一局 15 分钟累积几十套模型资源在显存且永不释放。团队竞技每局重开也泄漏一次。
- **建议**：给 `CharacterModel` 加 `dispose()`（遍历 `this.mats` 与全部几何体、`nameTag` 贴图），在 `clearBots()` / `clearFallenBots()` 中调用。
- **风险**：需确认 `nameTag` 贴图与共享的 `G.fabric()` 贴图不要被误 dispose（后者是 `gfx.js` 缓存的共享资源）。

### P0-2 地图雾密度失效（**本次新发现的真 bug**） ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js` / `maps.js`
- **位置**：`loadMap()` 中 `G.scene.fog.density = def.fogDensity`（`game.js:256`）与 `fogDensity: def.fogDensity`（`game.js:267`）。
- **根因**：`FPS.MAPS` 每项的雾是**嵌套对象** `fog: { color, density }`，而尾部 `forEach`（`maps.js:1011`）只派生了 `sunDir` / `fogColor` / `skyPreset`，**没有派生 `fogDensity`**。因此 `def.fogDensity` 恒为 `undefined`，`FogExp2.density` 被赋成 `undefined`。
- **影响**：场景雾密度失效（`map.js:122` 有 `opt.fogDensity || 0.0035` 兜底，所以地图内部的 `uFogDensity` 是对的，但**全局 `scene.fog` 的密度坏了**）。夜间港区（density 0.011）、峡谷矿道（0.0085）这类依赖浓雾营造氛围的地图受影响最明显。
- **建议**：在 `maps.js` 尾部 `forEach` 里补 `m.fogDensity = m.fog.density;`，或把 `game.js` 两处改成 `def.fog.density`。**注意**：`init()` 时 `scene.fog` 是用默认 `FOG_DENSITY = 0.0035` 建的，`loadMap` 之后被覆盖成 undefined，所以这个 bug 从第一张地图就存在。
- **待确认**：具体视觉表现（雾完全消失 / 变成 0 / 报错）我**没有实际跑起来验证**，只从代码确认了 `def.fogDensity` 为 undefined。动手前建议先在浏览器里确认现象。

### P0-3 画质设置在切地图后失效 ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js`
- **位置**：`applyQuality()`（`game.js:276`）设置了 `G.map.detail.visible = t.detail`，但 `loadMap()`（`game.js:235`）新建地图后**没有重新应用**。
- **复现**：菜单里先选「低」画质 → 再点另一张地图 → 装饰细节组（`detail`）又全部显示出来。
- **建议**：`loadMap()` 末尾加一行 `G.map.detail.visible = (TIERS[cfg.quality] || TIERS.ultra).detail`。
- **成本**：极低，一行。

### P0-4 Bot 每次重生都重建枪模 ✅ 已修复（2026-12-08，未提交）
- **模块**：`ai.js` / `actor.js` / `gfx.js`
- **位置**：`Bot.onSpawn()`（`ai.js:69`）随机换枪 → `CharacterModel.setWeapon()`（`actor.js:361`）先 dispose 旧几何体、再 `G.buildGun(id, 0)` 重新生成整套网格。
- **影响**：10 个 Bot 在团队竞技里频繁重生 = 不停创建/销毁 GPU buffer。
- **建议**：按武器 id 缓存已构建的第三人称枪模（`lod = 0`），`setWeapon` 时直接复用/克隆，而非重建。

### P0-5 切地图时材质不释放 ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js` / `map.js` / `maps.js` / `gfx.js`
- **位置**：`disposeMap(group)`（`game.js:228`）**只 dispose 几何体**。
- **根因**：`map.js` / `maps.js` 里的 `std({...})` 和 `G.pbr()`（`gfx.js:160`）每次都是 `new` 材质、**不走缓存**（`gfx.js` 的 `cache` 只缓存贴图集，不缓存材质实例），加上 `windowTexture()`、`seaMat` 这些 ShaderMaterial，反复切地图会持续累积。
- **建议**：`disposeMap` 中同时遍历 `material` 并 dispose；对 ShaderMaterial 的 uniform 里的贴图一并处理；或改为让地图材质走缓存。

---

## P1 — 性能

### P1-6 AI 感知是全量线性射线检测 ✅ 已修复（2026-12-08，未提交）
- **模块**：`ai.js` / `physics.js`
- **位置**：`Bot.perceive()`（`ai.js:102`）每 0.12s 对视野内每个敌人打 2 条射线（身体 + 头部）；`decide()`（`ai.js:197`）每帧再补 1 条。`Physics.raycast()`（`physics.js:77`）对全部碰撞体做线性遍历，**无空间划分**。
- **量级**：10 人局约 160+ 次全量遍历 / 0.12s。当前碰撞体只有几十个，尚可承受，但地图越复杂越会成为瓶颈。
- **建议**：给碰撞体加均匀网格或 BVH。

### P1-7 `rayHitActor` 每次调用分配 4 个数组 ✅ 已修复（2026-12-08，未提交）
- **模块**：`physics.js`
- **位置**：`physics.js:211-214`，每次 new `mins` / `maxs` / `o` / `d`。
- **量级**：霰弹枪一发 9 颗弹丸 × 10 个角色 = 90 次数组分配，纯 GC 压力。
- **建议**：改成标量局部变量（该函数已用标量算头部球体命中，身体 AABB 部分照做即可）。

### P1-8 A\* 每次寻路都全量 fill 三个网格数组 ✅ 已修复（2026-12-08，未提交）
- **模块**：`physics.js`
- **位置**：`Nav.findPath()`（`physics.js:396-398`）：`gScore.fill(Infinity)` / `closed.fill(0)` / `came.fill(-1)`。
- **建议**：改用版本戳（stamp）标记法避免全量重置。

### P1-9 HUD 每帧写 DOM 与重绘 canvas ✅ 已修复（2026-12-08，未提交）
- **模块**：`hud.js`
- **位置**：`HUD.update()`（`hud.js:208`）每帧：
  - `setProperty('--gap')`（`hud.js:216`）—— 触发样式重算
  - 写 vignette opacity（`hud.js:296`）
  - 全量重绘雷达 canvas（`hud.js:345`）
- **建议**：雷达降到 20~30Hz，其余加脏值判断（值未变则不写 DOM）。

### P1-10 暂停和菜单仍在全特效渲染 ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js`
- **位置**：`loop()`（`game.js:1333`）无论 `state` 都调用 `render()`。暂停时画面静止，可以直接跳过渲染；菜单环绕镜头也不需要 ultra 档的 GTAO + Bloom + SMAA 全开。
- **建议**：`paused` 状态跳过 `render()`；`menu` 状态降一档后期。

### P1-11 音效无节点池、无并发上限 ✅ 已修复（2026-12-08，未提交：并发上限 + 枪声间隔节流）
- **模块**：`audio.js`
- **位置**：`A.play()`（`audio.js:239`）/ `A.playAt()`（`audio.js:248`）每次新建 GainNode + BufferSource + BiquadFilter。
- **现状**：`Effects.impact` 有 45ms 节流（`effects.js:409`），但**枪声没有**。10 人混战 + M249 750rpm 时每帧创建几十个音频节点，容易爆音。
- **建议**：加节点池或同音效并发上限 + 最小间隔节流。

---

## P2 — 体验与工程

### P2-12 配置不持久化（玩家最常调的东西没进设置） ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js` / `config.js` / `audio.js`
- **现状**：`cfg` 来自 `Object.assign({}, FPS.DEFAULTS)`（`game.js:24`），刷新即重置。画质、地图、模式、难度、人数、复活时间全部不持久化。
- **最关键的两项**：
  - **鼠标灵敏度写死在 `config.js:44`**（`sensitivity: 0.0022`），无 UI 可调。
  - **主音量硬编码在 `audio.js:33`**（0.7），无音量滑块。
- **建议**：加设置面板 + localStorage 持久化。`store.js` 已有 localStorage 读写能力（key `fps.profile.v1`），可复用其降级逻辑。

### P2-13 没有帧率监控与自动降档 ✅ 已修复（2026-12-08，未提交）
- **模块**：`game.js` / `hud.js`
- **现状**：菜单写着「卡顿时可调低」，但没人在卡顿时告诉你。
- **建议**：加 FPS 计数器 + 持续掉帧时自动降一档画质（需与 P0-3 的 `detail.visible` 逻辑一并考虑）。

### P2-14 `GtaoPass` 依赖 three 私有 API ✅ 已加版本检查（2026-12-08，未提交）
- **模块**：`game.js`
- **位置**：`GtaoPass`（`game.js:114`）覆写了 `_overrideVisibility()`、使用了 `_visibilityCache`。
- **风险**：r187 里还能跑，但**升级 three 大概率会断**。
- **建议**：加版本断言（启动时检查 `THREE.REVISION`）或加注释明确锁版本。

### P2-15 仓库卫生 ✅ 已修复（2026-12-08，未提交：仅补 .gitignore；废弃 worktree 未删除）
- `.gitignore` 漏了 `releases/`、`shots/`、`.worktrees/` —— 三者当前均为 untracked。
- `.worktrees/modes` 停在 `efc90cc`，与 master 同一 commit，**看起来是废弃 worktree**。**删除前请自行确认**，我不确定它是否还有用。

### P2-16 无构建步骤 ⏸️ 暂缓（原因：当前 worktree 没有 `releases/`，也未发现已有手工打包流程；需确认是否要新增构建脚本）
- 14 个 script 顺序加载、`index.html` 481 行内联 CSS。不影响本地跑，但发布时无压缩/合并，`three.min.js` 就 861KB。
- 建议：发布时做一次打包压缩（`releases/` 目录看起来已有发布产物，可能已有手工流程 —— **这点我没确认**）。

---

## 按模块归类索引

| 模块 | 相关待办 |
| --- | --- |
| `src/game.js` | P0-1、P0-2、P0-3、P0-5、P1-10、P2-12、P2-13、P2-14 |
| `src/actor.js` | P0-1、P0-4 |
| `src/ai.js` | P0-4、P1-6 |
| `src/physics.js` | P1-6、P1-7、P1-8 |
| `src/hud.js` | P1-9、P2-13 |
| `src/audio.js` | P1-11、P2-12 |
| `src/gfx.js` | P0-4、P0-5 |
| `src/map.js` / `src/maps.js` | P0-2、P0-5 |
| `src/config.js` | P2-12 |
| `src/store.js` | P2-12（可复用） |
| 仓库 / 构建 | P2-15、P2-16 |

---

## 建议动手顺序

如果只做三件事：

1. **P0-1 Bot 泄漏** —— 长期运行必然出问题，且是唯一会随游玩时长无限累积的问题。
2. **P0-3 `detail` 可见性 bug + P0-2 雾密度 bug** —— 都是低成本的确定性 bug，合计改动不超过几行。
3. **P1-6 / P1-7 射线检测与 GC** —— 当前最明显的性能浪费。

其余按 P0 → P1 → P2 顺序推进即可。

---

## 2026-12-08 实施备注

- **P0-1 / P0-4**：`CharacterModel.dispose()` 只释放角色独占的材质/几何体/nameTag 贴图；枪模按 id 在 `actor.js` 的 `sharedGuns` 中缓存，clone 共享几何体并标记 `userData.sharedGeometry`，dispose 时跳过。
- **P0-2 / P0-3**：`maps.js` 派生 `fogDensity`；`loadMap()` 末尾重新应用 `detail.visible`。
- **P0-5**：`disposeMap()` 同时释放几何体与材质；贴图仍来自 `gfx.js` 缓存，`map.js` 的 `windowTexture()` 改为模块级缓存。
- **P1-6**：`Physics.raycast` 懒建 XZ 均匀网格（`RAY_CELL = 6`），按 `colliders` 数组身份用 WeakMap 缓存，DDA 遍历；已用 4000 组随机射线与暴力算法对照，结果一致。
- **P1-8**：A* 改用版本戳数组，避免每次 `fill`。
- **P1-10 / P2-13**：菜单禁用 GTAO/Bloom/SMAA；暂停跳过 render。帧率监控每秒统计一次，连续 3 秒 < 40fps 自动降一档，10 秒冷却；手动选画质也重置冷却。
- **P1-11**：音效并发上限 24，枪声最小间隔 45ms（未做节点池，节点仍随播放创建）。
- **P2-12**：新增 `fps.settings.v1`（灵敏度、音量及全部对局参数），滑块范围 0.0005–0.01 / 0–100%；`FPS.Audio.setVolume()` 在初始化前后均可用。
- **P2-16**：暂缓，`releases/` 与打包流程需用户确认后再决定。

## 2026-12-08 感染模式与武器扩充

- 新增 3 个模式：`infection_classic`（经典感染）、`infection`（玩家也会感染，F 键机制所在模式）、`infection_defense`（感染防守）。菜单已加入对应按钮。
- 三个模式统一为开局 15 秒准备期；准备期结束前不结算伤害。仅 `infection` 模式可按 F 切换“自己成为首名感染者”的概率加成，开启时 50%，无冷却、可再按 F 关闭。
- 感染者阵亡后 1 秒复活；近战判定距离 1.8m、间隔 0.8s（这两个机械参数按现有角色尺寸与节奏推导，未单独指定）。人类被感染者近战击倒后转为感染方；普通枪械击杀仍按当前复活时间重生。
- 感染模式胜负：人类全灭 → 感染方胜；时间到仍有存活人类 → 人类胜；玩家个人胜负按最终所属阵营判定。感染防守按波次推进，人类按当前复活时间重生，撑到时间结束即胜。
- 武器从 10 把扩到 26 把（8 类各 +2），全部为付费解锁，不改动初始背包。名称与数值由本轮配平；每把武器在 `gfx.js` 的 `EXTRA_GUNS` 参数表中有独立程序化外形，在 `audio.js` 的 `gunshot()` 工厂中有独立合成枪声参数。
- 冒烟测试覆盖：模式数量、武器数量、16 把新枪模几何体互不相同、音效调用、准备期、F 开关、玩家中签、近战感染、经典感染玩家固定人类、防守波次投放、结算与重开。全部 PASS。
- 待人工体验：感染模式平衡性、近战手感、新枪模辨识度与新音效实际听感。

## 2026-12-08 模式专属配置界面优化

- 修复失效的禁用样式：原 CSS 选择器为 `.row.disabled`，但 `disabled` 类加在 `.section` 上，导致不适用配置在菜单里仍可点击。现改为 `.section.disabled .row` 并加逻辑层拦截（点击处理器统一走 `cfgAllows()`）。
- 新增 `FPS.modeDetails(id)`（`config.js`）：从 `MODE_RULES` / `INFECTION_RULES` 派生每个模式的配置适用性（`on` / `partial` / `off`）与专属规则摘要，界面文案与判定共用同一数据源，改规则数值无需改界面。
- 菜单：不适用的配置区显示「本模式不适用」和原因；感染模式的复活时间标注「部分生效」并说明人类/感染者分别取哪个值；模式区下方新增专属参数面板（准备期、F 键概率、感染复活/近战、爆破回合/炸弹时间、生存波次等）。
- 冒烟测试 40 项全 PASS：8 个模式的适用性标注与规则条数、说明文字、禁用配置的点击拦截、部分生效配置仍可编辑、设置持久化与开局流程。

## 状态标记约定

后续维护请在本文件内直接更新状态，建议格式：

```
### P0-1 Bot 模型资源泄漏  ✅ 已修复（commit abc1234）
```

或

```
### P0-2 地图雾密度失效  ⏸️ 暂缓（原因：…）
```

**不要**把待办条目复制到其他文档里。
