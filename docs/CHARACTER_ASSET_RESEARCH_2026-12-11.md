# 人物模型资产追加调研：轻量化 · 写实 3A 风 · 可自由搭配

> **报告性质**：资产选型调研，**不含代码实现与具体修改步骤**。
> **调研日期**：2026-12-11（追加调研，承接 `docs/CHARACTER_MODEL_RESEARCH_2026-12-11.md`）
> **需求**：找"轻量化 + 写实 3A 风格 + 可自由搭配（模块化）"的人物模型，判断能否用于当前项目。
> **证据标记**：**【事实】**= 官方页面/文档可直接确认；**【惯例】**= 行业共识；**【推断】**= 结合项目推导；**【未核实】**= 缺一手来源。
> **重要前提**：本项目 `src/glb.js` 只解析静态 mesh + PBR，**不支持 skin/animation**；且 `file://` 下外链加载受 CORS 限制，现有枪模是 base64 内嵌。任何"带骨骼的人物资产"都不能直接落地，必须先解决加载/管线问题。

---

## 0. 结论摘要

**没有"免费 + 写实 3A + 轻量 + 模块化 + Web 原生 + 许可干净"六项全中的现成资产。** 现实是三者互斥：

- **写实 + 模块化** → 通常 15k–250k 面、UE/Unity 原生、付费（Character Creator、Fab 模块包、Sketchfab 商业包）。
- **轻量 + Web 原生 + 模块化** → 通常风格化低模（Polyfork 3–5k 面、three.js 原生、免费）。
- **免费 + 写实** → 多为单件模型（CC0 27k 面士兵），不模块化。

**四条可落地路线（按推荐度排序）**

| 路线 | 一句话 | 成本 | 写实度 | 模块化 | 许可 |
|---|---|---|---|---|---|
| **A. MakeHuman + MPFB（免费/CC0）** | 开源自建拟真人体 + MakeClothes 模块服装，减面导出 GLB | 人力为主，软件免费 | 中（拟真，非 3A） | 强（morph + 服装代理） | **CC0**（导出物） |
| **B. Character Creator 5 Game Base（付费/最强控制）** | 5.6k 面 Game Base + 模块服装 + 减面，FBX→Blender→GLB | $299 起 + 人力 | 高（拟真，接近 3A 观感） | **强**（服装/配件独立、ActorBUILD LOD） | 商业许可（付费） |
| **C. Fab "Modular military character"（付费/模块最多）** | 31 个模块、平均 17.5k 面、UE4/UE5 骨架 | Fab 付费 + 转换人力 | 高（拟真军事） | **极强**（>200 万组合） | Fab 标准许可（付费） |
| **D. Polyfork（免费/Web 原生，但风格化）** | 3–5k 面、attach 部件、three.js 一行接入 | 免费 | **低（风格化低模）** | 强（部件可换） | 免费商用免署名（网格 CC BY 4.0） |

**若"写实 3A"是硬指标**：选 **B 或 C**，并接受"付费 + 离线转换 + 骨骼管线改造"。
**若"免费 + 许可干净"是硬指标**：选 **A**，接受"拟真但非 3A + Blender 人力"。
**若"轻量 + Web 原生 + 模块化"优先、可放弃写实**：选 **D**。
**明确不可用**：Ready Player Me（2026-01-31 关停）、Mixamo（中国区不支持）、MetaHuman（过重）、Sketchfab 1.4M 面套件（过重）。

---

## 1. 需求拆解与项目硬约束

### 1.1 "可自由搭配"的两种含义（先对齐，否则选型会错）

1. **槽位模块化（modular slots）**：头/发/上衣/裤/鞋/背心/背包/头盔等独立网格，共享同一骨架与比例，运行时换装。**这是本项目真正需要的**（同队 Bot 需要外观差异）。
2. **跨包混搭（kitbash）**：不同作者/套件的零件拼在一起。**风险高**：比例、骨架、UV、材质语言不一致，通常只能离线做，不能运行时自由换。

> 下文"模块化"默认指第 1 种；第 2 种仅作离线零件源。

