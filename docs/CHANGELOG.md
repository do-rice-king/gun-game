# 更新日志

> 遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 约定，版本号采用语义化版本 `MAJOR.MINOR.PATCH`。
> **维护约定**：每次代码变更必须在本文件「未发布」段追加一条，并标注对应待办编号（如 `P0-17`）。发布时把「未发布」内容移入新版本段并标注日期与 commit。待办见 [`TODO.md`](./TODO.md)，迭代计划见 [`ROADMAP.md`](./ROADMAP.md)。

## 版本含义

| 段位 | 何时递增 | 例子 |
| --- | --- | --- |
| MAJOR | 破坏性改动：模式结构、存档格式、键位方案重构 | v1 → v2 |
| MINOR | 新增功能/模式/地图/武器，且不破坏旧行为 | v1.3 → v1.4 |
| PATCH | 修复、数值微调、性能与文档修正 | v1.3.0 → v1.3.1 |

---

## [未发布]

### 变更
- [新增] 开局目标卡（P1-62）：每局开局展示 8 秒，含模式目标、当前关键状态与操作提示（爆破含 E、感染含 F、已解锁投掷物含 G/4）；按 H 可随时关闭 / 重新呼出并重新计时
- [新增] 死亡信息卡（P1-67）：玩家阵亡时展示 3.2 秒，含击杀者名字、武器、爆头标记、方向箭头与方位文字（前/后/左/右）、距离、击杀者剩余血量；重生时收起
- [新增] 结算页「我的本局」（P1-71）：K/D、爆头与爆头率、命中率（命中射击次数 / 开火次数，霰弹一次开火多枚弹丸只计一次）、金币拆分明细、累计局数/胜场/胜率与余额；新增「换模式」按钮直达新建游戏面板；`Store.stats()` 暴露累计战绩
- [变更] 受击反馈分级与来源（P1-66）：方向红弧按伤害分为擦伤（<15）/ 中创（15–34）/ 重创（≥35），准星上方显示「受击 · 来自 攻击者名」1.6 秒；换弹改为弹药数字外圈环形进度 + 武器名后缀「换弹中」
- [新增] C4 状态常驻条与雷达标记（P1-65）：爆破模式计分条下常驻「C4 未安放 · 安放点 X 点 / C4 已安放 · 爆炸倒计时 Ns / 回合休整」；雷达标出本回合安放点（金圈字母）与已安放的 C4（红圈闪烁，超出半径钉在边缘）
- [新增] 完整键位表（P1-64）：设置面板新增 15 行键位表，补齐 G/4 投掷物、H 目标卡、Tab 战绩、F 承诺、E 仅安放等说明；主菜单键位提示同步补齐
- [变更] 第一人称改为 **CF/CSGO 风格 viewmodel（默认启用）**：把枪沿 +Z 朝相机拉近到 z=-0.38、scale=0.52，木枪托落到相机近裁剪面后方自动消失（真实 FPS 中枪托顶肩、位于相机后方），画面只剩机匣/护木/枪管/弹匣、无手臂；`?vm=classic` 回退到旧的「迷彩手臂+完整枪」观感，可调参数 `s/fov/x/y/z/ry/arm`。`src/weapons.js`（P1-102）
- [变更] GLB 角色与队伍色装备层改为**默认启用**：`?actor=proc`（或 `0`/`off`）关闭角色、`?ggear=0` 关闭装备层；模板加载失败仍自动回退程序化角色（P1-102）
- [新增] 第一人称真手臂实验方案（默认关闭，`?vmarms=1` 开启）：`src/actorGLB.js` 按骨骼权重从同一具 GLB 士兵抽取手部网格，共享骨架与持枪 IK，VM 枪组与角色 gun-local 坐标系对齐；`src/weapons.js` 在真手臂可用时不再叠加程序化手臂。当前观感仍未达标，保留为可切换实验，不替代现有 `gfx.js` 升级版程序化手臂（P1-102）
- [新增] 真 GLB 角色三处观感优化（P1-102）：
  - [新增] 装备覆盖层增加背部识别件（后背同色识别板 + 两条竖束带，10 件 360 顶点 120 面），正反面都能区分队伍；`shots/glb-gear-back-check.html` 前后对照页
  - [新增] 持枪 IK：`src/actorGLB.js` 在每帧 `mixer.update()` 后用两关节解析 IK 覆盖左右臂骨骼（右上臂/右前臂、左上臂/左前臂），手目标点挂在枪组的握把/护木上；腿照常走/跑、双手贴枪不再悬浮或甩臂，`?hold=0` 可关；`shots/glb-hold-check.html`（4 视角）+ `shots/glb-hold-motion-check.html`（走/跑双手跟枪，手-枪距离 0.0000）
  - [变更] 第一人称手臂升级为与第三人称特战兵同款：`src/gfx.js` `buildArms()` 改用迷彩袖 + 皮革战术手套 + 硬塑护指，腕带改低饱和哑光避免强光下发亮（原纯蓝袖管移除）；手掌关键坐标不变，枪械握持不受影响
