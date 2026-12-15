# 「现成沙漠2地图」可行性评估（产品决策稿）

> 日期：2026-12-15　｜　范围：gun-game（纯静态 Three.js FPS）　｜　结论级别：选型建议，不含代码改动
> 结论先行：**市面上没有一个"合法 + 可直接接入"的 de_dust2 资产；而仓库里其实已经有一张程序化「沙漠二号」（`dust2`）。推荐走"精修现有程序化地图"路线，不引入外部地图资产。**
> 2026-12-15 追问补充（下载二手模型大幅魔改是否可行）见文末 [补充篇](#补充篇2026-12-15-追问二手-dust2-模型大幅魔改是否可行)。

---

## 1. 一句话回答

用户问"有没有现成的沙漠2可以直接拿来用"——**没有能直接用的**，原因不是找不到模型，而是两条硬约束同时卡住：

1. **技术**：现架构的地图 = 视觉网格 + **手写 AABB 碰撞体** + **2D 导航网格** + 出生点/包点/巡逻点/雷达矩形。外部 GLB 只带"视觉"，上面这些玩法数据一个都不带，等于搬来一个不能走、Bot 不会动、雷达全黑的空壳。
2. **版权**：Valve 原版地图不允许再分发；Sketchfab 上的 dust2 模型几乎都是 Valve 地图的二次搬运，上传者无权给出 CC 授权；Valve 自己的社区政策也写明"原版地图不应不经修改直接移植"。

---

## 2. 现状核实：现有地图是怎么来的

### 2.1 全部为代码程序化生成，零外部地图资源

| 事实 | 证据 |
| --- | --- |
| 7 张地图全部由 JS 现场搭建，使用 Three.js 基础几何体 + 程序化 PBR 贴图 | [maps.js](file:///workspace/gun-game-mv6nwot4/src/maps.js)、[map.js](file:///workspace/gun-game-mv6nwot4/src/map.js)、[gfx.js](file:///workspace/gun-game-mv6nwot4/src/gfx.js) |
| 唯一的"外部模型"是枪械 GLB，走自研解析器内嵌进 JS | [glb.js](file:///workspace/gun-game-mv6nwot4/src/glb.js)、[gunassets.js](file:///workspace/gun-game-mv6nwot4/src/gunassets.js) |
| 全仓库没有地图贴图文件、没有 glTF/BSP 资源、没有 `GLTFLoader`/`fetch` 加载地图 | 资源目录仅 `assets/models/*.glb`（15 个枪模，17 MB） |
| **已有一张 dust2 风格地图** `dust2`「沙漠二号」，96×72 m | [maps.js](file:///workspace/gun-game-mv6nwot4/src/maps.js#L982-L1381)（约 399 行）、注册表 [maps.js](file:///workspace/gun-game-mv6nwot4/src/maps.js#L1457-L1468)、菜单 [index.html](file:///workspace/gun-game-mv6nwot4/index.html#L630) |

**现有 `dust2` 已实现**：A 大道 / 中路 / B 洞三路、A/B 双包点、A 平台 / 中场平台 / B 高台 / B 坑、出生点各 12 个、爆破 `sites`、生存/感染 `waveSpawns`、Bot 巡逻点（按阵营拆分）、开局集结与爆破推进延迟、大图专用导航参数。也就是说：**"dust2 布局"这件事已经做了，缺的是还原度与手感打磨，不是资产。**

### 2.2 地图契约（外部资产必须补齐的字段）

[game.js](file:///workspace/gun-game-mv6nwot4/src/game.js#L335-L385) 的 `loadMap()` 直接消费：

```js
{
  group,        // 视觉根节点
  colliders,    // AABB 列表（物理/子弹/寻路的唯一来源）
  spawns,       // [[蓝队...],[红队...]]，元素 {x,z,yaw}
  radarRects,   // 雷达底图矩形
  detail,       // 低画质可隐藏组
  bounds,       // 寻路/阴影/玩家边界
  update(),     // 每帧动画
  // 可选：sites（爆破包点）、waveSpawns（生存/感染）、nav、patrolPoints(byTeam)、
  //       openingTime/openingPoints、bombPushDelay、bombFlank
}
```

外部网格只能填 `group`，其余全部要另做。

### 2.3 物理与寻路的硬约束

| 约束 | 影响 |
| --- | --- |
| 碰撞体只有 **轴对齐盒体 AABB**，逐轴移动 + 最近面推出（[physics.js](file:///workspace/gun-game-mv6nwot4/src/physics.js#L20-L80)） | 不能直接吃三角网格；坡道、圆弧、楼梯都要拆成盒子 |
| **没有台阶自动上抬、没有斜坡行走**；上高台只能跳（跳高约 1.1 m，收脚 +0.45 m，现有地图用 ≤0.6–0.7 m 的阶梯箱） | 原版 dust2 的 A 坡、B 坡、猫道楼梯、CT 出生坡道搬进来会直接卡住玩家 |
| 导航是 **2D 均匀网格**，只把 `min.y<1.0 && max.y>0.2` 的盒子当障碍（[physics.js](file:///workspace/gun-game-mv6nwot4/src/physics.js#L423-L429)） | 高台在 Bot 眼里是实心障碍，**Bot 不会上高台**（已知问题 P1-58） |
| 雷达由 `radarRects` + `bounds` 绘制（[hud.js](file:///workspace/gun-game-mv6nwot4/src/hud.js#L605-L611)） | 外部网格没有矩形数据 → 雷达只剩一片底色 |
| 阴影相机范围按 `bounds` 拟合（[game.js](file:///workspace/gun-game-mv6nwot4/src/game.js#L279)）；玩家被 `bounds` 硬夹住（[player.js](file:///workspace/gun-game-mv6nwot4/src/player.js#L130-L149)） | bounds 与模型对不上 → 阴影裁切、玩家被"空气墙"挡住 |

### 2.4 能否加载外部地图资源？能，但只能按下面这套方式

- **只支持 GLB**：自研解析器要求 glTF 2.0 二进制 + 内嵌贴图（贴图必须来自 GLB 的 `bufferView`，[glb.js](file:///workspace/gun-game-mv6nwot4/src/glb.js#L96-L110)）。**不支持** `.gltf + .bin + 外链贴图`，也不支持 Draco / meshopt / KTX2-Basis 压缩，BSP 的烘焙光照贴图（lightmap/UV2）同样没有对应材质通路。
- **体积方式**：只能像枪模一样 base64 内嵌进 JS，体积 +33%；用 `fetch` 会破坏 `file://` 双击可玩。当前 `gunassets.js` 已 20.9 MB，全站首屏约 22 MB。
- **加载时序**：几何解析是同步的，但贴图走 `TextureLoader` 异步；`loadMap()` 是同步函数且没有加载页，会出现"先白模后贴图"。
- **资源释放**：`disposeMap()` 只释放几何体与材质，**不释放材质上的贴图**（[game.js](file:///workspace/gun-game-mv6nwot4/src/game.js#L323-L332)），切图会累积显存。

**最小改动清单**（若一定要接外部网格）：

1. 新增 `src/xxxassets.js`（base64 GLB）+ 在 [index.html](file:///workspace/gun-game-mv6nwot4/index.html#L827-L847) 脚本链中排在 `glb.js` 之后；
2. 在 `maps.js` 增加一个 `buildXxxGLB()`：解析 GLB → 填 `group`，并**另写** `colliders / spawns / radarRects / bounds / sites / waveSpawns / patrolPoints / nav`；
3. 加贴图预加载与加载态（否则首帧白模）；
4. 修 `disposeMap()` 释放 `material.map/normalMap/aoMap` 等；
5. 若模型含坡道/楼梯：要么在导出前"抹平"，要么给物理加斜坡/台阶支持（属于架构改动）。

---

## 3. 市面现成 de_dust2 资产逐项核实

> 说明：体积中标注"估算"的为按面数/贴图规格推算，未实际下载；实际以资产页为准。

| # | 来源 | 形态 | 许可 | 体积 | 自带贴图 | 适合第一人称碰撞/走位？ |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [Dedust2 · boris2010z](https://sketchfab.com/3d-models/dedust2-cf49a5a551ae45a0b7584533d0b3e375) | Sketchfab，12.4 万三角面 / 10.2 万顶点，2021 | 页面标 CC Attribution | 估算 5–20 MB（可选低分辨率 GLB） | 页面未标注，需下载确认 | ❌ 纯静态外壳；无碰撞、无点位；且为 Valve 地图二次搬运 |
| 2 | [Dust2-critical-strike](https://sketchfab.com/3d-models/dust2-critical-strike-4311daf51fd24a2cb40a98d021130dbf) | Sketchfab，11.4 万面 / 8.4 万顶点，2026-11 | CC Attribution | 估算 5–20 MB | 作者自述"贴图有问题" | ❌ 同上 |
| 3 | [De_dust2 Cs 1.6 Port](https://sketchfab.com/3d-models/de-dust2-cs-16-port-dfccaab0285549968c59efba06321055) | Sketchfab，0.95 万面（GoldSrc 低模），2026-12 | **CC BY-NC** | 估算 <5 MB | 需确认 | ❌ 仅非商用；ND/NC 与"可修改、可商用"冲突 |
| 4 | [De_dust2 dafug09](https://sketchfab.com/3d-models/de-dust2-dafug09-dar-creditos-1409d60e10794927a42edae795c15047) | Sketchfab，10.8 万面，2024-12 | CC Attribution | 估算 5–20 MB | 需确认 | ❌ 同上 |
| 5 | [CSGO Dust 2 Bombsite B](https://sketchfab.com/3d-models/csgo-dust-2-bombsite-b-695e12e7f82b4ef78c67204a82fc2174) | Sketchfab，2.2 万面，仅 B 点局部 | CC Attribution | 估算 <10 MB | 需确认 | ❌ 局部场景，非完整地图 |
| 6 | [de_dust2_csgo$ver（CSS 地图）](https://csprofi.ru/counter-strike-source/css-maps/de-maps-css/110-de_dust2_csgover.html) | Source `.bsp` 地图 | **CC BY-NC-ND 4.0** | — | 是 | ❌ 禁止修改、禁止商用；且需 BSP 管线 |
| 7 | [OLD DUST2（GameMaps）](https://www.gamemaps.com/details/30750) | CS:S `.bsp` 整包 | 未给出可复用许可 | 83.5 MB zip | 是 | ❌ 仅限 Source 引擎，且为再上传 |
| 8 | [s&box de_dust2](https://sbox.game/florn/de_dust2/version/34340) | s&box 平台移植 | 平台内使用，非开源资产 | 贴图 224.6 MB / vpk 34.4 MB | 是 | ❌ 平台绑定，不能导出为 glTF |
| 9 | CS2 官方地图导出 | [Source 2 Viewer](https://s2v.app/ValveResourceFormat/guides/exporting-maps.html)（工具 MIT）把 `de_dust2` 导成 glTF | **内容版权归 Valve**，不可再分发 | 估算 50–200 MB（未优化） | 是（含烘焙光） | ⚠️ 几何可用，但无碰撞/点位；法律不可分发 |
| 10 | CS:GO / CS:S BSP 导入 | [SourceIO](https://developer.valvesoftware.com/wiki/SourceIO)（Blender 插件，MIT）直接导入 BSP → 导出 glTF | 同上，内容归 Valve | 取决于导出精度 | 是 | ⚠️ 同上；坡度/楼梯仍需处理 |
| 11 | [cs2.c](https://pccentral.net/cs2-c-open-source-counter-strike-2-recreation-benchmark/) | MIT 开源 CS2 复刻引擎 | 代码 MIT，**不含任何 Valve 资产**，要求用户自备正版 CS2 | — | 用户本地提供 | ❌ 是 C 引擎，不是可借用资产；但印证了行业做法 |

**关键判断**：#1–#5 的 CC 授权是**上传者单方面声明**，其底层几何/贴图来自 Valve 地图，上传者无权授权；#6 的 ND 直接禁止修改；#9/#10 的产物是 Valve 版权内容，只能自用不能随游戏分发。

---

## 4. 版权边界：Valve 原版能不能搬

**结论：不能直接搬，风险在"再分发"和"原版地图逐字移植"两处。**

1. **Valve 官方立场（社区政策，非正式授权）**：[Mod Content Usage](https://developer.valvesoftware.com/wiki/Mod_Content_Usage) 写明——非商业 mod / 同人游戏可以把 Valve 第一方素材（模型、贴图、音效等）移植到其他引擎；**但"原版地图（vanilla maps）一般不应不经反编译和修改就逐字移植"**；商业发行必须事先联系 Valve 获得授权；跨引擎使用 Source 贴图/材质仅限"商业且运行在 Source 上"的情形。
2. **反编译/复刻的定性**：[Decompiling Maps](https://developer.valvesoftware.com/wiki/Decompiling_Maps) 明确："未经许可且未署名地发布他人作品的复刻、修改或近似版本，可能构成版权侵权。"
3. **Steam 用户协议**：内容授权仅限个人非商业使用，不得转售/转授权/再分发。
4. **地图"布局"本身**：独立重建三路结构、包点位置、视线关系，版权风险显著低于搬运网格与贴图；但**名称（de_dust2 / Dust II）、原作美术风格识别、Valve 商标与角色**不要用。仓库现在用「沙漠二号」而非 de_dust2，这个做法是对的，应保持。
5. **实际风险等级**：
   - 搬 Valve 原版网格/贴图并入仓库分发 → **高**（DMCA 下架、发行渠道拒审）；
   - 用 Sketchfab 的 CC-BY 移植模型 → **高**（授权链断裂，且仍需署名 Valve 无法满足）；
   - 自研程序化重建布局、原创贴图 → **低**。

---

## 5. 路线评估

### 路线 A：直接接入现成 dust2 资产

| 维度 | 评估 |
| --- | --- |
| 做法 | 下载 Sketchfab GLB（或 Source2Viewer 导出）→ 内嵌 JS → 新 build 函数 → 另写碰撞与点位 |
| 工作量 | **大**。1 个资源文件 + 1 个 build 函数 + 异步加载/贴图释放改造 + **150–300 个 AABB 碰撞盒** + 12×2 出生点 + 2 包点 + 6 刷怪点 + 20 巡逻点 + 雷达矩形 + bounds/nav 调参 |
| 体积 | 估算 +20–60 MB（base64 后），首屏 22 MB → 45–85 MB；贴图显存另计 |
| 版权 | **高**（无干净许可，见 §3/§4） |
| 多模式适配 | **全部重做**：爆破 `sites`、生存/感染 `waveSpawns`、巡逻 `patrolPointsByTeam`、开局节奏字段 |
| Bot A* 适配 | **高**：2D 网格无法表达高台，原版猫道/A 平台/B 平台在 Bot 眼里是障碍；斜坡/楼梯无物理，玩家也会卡住 |
| 结论 | **不推荐**。投入最大、风险最高，且做完仍要重写一半地图数据 |

### 路线 B：精修现有程序化 `buildDust2`（推荐）

| 维度 | 评估 |
| --- | --- |
| 做法 | 在 [maps.js](file:///workspace/gun-game-mv6nwot4/src/maps.js#L982-L1381) 内对齐 dust2 关键布局与地标，补垂直空间与平衡；少量改 [hud.js](file:///workspace/gun-game-mv6nwot4/src/hud.js) 雷达缩放、[ai.js](file:///workspace/gun-game-mv6nwot4/src/ai.js) 巡逻点 |
| 工作量 | **小–中**。单文件为主；已有 `sites / waveSpawns / patrolPointsByTeam / openingPoints / bombPushDelay / bombFlank / nav` 全部可复用 |
| 体积 | **0 新增**（复用 `gfx.js` 程序化贴图），首屏不变 |
| 版权 | **低**（布局灵感 + 原创几何/贴图/名称） |
| 多模式适配 | **零**，契约已满足 |
| Bot A* 适配 | **低–中**：高台仍不可达（P1-58），但可用"高台不设巡逻点 / 只给玩家用"的现状策略；若要 Bot 上高台，需第二导航层（单独排期） |
| 结论 | **推荐**。唯一同时做到"零版权风险 + 零架构改造 + 零体积增长"的路线 |

### 路线 C：混合方案（外部/外包美术外壳 + 程序化碰撞与导航）

| 维度 | 评估 |
| --- | --- |
| 做法 | 请美术/买原创模块化沙漠建筑件（墙、门洞、箱体）做成 GLB 内嵌，视觉换皮；碰撞、导航、点位仍手写程序化数据 |
| 工作量 | **中–大**。资源管线（Blender 离线减面/烘焙 → GLB → base64）+ 异步加载 + 贴图释放 + 视觉与碰撞对齐 |
| 体积 | 估算 +10–40 MB |
| 版权 | **中**：取决于来源，自制/CC0 可行；任何 dust2 移植件不可行 |
| 多模式适配 | **零**（契约不变） |
| Bot A* 适配 | **中**：碰撞仍由我们控制，A* 不受影响；但视觉斜坡若与 AABB 不一致会"看起来能走实际走不了" |
| 结论 | **可选升级项**，建议放在 B 完成、且确认要提升画面时再做；不作为本轮首选 |

---

## 6. 推荐方案

**选 B：把现有「沙漠二号」打磨成"玩家一上手就认得出是 dust2"的版本。**

理由（按权重）：

1. **合法性唯一确定**：不搬 Valve 资产，只借鉴布局与节奏；名称继续用「沙漠二号」。
2. **工程量最小**：地图契约、7 种模式、C4 包点、生存刷怪、Bot 巡逻与寻路都已在地图里，改的是"内容"不是"系统"。
3. **体积与性能不变**：不增加首屏体积，不引入贴图显存与异步加载问题。
4. **"现成"的其实已经在仓库里**：缺的是布局还原度（长门/坑/短道/猫道/B 门）与已知体验问题，不是缺资产。

### 6.1 建议的本轮改动清单（可直接排给开发）

| 优先级 | 事项 | 落点 | 验收 |
| --- | --- | --- | --- |
| P0 | 布局对齐：补"长门 + 坑""短道/猫道入口""B 门"三个 dust2 识别点，在 96×72 m 内做取舍 | `maps.js` `buildDust2` | 三处地标可从雷达与第一人称辨认；不产生 >30 m 直通视线 |
| P0 | 垂直空间改为"跳箱阶梯"表达（沿用 ≤0.7 m 落差），避免出现走不上去的视觉斜坡 | `maps.js` | 玩家可从地面连续跳上 A 平台 / 中场平台 / B 高台；无卡死点 |
| P0 | 爆破平衡：进攻方前移 / 中路加掩体，把安放率从 2/24（约 8%）提到 30–40% | `maps.js` + `game.js` 回退逻辑 | 20 回合样本安放率 ≥30% |
| P1 | 雷达按地图 `bounds` 动态缩放（当前固定 32 m 半径，大图不可读） | `hud.js` | 96×72 m 全图可读，包点与队友位置不重叠 |
| P1 | 关键咽喉净宽 ≥1.4 m（当前部分缝隙约 0.5 m，导航只剩 0–1 格） | `maps.js` | 0.75 m 网格下咽喉连续可通行，Bot 不贴墙抖动 |
| P1 | 高台与 Bot：明确"高台只给玩家"或补第二导航层 | `ai.js` / `physics.js` | 高台不成为 Bot 卡死点；巡逻点不落在不可达平台 |
| P2 | 文档同步（ARCHITECTURE 仍写 14 脚本/6 图，实际 21/7） | `docs/ARCHITECTURE.md` | 脚本数、地图数、地图列表与代码一致 |

### 6.2 验收标准（整图级别）

- 7 张地图互切无报错、无贴图泄漏（显存不随切换次数增长）；
- `dust2` 蓝/红各 12 个出生点均不在碰撞体内，出生 3 秒内可移动；
- 导航网格覆盖三条主路 + A/B 点，Bot 能独立完成"出生 → 三路 → 包点"；
- 团队竞技/个人竞技/爆破/生存/感染防守 5 类模式各跑 1 局无卡死；
- 爆破 20 回合样本安放率 ≥30%；
- 开局首枪时间落在 12–15 s（沿用现有平衡目标）。

### 6.3 不建议做的事

- 不要把 Valve 的 `de_dust2.bsp`、贴图或 Source2Viewer 导出的 glTF 放进仓库；
- 不要用 Sketchfab 的 CC-BY dust2 模型（授权链不成立，署名义务也无法履行）；
- 不要为了"像原版"而给物理加斜坡后再让 Bot 走 2D 网格——那是两个独立的大改动，应拆开排期。

---

## 7. 需要产品/法务确认的问题

1. 本项目是否**明确非商业**（决定 Valve 对同人素材的容忍政策是否适用）？
2. "沙漠2"的目标是**1:1 视觉还原**，还是**dust2 的路线与节奏手感**？前者只能走外包原创美术（路线 C），后者走 B 即可。
3. 是否接受首屏体积从约 22 MB 增长到 45 MB 以上？若不接受，路线 A/C 直接出局。
4. 是否愿意为"高台可达性"单独排一期物理/导航改造（斜坡 + 多层导航）？这是原版 dust2 垂直度的前置条件。

---

## 8. 来源

- [Valve Developer Community · Mod Content Usage](https://developer.valvesoftware.com/wiki/Mod_Content_Usage)
- [Valve Developer Community · Decompiling Maps](https://developer.valvesoftware.com/wiki/Decompiling_Maps)
- [Valve Developer Community · SourceIO](https://developer.valvesoftware.com/wiki/SourceIO)
- [Source 2 Viewer · Exporting Maps](https://s2v.app/ValveResourceFormat/guides/exporting-maps.html)
- [ValveResourceFormat（Source 2 Viewer）LICENSE · MIT](https://github.com/ValveResourceFormat/ValveResourceFormat)
- [Sketchfab · Dedust2](https://sketchfab.com/3d-models/dedust2-cf49a5a551ae45a0b7584533d0b3e375)
- [Sketchfab · Dust2-critical-strike](https://sketchfab.com/3d-models/dust2-critical-strike-4311daf51fd24a2cb40a98d021130dbf)
- [Sketchfab · De_dust2 Cs 1.6 Port](https://sketchfab.com/3d-models/de-dust2-cs-16-port-dfccaab0285549968c59efba06321055)
- [Sketchfab · De_dust2 dafug09](https://sketchfab.com/3d-models/de-dust2-dafug09-dar-creditos-1409d60e10794927a42edae795c15047)
- [Sketchfab · CSGO Dust 2 Bombsite B](https://sketchfab.com/3d-models/csgo-dust-2-bombsite-b-695e12e7f82b4ef78c67204a82fc2174)
- [Sketchfab Help · Downloading 3D models（格式与许可）](https://help.sketchfab.com/en/articles/16152217-downloading-3d-models)
- [csprofi · de_dust2_csgo$ver（CC BY-NC-ND 4.0）](https://csprofi.ru/counter-strike-source/css-maps/de-maps-css/110-de_dust2_csgover.html)
- [GameMaps · OLD DUST2（CS:S，83.5 MB）](https://www.gamemaps.com/details/30750)
- [s&box · de_dust2 文件体积](https://sbox.game/florn/de_dust2/version/34340)
- [PC Central · cs2.c（MIT，不含 Valve 资产）](https://pccentral.net/cs2-c-open-source-counter-strike-2-recreation-benchmark/)

---

## 附：仓库内相关证据索引

| 主题 | 位置 |
| --- | --- |
| 现有 dust2 实现 | `src/maps.js:982-1381` |
| dust2 注册信息 | `src/maps.js:1457-1468` |
| 地图契约与加载 | `src/game.js:335-385` |
| AABB 碰撞 | `src/physics.js:25-80` |
| 2D 导航网格 | `src/physics.js:423-470` |
| 雷达绘制 | `src/hud.js:605-611` |
| 阴影拟合 | `src/game.js:279` |
| 玩家边界夹取 | `src/player.js:130-149` |
| GLB 解析与贴图内嵌 | `src/glb.js:35-110` |
| 地图贴图资源释放 | `src/game.js:323-332` |
| 已知地图问题（雷达/高台/窄缝/爆破） | `docs/TODO.md` P1-56、P1-58、P1-60、P0-19 |

---

## 补充篇（2026-12-15 追问）：二手 dust2 模型大幅魔改是否可行

> 问题：把 Sketchfab 上二次搬运的 dust2 下载下来，改材质、改布局、重新拓扑，能不能直接用于游戏？
> 口径：以下是产品选型用的实务分析，**不构成法律意见**；对外发布前建议让法务过一遍。

### 补-0 结论

**不值得。** 三个理由，按决定性排序：

1. **修改不产生"新授权"**：演绎作品的版权只覆盖你新增的部分，不覆盖底层素材；改材质/重拓扑不能把 Valve 的权利"洗"成上传者的 CC 授权。
2. **"改到面目全非"等于没用这个资产**：如果改到看不出原图，法律上你靠的是"独立创作"而不是"授权"，此时模型的利用价值已经归零，却仍要承担"接触过原作"的举证风险。
3. **技术上省不掉任何接入工作**：魔改后仍要补 AABB 碰撞、2D 导航、点位、坡道/台阶、加载与释放；工作量 ≥ 路线 A，而路线 A 已经大于路线 B。

### 补-1 版权四问

#### Q1：大幅修改能不能形成可用的新授权？

**不能。**

- 美国版权局 [Circular 14](https://www.copyright.gov/circs/circ14.pdf)：「演绎作品的版权仅覆盖首次出现在该作品中的新增、修改或其他新素材，**不延伸到任何既有素材**」，且演绎不能延长原作品的保护期。
- 我国 [《著作权法》第三条](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html) 保护的是有独创性的表达；[最高人民法院的示范判决](https://www.court.gov.cn/zixun/xiangqing/463511.html) 明确：**游戏玩法规则属于思想/系统/操作方法，不受著作权保护，受保护的是对规则的独创性表达**。
- [最高人民检察院的类案指引](https://www.spp.gov.cn/spp/llyj/202512/t20251220_713968.shtml) 进一步说明：若只在原作基础上局部调整、细微差别占比低、**未改变核心独创性表达**，整体仍构成实质性相似，属于"非精确复制"而非合法改编。

**落到 dust2 上**：换一套贴图、重拓扑表面、挪几个箱子，只要空间比例、标志性建筑轮廓、"整体观感"还能被认出来，就仍是侵权演绎；改到完全不可辨认，那你做的就是新地图，不需要这个模型。

#### Q2：上传者标注的 CC 授权对 Valve 资产有效吗？

**对 Valve 的部分无效。**

- [CC BY 4.0 法律文本](https://creativecommons.org/licenses/by/4.0/legalcode.en) 的「Considerations for licensors」要求许可人**先取得所有必要权利**，并清楚标注不受许可约束的第三方材料；[CC 官方 FAQ](https://creativecommons.org/faq/) 也说明 CC 许可只覆盖许可人自己持有的著作权，商标等其他权利不在其中。
- 因此：上传者只能授权**他自己新增的部分**；Valve 的网格、贴图、布局表达，他无权处分，CC 授权落空。
- 三种常见许可都救不了：CC BY 只解决"署名"、不解决"授权"，真正的权利人 Valve 并未同意；CC BY-NC 禁止商用；CC BY-ND 直接禁止修改。
- 平台侧也印证这一点：[Sketchfab 帮助中心](https://help.sketchfab.com/en/articles/16152217-downloading-3d-models) 只说明"下载即须遵守该模型标注的许可"，并不对上传者的权利瑕疵做担保。

#### Q3：Valve 的 Mod Content Usage 对"修改后使用"具体怎么规定？

[Mod Content Usage](https://developer.valvesoftware.com/wiki/Mod_Content_Usage) 的原文要点：

- **非商业 mod / 同人游戏**：Valve 第一方素材（模型、贴图、材质、音效等）**可以**在 Valve 游戏之间移植，**也可以移植到其他引擎**（含非 Source 引擎）。
- 但紧接着一句关键限制：**"原版地图（vanilla maps）一般不应不经反编译和修改就逐字移植"**——言下之意，"反编译 + 修改"才是被容忍的形态，"原样搬运"不是。
- 该容忍**不覆盖**游戏代码，也不覆盖社区 Workshop 地图里的第三方素材。
- **商业发行**：必须事先联系 Valve 取得授权；跨引擎使用 Source 贴图/材质**不在**默认允许范围（仅"商业且运行在 Source 上、且不含 Valve 商标"的情形被明确提及）。
- 性质提醒：这是 Valve 开发者社区的实务说明，**不是许可协议**，随时可能收紧，也不能对抗 DMCA。

#### Q4：非商业 vs 商业，风险等级

| 场景 | 依据 | 风险等级 |
| --- | --- | --- |
| 用 Sketchfab 二手 CC-BY 模型，改材质/重拓扑后接入 | 授权链断裂，上传者无权处分 Valve 素材 | **高**（与是否商业无关） |
| 反编译 Valve 地图 → 修改 → 非商业同人、公开仓库分发 | 落在 Valve 容忍区间，但仍非许可；仓库/release 属"向公众再分发" | **中**（可能被下架、发行平台可拒） |
| 同上，但不公开、仅本地自用 | 容忍区间 | **低**（仍非合法授权） |
| 任何形式的商业化（广告、付费、打包发行） | 跨引擎 + 商用需书面授权 | **高**（直接阻断发行） |
| 只参考布局、几何与贴图全部自建 | 思想/表达二分，未复制表达 | **低** |

> 补充：本仓库是公开 GitHub 仓库且有 release 产物，"非商业"只能降低被追责的意愿，不能改变"向公众再分发"的事实。

### 补-2 实务上相对安全的做法

按风险从低到高：

1. **只把 dust2 当设计参考，自建全部表达（推荐）**：用文字规格描述路线拓扑、包点关系、视线长度、回合节奏，几何、贴图、名称全部原创。可以看截图/视频做参考，但**不导入、不描摹网格，不复用贴图**。这正是路线 B。
2. **原创模块化沙漠建筑件**：自制或采购可商用（CC0/Standard）的墙、门洞、拱门、箱体，程序化拼装，碰撞仍手写。视觉可以"像沙漠小镇"，但不复刻 Valve 的具体建筑。
3. **反编译 Valve 地图后修改，非商业、不公开**：落在 Valve 容忍区间，但一旦公开分发就进入"中风险"，且要保留署名、不做商业化。
4. **下载二手 CC-BY 模型改一改当自有资产**：不可行，授权无效，修改不洗白。

#### 布局和玩法结构受著作权保护的强度（实践口径）

| 层次 | 内容 | 保护强度 | 实践建议 |
| --- | --- | --- | --- |
| 玩法/结构 | 三路拓扑、A/B 两点、长门/中门/短道的连接关系、交火节奏 | **弱**（接近思想/规则，多数判例不单独保护） | 可以借鉴，玩家"一眼认出是 dust2 的路线"通常没问题 |
| 整体观感 | 具体尺寸比例、掩体位置组合、空间序列形成的"整体概念与感觉" | **中**（可能作为视听/图形作品整体比对） | 不要做 1:1 尺寸复刻；关键地标做原创变体 |
| 具体表达 | 建筑造型、贴图、道具、名称/Logo、角色 | **强** | 一律不要复用 |

- 美国第九巡回法院在 [Micro Star v. FormGen](https://h2o.law.harvard.edu/collages/15474) 中认定：**描述关卡布局的 MAP 文件本身可以构成演绎作品**；该案中 mod 还直接使用了原作美术，法院据"整体观感"认定实质性相似、且商业发行不构成合理使用。这说明"只搬布局数据"并非绝对安全，**布局 + 原作美术**的组合最危险。
- "Clean room" 的正确用法：[先由一组人只看原作、产出不含表达的规格说明，再由另一组人只按规格从零制作](https://www.legal500.com/intelligence/nigeria/intellectual-property/the-adobe-ai-clones-where-is-the-ip-line-drawn)。它主要用于证明"独立创作"，但**不能洗白实际复制**——如果制作组仍然照着原模型描，clean room 形式也救不了。

### 补-3 技术：魔改后接入还缺什么，与精修 maps.js 的对比

| 缺口 | 现架构约束 | 魔改模型接入要补 | 精修 `maps.js` 要补 |
| --- | --- | --- | --- |
| 碰撞 | 只认 AABB；现有 dust2 已有约 100+ 个碰撞体（41 段墙 + 39 个木箱 + 20 个盒体 + 8 组油桶 + 5 个地面/边界） | 按真图重新手写，估算 150–300 个 | 已有，只改布局 |
| 寻路 | 2D 均匀网格，高台=障碍（P1-58） | 全部导航参数 + 高台需第二层导航 | 已有 |
| 坡道/台阶 | 无 step-up、无斜坡；只能跳约 1.1 m | 抹平坡道，或改物理（架构改动） | 用 ≤0.7 m 跳箱表达，已有范式 |
| 出生/包点/刷怪/巡逻 | 契约必需 `spawns / sites / waveSpawns / patrolPoints` | 全部重写 | 已有 |
| 雷达 | 依赖 `radarRects` | 逐段重画 | 已有 |
| 资源格式 | 只吃 GLB、贴图必须内嵌；不支持 Draco/meshopt/KTX2 | 重新导出/打包 GLB，贴图转内嵌 | 0 |
| 体积/首屏 | 当前 21 个脚本同步加载、约 22 MB（`gunassets.js` 20.9 MB） | +20–60 MB 估算（base64 +33%），解析与首帧明显变慢 | 0 |
| 释放 | `disposeMap()` 不释放材质贴图 | 修释放逻辑 + 实测显存 | 0 |
| 材质/光照 | `MeshStandardMaterial`，无 lightmap 通路 | 重烘焙或重做 PBR，否则原图烘焙光丢失 | 0（程序化贴图） |
| 阴影/边界 | 按 `bounds` 拟合、玩家被 `bounds` 夹取 | `bounds` 与模型对齐 | 已有 |

**工作量对比**：

- 魔改接入 = 路线 A 的全部接入成本 + 美术重做（重拓扑/材质/烘焙）成本 + 更高的法律风险。
- 精修 `maps.js` = 布局与平衡调整，玩法数据全部复用。
- 量级：魔改接入 **大**，精修 **小–中**；且魔改**不减少任何一项**接入工作。

### 补-4 一句话结论

**这条路不值得走。** "魔改"既洗不白授权，也省不掉接入成本；它是"路线 A 的成本 + 美术重做的成本 + 更高的法律风险"，收益只有"更像原版"。要更像 dust2，走路线 B 做布局对齐即可。

### 补-5 补充来源

- [U.S. Copyright Office · Circular 14: Copyright in Derivative Works and Compilations](https://www.copyright.gov/circs/circ14.pdf)
- [Creative Commons · BY 4.0 法律文本（Considerations for licensors）](https://creativecommons.org/licenses/by/4.0/legalcode.en)
- [Creative Commons · FAQ（许可范围）](https://creativecommons.org/faq/)
- [Valve Developer Community · Mod Content Usage](https://developer.valvesoftware.com/wiki/Mod_Content_Usage)
- [Valve Developer Community · Decompiling Maps](https://developer.valvesoftware.com/wiki/Decompiling_Maps)
- [最高人民法院 · 如何保护游戏玩法规则（示范判决）](https://www.court.gov.cn/zixun/xiangqing/463511.html)
- [最高人民检察院 · 厘清复制改编边界，确立"二次创作"认定规则](https://www.spp.gov.cn/spp/llyj/202512/t20251220_713968.shtml)
- [Micro Star v. FormGen Inc.（Harvard H2O 案例全文）](https://h2o.law.harvard.edu/collages/15474)
- [Legal 500 · Clean-room 与独立创作](https://www.legal500.com/intelligence/nigeria/intellectual-property/the-adobe-ai-clones-where-is-the-ip-line-drawn)
- [中华人民共和国著作权法（国家版权局）](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html)
- [Sketchfab Help · Downloading 3D models（许可说明）](https://help.sketchfab.com/en/articles/16152217-downloading-3d-models)