### 1.2 项目硬约束（决定"能不能用"）

| 约束 | 现状 | 对资产选型的影响 |
|---|---|---|
| 零构建 / `file://` | 无 npm、无打包、无 fetch/ESM | 外部 GLB 不能靠 `fetch` 直接加载；需 base64 内嵌（+33% 体积）或改本地服务器 |
| `glb.js` 只支持静态 mesh + PBR | 无 skin/animation/joint | **所有带骨骼的写实资产都不能直接加载**，必须先扩展解析器或预烘焙 |
| 体积 | 枪模已约 21MB base64 | 角色资产（尤其 2K/4K PBR）会继续推高首屏与解析内存 |
| 性能 | 默认 5v5=10 角色、单方向光阴影、4 档画质不降角色 | 单角色面数建议 ≤20–30k；材质数/draw call 要克制 |
| 命中/挂点契约 | 胸 1.15 / 头 1.56、`handZ` 硬编码 | 换比例必须同步命中盒与握持 IK |
| 授权 | 代码 AGPL-3.0；枪模 CC0/CC BY 需署名 | 新资产需许可兼容并补署名；避免"仅限 Unity/UE"的再分发限制 |
| 风格 | 枪模真实 PBR、环境写实贴图 | 角色必须与"写实枪模"收口，否则回到"玩具兵"问题 |

---

## 2. 候选清单（含实测/官方规格）

> 面数与许可以官方页面为准；未标注的为**未核实**。价格为公开页面信息，可能随地区/促销变化。

| # | 候选 | 来源 | 面数 | 模块化 | 绑定 | 格式 | 许可/费用 | 写实度 | Web/`file://` 适配 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **Character Creator 5 Game Base** | Reallusion | **5,610 polys / 72 bones**（Game Base）；HD base 70k | **强**：服装/配件独立，Polygon Reduction，ActorBUILD LOD | 有 | FBX/OBJ/USD（**无原生 glTF**，需 Blender 转） | 付费：$299 标准 / $479 Deluxe / $29 月 | 高（拟真） | 需离线转换；Windows 工具 |
| 2 | **Fab "Modular military character"** | Fab | 模块 10,344–24,357，**平均 17,511 tris** | **极强**：31 模块、>200 万组合、UE4/UE5 骨架 | 有 | UE/Unity 包（需导出/重定向到 glTF） | 付费（Fab 标准许可） | 高（拟真军事） | 需转换；非 Web 原生 |
| 3 | **Fab "Modern Military Soldier"** | Fab | **40,000 tris** | 无（单合并网格） | **无** | **glTF 2.0 .glb** | 付费 | 高 | 可直接读 GLB，但静态无绑定 |
| 4 | **Sketchfab "WW2 Panzergrenadier 2k (CC0)"** | Sketchfab | **27k tris** | 无 | Mixamo rig | 未注明（通常 FBX/GLB） | **CC0** | 高（2K PBR） | 需转换/解析 |
| 5 | **Sketchfab "Military Character Kit 1.1 (CC0)"** | Sketchfab | **1.4M tris / 722k verts** | 强（kitbash 零件） | 无（静态 kit） | FBX | CC0（页面标 CC-BY，作者说明 CC0） | 高但**过重** | 仅作零件源，必须大幅减面 |
| 6 | **Sketchfab "Special Forces Operator"** | Sketchfab | **158.9k tris** | 强（可拆，衣服下无身体） | 有（.blend） | 未注明 | Free Standard | 高 | 过重 |
| 7 | **Sketchfab "Soldiers - Low Poly Modular"** | Sketchfab | **217.9k tris** | 强（18 件/5 类、共享 rig） | 有 | 未注明 | 付费（未核实） | 低 poly 风格 | 过重 |
| 8 | **Polyfork** | Polyfork | **712–4,963 tris** | 强（attach 部件、同 kit 同比例） | 31 骨 Mixamo 命名 | **GLB + three.js module** | **免费，商用免署名**；网格 CC BY 4.0 | **低（风格化）** | **最佳**（three.js 原生） |
| 9 | **MakeHuman + MPFB + MakeClothes** | MakeHuman | 可调；导出后减面 | 强（morph + 服装代理） | 有 | FBX/OBJ/Collada；Blender 转 glTF | **CC0**（导出物） | 中（拟真基础） | 需 Blender |
| 10 | **Avaturn** | Avaturn | 未核实 | 中（体型/服装/发型） | 有（humanoid + ARKit） | GLB/FBX/VRM | 免费集成有限；**商用需邮件+署名；模型归平台** | 高（自拍生成） | 需转换；**许可风险** |
| 11 | **Ready Player Me** | — | — | — | — | — | **2026-01-31 关停** | — | **不可用** |