- [新增] `src/actorGLB.js`：与 `CharacterModel` 同接口的真 GLB 骨骼动画角色（`?actor=glb` 开关、模板失败自动回退），`src/ai.js:17` 改条件构造、`index.html` 加一行脚本；新增 `shots/glb-actor-perf.html`（10 角色渲染层压测）与 `shots/glb-actor-integration-check.html`（真实游戏页开关检查）（P1-102）
- [新增] 队伍主体色机制：`src/actorGLB.js` 按 `JOINTS_0` 主导骨骼分区生成顶点色与迷彩贴图相乘，4 个可切换方案（`?gteam=`）、同队共享 geometry、不增 draw call；新增 `?gtex=1` 第二套机制（保留迷彩明度斑块、整体重做蓝灰/红棕配色贴图）；`shots/glb-team-color.html` 五方案对照页（P1-102）
- [新增] 队伍色第三套机制「装备覆盖层」（`?ggear=1`，默认关闭可回退）：`src/actorGLB.js` 把 7 个纯队伍色识别件（胸前板/双肩带/双臂章/双盔侧贴片，252 顶点 84 面）烘成带 `skinIndex/skinWeight` 的独立 `SkinnedMesh`，共享骨架随动画变形、每角色仅 +2 draw call（含阴影 pass）；挂点依据 `shots/glb-bone-probe.html` 实测骨骼坐标，对照页 `shots/glb-team-gear.html`（`?zoom=1` 近景）。10 角色压测 76→96 calls、5,980,152→5,981,832 tris，尺度契约不变（P1-102）
- [修复] 同步 XHR 在 document 上下文不能设 `responseType`，改 `x-user-defined` MIME + `responseText` 逐字节还原；压测页 `applyBoneTransform` 结果不再重复乘 `matrixWorld`（attached 模式已由 `bindMatrixInverse` 抵消，否则误判模型仅 1.8cm 并错误放大 100×）（P1-102）
- [变更] 第三人称角色材质分层：布料启用 `aoMap`（复用 `G.fabric()` 的 ORM R 通道），作战服/裤子/背心/织带/皮革手套/皮靴/硬塑护具/喷漆盔壳/护目镜/金属/皮肤各自独立的粗糙度与法线强度；弹匣袋与肩甲加入投影白名单（P1-98）
- [变更] 新增 `shots/character-preview.html`：改造前/后左右对照的独立预览页（不入游戏包，仅供验收）
- [新增] `src/glb.js` 支持 glTF 骨骼与动画：`JOINTS_0`/`WEIGHTS_0` → `skinIndex`/`skinWeight`、`json.skins` → Bone 层级 + `Skeleton` + `inverseBindMatrices`、带 skin 的图元改 `SkinnedMesh` 并 `bind()`、`json.animations` → `AnimationClip`；补 `GL.cloneSkinned()` 重绑定克隆（vendor UMD 不含 SkeletonUtils）。静态枪模行为不变（P1-102）
- [新增] `shots/glb-skin-check.html` 与合成测试 GLB `shots/tmp/skin-test.glb`：无头 Chrome 自检骨骼/动画/base64 内嵌路径/重绑定克隆/静态枪模回归，全部通过（P1-102）
- [修复] `src/glb.js` 节点名按 `THREE.PropertyBinding.sanitizeNodeName` 净化：Mixamo 骨骼名含 `:`（如 `mixamorig:Hips`）会让 `AnimationClip` 轨道绑不到骨骼、动画静默不动，真实 GLB 自检才暴露出来（P1-102）
- [新增] `shots/soldier-check.html` + `shots/tmp/soldier.glb`：用真实免费 GLB（three.js Soldier，2 skin / 49 骨 / 4 动画 / 贴图内嵌）自检解析与动画驱动，数据层全部通过（P1-102）
- [修复] `src/glb.js` 的 `bind()` 改用单位阵（核对官方 `GLTFLoader.js` 后确认）：原来传 `mesh.matrixWorld` 会让蒙皮顶点被重复变换、画面拉成黑色细条；修复后真实 GLB 可正常渲染出带贴图的士兵（P1-102）
- [新增] `shots/model-gallery.html`：免费直链 GLB 的可切换预览页（切换模型/动画、拖拽旋转、滚轮缩放、线框开关），全部由 `src/glb.js` 加载渲染；先补下 6 个模型到 `shots/tmp/models/`（Xbot / Michelle / RobotExpressive / CesiumMan / RiggedFigure / BrainStem），逐个用无头 Chrome 截图核实画面完整。仅作加载器验证与选型对照，不入游戏包（P1-102）
- [新增] 找到并直接下载 4 个 **CC0 写实特战队/士兵** 候选到 `shots/tmp/models/`：`mint.gg` 的 Special Forces Soldier（19,148 tris / 1.83MB / 静态）、Soldier in Camouflage Uniform、SWAT Police Officer，以及 `grab3d.com` 的 **soldier-rigged**（13.57MB / 278,969 tris / 24 骨 / run+walk 两段动画 / 3 贴图内嵌 / 1.8m）——后者是首个「写实 + 会动 + 我能直下 + 许可干净」四者齐备的资产，已用 `LICENSE.txt` / `manifest.json` 核实 CC0 1.0 与 AI-assisted 披露，并在预览页验证蒙皮与 walk 动画正常（P1-102）
- [新增] 首次「有参照 + 高精细」3D 生成：用 mint.gg CC0 特战队正面 PNG 作参照图，20 万面 + PBR 生成 `shots/tmp/generated/generated_sf.glb`（27MB / 3 贴图内嵌 / 静态无骨骼 / Z-up 导出）与 `generated_model_20261212_0030_viewer.html` 查看页；观感为四眼夜视仪 + 露嘴面罩 + 战术背心的写实特战兵，质量明显优于此前候选，但体积/面数远超 10 Bot 预算，仅作高精度原型与外观参照（P1-102）

