# NEON COASTER 2077 × ARCANE EXPRESS · 霓虹夜城 2077 × 魔导城堡 VR/MR 过山车

> **为 PICO Space Pro（PICO OS 6）开发的三路线 WebXR 过山车，支持窗口、VR 和 MR。**
> **An open-source WebXR coaster for PICO Space Pro. Ride through Night City, Arcane Castle or the coastal mail route in a window, VR or MR.**

[![MIT License](https://img.shields.io/badge/License-MIT-00f0ff.svg)](LICENSE)
[![Built by Gemini 4 Neon XHigh](https://img.shields.io/badge/Engineered%20by-Gemini%204%20Neon%20XHigh-a855f7.svg)](#中文说明)
[![PICO Space Pro · WebXR](https://img.shields.io/badge/PICO%20Space%20Pro-VR%20%2B%20MR%20Passthrough-f59e0b.svg)](#一键上手与实机部署)
[![PXRC-Package-R1001](https://img.shields.io/badge/PXRC--R1001-3--Layer%201024px%20Icon-10b981.svg)](android/app/src/main/res/drawable/)
[![Android 16 16KB ELF](https://img.shields.io/badge/Android%2016-arm64--v8a%20%7C%2016KB%20ELF-6366f1.svg)](android/app/build.gradle.kts)
[![PICO Space Program 2026](https://img.shields.io/badge/PICO%20Space%20Program-2026%20Ready-ec4899.svg)](docs/CONTEST_SUBMISSION_KIT.md)
[![CI](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml/badge.svg)](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml)

[中文说明](#中文说明) | [English](#english) | [实机 VR/MR 演示](#实机-vr--mr-演示--real-vr--mr-demo) | [Vibe Lab 参赛提审包](docs/CONTEST_SUBMISSION_KIT.md) | [Agent Skill](skills/neon-coaster/SKILL.md)

---

<a id="实机-vr--mr-演示--real-vr--mr-demo"></a>

## 实机 VR / MR 演示 · Real VR / MR Demo

<!-- VR_DEMO_SHOWCASE_START -->
> **PICO Space Pro (`B3110` / PICO OS 6) 真实头显双世界实录演示** — 高清 `1920×1080 @ 30fps` 实机 MP4 与免配置离线 APK 请前往 [**GitHub Release `v0.1.0`**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0) 下载！  
> **Real on-headset PICO Space Pro (`B3110` / PICO OS 6) dual-world gameplay capture** — download the full `1920×1080 @ 30fps` H.264 showcase MP4, offline APK, and Vibe Lab posters from [**GitHub Release `v0.1.0`**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0).

![Neon Coaster XR — PICO Space Pro Real On-Headset Dual-World VR Preview](docs/media/neon-coaster-xr-preview.webp)

| 轨道 1 · 霓虹夜城 2077 (`Night-City 2077`) | 轨道 2 · 魔导城堡星夜快线 (`Arcane Castle Express`) |
| :---: | :---: |
| ![Night-City 2077 On-Headset Capture](docs/media/neon-coaster-xr-poster.png) | ![Arcane Castle Express On-Headset Capture](docs/media/neon-coaster-xr-arcane-poster.png) |
| 1,163 米云端轨道、143 米霓虹垂直俯冲、赛博全息巨幕、360° 发光螺旋隧道与巡逻无人机射击 | 1,066 米月夜哥特高架桥、数百根漂浮发光金蜡烛大厅、龙焰晶洞与耀阳/以太魔咒施法 |

> 以上图片和动图记录 v0.1.0 的界面。
>
> **PICO Vibe Lab / Space Program 2026 提审素材**：宽幅海报 [`android/assets/banner-wide-2560x1440.png`](android/assets/banner-wide-2560x1440.png)（`2560×1440`）、方形海报 [`android/assets/banner-square-1024x1024.png`](android/assets/banner-square-1024x1024.png)（`1024×1024`）、`<3 min` 路演分镜与评分映射见 [`docs/CONTEST_SUBMISSION_KIT.md`](docs/CONTEST_SUBMISSION_KIT.md)。
<!-- VR_DEMO_SHOWCASE_END -->

### 潮汐邮路 · Tidepost Run

两张图均来自正式版游戏的桌面 WebGL 窗口。穿过砂岩拱门后，玩家在蓝潮洞投中第三枚邮戳。车头明信片盖满三枚，奖励 600 分。

| Sandstone Strait | Blue Grotto |
| --- | --- |
| ![The track passes through a sandstone arch above the water](game/public/routes/tidepost.webp) | ![The carriage postcard shows all three postmarks and the game awards 600 bonus points](docs/media/tidepost-postmarks-desktop.webp) |

---

<a id="中文说明"></a>

## 中文说明

**Neon Coaster XR** 是一款可离线游玩的 Three.js / WebXR 过山车。重力和爬升链驱动车速，轨道曲线决定倾角。三条路线分别有夜城射击、城堡施法和海岸集邮，也可以在观景模式专心乘坐。PICO OS 6 的 Android 包名为 `dev.neoncoaster.xr`。

打开应用会先停在站台。点选夜城、城堡或潮汐邮路，再点 **开始乘坐**。在支持的头显上可选择窗口、沉浸 VR 或透视 MR。如果应用打开 PICO 浏览器，请在浏览器中再次点 **开始乘坐** 授权进入沉浸模式。乘坐时点 **暂停** 可以继续、重新开始或返回站台。**设置** 包含玩法、转弯视野、声音和语言。

在 PICO 应用窗口按系统返回，或在桌面浏览器按 Esc，会先关闭打开的设置。乘坐时按一下暂停，再按一下回到所选路线的站台。在站台按 PICO 系统返回可离开应用窗口。

夜城与城堡的封面是原创插画，潮汐邮路的封面截自游戏画面。海峡的岩面、巨石与砂岩裂纹采用经优化的 Poly Haven 扫描素材，适用 CC0 许可。[海岸素材署名](game/public/assets/coaster-world/CREDITS.md)

发车后，夜城的暮光、城堡的月光和湖面随视角变化的倒影由 WebGL 实时绘制。城堡的墨绿车头在 Blender 中建模，和游戏一起离线安装。

浏览器标签页图标由 v0.1.0 已发布的 1024 × 1024 启动图标等比缩小生成，保留夜城、城堡、光轨和车厢的完整构图。[图标原稿](android/app/src/main/res/mipmap-xxxhdpi/ic_spatial_launcher.png)

### 核心亮点

1. **三条可切换的轨道**
   - **潮汐邮路**全长 598 米。邮车从归帆港灯塔爬升至 53 米，俯冲穿过砂岩海拱，在蓝潮洞的两处天窗下贴近海面。用鼠标、触屏或可用的 XR 选择输入为三块邮戳牌盖章；使用键盘时，在邮戳牌靠近时按空格。车头的明信片会印上图案，集齐奖励 600 分。归港前，左侧栈桥上的奶泡邮差会向车厢挥手。回港会结算这一圈的邮戳数和时间，下一圈可以补齐遗漏。观景模式保留风景和三段声音，舒适视野保持窗口相机视角稳定。
   - **轨道 1 · 《霓虹夜城 2077：云端过山车》 (`Night-City 2077`)**
     - 约 **1,163 米** 闭合 3D 样条轨道：陡峭赛博尖塔链条爬升 → **143 米霓虹垂直俯冲** → 巨型建筑峡谷大倾角穿梭 → 轨道高架螺旋爬升 → **360° 霓虹发光螺旋隧道** → 悬浮赛博大桥冲刺。
     - 全部由 `InstancedMesh`（11 批合批）与自定义 GLSL Shader 程序化生成：数百栋带发光窗格的赛博摩天楼、原创中/日/赛博文字动态全息巨幕、高空飞车流光、霓虹雨粒子与双管能量发光轨道。
     - **互动玩法**：瞄准击爆沿轨巡逻的失控安全无人机、射击或穿过发光**快速破解（Quickhack）加速门**触发超频冲刺，充能释放**时空骇入（Breach Slow-Mo）**子弹时间，叠满最高 `×8` 连击倍率。
   - **轨道 2 · 《魔导城堡星夜快线》 (`Arcane Castle Express`)**
     - 约 **1,066 米** 闭合 3D 样条轨道：月夜石砌车站启程 → 翱翔哥特城堡高架拱桥 → 俯冲穿过**数百根漂浮发光金蜡烛大厅** → 绕天文塔尖盘旋攀升 → 暮色幽林树梢掠飞 → 晶洞龙焰隧道 → 星夜湖面低空俯冲。
     - 14 批 `InstancedMesh` 原创哥特尖塔、石桥拱柱、动态摇曳火焰 Shader 的漂浮金蜡烛、星夜极光满月穹顶、魔法符文环与木质黄铜魔杖车厢。
     - **互动玩法**：挥动/瞄准释放金色耀阳星光与以太魔弹，驱散盘旋的暗影幽灵、点亮附魔星辉加速环。

2. **真实过山车动力学与防晕眩舒适系统**
   - **能量守恒样条物理**：720 点 O(1) 闭合 3D Catmull-Rom 样条查找表，实时计算链条爬升动力、重力势能转换速度 $v = \mathrm{clamp}(\sqrt{v_0^2 + 2g\Delta h}, v_{\min}, v_{\max})$、无万向节锁的闭合平行输运标架与高斯平滑侧倾滚转 $\arctan(v^2 k / g)$，以及严格限制在安全 VR 舒适区间的实时时速（km/h）与过载 G 值遥测。
   - **显示方式与舒适视野**：
     - **全沉浸 VR (`immersive-vr`)**：360° 双目渲染。72–90 FPS 为设计目标，尚无头显持续帧率测量。
     - **动态防晕暗角 (`Comfort Vignette`)**：绑定相机的双目安全 GLSL 外围暗角着色器，在高速俯冲与侧倾时逐渐收窄外围视野；可以在设置中关闭。
     - **MR 坐姿透视座舱 (`immersive-ar`)**：自动隐藏天空盒、地面/湖面与远景雾效，让发光的过山车车厢、悬浮轨道、漂浮蜡烛、无人机/幽灵与加速门直接漂浮在你的真实房间中。

3. **4 种挑战模式 + 本地排行榜 & 9 枚可解锁称号**
   - **街机连击 (`arcade`)**：标准 1.0× 速度、最高 `×8` 连击与时空骇入子弹时间冲分。
   - **极速竞速 (`time_trial`)**：1.22× 超频速度，按单圈完赛用时结算极速加分。
   - **静谧观光 (`scenic`)**：0.82× 悠闲观光巡航，关闭战斗目标与鼓点，专注欣赏云端霓虹与星空极光。
   - **MR 透视座舱 (`mr_cockpit`)**：0.96× 舒适车速并自动启用全彩透视座舱。
   - 自动记录每条轨道/模式最高分并解锁 9 枚双语荣誉称号（从「星轨启航者」到「双界光轨宗师」）。

4. **多模态互动操控 + 车厢 3D 全息仪表盘**
   - 原生支持 **PICO 6DoF 手柄射线 + 扳机/握持键**、**眼动/凝视 + 手势捏合（Gaze + Hand Pinch）**，以及 **桌面鼠标/触屏/键盘**。
   - 沉浸模式里可在车厢前方查看时速、过载 G 值、得分和圈数。暂停后可换轨道、调整舒适视野、重新乘坐或返回站台。窗口模式使用屏幕上的精简仪表。两种界面均支持简体中文和 English。

5. **100% 程序化多声部 WebAudio 空间音轨**
   - 零外部 MP3 依赖，离线永不失效：实时合成随车速变化的呼啸风声、链条爬升棘轮咔嗒声、立体声脉冲激光/魔咒/命中/加速音效，并叠加实时驱动的多声部程序化配乐引擎（轨道 1 为 D 小调暗黑合成波贝斯 + 16 分音符霓虹琶音 + 门控鼓组；轨道 2 为 6/8 拍魔法钢片琴 + 拨弦竖琴 + 双共振峰空灵合唱铺底；进入时空骇入时自动触发 460Hz 低通滤波与 0.56× 变慢）。

6. **100% 离线 PICO OS 6 原生 APK (`dev.neoncoaster.xr`) + WebXR 浏览器双启动**
   - APK 通过设备本地地址 `http://127.0.0.1:18477/` 提供完整游戏，可直接在应用窗口离线乘坐。选择沉浸 VR 或透视 MR 时，如果内嵌 WebView 缺少相应能力，应用会将同一条路线交给 PICO 浏览器。在浏览器站台选择「开始乘坐」后，支持该模式的设备会请求 `immersive-vr` 或 `immersive-ar` 会话。
   - 严格满足 **16 KB ELF 页对齐**（`arm64-v8a` + `useLegacyPackaging=false` + `zipalign -c -P 16 4`）、**PXRC-Package-R1001 三层 1024×1024 空间图标**，以及版权纯净要求（零商业盗版模型/贴图/音频）。

---

### 系统架构

```mermaid
flowchart LR
  subgraph Worlds["轨道插件层 (game/src/worlds/)"]
    W1["Night-City 2077\n1163m 赛博云端轨道\n无人机 + 黑客加速门"]
    W2["Arcane Castle Express\n1066m 魔导城堡轨道\n漂浮蜡烛 + 幽灵 + 星环"]
    W3["Tidepost Run\n598m 海港、海峡与海蚀洞\n邮戳投递"]
  end

  subgraph Core["WebXR 引擎 (game/src/core/, modes/, audio/)"]
    PHY["Spline Physics\n能量守恒 + 平行输运侧倾 + G值"]
    XR["WebXR VR / MR Loop\nComfort Vignette + MR 透视切换"]
    MOD["Challenge Modes & Ranks\n街机 / 竞速 / 观光 / MR + 排行榜"]
    INP["XR 输入 & 射线射击/施法\n手柄 / 眼手捏合 / 鼠标"]
    AUD["Procedural WebAudio + Music\n风噪 / 链条 / 合成波 / 钢片琴合唱"]
    HUD["3D 车厢仪表盘 & i18n\n默认简体中文 + English"]
  end

  subgraph Delivery["运行载体"]
    WEB["WebXR 浏览器直连\nVite Dev / 静态托管"]
    APK["PICO OS 6 离线 APK\ndev.neoncoaster.xr\n内置 127.0.0.1:18477 + 16KB 对齐"]
  end

  W1 --> XR
  W2 --> XR
  W3 --> XR
  PHY --> XR
  MOD --> XR
  INP --> XR
  AUD --> XR
  HUD --> XR
  XR --> WEB
  XR -->|"Gradle syncWebGameDist 离线打包"| APK
```

---

<a id="一键上手与实机部署"></a>

### 一键上手与实机部署

#### 方式 A：PICO Space Pro 离线原生 APK（推荐，无需电脑常驻）

```bash
git clone https://github.com/Boulea7/neon-coaster-xr.git
cd neon-coaster-xr

# 1. 构建并验证 WebXR 游戏离线产物 (game/dist/)
cd game
npm install
npm run typecheck
npm test
npm run build

# 2. 编译打包 16 KB 对齐的 PICO OS 6 离线 APK（需 JDK 21）
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug

# 3. 通过无线 ADB（或 USB ADB）安装并启动
# 若已建立无线桥接 127.0.0.1:15555，请显式指定 -s 避免覆盖无线端口
adb -s 127.0.0.1:15555 install -r -g app/build/outputs/apk/debug/app-debug.apk
adb -s 127.0.0.1:15555 shell am start -n dev.neoncoaster.xr/.MainActivity
```

也支持通过深链或 Intent 参数直接指定轨道、模式与是否自动拉起 PICO WebXR 浏览器：

```bash
# 直接以魔导城堡 + MR 透视座舱模式启动
adb -s 127.0.0.1:15555 shell am start -n dev.neoncoaster.xr/.MainActivity \
  --es track arcaneCastle --es mode mr_passthrough --es lang zh-CN

# 或通过自定义 URI 深链启动
adb -s 127.0.0.1:15555 shell am start -a android.intent.action.VIEW \
  -d "neoncoaster://ride?track=nightCity2077&mode=comfort_vignette&lang=zh-CN"
```

#### 方式 B：桌面浏览器 / PICO 浏览器 WebXR 开发预览

```bash
cd game
npm install
npm run dev
```

- **本机桌面预览**：浏览器访问 `http://127.0.0.1:5173/`（支持鼠标瞄准射击/施法、视角拖拽、三条路线切换、中英文切换）。
- **PICO Space Pro 浏览器直连预览**：
  ```bash
  # 将电脑开发端口映射到头显本地（自动视为 WebXR 安全上下文 localhost）
  adb -s 127.0.0.1:15555 reverse tcp:5173 tcp:5173
  ```
  在 PICO 浏览器打开 `http://127.0.0.1:5173/`，选择支持的显示方式并点 **开始乘坐**。

---

### 操作方式对照表

| 交互动作 | PICO 6DoF 手柄 | 眼动 / 凝视 + 手势 | 桌面鼠标 / 键盘 |
| :--- | :--- | :--- | :--- |
| **瞄准与射击 / 施法** | 射线瞄准 + 扳机 (`Select`) | 凝视目标 + 捏合 (`Pinch`) | 移动鼠标瞄准 + 左键点击 / `Space` |
| **时空骇入（子弹时间）** | 侧握键 (`Squeeze / Grip`) | 点击车厢 3D 面板时缓按钮 | `B` 键或点击底部时缓按钮 |
| **切换轨道** | 暂停后选择另一条路线 | 暂停后选择另一条路线 | `1`、`2`、`3` 键或在站台选择路线 |
| **显示方式与舒适视野** | 在站台选择 VR 或 MR；暂停后可切换舒适视野 | 在站台选择显示方式 | 设置中调整转弯视野；乘坐中可按 `M` |
| **切换挑战模式** | 暂停后选择玩法 | 暂停后选择玩法 | `C` 键或在设置中选择玩法 |
| **暂停 / 重开** | 点击仪表盘暂停/重开按钮 | 凝视捏合暂停/重开按钮 | `P` / `R` |
| **语言切换 (`中 / EN`)** | 暂停后选择语言 | 暂停后选择语言 | `L` 键或打开设置选择语言 |

---

<a id="english"></a>

## English

**NEON COASTER 2077 × ARCANE EXPRESS** is a three-route, open-source WebXR coaster for PICO Space Pro. The 72–90 FPS range is a design target. Sustained headset frame rates have yet to be measured.

### Highlights

1. **Three playable routes**
   - **Tidepost Run** follows a 598 m sea-mail railway from a working harbour to sandstone cliffs and a blue tidal cave. A 53 m crest leads to a near-water descent beneath a sea arch. Click the lighthouse, wave and shell postmarks or press Space as each comes into reach. Each impression appears on the carriage postcard, and the complete set earns a 600-point bonus. Look to the left on the way home for the little bottle-shaped postman. The returning train tallies your stamps and lap time. Scenic mode keeps the scenery and three-part score, and the comfort setting holds the window camera’s field of view steady.
   - **Track 1 — *Night-City 2077: Cloudline Coaster*** (~1,163m closed loop): steep cyber-spire chain lift → **143m vertical neon plunge** → banked megastructure canyon weave → orbital highway spiral climb → **360° glowing neon corkscrew tunnel** → hovering cyber-bridge finish. Built with 11 `InstancedMesh` batches, custom window-grid GLSL shaders, procedural holographic cyber/kanji/Chinese billboards, volumetric neon rain, patrolling rogue **Security Drones**, and **Quickhack Speed-Boost Gates** (+ Breach Slow-Mo).
   - **Track 2 — *Arcane Castle Express*** (~1,066m closed loop): moonlit stone station → soaring gothic viaduct archways → dive through a **grand floating-candle hall** (hundreds of gently bobbing warm-flame candles via `InstancedMesh` + custom flame shader) → astronomy spire spiral → twilight forest treetop skim → crystal-cavern dragon-fire tunnel → starlit lake reflection swoop. Cast glowing **Solaris / Aether** spell bolts to disperse **Shadow Wraiths** and ignite **Enchanted Starlight Boost Rings**.

2. **Real Roller Coaster Physics, 4 Challenge Modes & Anti-Nausea Comfort Suite**
   - Energy-conserving closed 3D Catmull-Rom spline physics (720-sample O(1) LUT, $v = \mathrm{clamp}(\sqrt{v_0^2 + 2g\Delta h}, v_{\min}, v_{\max})$), chain-lift hill motor phase, twist-closed parallel-transport banking roll ($\arctan(v^2 k / g)$), and safe VR G-force bounds.
   - **3 Playable Immersion & Comfort Modes**:
     - **Full VR (`immersive-vr`)**: Stereoscopic 360° coaster world.
     - **Comfort Vignette**: Camera-mounted stereo-safe dynamic peripheral vignette shader that softly narrows during steep drops and high-G banked rolls to reduce peripheral motion cues.
     - **MR Seated Passthrough Cockpit (`immersive-ar`)**: Automatically hides the skybox, ground/lake, and distant fog so the glowing cyber/arcane coaster car, twin rails, candles, drones/wraiths, and boost gates float directly in the headset’s passthrough view when an immersive AR session is available.
   - **4 Challenge Modes + Local Leaderboard & 9 Unlockable Titles**: **Arcade Combo**, **Time Trial** (`1.22×` overdrive), **Scenic Cruise** (`0.82×` combat-free), and **MR Passthrough Cockpit** (`0.96×`), with resilient `localStorage` rankings and 9 bilingual titles.

3. **Active Rail Shooting, Spellcasting & 3D Cockpit HUD**
   - Aim and fire with **PICO 6DoF Controllers** (`Select` fire, `Squeeze` Breach Slow-Mo), **Gaze + Hand Pinch**, or **Desktop Mouse/Touch/Keyboard**.
   - In immersive sessions the cockpit shows speed, score, G-force and lap. Pause to switch tracks, adjust comfort, restart or return to the station. Window mode uses a compact overlay. Both views support Simplified Chinese and English.

4. **100% Procedural Multi-Layer Spatial WebAudio Engine**
   - Zero external MP3 dependencies: synthesizes velocity-reactive wind rush, rhythmic chain-lift clacks, stereo-panned laser/spell/hit/boost SFX, plus a live multi-voice **MusicComposer** (4-bar D-minor Dark-Synthwave bass/16th arp/pad/gated drums for Track 1 vs. 6/8 Celesta/plucked harp/dual-formant choir pad for Track 2, complete with Breach Slow-Mo lowpass + tempo dilation).

5. **100% Offline Standalone PICO OS 6 APK (`dev.neoncoaster.xr`) + Instant WebXR Browser Launch**
   - The APK serves the complete game offline at `http://127.0.0.1:18477/` for windowed play. If its embedded WebView lacks the selected VR or MR mode, the app opens the same route in PICO Browser. Choose **Start ride** in the browser to request an `immersive-vr` or `immersive-ar` session on supported headsets.
   - The APK passes the 16 KB ZIP alignment check (`zipalign -c -P 16 4`) and includes three 1024×1024 spatial icon layers. The station features original route illustrations. During the ride, WebGL renders the scenery and the original Blender-built castle carriage with its enamel, bronze and leather materials.

---

### Quickstart (English)

The car waits at the station until you select **Start ride**. Choose a track from its image card and, on supported headsets, Window, Immersive VR or Passthrough MR. If the app opens PICO Browser, select **Start ride** there to authorize the session. Pause opens **Resume ride**, **Restart ride** and **Return to station**. Settings contains the play mode, comfort view, sound and language.

Use system Back in the PICO app window or Esc in a desktop browser to close Settings. During a ride, press once to pause and again to return to the selected track's station. At the station, system Back leaves the PICO app window.

#### Option A: Build & Install the Offline PICO Space Pro APK

```bash
git clone https://github.com/Boulea7/neon-coaster-xr.git
cd neon-coaster-xr

# 1. Verify and build the WebXR game bundle
cd game
npm install
npm run typecheck
npm test
npm run build

# 2. Build the 16 KB ELF-aligned offline Android APK (requires JDK 21)
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug

# 3. Install & launch on PICO Space Pro (wireless ADB 127.0.0.1:15555 or USB)
adb -s 127.0.0.1:15555 install -r -g app/build/outputs/apk/debug/app-debug.apk
adb -s 127.0.0.1:15555 shell am start -n dev.neoncoaster.xr/.MainActivity
```

#### Option B: Run in Any WebXR / Desktop Browser

```bash
cd game
npm install
npm run dev
```

Open `http://127.0.0.1:5173/` on desktop, or tunnel `adb -s 127.0.0.1:15555 reverse tcp:5173 tcp:5173` and open `http://127.0.0.1:5173/` inside PICO Browser for instant WebXR VR/MR sessions.

---

### Repository Layout

```text
neon-coaster-xr/
├── game/                      # Three.js + WebXR coaster game (TypeScript + Vite + Vitest)
│   ├── src/core/              # Spline physics, WebXR VR/MR loop, vignette shader, XR input, HUD, WebAudio & i18n
│   ├── src/worlds/            # Night-City 2077 & Arcane Castle Express procedural worlds, GLSL shaders & FX pool
│   ├── src/modes/             # 4 Challenge Modes, combo math, localStorage leaderboard & 9 unlockable titles
│   ├── src/audio/             # Multi-voice procedural Dark-Synthwave & Arcane Celesta/Choir MusicComposer
│   └── src/__tests__/         # Comprehensive Vitest physics, G-force, energy, i18n, modes & audio test suite
├── android/                   # Standalone offline PICO OS 6 APK (dev.neoncoaster.xr, 127.0.0.1:18477, 16KB aligned)
├── skills/neon-coaster/       # AI Agent Skill (Claude Code / Codex / Antigravity)
├── .github/workflows/ci.yml   # Automated Node typecheck/test/build + Gradle test/lint/APK/16KB/R1001 CI
├── LICENSE                    # MIT License
└── README.md
```

### PICO Space Pro Open-Source XR Suite

- [`Boulea7/pico-space-pro-kit`](https://github.com/Boulea7/pico-space-pro-kit) — Developer CLI, MCP server, hardware pitfalls & launch-week playbook for PICO Space Pro
- [`Boulea7/netsight-mr`](https://github.com/Boulea7/netsight-mr) — Real-time spatial network, camera & smart-home MR optics deck
- [`Boulea7/holovoice-xr`](https://github.com/Boulea7/holovoice-xr) — Real-time spatial MR subtitles & translation floating beneath speakers
- [`Boulea7/gazedrop-xr`](https://github.com/Boulea7/gazedrop-xr) — Gaze-lock LAN AirDrop & AI Agent Context Telepathy

### License

The game code is released under the [MIT License](LICENSE). Tidepost Run combines original scenery, carriage, postman and WebAudio with optimized Poly Haven coastal rock scans. The asset folder includes their sources and CC0 terms. [Coastal asset credits](game/public/assets/coaster-world/CREDITS.md)

Night City and Arcane Castle use original ImageGen station illustrations. The Tidepost card uses an in-game capture. Gameplay is rendered live by the WebXR engine. The station also uses icons from [Lucide 0.468.0](https://github.com/lucide-icons/lucide/tree/0.468.0). The original [license](game/public/lucide/LICENSE.txt) ships with the offline game.