---

## 3. 逐项评估

### 3.1 Character Creator 5 Game Base（路线 B，最推荐"写实+模块+轻量"）

- **优点**：Game Base 仅 **5,610 polys / 72 bones**，专为游戏/移动/AR/VR 优化；服装、配件、头发、手套、鞋子都是独立对象，可换装；有 Polygon Reduction、Merging Materials、Remesh/LOD；HD 基模可先做高模再转 Game Base。**【事实】**（Reallusion 手册）
- **写实度**：拟真人体/皮肤/数字人着色器，接近 3A 观感；但 Game Base 是降面版，近景细节弱于 HD。**【事实/推断】**
- **成本**：CC5 标准 $299、Deluxe $479，或 $29/月、$99/年。**【事实】**（CG Channel 2026-01）
- **坑**：
  - **无原生 glTF 导出**，需 FBX → Blender → glTF；CC4 导出的 GLB 里 **morph targets 约占文件 96%**，必须剥离/裁剪，否则单角色几十 MB。**【事实】**（Masterwork Studio 实测）
  - Windows 工具；许可为商业软件许可，需确认团队席位。
  - Game Base 比例固定，换体型要重新生成，命中盒需重标。
- **适配判断**：**最接近"轻量 + 写实 + 可自由搭配"**，但需要"付费 + 离线管线 + 剥离 morph + 改 `glb.js`"四件事同时做。

### 3.2 Fab "Modular military character"（路线 C，模块最多）

- **优点**：31 个模块化骨骼网格，头/衬衫/裤/靴/背心/手/帽/背包/步枪，每模块多套 skin，可组合 >200 万角色；平均 **17,511 tris**（最小 10,344 / 最大 24,357），在"轻量"区间；UE4/UE5 骨架，兼容 Epic 动画包。**【事实】**（Fab 页面 + 第三方转载的顶点/三角数）
- **写实度**：拟真现代军事，和本项目枪模/地图风格最匹配。**【事实/推断】**
- **成本**：Fab 付费（具体价格以页面为准，**未核实**）；需导出/重定向到 glTF，可能还要重定向骨架。
- **坑**：UE/Unity 原生，不是 glTF 包；31 个模块的材质/贴图数量多，10 个 Bot 的 draw call 与显存要压；授权是 Fab 标准许可（可商用，但需遵守其条款）。
- **适配判断**：**模块化最强、面数可控**；适合"愿意付费 + 做一次重定向/导出管线"的团队。

### 3.3 Fab "Modern Military Soldier"（40k 静态 GLB）

- **优点**：**glTF 2.0 .glb、40,000 tris、2K PBR（base/metallic/roughness）、单合并网格**，可直接被现有 `glb.js` 读（静态）。**【事实】**（Fab 页面）
- **缺点**：**无绑定、无动画、不可拆模块**；只能当静态摆件/远景/参考，不能做会跑会打的 Bot。
- **适配判断**：若只想"先有一两个写实士兵撑场面"、不做动画，这是最省事的 GLB；但不解决"可自由搭配"和"动作"。

### 3.4 Sketchfab CC0 写实单件（27k / 1.4M）