### 修复
- [修复] E 键说明统一为「按住安放 C4（仅爆破进攻方、安放点内）」，界面键位表与 README 一致（P1-63）
- [修复] 爆破模式安放 C4 后进攻方全灭不再直接结束回合：C4 继续倒计时，由爆炸（进攻方胜）或拆除（防守方胜）结算；安放前全灭仍判防守方胜
- [修复] 生存/感染防守结算金币拆解口径统一（P1-71）：`endSurvival` 改传 breakdown + coins，保留 P1-36 补回的胜负奖励，结算页不再只显示总额
- [修复] 跳蹲偶尔瞬移出地图并掉下去：`physics.js` 水平重叠推出改为选最近面（原来按移动方向会跨越薄围墙）；`player.js` 每帧把玩家 XZ 限制在 `map.bounds` 内（P1-103）
- [修复] Esc 没有退出游戏菜单：暂停遮罩改为带「继续战斗 / 选项 / 退出到主菜单」的菜单；Esc 与指针锁变化统一进入 pause()，选项面板关闭后回到暂停菜单（P1-104）

---

## [1.6.0] - 2026-12-11

> 对应 commit `a0a80b0`（与 v1.5.0 同批提交，按 `ROADMAP.md` 的语义分版）。

### 新增
- [新增] 个人竞技独立「对手数量（1–9）」配置，取代误导性的「几 v 几」（P0-22）

### 修复
- [修复] 感染模式 `respawn` 配置由 partial 改 off —— `cfg.respawnDelay` 在感染模式实际不可达（P1-90）
- [修复] 感染防守 red 人数无效、blue-1 无说明；开局全员人类的模式不再显示「我方/敌方」；摘要按模式输出正确语义（P0-23 / P1-91 / P1-96）
- [修复] `initialInfected` 字段真正接入 `beginInfection()`（P1-93）
- [修复] 开局按模式规范化配置，清理切模式后的不适用项残留（P1-95）
- [修复] 竞技模式描述改为「限时计分，歼灭可提前结束」（P1-97）
- [修复] F 键概率文案随承诺制规则同步（P1-92；规则改动见 v1.5.0）

### 变更
- [变更] 移除 `.section.disabled` 死 CSS；partial 角标仍生效（P1-94）

### 文档
- [文档] 配置合理性专项：3 名 Agent 并行排查模式配置，确认 ffa 几 v 几（P0-22）、感染防守 red 无效（P0-23）、感染 respawnDelay 不可达（P1-90）

---

## [1.5.0] - 2026-12-11

> 对应 commit `a0a80b0`（规则修复），同批含 `9e77bf6`（枪模修复）与 `6aa65fe`（文档补记）。v1.5.0 是阻断发布版本。

### 新增
- [新增] 6 张老图（运输船 / 沙漠仓库 / 夜间港区 / 环形雷达站 / 峡谷矿道 / 装配厂房）补齐爆破包点，7 张图现均支持每回合随机选 A/B 点（P0-19）
- [新增] 感染防守每名人类 2 次倒地机会，全员被感染即判负（P0-18）

