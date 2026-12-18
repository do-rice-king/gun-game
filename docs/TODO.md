# 待办事项

> **本文件是待办与已知缺陷的唯一集中处。** 其他文档（`ARCHITECTURE.md`、`REVIEW_*.md`）只描述事实或分析，不记录待办。
> **基线**：commit `9e77bf6`（2026-12-11 核对）。行号仅作定位参考，**以函数名/符号名为准**。
> **问题来源**：`docs/REVIEW_2026-12-11.md`（6 名 Agent 并行审查，2026-12-11）。详细分析与对照表见该报告，本文件只维护可执行的待办条目。
> **历史条目**：P0-1~P0-5、P1-6~P1-11、P2-12~P2-15 已修复并提交，归档在文末，不再作为待办。
> **维护约定**：每次代码变更须同步更新 `CHANGELOG.md`；新增待办只写本文件，不复制到其他文档。

---

## 目录

- [P0 — 破坏核心规则与闭环](#p0--破坏核心规则与闭环)
- [P1 — 体验、公平与性能](#p1--体验公平与性能)
- [P2 — 打磨与工程债务](#p2--打磨与工程债务)
- [配置合理性专项](#配置合理性专项)
- [按模块归类索引](#按模块归类索引)
- [建议动手顺序](#建议动手顺序)
- [已修复归档](#已修复归档)
- [状态标记约定](#状态标记约定)

---

## P0 — 破坏核心规则与闭环

### P0-17 初始金币 999999，经济与成长系统完全空转  ✅ 已修复（本次改动）
- **模块**：`config.js` / `store.js` / `game.js`
- **证据**：`FPS.ECONOMY.start = 999999`（config.js:567）；新存档 `coins: FPS.ECONOMY.start`（store.js:33）
- **影响**：开局即可买齐全部付费枪（合计约 32400 金币）。击杀→奖励→解锁→变强的闭环从第 0 秒失效，胜负奖励（win 60 / lose 20）与 26 把枪的价格梯度全部失去意义。玩法与数值两路审查独立确认。
- **建议**：`start` 降到 1500–2500；kill 15 / win 100 / lose 40；全枪总价压到 12000–15000（目标 40–60 局解锁主线枪）。注意 `c3e430f` 提交说明是「开发环境初始金币拉满」，需确认是否要保留一个 debug 开关而非硬编码。

### P0-18 感染防守没有失败条件  ✅ 已修复（本次改动）
- **模块**：`game.js` / `config.js`
- **证据**：`resolveMode()` 对所有 infection 前缀模式 `respawn=true`（game.js:117）；全灭判负显式排除 `infectionDefense`（game.js:2568）；时间到直接 `endSurvival(true)`（game.js:2625）
- **影响**：人类不会全灭，玩家不可能输，防守的紧张感与胜利成就感被抽空。
- **建议**：给人类有限复活次数（如每波 2 次，耗尽即判负）；或改为据点被感染体持续占据 N 秒即失败。

### P0-19 爆破包点在 6 张老图上位于防守方出生点旁  ✅ 已修复（本次改动）
- **模块**：`game.js` / `maps.js`
- **证据**：`setupBomb()` 回退逻辑取「离中心最远的红方出生点」再向中心挪 2.6m（game.js:1769-1790）；只有 dust2 定义了 `sites`（maps.js:1265）
- **影响**：防守方开局即守包点，进攻方几乎无法安放，模式规则被破坏。dust2 自身也偏防守——实测安放率仅 2/24 回合（maps.js:1162-1167）。
- **建议**：每张图补 1–2 个 `sites`；或菜单禁止非 dust2 图选爆破。dust2 前移进攻方出生、增设中路掩体，安放率调到 30–40% 后复测。

### P0-20 感染体 1 秒复活 + 转化即满血，形成无限拉锯  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js` / `ai.js`
- **证据**：`infectedRespawn = 1`（config.js:14）；转化即满血满状态（game.js:1598-1603）；阵亡按 1 秒复活（game.js:2443）；胜利判定统计包含已死亡人类（game.js:2568）
- **交叉核对（修正）**：出生保护 2 秒（config.js:580 / game.js:1404）在开火后清除（ai.js:635 / weapons.js:367），并非全程无敌；但近战型感染体复活后若不出手仍保留保护，**需进游戏实测确认**。
- **建议**：感染复活改 3–5 秒或限制复活次数；转化按目标当前血量比例而非满血；胜利只统计存活人类。

### P0-21 F 键「赌一把」机制动机不成立  ✅ 已修复（本次改动）
- **模块**：`game.js` / `index.html`
- **证据**：准备期无冷却翻转 `infectionBoost`（game.js:1109-1119）；命中时 50% 选玩家，未命中仍从全体均匀抽取（game.js:1706-1711）；F 键未写入任何键位说明（index.html:536-540）
- **影响**：玩家不知道变成感染者有什么好处，多数人不会按；按了也有一半落空；反复切换零成本，决策退化成开关。
- **建议**：改为一次性承诺式选择——按 F = 自愿成为首名感染者，立即展示收益与代价；若保留概率制，至少让关闭 F 真正把玩家排除出抽取池，并播放可见的掷骰反馈。

---

## P1 — 体验、公平与性能

### P1 玩法与模式

- **P1-22** respawn / combat / ffa 只是三个布尔开关，换皮感最强 — 证据 `game.js:112-127/2627-2628` — 建议合并为「团队竞技」，复活时间（含不复活）与计分方式（队伍/个人）做成赛前选项
- **P1-23** infection_classic 与 infection 只差一个 F — 证据 `config.js:626-627` 规则表相同、`game.js:1710` 唯一差别是抽取池 — 建议合并为一个模式，用「玩家是否参与首名抽取」开关替代
- **P1-24** survival 与 infection_defense 共用波次，只有敌人皮不同 — 证据 `config.js:610-615/628-633`、`game.js:1557-1590` — 建议生存模式加独有机制（弹药稀缺、随机空投、撤离点）
- **P1-25** 竞技模式目标与结算自相矛盾 — 证据 `config.js:586` 称「歼灭一方获胜」但 `game.js:2627-2628` 时间到按击杀比分判胜 — 建议时间到改判平局，或改文案为「限时计分，歼灭可提前结束」
- **P1-26** 爆破无总时长上限，选 3 分钟却打满约 15 分钟 — 证据 `config.js:617-624/647` — 建议加总时长熔断，或提供「3 胜 / 60 秒」快速爆破预设
- **P1-27** 准备期 15 秒是空白等待，伤害屏蔽靠「全员同队」间接实现 — 证据 `game.js:1435-1443/2422-2424/2533-2544` — 建议允许自由移动、展示身份与 F 结果；显式加 `if (MODE.infection && G.prepLeft > 0) return;`
- **P1-28** 死亡惩罚 0 秒与 10 秒失衡，死亡期间无观战 — 证据 `config.js:689-694`、`game.js:2496-2503` — 建议常规模式限制 3/5 秒；选 10 秒必须提供观战镜头
- **P1-29** 感染防守中被转化的队友在清波时被永久删除 — 证据 `game.js:1566-1571` `clearInfectedBots()` — 建议波次结束恢复原人类并重生，或 HUD 明示
- **P1-30** 单局 3~15 分钟跨度但模式节奏没跟着变 — 证据 `config.js:570-575` 全局共享时长、生存最多 8 波填不满 15 分钟 — 建议按模式限定可选时长；波次模式改为「清完 N 波即胜」
- **P1-31** 击杀不转化为可见进度 — 证据 `game.js:2458` 明确「不再以击杀数提前结束」 — 建议团队竞技加「先到 N 杀获胜」并在 HUD 显示进度条

### P1 武器数值与公平

- **P1-32** M24（1600）是免费 AWM 的严格下位：伤害 105<110、弹匣 5<10、拉栓更慢 — 证据 `config.js:255-269` vs `114-128` — 建议降价至 400 以下，或改 damage 120 / rpm 55 / 弹匣 8
- **P1-33** SVD（2200）被 M110（1800）全面压制：TTK 0.40s vs 0.214s、弹匣 10 vs 20 — 证据 `config.js:213-226` vs `425-438` — 建议改 damage 75 / rpm 180 / 弹匣 10，降价至 1800
- **P1-34** `headMul=4` 导致「伤害≥25 即一枪爆头」泛滥，身体与爆头 TTK 断层 — 证据 `config.js:88/102/188/215` 等 — 建议步枪/机枪降到 2.6–3.0（AK 36×3=108 仍一枪、M4 30×3=90 不可），形成梯度
- **P1-35** Bot 从开局随机使用全部 26 把枪，无视玩家解锁进度；困难难度 Bot 拿 Barrett 一枪秒身体 — 证据 `ai.js:92-93`、`game.js:2426` — 建议 Bot 武器池按玩家已解锁过滤，或 Barrett/AWM 权重降到 1/4
- **P1-36** 生存/感染防守结算吞掉胜负奖励  ✅ 已修复（本次改动） — 证据 `game.js:2293-2297` `opt.coins` 覆盖，公式无 win/draw/lose — 建议补 `+ (success ? eco.win : eco.draw)`
- **P1-37** `boltTime` 是装饰参数，实际射速完全由 rpm 决定 — 证据 `config.js:125/266/281`、`weapons.js:366/406-410` — 建议 `b.cd = Math.max(60/d.rpm, d.boltTime)` 或把 rpm 调到与拉栓匹配
- **P1-38** 霰弹 `spreadAir` 1.5–1.6 低于冲锋枪 2.0–2.8，跳霰比跳 SMG 还准 — 证据 `config.js:162/346/360` vs `134/176` — 建议霰弹 `spreadAir` 提到 3.5–4.0
- **P1-39** 开镜收益压倒性（AWM 3.2°→0.02°，160 倍），腰射完全不可用 — 证据 `config.js:119/124`、`weapons.js:353-355` — 建议 `scope.spread` 提到 0.25–0.5，同时 `spreadBase` 降到 1.5–2.0
- **P1-40** AA-12 连射时 `recoilPitch 3.6 × 1.56` 抖到无法跟枪 — 证据 `config.js:164/277`、`weapons.js:382-386` — 建议 AA-12 降到 2.0–2.4；Barrett 可保留 4.6
- **P1-41** G18 标为 semi 却 rpm 380，且是唯一不能一枪爆头的手枪（22×4=88） — 证据 `config.js:146` — 建议改 `auto:true`、rpm 600–800、定价 300–400
- **P1-42** 数值缺乏统一模板，存在「拍脑袋」条目（破拆锤 DPS 83 < 免费匕首 100、AA-12 近距 DPS≈560） — 证据 `docs/TODO.md` 旧记录明示「由本轮配平」但无模拟记录 — 建议建立模板：每类 DPS≈250–350、身体 TTK 0.2–0.3s、`damage×headMul≈100±10`，脚本批量校验后再手调特色枪

### P1 Bot AI

- **P1-43** 丢视线后 1.2s 内仍追踪玩家实时坐标，绕柱后 Bot 已预瞄出口 — 证据 `ai.js:543/553-556` — 建议改用 `lastSeen` + 随机偏移，或压到 0.25s
- **P1-44** 固定米制瞄准误差（hard≈0.63m）导致远距过准：60m 处仅约 0.6° — 证据 `ai.js:570-575/600` — 建议改角误差，随距离放大
- **P1-45** Bot 无限备弹（999），玩家要管弹药/经济 — 证据 `ai.js:97/586` — 建议用 `def.reserve`，打空切副武器/近战或降射速
- **P1-46** 无掩体、无蹲伏、无探头，开阔地站桩对射 — 证据 `ai.js:466-487/462`、`physics.js:258`（支持 crouch 但 Bot 恒为 0） — 建议用 `Nav.grid`+`los` 打分选掩体点；受击短暂 crouch；peek 前预瞄
- **P1-47** 听觉穿墙 45m 且定位精确到 ±2m，无遮挡衰减 — 证据 `ai.js:151/159-163/192-196` — 建议降到 20–25m，偏移随距离增大，加墙体衰减
- **P1-48** 受击即获攻击者精确坐标，反应仅 0.2–0.45s — 证据 `ai.js:763-775` — 建议只记录方向扇区，需实际 LOS 才锁定
- **P1-49** 半自动/栓动被当全自动（deagle/SKS 达 0.2s 一发） — 证据 `ai.js:616` 忽略 `def.auto` 与 `boltTime` — 建议 `auto=false` 加 0.25–0.35s 最小点击间隔
- **P1-50** Bot 移动/腾空不降精度，玩家反之 — 证据 `ai.js:638` 只用 `spreadBase/spreadShot` — 建议按速度/onGround 引入移动与空中散布
- **P1-51** 三档难度只调 4 个数值，行为完全同质；伤害倍率只作用于 Bot→Player — 证据 `config.js:711-715`、`game.js:2426` — 建议按档开关行为（easy 多失误不找掩体 / hard 侧翼压制）；damageMul 也用于 Bot→Bot
- **P1-52** hard 转向 9 rad/s≈515°/s，像自瞄 — 证据 `config.js:714`、`ai.js:562-564` — 建议上限约 6 rad/s，用反应延迟换「拟人强」
- **P1-53** 爆破外无队伍协作，多人局像独狼群 — 证据 `ai.js:248-258/686-699` — 建议 TDM/FFA 也分 point/trailer，约 1/3 Bot 走侧翼
- **P1-54** `decide()` 单函数 240 行、无「击杀后情绪」，行为可预测 — 证据 `ai.js:275-513` — 建议加击杀后 1s 激进、低血撤退呼救、偶发空枪失误；把 bomb 分支拆成独立函数
- **正面基线**：爆破模式已有 plant/defuse/guard/post/flank 分工（`ai.js:313-455`），A*+拉直+脱困完整（`physics.js:463-556`、`ai.js:715-750`），可作为其他模式复用基础

### P1 地图与关卡

- **P1-55** 雷达底图把可通行区画成实心障碍：环形雷达站中心补了 17.8×17.8 实心 rect，实际 hollow 可走 — 证据 `maps.js:486`、`hud.js:490-494` — 建议 `radarRect` 增加 `kind/height`，按高度分色，平台用虚线框
- **P1-56** 雷达 32m 半径不适配大图（dust2 96×72m、canyon 76m） — 证据 `hud.js:472` — 建议按地图 bounds 动态缩放或加雷达缩放键
- **P1-57** 沙漠仓库出生点夹在仓库与外墙之间约 2m 狭槽，出生即被堵 — 证据 `maps.js:290-291` vs `238-239/198-199` — 建议移到 z=±9 或拓宽狭槽至 ≥3m
- **P1-58** 2D 导航网格无法表达高低差：dust2 高台、ship 集装箱在网格里是纯障碍，Bot 不会上高台 — 证据 `physics.js:323`、`maps.js:1067-1087`、`map.js:410` — 建议为高台加第二导航层或把高台目标点设为可寻路终点
- **P1-59** 教学关与路线引导缺失（全库无 tutorial/training） — 证据 `maps.js:974-1087` — 建议加训练场（移动/跳跃/台阶/包点），首局显示路线箭头与目标提示
- **P1-60** dust2 导航精度与窄缝脆弱：注释要求缝隙 ≥1.4m，实际净空约 0.5m → 0~1 格 — 证据 `maps.js:1230/1098/1053-1087` — 建议关键咽喉保持 0.5m 网格或把侧缝拓宽到 ≥2m
- **P1-61** 模式×地图自由组合产生低质量对局（canyon 双巷道 76m 不适合 FFA/波次） — 证据 `game.js:1528-1529` — 建议菜单给每图打模式推荐/不推荐标签

### P1 界面与体验

- **P1-62** 零引导，前 30 秒不知道目标和敌我识别 — ✅ 已修复（本次改动：开局目标卡 8 秒，含模式目标/关键状态/操作提示，按 H 开关；`game.js` `objectiveData()`、`hud.js` `showObjective/toggleObjective`）
- **P1-63** E 键说明与实际不符 — ✅ 已修复（本次改动：界面键位表、主菜单键位与 README 统一为「按住安放 C4（仅爆破进攻方、安放点内）」）
- **P1-64** Tab / F / Z 等键位未写入说明 — ✅ 已修复（本次改动：设置面板新增 15 行完整键位表，补齐 G/4 投掷物、H 目标卡、Tab、F、E 等；主菜单同步）
- **P1-65** C4 状态无持久呈现 — ✅ 已修复（本次改动：计分条下常驻 C4 chip（未安放/倒计时/休整），雷达标安放点与已安放 C4，超半径钉边缘）
- **P1-66** 受击不知来源、换弹无进度 — ✅ 已修复（本次改动：红弧按伤害分级 擦伤/中创/重创，准星上方显示「受击 · 来自 名字」；换弹为弹药数字外圈环形进度 + 武器名「换弹中」）
- **P1-67** 无击杀者信息卡 — ✅ 已修复（本次改动：阵亡显示 3.2 秒死亡信息卡，含击杀者/武器/爆头标记/方向箭头与方位/距离/剩余血量，重生收起）
- **P1-68** 军械库出战槽位点击是「假交互」：高亮了槽位但装备始终写入武器自身 `w.slot` — 证据 `game.js:892-894` vs `617-620/644-648` — 建议装备到当前选中槽，或取消点击并明确「固定槽位」
- **P1-69** 购买无确认、无撤销，点击立即扣款并自动装备 — 证据 `game.js:875-881` — 建议二次确认或金币变动 toast + 撤销窗口
- **P1-70** 3D 预览仅 190px、自动侧面摆动，无第一人称/换弹/开火动作，判断不了手感 — 证据 `armory.js:44-84`、`index.html:463-466` — 建议加「第一人称」切换与举枪/换弹循环动画
- **P1-71** 结算页缺个人成长与金币明细 — ✅ 已修复（本次改动：「我的本局」含 K/D、爆头率、命中率、金币拆解、累计胜率与余额；新增「换模式」按钮；`Store.stats()`；生存类结算同步拆分明细）
- **P1-72** 无分辨率适配：雷达 170px、血框 250px、弹药框 270px 全为绝对 px，无 @media — 证据 `index.html:24-52/117-168/197-222` — 建议用 `clamp()`/`vw` 缩放，小屏折叠雷达
- **P1-73** 无鼠标/触控不可玩且无提示；Esc 后指针锁定失败静默 catch — 证据 `game.js:1087-1207/959-993` — 建议检测 touch 提示；锁定失败时显示「点击画面锁定鼠标」
- **P1-74** 开镜遮罩半径写死 33vh 与可调 FOV 不匹配；killPopup 与 loadoutTip 同在 top:62% 会重叠 — 证据 `index.html:66-72/103-109/216-220` — 建议按 fov 计算半径；错开提示位置

### P1 工程与性能

- **P1-75** three r187 私有 API 版本防线位置错误：`GtaoPass` 在加载期就 extends `THREE.GTAOPass`，版本检查却在 init 里，替换版本时 warn 执行不到 — 证据 `game.js:187-197` vs `394-398` — 建议 REVISION 断言前置到 IIFE 顶部，失败显示可见错误并禁用 GTAO；用能力探测替代覆写私有方法
- **P1-76** 画质自动降档单向且持久化：开局着色器编译/切图卡顿即触发并写 localStorage，无升档；dt clamp 到 0.033 使 FPS 统计最低约 30.3，严重掉帧被低估 — 证据 `game.js:2633-2661`、`config.js:697` — 建议加升档回滞（连续 20s >55fps 恢复一档）、切图后延迟采样、降档先只作用当前会话
- **P1-77** 21MB base64 GLB 在脚本加载期同步解析，首屏主线程阻塞、无加载进度 — 证据 `gunassets.js` 20,950,033 字节、`guns.js:33-43/72` — 建议按需/`requestIdleCallback` 解析，或发布构建转独立 .glb 再 fetch；至少加加载提示
- **P1-78** WebAudio 节流只限制调用次数，节点仍每次新建且 `onended` 未 disconnect：单次枪声约 11 节点，最坏约 264 节点/秒 — 证据 `audio.js:57-99/294-312` — 建议加节点池或在 `onended` 显式断开；简化 gunshot 节点数；按声源节流
- **P1-79** 无构建且 `releases/v1-20261204-first-deploy` 是 12-04 旧版（仅 904KB，缺 glb/guns/gunassets/store/maps/armory），直接发布会回退到 10 武器/5 模式 — 证据 `index.html:769-787`、`releases/` — 建议最小发布脚本（校验脚本清单与版本、复制、压缩、manifest）；把 `?debug` 冒烟固化为 headless 回归；清理过期 release
- **P1-80** 军械库预览 RAF 与第二个 WebGL 上下文常驻，离开后空转且无 dispose — 证据 `armory.js:67-89` — 建议 `active=false` 时 cancelAnimationFrame，关闭面板时 `renderer.dispose()/forceContextLoss()`
- **P1-81** 第一人称枪模只增不减，频繁换方案最多累积 26 套 viewmodel 与手臂材质（有界但无清理） — 证据 `weapons.js:116-135`、`gfx.js:1214-1217` — 建议 `applyBag` 时移除未使用模型并 dispose 独占手臂材质
- **P1-103** 跳蹲时偶尔瞬移到地图外并掉下去 ✅ 已修复（本次改动）— 根因：水平碰撞推出按移动方向选面，角色嵌进矮围墙后会从外侧推出；收脚又能让碰撞盒下沿越过围墙顶面。修复：`physics.js` 改为推出最近面，`player.js` 增加甲板边界硬约束（P1-103）
- **P1-104** Esc 没有退出游戏的菜单 ✅ 已修复（本次改动）— 浏览器指针锁定时吞掉 Escape 并直接解锁，旧遮罩只有「点击任意位置继续」；改为暂停菜单（继续 / 选项 / 退出到主菜单），Esc 与指针锁变化统一走 pause()，选项面板返回时回到暂停菜单（P1-104）

---

## P2 — 打磨与工程债务

- **P2-82** 文档严重漂移：`ARCHITECTURE.md` 仍写 14 脚本/481 行/5 模式/10 武器，实际 19 脚本/789 行/8 模式/26 武器；`README.md:12` 仍写 6 张地图（实际 7 张含 dust2） — 建议同步文档，菜单地图列表改由 `FPS.MAPS` 注册表渲染（`index.html:581-588` 目前硬编码）
- **P2-83** 模式数量应做减法：8 个模式收敛为 3 根支柱（对抗 / 目标 / 变异生存），把「复活与否」「波次与否」做成开关 — 详见 REVIEW 报告 §三
- **P2-84** 雷达图例：蓝/红/白点无说明，敌人仅开火 2s 内或队友发现才显示 — 证据 `hud.js:500-529` — 建议开局提示「敌人开火才会显形」
- **P2-85** 色弱不友好：敌我仅靠蓝/红区分，10–11px 标签配 opacity .45–.72，菜单卡片无 tabindex 键盘不可选 — 证据 `index.html:18-19/453/472/302-305` — 建议敌方加三角或「敌」字、提字号、加键盘导航
- **P2-86** 室内氛围：plant 标称室内但有天窗且 sun intensity 5.4；ship/ring/plant/dust2 全用 `sky='day'` — 证据 `maps.js:898-908/1340-1344` — 建议加顶棚遮蔽与光柱，区分色温
- **P2-87** 运输船出生侧翼无遮挡：背板只覆盖 z −6..6，出生点在 z=±9 — 证据 `map.js:49-50/535-539` — 建议背板延伸至 ±10 或出生点后移
- **P2-88** Bot 无「击杀后情绪」，行为可预测、无记忆点 — 证据 `ai.js:275-513` — 建议加击杀后 1s 激进、低血撤退呼救、偶发空枪/换弹失误
- **P2-89** killPopup 与 loadoutTip 位置重叠（已并入 P1-74，此处仅索引，不重复跟踪）
- **P2-90** 沙漠二号大地图第 2 步外环 ✅ 已实现（`src/maps.js` 未提交） — 模块：`src/maps.js` — 改动：新增西侧纵廊（x -95..-84）、北外环通道（z -53..-45）、南外环通道（z 45..53）；A 大道北墙、B 洞南壁、深南实心块各开 6 m 门洞接外环并错位切视线，补木箱/油桶掩体与雷达罩地标（自动进入碰撞体与雷达矩形） — 待办：进游戏验证外环通行、Bot 寻路与门洞视线（当前未提交、未实测）

---

## 人物模型专项（观感）

> **来源**：`docs/CHARACTER_MODEL_RESEARCH_2026-12-11.md`（成因与行业方案）、`docs/CHARACTER_ASSET_RESEARCH_2026-12-11.md`（资产选型）。
> **已确认前提（2026-12-11，23:2x 更新）**：发布终态未定 → 只做「跨终态都不浪费」的改动。原「不扩展 `src/glb.js` 支持 skin/animation」**已由用户拍板推翻**（见 P1-102），加载层现已具备骨骼动画能力。仍然**明确不做**：① 不采购 CC5 / Fab 付费角色资产；② 不引入许可未核实的外部角色模型（German KSK 描述含 "ripped from Call to Arms"，底层权利风险尚未有结论）。
> **现状定位**：角色是 `src/actor.js` 里 13 个纯色 `MeshStandardMaterial` + 圆柱/球/旋转体拼装，枪械是真实 PBR GLB —— 同屏风格落差是「假」的最大结构性来源（截图 `shots/model-gameplay.jpg` 已证实）。

### P1-98 角色材质收口：AO 数据未启用、粗糙度同质化、小配件不投影  ✅ 已实现（不作为独立验收项）
- **模块**：`src/actor.js` / `src/gfx.js`
- **证据**：`cloth()` 只挂 `normalMap` + `roughnessMap`（`actor.js` 的 `cloth` 定义），而 `G.fabric()` 生成的 ORM 贴图 R 通道已烘焙 AO（`gfx.js` 的 `G.fabric`，`o.ao = 0.85 + 0.15 * w`）→ AO 数据存在但从未接 `aoMap`；`visor`（metal 0.95/rough 0.1）、`skin`（0.72）、`boot`（0.82）之间缺「布 / 革 / 硬塑 / 金属」的响应差；投影白名单只有 body/vest/skull/dome/pack + 双腿（`CharacterModel` 末尾 traverse），胸前弹匣袋与肩甲不投影。
- **影响**：曲面上没有遮蔽关系 → 装备像「贴在身上的色块」；所有布料响应一致 → 塑料感、纸片感。
- **方案**：① 布料启用 `aoMap`（r187 的 `aoMapUv` 由 `texture.channel` 决定，默认 0 → 复用第一套 UV，**不需要 uv1**）；② 按材质类分层粗糙度与 `normalScale`（作战服 / 织带 / 背心 / 皮革手套 / 皮靴 / 硬塑 / 喷漆盔壳 / 护目镜 / 金属 / 皮肤）；③ 弹匣袋与肩甲加入投影白名单。
- **验收**：① AO 生效且不报错；② 六类材质在同一光照下响应可辨；③ 配件投影增量后，10 Bot 场景帧时间无可测退化（超预算就把新增投影做画质开关）；④ `shots/character-preview.html` 左右对比可看出差异。
- **注意**：`aoMap` 与 `roughnessMap` 共用同一张 `fab.orm`，会多一次采样；本改动**不动几何、不动 `CharacterModel` 对外接口、不动命中盒/挂点**。
- **复核结论（2026-12-11 17:30）**：代码已生效，但**同光照下肉眼差异过小**，用户验收时判定「没区别」——材质层不该单独作为观感改动的验收项，后续并入 P1-99 一起看。另实测：`teamTint` 算出的深藏蓝（`#25385c`）在 ACES + 强太阳下会被整体抬亮并拉高饱和度，渲染出来仍是「亮蓝玩具兵」→ **队伍色不能靠低比例染色来压，必须从大件上撤掉**。

### P1-99 程序化补装备语汇：从「戴头盔的圆筒」到「作战人员」  🔄 进行中（第一版已实现，近景仍不足）
- **模块**：`src/actor.js` / `src/gfx.js`
- **证据**：调研确认 `German KSK` 仅 10,943 三角面即可读作战人员 → 「特战队感」来自装备语汇而非面数。现有缺口：头部无夜视仪 / 降噪耳机（有耳机杯）/ 护目镜体积、护膝只有一块方盒、无腿挂枪套、手套是方块、无魔术贴章位。
- **方案**：按「头部 → 躯干 → 四肢 → 识别」四组补几何件，每角色预算 +2k~4k 面；**队伍色从整件背心 + 整顶头盔收缩到臂章 / 肩带色块**，主色降到军事低饱和（这是敌我识别方案的变更，需与 P2-85 色弱条目一起做）。
- **已实现（第一版）**：①比例 HIP_Y 0.90 / SHORLDER_X 0.185 / 头顶≈1.75m；②躯干改收腰扩胸旋转体并下延包住腿根；③四肢改带二头肌/大腿/小腿起伏的旋转体，取代等宽圆柱；④三角肌椭球 + 肩甲护片；⑤FAST 高切盔 + 后枕罩、双筒夜视仪、盔带、麦克风、面罩；⑥前腹板、三只不等尺寸弹匣袋、行政包、侧围、背部电台 + 鞭状天线；⑦护膝上下绑带、右腿枪套、靴筒、手套护指片；⑧`G.camo()` 程序化迷彩（suit/pants）；⑨队伍色撤到臂章 + 盔带（vest tint 0.07 / helmet 0.05）。
- **仍缺（近景明显）**：护甲仍是相交方块、肩/臂是球+锥、枪与手未真正贴合握持。**开销实测：约 31k tris / 角色、draw call ≈137 / 角色（含阴影 pass）→ 10 Bot 约 1370 draw call，必须先做合并或 LOD**。
- **验收**：剪影辨识（纯黑轮廓下能分出阵营与姿态）+ 10 Bot 面数与 draw call 增量在预算内。
- **岔路口已拍板（2026-12-11）**：用户选择「授权扩 `glb.js` 上真模型」，不再继续手工打磨方块兵。本段开头「不扩 glb.js」前提作废，加载层工作转入 P1-102；P1-99 程序化重构保留为可回退的过渡实现（不是最终交付）。

### P1-100 命中盒与视觉解耦（hitProfile）  ⏸️ 待做
- **模块**：`src/actor.js` / `src/physics.js` / `src/game.js`
- **证据**：`Combatant.chest()` 与 `head()` 硬编码 1.15 / 1.56；`handZ` 握持表在 `guns.js`。改体型或换模型必须同步多处。
- **方案**：角色自报 `hitProfile`（胸高、头高、头半径），判定方只读 profile；联机时服务端读同一份。
- **验收**：换任何体型只改 profile 一处；现有命中手感不变。
- **为什么现在做**：这是唯一在所有终态（Electron / Unity / Unreal）都成立的地基。

### P1-101 角色接口收敛为状态机  ⏸️ 待做
- **模块**：`src/actor.js` / `src/ai.js` / `src/game.js`
- **证据**：对外 10 个方法（`setWeapon` / `applyHold` / `flash` / `flinch` / `die` / `revive` / `sync` / `muzzleWorld` / `dispose` / `update`）各自直接改材质与 transform；`flash` 让全身 13 个材质统一 `emissive`，`flinch` 只有躯干 z 滚转。
- **方案**：收敛为 `setState(idle|walk|aim|fire|hit|reload|die)` + 参数；内部实现可整体替换（程序化 / 骨骼）。
- **验收**：现有行为不回退；后续换实现只改内部。

### P1-102 GLB 加载器支持骨骼与动画  ✅ 加载层已完成 / 🔄 待接入真模型
- **模块**：`src/glb.js`（257 → 361 行）、`shots/glb-skin-check.html`、`shots/tmp/skin-test.glb`
- **已实现**：① `geometry()` 解析 `JOINTS_0`（保持 Uint16/Uint8 整型，不走 `floatArray`/normalize）与 `WEIGHTS_0`；② `NUM` 补 `MAT2/3/4`（`inverseBindMatrices` 是 MAT4，漏了会只读 1 个 float/矩阵 —— 自检抓到并修复）；③ `json.skins` 引用的节点建为 `THREE.Bone`，构建 `Skeleton` + 逆绑定矩阵；④ 带 `skin` 的图元改 `SkinnedMesh` 并 `bind(skeleton, matrixWorld)`；⑤ `json.animations` → `AnimationClip`（LINEAR / STEP，CUBICSPLINE 取 value 段降级为线性）；⑥ `GL.cloneSkinned()` 重绑定克隆（`Object3D.clone(true)` 不会重映射 skeleton.bones，vendor UMD 又不含 `SkeletonUtils`）。`GL.parse` 返回值新增 `skeletons / bones / skinnedMeshes / animations`；枪口推断跳过 `SkinnedMesh`。
- **自检**：无头 Chrome 跑 `shots/glb-skin-check.html`，用合成 GLB（2 骨 / 48 索引 / 1 段 Wave 旋转动画）验证 ArrayBuffer 与 base64 内嵌两条路径、`AnimationMixer` 驱动、`cloneSkinned` 重绑定，并回归 `assets/models/m4a1.glb` 静态枪模（skinnedMeshes/animations 均为 0、bounds/muzzle/mag 正常）—— **全部通过**，渲染截图 `shots/tmp/glb-skin-check.png` 可见柱体被骨骼弯折。
- **真实模型自检（2026-12-11 23:5x）**：`shots/soldier-check.html` + `shots/tmp/soldier.glb`（three.js 官方示例 Soldier，经 `cdn.jsdelivr.net` 免费直链下载、2.16MB、无需账号）——解析、49 骨 / 49 IBM、`skinIndex`/`skinWeight`、4 段动画（Idle/Run/TPose/Walk，各 156 轨）、`AnimationMixer` 驱动、`cloneSkinned` 重绑定**全部通过**；期间修掉第二处真实 bug：节点名须 `sanitizeNodeName`（Mixamo 冒号导致轨道绑定失败）。**渲染问题已解决**：黑色碎片根因是 `bind()` 传 `mesh.matrixWorld`，核对官方 `GLTFLoader.js:4378` 后改为 `mesh.bind(skeleton, _identityMatrix)`；纯黑剪影是 dataURI 贴图异步解码，自检页等 `image.complete` 后重绘即出彩色贴图。预览 `shots/tmp/soldier-preview2.png`：沙漠/棕褐作战服、头盔、黑色护膝、战术背心，行走姿态，属**带贴图的半写实科幻士兵**（非纯卡通低多边形）。另 `Box3.setFromObject` 对 SkinnedMesh 估算出 0.02m 尺寸不可靠（模型顶点厘米级、根节点 scale 0.01 + 绕 X -90°），不要用它反推相机。
- **待办（阻塞在模型文件）**：用户需登录 Sketchfab 下载 `German KSK operator - rigged` 的 glTF 2.0 Binary (.glb) 转码版（贴图内嵌、最低贴图档），放到 `assets/models/`；随后按 `src/guns.js:38` 的范式把 GLB 转 base64 内嵌（或另开通道，`file://` 下不能 fetch），再接入 `CharacterModel`。**替代路线**：上条真实模型已证明「免费直链 + 无需登录 + 加载器可解析」，只是风格为半写实科幻士兵（非写实特战队）、许可来源说法不一，需用户拍板是否采用。
- **免费模型池（2026-12-12 00:5x 更新）**：`shots/model-gallery.html` 现可切换 **11 个**「我能直接下载、无需账号」的 GLB，全部经本项目 `src/glb.js` 解析、蒙皮、`AnimationMixer` 播放并渲染出画面（无头 Chrome 逐个截图核实，非仅数据层通过）。文件在 `shots/tmp/models/` + `shots/tmp/soldier.glb`。许可分三类：① **CC0 写实特战队/士兵（新找到，许可最干净）**：mint.gg `SF-Soldier`(19,148 tris)、`Camo-Soldier`、`SWAT-Officer` 与 grab3d `SF-Rigged`(**278,969 tris / 24 骨 / run+walk / 13.57MB**，已用随包 `LICENSE.txt`+`manifest.json` 核实 CC0 1.0)；② Khronos 官方 CC BY 4.0：`CesiumMan` / `RiggedFigure`，`BrainStem` 受 Poser Pro EULA clause (g) 限制；③ three.js 示例 `Soldier` / `Xbot` / `Michelle` / `RobotExpressive` 许可说法仍不一致（MIT / Public / License None），**引入游戏前必须先定许可**。
- **选型结论（重要）**：`grab3d SF-Rigged` 是首个「写实数码迷彩步兵 + 会动 + 我能直接下 + CC0 许可干净」四者齐备的资产，已在预览页验证蒙皮与 `walk` 动画正常（正面、行走姿态、贴图完整）。⚠️ 随包 `LICENSE.txt` 写明 **AI-assisted**（Meshy 图生 3D + Meshy Auto-Rig），**Steam 等要求披露 AI 生成内容的平台需披露**；`manifest.json` 的 `origin.ai_content=true`。另两处待定：`SF-Soldier` 静态无骨骼（19k tris / 1.83MB，观感好但不会动）；`SF-Rigged` 278,969 tris ×10 Bot 与 `AnimationMixer` 开销未实测。
- **生成路线已试通（2026-12-12 00:3x）**：用 mint.gg CC0 特战队正面 PNG 作参照图，20 万面 + PBR 生成 `shots/tmp/generated/generated_sf.glb`（27MB / 200,000 tris / 3 贴图内嵌 / 静态无骨骼 / Z-up 导出），观感为四眼夜视仪 + 露嘴面罩 + 战术背心的写实特战兵，质量优于此前所有候选；查看页 `generated_model_20261212_0030_viewer.html`。**但未用于游戏**：27MB / 20 万面远超 10 Bot 预算、无骨骼无动画、导出 Z-up 需朝向转换，定位为高精度原型与外观参照。
- **接入时必须一并处理（未替用户假定）**：模型朝向/单位缩放与现有角色的对齐、`hitProfile` 胸高 1.15 / 头高 1.56 与 `handZ` 握持表重映射、队伍色与敌我识别方案、`AnimationMixer` 10 Bot 同屏开销、CC BY 4.0 署名与 "ripped from Call to Arms" 权利风险结论。
- **接入原型已落地（2026-12-12 12:2x，可回退）**：新增 `src/actorGLB.js`（`FPS.GLBActor`），实现与 `CharacterModel` **同接口**的骨骼动画角色；`src/ai.js:17` 改为条件构造、`index.html` 加一行 script。仅 `?actor=glb` 且模板就绪时接管，加载/解析失败一律自动回退程序化角色，默认行为不变。模板用同步 XHR 取 `shots/tmp/models/grab3d-soldier-rigged.glb`，`GL.cloneSkinned()` 每 Bot 一份独立骨架（几何/贴图共享、材质逐实例克隆），`AnimationMixer` 驱动 run/walk，静止时把 walk 停在第 0 帧保持站姿（避免回 bind pose）。
  - 期间修 2 处真实 bug：① document 上下文的**同步 XHR 不允许设 `responseType`**，改 `overrideMimeType('text/plain; charset=x-user-defined')` + `responseText` 逐字节还原 ArrayBuffer；② **attached 模式下 `bindMatrixInverse` 每帧抵消 `mesh.matrixWorld`**，`SkinnedMesh.applyBoneTransform()` 的结果已是世界空间顶点，不能再乘 `matrixWorld`（重复应用根节点 0.01 缩放会误判模型只有 1.8cm、进而错误放大 100×）。这也是 `worldBox`/`Box3.setFromObject` 对蒙皮网格一贯不可靠的根因。
- **渲染层压测（`shots/glb-actor-perf.html?mode=glb&n=10`，90 帧，含阴影 pass）**：`prim` 基线 **1276 draw calls / 697,572 tris / 23.32 ms/帧**；`glb` **76 draw calls / 5,980,152 tris / 7.03 ms/帧**（帧时间为无头 Chrome 虚拟时间下的相对值，仅同环境对比；calls/tris 为硬指标）。即每角色 127.6→**7.6** calls、69,757→**598,015** tris：draw call 降 94%，三角形涨 8.6 倍。截图 `shots/tmp/perf-glb-final.png` 可见 10 个带数码迷彩贴图的正常身高士兵。
- **尺度契约已实测**：真实蒙皮世界包围盒 **高 1.777 m / 脚底 y=0.002 / 深 0.460**，与 `hitProfile` 胸高 1.15、头高 1.56 基本吻合 → **`gscale=1` 即正确，无需缩放或高度重映射**；`gscale=100` 截图 `shots/tmp/perf-scale-100.png` 为巨大黑色碎片，已否定。
- **真实游戏页开关检查（`shots/glb-actor-integration-check.html`）**：`index.html?actor=glb` 无 JS 报错，`GLBActor.info()` = `status:ready / 24 骨 / run(0.63s)+walk(1.00s) / 1 skinnedMesh`，`enabled()=true`，且 `FPS.CharacterModel` 仍在（可回退）。
- **队伍主体色机制已实现（2026-12-12 12:4x，默认方案待用户选定）**：用户提出「两边队伍人物模型要区分主体色」。项目既有约定见 `src/actor.js:50-57`：`TEAM_COLOR = [0x2f6fd0 蓝, 0xd0412f 红]`、`TEAM_DARK=0x2c3029`，**主体保持军事低饱和，背心/头盔仅 0.07/0.05 极低染色，纯队伍色只留臂章与盔带**。`src/actorGLB.js` 新增 `A.teamGeometry(team, scheme)`：按 `JOINTS_0` 权重最大的骨骼把 171,277 顶点分为 `torso/helmet/upperArm/arm/legs`，生成 `color` attribute 与内嵌迷彩贴图**相乘**染色；每个 `(队伍, 方案)` 只生成一份 geometry、同队 Bot 共享，**不增加 draw call**（压测回归仍 76 calls / 5,980,152 tris / 7.85 ms 相对值）。4 个方案 `none / tint(整模0.18) / accent(臂章0.85·躯干0.22·头盔0.10) / body(躯干上臂0.55·头盔小臂0.35·腿0.18)`，`?gteam=N` 切换，默认 **2 accent**（按既有约定选的建议值，未替用户当结论）。对照页 `shots/glb-team-color.html`、截图 `shots/tmp/team-color-final.png`（四格：左蓝队/右红队）。
- **队伍色第二套机制（2026-12-12 13:2x，用户反馈「没啥区别啊 有别的方案吗」后新增）**：前 4 个方案本质都是「同一套迷彩乘一层颜色」，差别有限。新增 `A.teamTexture(team)`：从模板内嵌 baseColor 贴图读取像素，**保留明度斑块结构、把色相整体换成蓝(H=0.60)/红橙(H=0.035)、饱和度压到 0.46**，生成 `CanvasTexture` 替换材质 `map` —— 等于两队穿两套不同配色的数码迷彩作战服，而非在原图上染色（乘算会发暗发脏）。`?gtex=1` 启用，与顶点色方案互斥不叠加；贴图异步解码，`Model.update()` 里 lazy 补挂。放大截图 `shots/tmp/team-tex-cell5-final.png`：蓝队深蓝灰数码迷彩、红队红棕数码迷彩，斑块结构完整、一眼可分。**默认仍为 `gteam=2 accent`，是否改用贴图配色待用户拍板**。
- **队伍色第三套机制：装备覆盖层（2026-12-12 13:4x，用户「ok 开始吧」按推荐方向落地，默认关闭可回退）**：前两套都是「在同一套迷彩上改颜色」，用户两次反馈区分不明显。新增 `A.teamGearGeometry()` / `A.teamGearMaterial(team)`：把 7 个纯队伍色几何件（胸前一板 + 两条短肩带 + 左右臂章 + 左右盔侧贴片）烘成单个非索引 BufferGeometry（`252 顶点 / 84 三角面`），每个顶点带 `skinIndex/skinWeight` 指向 `Spine(11) / LeftArm(13) / RightArm(21) / Head(17)`，用**独立 `SkinnedMesh` 共享本实例骨架并 `bind(skeleton, 单位阵)`** —— 既随骨骼动画变形，整身又只 +1 draw call（含阴影 pass +2）。`?ggear=1` 或 `opts.teamGear` 启用，材质逐实例克隆以便 flash 互不干扰，geometry 全队共享。
  - 挂点依据来自新增诊断页 `shots/glb-bone-probe.html` 实测：GLB 场景空间下高 1.798m、**正面 +Z**、胸带 y[1.20,1.42] 正面 z≈+0.217、头部 y[1.55,1.80] x±0.122 / z[-0.107,0.170]、24 根骨骼世界坐标；并验证「position 直接用 GLB 世界坐标 + skinWeight=1 时 `applyBoneTransform` 误差 0.0000」（官方 `bind(skeleton, identity)` 下 `bindMatrixInverse` 抵消 `mesh.matrixWorld`）。
  - 对照页 `shots/glb-team-gear.html`（`?zoom=1` 上半身近景）：左格 accent 顶点色、右格覆盖层，每格左蓝队右红队；截图 `shots/tmp/team-gear-full2.png` / `shots/tmp/team-gear-near2.png`。**近景校准了初版 3 处几何问题**：0.30×0.26 前板盖住枪、0.30 长肩带压肩、y=1.665 水平盔环正好横过眼睛 → 全部小件化并把头盔识别件挪到盔侧。
  - 验证：再播 20 帧 walk 后胸前板顶点位移 0.0698、左臂章 0.0426（同坐标系比较，证明挂骨骼生效）；10 角色压测 `?mode=glb&n=10&ggear=1` = **96 draw calls / 5,981,832 tris**（基线 76 / 5,980,152），即每角色 +2 calls、+168 tris，尺度契约不变（1.777m）；`index.html?actor=glb&ggear=1` 无 JS 报错。**默认仍是 `gteam=2 accent`，是否把覆盖层设为默认待用户确认**。
- **仍待校准 / 未替用户假定**：① 枪挂点 `gunY=1.15 / gunZ=0.32` 未与骨骼手部对齐（压测截图中枪械不明显），`handZ` 握持契约对骨骼动画不适用；② 头顶队伍色小球与**未显示文字的名牌**属临时敌我识别方案；③ `file://` 双击下同步 XHR 会失败，正式发布需按 `src/guns.js:38` 范式 base64 内嵌（`src/gunassets.js` 再 +18MB）；④ **未测真实游戏内 10 Bot 帧率**（压测只含渲染层，不含 AI/物理/HUD）；⑤ AI-assisted 披露、CC0 署名落位。
- **验收**：真模型在预览页能正常蒙皮并播放自带动画；游戏内 10 Bot 帧时间无显著退化；静态枪模不回退。

---

## 配置合理性专项

> 2026-12-11 用户提出「个人竞技为什么还有几 v 几的选项」，派 3 名 Agent 并行排查（标注层 / UI 层 / 行为层）。三份结果已交叉验证，冲突点（感染 respawnDelay）已由 `G.kill` 与 `infectCombatant` 代码裁定。

### P0-22 个人竞技（ffa）的「双方人数 / 几 v 几」语义完全错误  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js` / `index.html`
- **证据**：`modeDetails().people` 对 ffa 返回 `level:'on'` 且 note 为空（config.js:658-660）；`index.html:616-638` 展示「我方/敌方」stepper 与 7 个 v 预设；`game.js:523` 摘要输出 `blue v red`；但 `resolveMode().teams=false`（game.js:116）、`hostile()` 恒 true（game.js:130-133）、Bot 总数 = `blue-1+red`（game.js:1454-1457）、team 仅用于姓名/外观（ai.js:16-17）、不计队伍分（game.js:2448）
- **影响**：**用户直接反馈的问题**。选「1v1」实际生成 1 个 AI；选「5v5」实际生成 9 个敌人且全是敌人，没有队友；「1v5」与「5v1」都生成 5 个 AI，界面却暗示阵营对抗；摘要「5 v 5」二次误导。
- **建议**：`modeDetails().people` 改为 ffa 专用 `partial` + note「个人竞技无固定阵营：对手总数 = 蓝队人数 − 1 + 红队人数」；UI 把标题改为「参战人数（各自为战）」、双 stepper 合并为单一「对手总数」滑块（1–9）、隐藏 v 预设；摘要改「共 N 人各自为战」。

### P0-23 感染防守的人数配置：red 完全无效，blue-1 无说明  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js` / `index.html`
- **证据**：`modeDetails().people` 对 infection_defense 返回 `level:'on'`（config.js:660）；`startMatch()` 仅按 `cfg.blue-1` 生成人类队友（game.js:1444-1446）；感染体全部由 `spawnWave()` 按 MODE_RULES 投放（game.js:1523-1555）；`cfg.red` 的所有读取点（game.js:452/741/827/1449/1456/1460）均无 infection_defense 分支；摘要仍输出 `blue v red`（game.js:523）
- **影响**：调「敌方人数」或选 2v3 毫无变化；玩家看到「我方5」实为玩家+4 队友，「敌方5」实为波次投放的感染体，无法理解人数与波次的关系。
- **建议**：`people` 改为 `partial` + note「仅我方人数生效（玩家 + 队友 = blue）；感染体按波次投放，红队人数设置不生效」；UI 把 red 区隐藏/禁用，blue 改名为「队友数量」；摘要改「人类 N · 波次感染者」。

### P1-90 三个感染模式的 respawn 标注 partial 是误导，实际应为 off  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js` / `ai.js`
- **证据**：`modeDetails().respawn` 对 infection* 返回 `partial` + note「仅决定人类复活时间」（config.js:655-656）；但人类被感染体近战是**转化**而非死亡——`infectCombatant()` 直接 `alive=true`、`respawnTimer=0`（game.js:1595-1623），`Bot.infectedAttack()` 只调 `infectCombatant`（ai.js:516-529）；人类之间同为蓝队不敌对；实际只有感染体被枪杀走 `G.kill`，且固定取 `infectedRespawn=1`（game.js:2443）
- **影响**：玩家调「复活时间」完全无效，还被说明误导以为人类会复活。
- **裁定说明**：Agent 初判有分歧，复核后三方一致同意改 off。关键是可达性——全局唯一击杀路径是 `G.damage → G.kill`（game.js:2436），感染体不开枪（ai.js:535-537）、近战走 `infectCombatant`（ai.js:529）把 victim 直接转化（`alive=true`/`respawnTimer=0`），感染模式内人类互为友军（game.js:130-133），因此 `game.js:2443` 中 `cfg.respawnDelay` 分支在感染模式**实际不可达**。
- **建议**：`respawn` 改为 `off` + note「感染模式下被近战命中即转为感染方，不会阵亡；感染者固定 1 秒复活，复活时间设置不生效」；UI 隐藏该区并让角标生效。

### P1-91 经典感染 / 感染模式的 people 标 on，但开局不存在敌我阵营  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js` / `index.html`
- **证据**：`startMatch()` 开局全员蓝队人类（game.js:1447-1450），总数 `blue-1+red`；准备期后随机 1 名转感染方（game.js:1696-1713）；HUD 到这时才显示人类/感染标签（hud.js:106-113）；但 `index.html:617-625` 与摘要（game.js:523）都说「我方/敌方 5v5」
- **影响**：玩家以为开局就有敌我阵营，实际是 10 名人类中随机 1 名变异。
- **建议**：`people` 改 `partial` + note「开局全员人类，蓝/红人数决定参战总人数；准备期后随机出现感染者，无固定敌我人数」；UI 改为「参战人数」。

### P1-92 感染模式 F 键概率文案与真实概率不符  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js`
- **证据**：文案写「变身概率 +50%」「boostChance=0.5」（config.js:665）；实际逻辑是按 F 时 50% 直接选玩家，未命中则玩家**仍留在抽取池**中再抽 1 名（game.js:1706-1712）；默认 10 人时总概率约 55%
- **影响**：文案低估真实概率；关闭 F 也无法真正排除玩家，与「概率加成」的语义不符（已与 P0-21 关联）。
- **建议**：统一为一次性承诺制（按 F = 自愿成为首名感染者，100% 确定），或在文案中写明真实计算方式并让关闭 F 真正排除玩家。

### P1-93 `initialInfected` 字段只用于规则展示，代码写死 1  ✅ 已修复（本次改动）
- **模块**：`config.js` / `game.js`
- **证据**：`initialInfected: 1` 定义在三个 MODE_RULES（config.js:626-627）并展示于规则面板（config.js:666）；`beginInfection()` 直接写死抽 1 名（game.js:1711），从未读取该字段
- **影响**：改配置面板数值不会改变实际初始感染者数量（当前 UI 也未开放编辑，属潜在坑）。
- **建议**：让 `beginInfection()` 读取 `MODE.rules.initialInfected`，或从 MODE_RULES 移除该字段避免虚假可配。

### P1-94 不适用配置用 hidden 整块隐藏，`.section.disabled` 角标是死 CSS  ✅ 已修复（本次改动）
- **模块**：`game.js` / `index.html`
- **证据**：`applyCfg()` 只对 `level==='off'` 加 `hidden`（game.js:477-482），从不加 `disabled`；`index.html:336-340` 定义了 `.section.disabled`/`.partial` 样式与角标
- **影响**：点击被完全挡住（无穿透风险，JS 兜底 `cfgAllows` 覆盖所有入口），但 h3 的「· 本模式不适用」角标永远不显示，玩家看到规则页少一块却没有解释；死 CSS 误导维护。
- **建议**：二选一——①最小改动：删掉 `index.html:336-337/340` 的 disabled 规则；②让 off 改为 disabled 展示使角标生效（角标需加在 `.section` 而非 `.row`），保留 `cfgAllows` 兜底。

### P1-95 切模式后残留配置无兜底，startMatch 直接读旧值  ✅ 已修复（本次改动）
- **模块**：`game.js`
- **证据**：`applyCfg()` 注释「数值保留不清空」（game.js:475）；`btnStart` 直接 `startMatch()`（game.js:835）；`startMatch()` 直接读 `cfg.blue/red/timeLimit/respawnDelay`（game.js:1427-1466）；JS 兜底只拦点击，拦不住「先选 5v5 再切模式」的残留
- **影响**：ffa / infection_defense 的残留 blue/red 直接改变开局人数（见 P0-22/23）；其他模式的行为层虽忽略但摘要仍显示误导值。
- **建议**：切模式时按 `modeDetails()` 重置不适用项为默认值，或 `startMatch()` 开头按模式规范化 cfg。

### P1-96 爆破模式 people 文案未标明 blue 是进攻方  ✅ 已修复（本次改动）
- **模块**：`config.js` / `index.html`
- **证据**：`game.js:1459-1460` blue→进攻方、red→防守方（game.js:1918/2129）；但 UI 写「我方/敌方」
- **影响**：玩家不知道自己（蓝队）是进攻方，影响安放 C4 的目标理解。
- **建议**：people 标题改为「进攻方（含你）/ 防守方」。

### P1-97 竞技模式 desc 未覆盖时间判胜  ✅ 已修复（本次改动）
- **模块**：`config.js`
- **证据**：desc 称「歼灭一方即获胜」（config.js:586）；全灭判定确实实现（game.js:2553-2565）；但时间到仍按击杀比分判胜（game.js:2628）
- **影响**：玩家以为必须歼灭，实际在打限时计分。
- **建议**：desc 改为「限时计分，歼灭可提前结束」，或时间到改判平局。

### 核对通过项（无需改动）

respawn 全项 `on` 准确；combat 的 people/respawn/time 标注与代码一致；survival 的 people `off`、time `on` 准确；bomb 的 time/respawn `off` 与 people `on` 准确；三个 infection 模式的 `infectedRespawn=1` 与转化流程一致。

---

## 按模块归类索引

| 模块 | 相关待办 |
| --- | --- |
| `src/config.js` | P0-17/18/20/21、P1-22~26/28/30/32~42/51/52/76 |
| `src/game.js` | P0-17~21、P1-22~31/35/36/39/40/43/48/51/55/62/63/64/67~69/73/75/76/79 |
| `src/ai.js` | P0-20、P1-35/43~54/58 |
| `src/weapons.js` | P1-37/39/40/81 |
| `src/physics.js` | P1-46/58/60 |
| `src/maps.js` / `src/map.js` | P0-19、P1-55/57/58/60/61/86/87 |
| `src/hud.js` | P1-55/56/62/65/66/71/84 |
| `src/audio.js` | P1-78 |
| `src/gfx.js` | P1-81、P1-98 |
| `src/glb.js` | P1-102 |
| `src/actor.js` | P1-98/99/100/101 |
| `src/armory.js` | P1-70/80 |
| `src/store.js` | P0-17、P1-71 |
| `index.html` | P1-62/63/64/72/74、P2-82/85 |
| 文档 / 发布 | P1-79、P2-82/83 |

---

## 建议动手顺序

### 只做三件事

1. **P0-17 + P0-18 + P0-19** — 经济空转、感染防守不会输、爆破包点错位，三个都是「系统空转」级问题，改动集中在 `config.js` 与 `game.js`，收益最大。
2. **P1-62 + P1-67 + P1-71** — 开局目标卡 + 死亡信息卡 + 结算「我的本局」，把「不知道在干什么 → 被打死不知道为什么 → 打完不知道学到什么」这条断掉的反馈链接起来。
3. **P1-79** — 最小发布 + 回归流水线。改 P0 规则前先给 8 模式上保险，避免回归靠手点。

### 顺序表

| 阶段 | 条目 | 目标 |
| --- | --- | --- |
| 第 1 批 | P0-17~21 | 规则与闭环修复，恢复「游戏是可玩的」 |
| 第 2 批 | P1-79 + P1-75/76 | 发布与回归保险 + 版本防线 |
| 第 3 批 | P1-22~31 + 配置专项 | 模式差异化与配置语义清理 |
| 第 4 批 | P1-32~42 + P1-43~54 | 数值模板化与 AI 行为分档 |
| 第 5 批 | P1-55~74 + P2 | 地图/UI/打磨，体验收尾 |

---

## 已修复归档

> 以下条目已修复并提交，仅供追溯，不再作为待办。详细实施记录见 REVIEW 报告与 git history。

| 编号 | 条目 | 状态 | 关键证据 |
| --- | --- | --- | --- |
| P0-1 | Bot 模型资源泄漏 | ✅ 已修复 | `actor.js:406-418` `CharacterModel.dispose()`；`game.js:1212/1737` 调用 |
| P0-2 | 地图雾密度失效 | ✅ 已修复 | `maps.js:1364` `m.fogDensity = m.fog.density` |
| P0-3 | 画质设置切图后失效 | ✅ 已修复 | `game.js:358` `loadMap()` 末尾重设 `detail.visible` |
| P0-4 | Bot 每次重生重建枪模 | ✅ 已修复 | `actor.js:57-68` `sharedGuns`；`:388-402` clone |
| P0-5 | 切地图时材质不释放 | ✅ 已修复 | `game.js:311-318` 释放几何+材质；`map.js:80-106` 贴图缓存 |
| P1-6 | AI 感知全量线性射线 | ✅ 已修复 | `physics.js:76-115` XZ 网格 WeakMap |
| P1-7 | `rayHitActor` 数组分配 | ✅ 已修复 | `physics.js:258-300` 标量局部变量 |
| P1-8 | A* 每次全量 fill | ✅ 已修复 | `physics.js:423-541` 版本戳 |
| P1-9 | HUD 每帧写 DOM | ✅ 已修复 | `hud.js:298-300/395-398/449-451` 脏值 + 30Hz |
| P1-10 | 暂停/菜单全特效渲染 | ✅ 已修复 | `game.js:2663-2691` |
| P1-11 | 音效无并发上限 | ⚠️ 部分修复 | `audio.js:57-99/294-312` 有上限与节流，节点池未做 → 见 P1-78 |
| P2-12 | 配置不持久化 | ✅ 已修复 | `store.js:208-261`；`game.js:380-390/752-785` |
| P2-13 | 无帧率监控与自动降档 | ⚠️ 部分修复 | `game.js:2633-2661` 已实现但单向 → 见 P1-76 |
| P2-14 | GtaoPass 依赖私有 API | ⚠️ 部分修复 | `game.js:187-197/394-398` 仅 console.warn 且偏晚 → 见 P1-75 |
| P2-15 | 仓库卫生 | ✅ 已修复 | `.gitignore` 已补；`.worktrees/modes` 仍存在待人工确认 |
| P2-16 | 无构建步骤 | ⏸️ 未做 | 与 P1-79 合并跟踪 |
| P2-17 | 枪模纯白（emissiveMap 缺失） | ✅ 已修复 | `glb.js` 按 factor×贴图渲染 emissive，补 AO/发光强度/alphaMode/UV1/顶点色；9 把受影响枪复测正常（`9e77bf6`） |

---

## 状态标记约定

后续维护请在本文件内直接更新状态，格式：

```
### P1-79 无构建且发布产物过期  ✅ 已修复（commit abc1234）
```

或

```
### P1-76 画质自动降档单向  ⏸️ 暂缓（原因：…）
```

**不要**把待办条目复制到其他文档里。详细分析留在 `docs/REVIEW_2026-12-11.md`，本文件只维护条目与状态。

**同步更新日志**：每次修复/新增功能后，在 `CHANGELOG.md` 对应版本下追加一条，格式 `- [类型] 描述（P1-79）`。类型取 `新增` / `修复` / `变更` / `移除` / `文档`。