- **WW2 Panzergrenadier 2k (CC0)**：**27k tris、2K PBR、Mixamo rig**，写实、免费、可商用；单件、不模块化；需转换/解析。**【事实】**（Sketchfab/3dsearch）
- **Military Character Kit 1.1 (CC0)**：**1.4M tris**，是 kitbash 零件库，不是游戏就绪角色；可作"装备零件源"，但必须大幅减面/重拓扑，工作量不小。**【事实】**
- **Special Forces Operator**：158.9k tris，模块化、可拆、衣服下无身体；"Free Standard"许可；过重。**【事实】**
- **Soldiers - Low Poly Modular**：217.9k tris，18 件/5 类、共享 rig；"low poly"但总量仍高；付费（未核实）。**【事实】**

### 3.5 Polyfork（路线 D，Web 原生但风格化）

- **优点**：**3–5k tris、attach 部件、同 kit 同比例、31 骨 Mixamo 命名、GLB + three.js 一行 `createAsset()`、免费商用免署名**；对"零构建 + `file://`"最友好（但注意它用 `import`，仍需 ESM/打包或改造成全局脚本）。**【事实】**（Polyfork 首页 + 资产页）
- **缺点**：**低多边形、flat-shaded 顶点色，明显风格化**，不是写实 3A；放到真实枪模/写实场景旁会再次风格断裂（只是从"玩具兵"变成"低模卡通"）。**【事实/推断】**
- **适配判断**：如果愿意把整体美术方向改成"风格化低模"，它是最省事、最轻、最模块化的方案；**但它解决不了"写实 3A"**。

### 3.6 MakeHuman + MPFB（路线 A，免费/CC0）

- **优点**：开源、免费；核心资产与**导出物 CC0**，可商用、免署名；morph 参数化（性别/年龄/体型/身高/比例），MakeClothes 可做模块服装；可减面后导出。**【事实】**（MakeHuman 许可页/FAQ）
- **缺点**：写实度是"拟真人体基础"，**不是 3A**；服装/发型/材质质量参差；MakeHuman 1.2 停在 2020，MPFB（Blender 插件）更活跃；需要 Blender 人力做减面/烘焙/绑骨。**【事实/推断】**
- **适配判断**：**许可最干净、成本最低的"写实-ish + 模块化"路线**，适合"先做一版可用、后续再升级"。

### 3.7 Avaturn（不推荐）

- 写实、GLB、humanoid + ARKit blendshapes、可自定义体型/服装/发型；但：免费集成要用户登录 Avaturn；**商用需邮件申请 + 署名**；**用户 3D 模型归平台所有/授权**，平台可要求停止使用；Pro $800/月。**【事实】**（官方 FAQ/第三方评测）
- **适配判断**：做"玩家自建头像"可以，做"固定军事角色 + 自由搭配"不合适，许可风险高。

### 3.8 明确不可用

- **Ready Player Me**：被 Netflix 收购，**2026-01-31 关停**（含 PlayerZero）。**【事实】**
- **Mixamo**：免费但 FAQ 明确**不支持中国国家/地区代码用户**。**【事实】**
- **MetaHuman**：LOD0 头部 24k 顶点/669 blendshapes/713 joints，**过重**，且不适合 `file://` 零构建。**【事实】**
- **Daz 3D**：写实模块化强，但**游戏再分发许可限制 + 资产重**，不适合本项目的 Web/轻量约束。**【推断】**

---

## 4. 三条推荐路线（按你的约束选）

### 路线 A：免费 + 许可干净（MakeHuman + MPFB）

- **做法（方向级）**：MakeHuman 生成基础人体 → MakeClothes 做/配模块服装 → 减面到 15–25k → 烘焙 1–2K PBR → Blender 转 GLB → 内嵌。
- **成本**：软件免费；人力 = 建模/减面/烘焙/绑骨（**人天未核实**）。
- **风险**：写实度不足、服装质量参差、MakeHuman 生态偏旧。
- **适合**：预算为零、能接受"拟真但不是 3A"、愿意投入 Blender 人力。

### 路线 B：付费 + 最接近"轻量写实模块化"（Character Creator 5 Game Base）

- **做法（方向级）**：CC5 建/选角色 → Convert to Game Base（5.6k 面）→ 配模块服装/装备 → Polygon Reduction → 剥离 morph → FBX → Blender → GLB。
- **成本**：$299 起（或 $29/月）+ 人力 + Blender 转换。
- **风险**：无原生 glTF、morph 膨胀、Windows 工具、比例重标命中盒。
- **适合**：认真做长线、要"写实 + 可换装 + 面数可控"。