### 修复
- [修复] 初始金币 999999 → 2000，全枪价格统一缩放至约 45%（总价 14600），旧档自动迁移；`?rich` 保留开发调试拉满（P0-17）
- [修复] 感染体复活 1 秒 → 4 秒且不再获得出生保护；转化不再满血（保留当前血量、下限 45）；胜负只统计存活人类（P0-20）
- [修复] F 键由「无成本反复切换 50% 概率」改为一次性承诺：按 F 必定成为首名感染者，不按则排除出抽取池；键位说明与 README 同步（P0-21）
- [修复] 生存/感染防守结算补回胜负奖励，不再被 `opt.coins` 吞掉（P1-36）
- [修复] 枪模纯白：`emissiveFactor=[1,1,1]` 未配 `emissiveMap`，导致 M870/SPAS12、MP5/Vector/UMP45、Deagle 共 9 把枪整枪白色自发光；改为按「factor × 贴图」渲染，无贴图时白色 factor 用黑色兜底（`9e77bf6`）

### 变更
- [变更] `glb.js` 补齐 glTF 材质特性：AO 遮蔽、`KHR_materials_emissive_strength`、alphaMode（MASK/BLEND）、`TEXCOORD_1`、`COLOR_0` 顶点色（`9e77bf6`）
- [变更] 感染模式描述、爆破包点说明、键位表与 README 同步到新规则

### 文档
- [文档] 新增多 Agent 并行审查报告 `docs/REVIEW_2026-12-11.md`，含 70+ 条改进项与证据
- [文档] 重写 `docs/TODO.md`：按 P0/P1/P2 重排全部待办（P0-17~21、P1-22~81、P2-82~89），历史已修复条目归档
- [文档] 新增 `docs/CHANGELOG.md`（本文件）与 `docs/ROADMAP.md`（版本迭代计划，v1.5.0~v2.0.0）

---

## [1.4.0] - 2026-12-11

> commit `33d6f41`（main / 1208）。以 git history 反推，此前无 CHANGELOG，本条为追溯补全。

### 新增
- [新增] 补充 README 并统一许可证说明（AGPL-3.0 + fc-weapons CC0/CC BY 署名）

### 修复
- 无

### 变更
- 无

---

## [1.3.1] - 2026-12-11

> commit `be2f2dc`。

### 新增
- [新增] 真实枪模全量接入：13 个唯一 GLB 模型映射 26 把武器，base64 内嵌 + 自写轻量 GLB 解析器，保持 `file://` 双击可用
- [新增] 军械库重构：分类标签 + 搜索 + 属性条 + 详情面板 + 独立 WebGL 3D 预览
- [新增] 近战武器与三槽位出战方案系统

### 变更
- [变更] `gfx.js` 旧程序化枪模保留为 `buildGunProcedural()` 回退路径

---

## [1.3.0] - 2026-12-10

> commit `3e361cf`。

### 新增
- [新增] 木箱穿透（按枪械 `penMax` / `penKeep` 配置）
- [新增] Esc 选项面板（主菜单与局内共用）
- [新增] FFA 个人竞技随机复活点

### 修复
- [修复] P0-1~P0-5 资源泄漏与画质 bug、P1-6~P1-11 性能问题、P2-12~P2-15 工程问题（详见 TODO 归档）

---

## [1.2.0] - 2026-12-09

> commit `a4dce5e`。

### 新增
- [新增] 感染模式三变体：经典感染 / 感染（F 键概率加成）/ 感染防守
- [新增] 武器从 10 把扩到 26 把（含程序化枪模与合成枪声）
- [新增] 模式专属配置界面：`FPS.modeDetails()` 驱动配置适用性标注与规则摘要

### 变更
- [变更] 统一 15 秒准备期；感染者 1 秒复活、近战 1.8m / 0.8s 间隔

---

## [1.1.0] - 2026-12-08

> commit `efc90cc`。

### 新增
- [新增] 三张地图：环形雷达站 / 峡谷矿道 / 装配厂房
- [新增] 项目文档：架构速查 `ARCHITECTURE.md` 与集中待办 `TODO.md`

---

## [1.0.2] - 2026-12-08

> commit `25c9b7c`。

### 修复
- [修复] 第四版多模式扩展收尾与 11 项修复

---

## [1.0.1] - 2026-12-07

> commit `77668ff`。

### 新增
- [新增] 武器库背包、金币经济、新地图、竞技模式、复活与下蹲、士兵模型重做

---

## [1.0.0] - 2026-12-04

> 首次部署快照 `releases/v1-20261204-first-deploy`（分支 `initial-1.0`，commit `a7981a7`）。

### 新增
- [新增] 浏览器 FPS 初版：Three.js r187、程序化场景/贴图/音效、团队竞技模式、运输船地图

---

## 历史提交对照（未纳入版本）

| commit | 说明 | 归属 |
| --- | --- | --- |
| `89ba6c0` | 第二版：3A 画质升级（HDR 后期、程序化 PBR、天空与水面着色器） | v1.0 前开发 |
| `c3e430f` | 开发环境初始金币拉满至 999999 | 见 P0-17，需在正式版前处理 |
| `1cfc26f` / `3b450d0` | 远端初始提交与合并 | 仓库整合 |
