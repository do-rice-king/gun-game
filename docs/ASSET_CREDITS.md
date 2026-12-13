# 枪械模型素材来源与授权

本项目枪械 3D 模型取自开源项目 [zees-games/fc-weapons](https://github.com/zees-games/fc-weapons)，
原始资产来自 CC0 / CC BY 4.0 素材包，已按本项目需要压缩贴图（最长边 512px）并内嵌为 GLB。
项目代码采用 AGPL-3.0（详见仓库根目录 `LICENSE`）；下列为**模型本体**的原始作者与授权，请保留本文件以满足署名要求。

| 本项目模型 | 原始模型 | 作者 | 授权 | 来源 |
|---|---|---|---|---|
| `carbine` (M4A1) | Classic M4 | SpatialNeglect | CC BY 4.0 | https://sketchfab.com/3d-models/classic-m4-31a6d8c46eae4750bcf3458dee2d4b45 |
| `rifle` (AK-47) | High Poly AK-47 | Lamoot | CC0 1.0 | https://opengameart.org/content/high-poly-ak-47 |
| `battle_rifle` (SCAR-H / G3) | HK G3 Rifle | Ulrik Langvandsbråten | CC BY 4.0 | https://sketchfab.com/3d-models/hk-g3-rifle-game-ready-2cd63366353b4e8fbc9eff81b1fe922f |
| `marksman` (AWM/M24/Barrett/MK14/SKS/QBU/M110/PSG-1/SVD) | FN SPR A3G | 8sianDude | CC BY 4.0 | https://sketchfab.com/3d-models/fn-spr-a3g-9931c4b26dab4a878cdff7989731d25b |
| `smg` (MP5/Vector/UMP45) | MP5 Submachine Gun | Rotuma | CC BY 4.0 | https://sketchfab.com/3d-models/mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24 |
| `bullpup` (P90) | Bullpup Assault Rifle | hunter26 | CC BY 4.0 | https://sketchfab.com/3d-models/bullpup-assault-rifle-f46e4deb834c45de9c58474fc0d358c4 |
| `machine_pistol` (G18) | Minebea PM-9 | 8sianDude | CC BY 4.0 | https://sketchfab.com/3d-models/minebea-pm-9-m9-machine-pistol-9f37aafc02f44e07967703c30e0ec22b |
| `pistol_ph` (USP) | Service Pistol | Mateusz Sadek | CC0 1.0 | https://polyhaven.com/a/service_pistol |
| `revolver` (沙漠之鹰) | Monster Hunter's .666 Cal Revolver | Mateusz Woliński | CC BY 4.0 | https://sketchfab.com/3d-models/monster-hunters-666-cal-revolver-7c374cf2cf0a434eb6428bef6a6b495b |
| `pump_shotgun` (M870/SPAS-12) | Remington 870 Police Magnum | 8sianDude | CC BY 4.0 | https://sketchfab.com/3d-models/remington-870-police-magnum-12-gauge-shotgun-eea11de7e9d24b6683962b8388c319eb |
| `drum_shotgun` (AA-12) | AA-12 Redesign | Naudaff3D | CC BY 4.0 | https://sketchfab.com/3d-models/aa-12-redesign-c68a127798084ca7b302d6066bc23a25 |
| `lmg` (M249/RPK) | M60 Free Game Ready | Matej Ondra | CC BY 4.0 | https://sketchfab.com/3d-models/m60-free-game-ready-3bd29c932abf42078d0f757d9553cadf |
| `minigun` (MG4) | Minigun M-134 | Nik Vega | CC BY 4.0 | https://sketchfab.com/3d-models/minigun-m-134-2961cd5d09844921b045761108956470 |

fc-weapons 项目对这些模型统一做过：原点移到握把、枪口朝 -Z、按米缩放、拆分 body/mag/bolt 节点，
并用 CC0 的 ambientCG Metal027/Metal038 补充表面细节。完整逐资产清单见：
https://github.com/zees-games/fc-weapons/blob/main/CREDITS.md

近战武器仍使用本项目原有程序化模型，不涉及第三方资产。

## 人物模型候选（**尚未下载、尚未引入项目**）

以下条目仅为选型阶段记录的作者与许可信息，便于后续真正引入时直接满足署名要求；**当前代码库中没有这些模型文件，本表不构成「已使用」的声明**。

| 候选模型 | 作者 | 授权 | 来源 | 状态 |
|---|---|---|---|---|
| German KSK operator - rigged（10,943 tris / 5,847 verts / 3 贴图 / 4 材质 / 1 段动画） | 42manako | CC BY 4.0（可商用，须署名） | https://sketchfab.com/3d-models/german-ksk-operator-rigged-110daf3d1884412989e41dc95866c579 | 已核实 `isDownloadable: true`；**未下载模型本体**，需登录 Sketchfab 手动下载 |

> ⚠️ **权利风险（未结论，需用户拍板）**：该模型页描述原文为 "Model ripped from Call to Arms, rigged with Mixamo"，标签含 `Ripped` / `calltoarms`。CC BY 4.0 是上传者授予的许可，不自动覆盖原游戏权利人的权利；在引入前需自行确认是否接受该风险。署名信息在真正引入时应写进上表并同步 `README.md`。

## 已下载的写实角色候选（**仅选型验证，尚未引入游戏包**）

以下文件实际存放在 `shots/tmp/models/` 与 `shots/tmp/generated/`，只被 `shots/model-gallery.html` 等预览页加载，**未进入 `assets/models/`、未内嵌进 `src/gunassets.js`、未在游戏运行时使用**。CC0 不要求署名，此处记录来源与许可证据以便后续引入时复核。

| 文件 | 来源 | 授权 | 规格 | 状态 |
|---|---|---|---|---|
| `special-forces-soldier.glb` | mint.gg / [Special Forces Soldier](https://mint.gg/free-3d-models/special-forces-soldier) | CC0 1.0（页面明示，无需署名） | 1.83MB / 19,148 tris / 3 贴图内嵌 / 静态无骨骼 | 写实特战队，头盔+夜视仪+巴拉克拉法帽+战术背心+护膝 |
| `grab3d-soldier-rigged.glb` | grab3d.com / [Soldier](https://grab3d.com/models/characters/soldier) | **CC0 1.0，已下载 `LICENSE.txt` + `manifest.json` 核实** | 13.57MB / 278,969 tris / 24 骨 / run+walk 两段动画 / 3 贴图内嵌 / 1.276×0.462×1.800 m | 写实数码迷彩步兵，可动；分段续传下载（服务器单次仅给约 3MB） |
| `mint-soldier-in-camouflage-uniform.glb` | mint.gg | CC0 1.0 | 2.13MB / 19,654 tris / 静态 | 对照候选 |
| `mint-swat-police-officer.glb` | mint.gg | CC0 1.0 | 1.20MB / 19,984 tris / 静态 | 对照候选 |
| `generated/generated_sf.glb` | 本次由参照图生成（参照 `mint.gg` CC0 PNG） | 本项目自行生成；参照图 CC0 | 27.02MB / 200,000 tris / 3 贴图内嵌 / 静态无骨骼 / Z-up 导出 | 高精度原型，四眼夜视仪+露嘴面罩 |

> ⚠️ **AI 生成披露（grab3d 资产，必须保留）**：随包 `LICENSE.txt` 的 "Origin / AI disclosure" 写明 `Method: AI-assisted (contains AI-generated content)` —— 基础网格与贴图由 AI 图生 3D 工具（Meshy）生成，再在 Blender 清理；骨架、蒙皮与 walk/run 动画由 Meshy Auto-Rig 自动添加。**若发布平台要求披露 AI 生成内容（例如 Steam），该资产计为 AI-assisted**。`manifest.json` 的 `origin.ai_content` 为 `true`。
>
> 引入游戏前仍待确认：模型朝向/尺度与现有角色对齐、`hitProfile` 与 `handZ` 重映射、10 Bot 同屏的 278,969 tris ×10 与 `AnimationMixer` 开销、CC0 资产是否需要在 `README.md` 记录来源。