### 路线 C：付费 + 模块最多（Fab "Modular military character"）

- **做法（方向级）**：购买 → 导出/重定向到 glTF → 选 31 模块组合 → 减材质/贴图 → 内嵌。
- **成本**：Fab 价格（未核实）+ 重定向/导出人力。
- **风险**：UE/Unity 原生、材质多、draw call、许可条款。
- **适合**：军事写实方向明确、需要大量外观组合。

### 路线 D：放弃写实、换风格化（Polyfork）

- **做法（方向级）**：选 kit → attach 部件组合 → three.js 接入（需把 ESM 改成全局脚本或接受打包）。
- **成本**：免费。
- **风险**：风格从"写实 3A"变成"低模风格化"，与真实枪模仍可能冲突。
- **适合**：愿意整体转向风格化、优先"轻 + 模块 + Web 原生"。

---

## 5. 与当前项目的集成前置条件（不满足则"有资产也用不了"）

| 前置条件 | 现状 | 必须做什么（方向级，不含代码） |
|---|---|---|
| **骨骼/动画加载** | `glb.js` 只解析静态 mesh | 扩展解析 skin/animation，或改为"静态姿态烘焙 + 现有程序化骨架驱动" |
| **外部文件加载** | `file://` 下 fetch/CORS 受限 | 继续 base64 内嵌（+33%），或改本地 HTTP 服务器（破坏"双击可玩"） |
| **体积预算** | 枪模约 21MB | 角色用 1–2K 贴图 + 图集 + 共享材质；控制变体数量 |
| **10 Bot 性能** | 单方向光阴影、4 档画质不降角色 | 单角色 ≤20–30k 面；LOD/共享几何；材质数克制 |
| **命中/挂点** | 胸 1.15 / 头 1.56、`handZ` | 换比例后重标命中盒与握持 IK |
| **模块化骨架** | 现有程序化骨架 | 采用共享骨架 + 槽位命名；或运行时把静态部件挂到骨骼组 |
| **风格收口** | 真实枪模 + 写实环境 | 角色材质/比例/边缘规则与枪模统一（否则重复"玩具兵"问题） |

> **关键判断**：以上 7 项里，**第 1 项（骨骼加载）是硬门槛**。不解决它，Character Creator / Fab 模块包 / Sketchfab 绑定模型都只能当静态摆件。

---

## 6. 风险与许可注意

| 风险 | 说明 | 来源 |
|---|---|---|
| 许可不兼容 | CC BY 需署名/改动声明；CC0 不覆盖第三方商标/肖像；Fab/Unity/UE 许可有各自条款；Avaturn 模型归平台 | CC0 1.0 / CC BY 4.0；各平台条款 |
| "仅限引擎"资产 | Unity Asset Store / UE Marketplace 资产通常不能直接再分发到其他引擎/格式 | 平台 EULA（**需逐项核实**） |
| 体积/显存 | 2K/4K PBR × 多材质 × 10 Bot；base64 +33% | glTF 2.0 §2.8；three.js 纹理内存 |
| 风格漂移 | 写实角色 + 写实枪模 + 写实环境才一致；混入风格化资产会再次断裂 | 本项目调研 §2.6 |
| 管线回归 | 改 `glb.js`/加载/骨架会影响现有枪模、第一人称视图、命中判定 | 项目硬约束 |
| 过度工程 | 为"自由搭配"引入 31 模块 + 400 morph，可能拖垮 Web 端 | 本项目调研 §6.4 |

---

## 7. 建议的下一步验证（最小成本，不含实现步骤）

1. **选 1 个候选做"单角色导入"验证**：优先试 **Fab 40k 静态 GLB**（验证现有 `glb.js` 能否读）或 **Polyfork 3–5k**（验证 three.js 接入与风格接受度）。
2. **测体积与帧时间**：单角色 + 10 Bot 场景，记录文件大小、draw call、帧时间（`WebGLRenderer.info`）。
3. **做一次盲评**：新旧角色同屏，问"更写实/更自然/更有辨识度"。
4. **确认许可**：逐资产核对是否允许"商业游戏 + 再分发为内嵌 base64"。
5. **再决定是否投入骨骼管线**（这是最大分水岭）。

---

## 8. 主要来源

- Reallusion Character Creator 手册：Game Base 面数/骨骼、Convert to Game Base、Polygon Reduction
  https://manual.reallusion.com/character-creator-4/Content/ENU/cn/05_Character/G1_G3_and_Game_Characters.htm
  https://manual.reallusion.com/character-creator-4/Content/ENU/cn/05_Character/Creating_Game_Base_from_Creation_Base.htm
- CG Channel：Reallusion 2026-01 许可调整（CC5 $299 / $29 月）
  https://www.cgchannel.com/2026/01/reallusion-switches-up-iclone-and-character-creator-licensing
- Masterwork Studio：CC4 GLB 体积实测（morph 占 96%）
  https://masterworkstudio.com/notes/character-creator-glb-file-size.html
- Fab "Modular military character"：31 模块、平均 17,511 tris、UE4/UE5 骨架
  https://www.fab.com/zh-cn/listings/fec0dfd9-254b-4424-b3e4-5cfb34fca963
- Fab "Modern Military Soldier"：40,000 tris、glTF 2.0 .glb、2K PBR、无绑定
  https://www.fab.com/listings/0a9a98be-6b4f-40c0-917b-d0d184f4552d
- Sketchfab "WW2 Panzergrenadier 2k (CC0)"：27k tris、2K PBR、Mixamo rig
  https://sketchfab.com/3d-models/ww2-panzergrenadier-2k-cc0-6a104431bcb8400080b79446ec019696
- Sketchfab "Military Character Kit 1.1 (CC0)"：1.4M tris
  https://sketchfab.com/3d-models/military-character-kit-11-cc0-bf37b98b99534ed2b5eb4507f0564e1d
- Sketchfab "Special Forces Operator"：158.9k tris、模块化
  https://sketchfab.com/3d-models/special-forces-operatorgame-ready-a2143a24981840679ca878ed52dc811a
- Sketchfab "Soldiers - Low Poly Modular"：217.9k tris、18 件/5 类
  https://sketchfab.com/3d-models/soldiers-low-poly-modular-character-9523c01d629346cc8bfb3663905e5095
- Polyfork：3–5k、attach 部件、three.js/GLB、免费商用
  https://polyfork.dev/ ；https://polyfork.dev/asset/traveller-92f20c
- MakeHuman 许可：导出物 CC0
  https://static.makehumancommunity.org/about/license.html
  https://static.makehumancommunity.org/makehuman/faq/can_i_sell_models_created_with_makehuman.html
- Avaturn 许可/定价：商用需邮件+署名、模型归平台、Pro $800/月
  https://useaiforx.com/tool/avaturn
- Ready Player Me 关停：2026-01-31
  https://www.techinasia.com/news/netflix-buys-a16z-backed-avatar-platform-to-boost-tv-gaming
- Mixamo 中国区限制：官方 FAQ
  https://helpx.adobe.com/content/help/en/creative-cloud/faq/mixamo-faq.html
- MetaHuman LOD 规格：LOD0 头部 24k 顶点/669 blendshapes/713 joints
  https://dev.epicgames.com/documentation/metahuman/platform-support-and-lod-specifications-for-metahumans

---

## 9. 报告边界

1. 本报告为**资产调研**，不含代码实现与具体修改步骤；所有路线需立项后另行设计。
2. 面数、价格、许可以官方页面为准；标注"未核实"的项未取得一手数据，**不要当确定值使用**。
3. 未实际下载/导入任何资产；"能否加载/风格是否接受"需按 §7 做最小验证。
4. "可自由搭配"默认指**同骨架槽位模块化**；跨包 kitbash 风险更高，需离线处理。
5. 写实 3A 与轻量/Web 原生存在结构性张力，没有六项全中的现成方案；选择本质是**取舍**。
