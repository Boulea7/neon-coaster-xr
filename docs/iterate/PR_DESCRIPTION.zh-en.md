# Neon Coaster XR — A–E 五区合流集成 PR 描述 / Integration PR description (zones A–E)

- 分支 / Branch: `claude/nc-xr-iterate`（集成 worktree：仓库 `_wt/neoncoaster/integrate`）
- 基线 / Base: `31eaca1`（主检出 `feat/station-boarding` 头「Deliver stamped parcels at the Tidepost harbor」；待办文档基线 `a82d811` 为其祖先，任务开始时已核对并以 `31eaca1` 为权威基线）
- 范围 / Scope: 仅合流并集成回滚分区 **A–E**；**F 区**（文档台账、商店媒体、法律合规、套件流程文档、T07 真机验收编排）本轮不做。所有提交仅在本地，未 push、未建远端 PR、未打 tag。
- 日期 / Date: 2026-12-04

---

## 1. 本次做了什么 / What was done

### 1.1 按顺序合入五个分区分支 / Five zone merges in order

严格按任务要求执行 `git merge --no-ff claude/nc-xr-{A,B,C,D,E}`，每个合并提交主题精确为 `merge zone Z`，未丢弃任何分区提交：

| 顺序 | 合并提交 Merge | 分区分支头 Zone tip | 主要内容 Main contents |
| --- | --- | --- | --- |
| 1 | `5b24a97` `merge zone A` | `dc1bd6b` | Android 壳：`NeonDeepLink` 深链归一与 9 个 JVM 测试、`ImageShare`/`shareImagePng` 分享桥 10 个 JVM 测试、回环 HTTP 服务与 WebView 安全、Manifest 权限最小化（T30）、根 `gradlew` 云打包入口、CI 工作流、Vibe Lab 预检与发布工程 |
| 2 | `eefa31b` `merge zone B` | `eb9b5a6` | T04 规范轨道 id 契约 `core/trackIds.ts`（10 测试）、T20 HRTF 空间音频 `spatialAudio.ts`（12 测试）、T21 输入能力事实表与 `xrInput` 测试（6 测试）、引擎射线/触觉/快照接缝 |
| 3 | `9819d08` `merge zone C` | `8c522f9` | T08–T13 玻璃体系/响应式/新手引导/启动诊断、T14 座舱两级化 `xrPanelLayout.ts`+`cockpitHud3d.ts`、T15 启动参数与交接确认卡 `launchParams.ts`、T16 异常截图基线与归因脚本、T22 空间面板 `spatialPanels.ts`/`SpatialPanelDeck`；9 套无头视觉基线脚本均出自 C 区工作 |
| 4 | `c15754a` `merge zone D` | `09d221f` | T04 世界文件改名 `rainlineCity`、T17 三路线美术密度升级与实机渲染选卡帧（`routes/*.webp`）、T18 原创「奶蛙 / Milk Frog」彩蛋世界 |
| 5 | `f742a0c` `merge zone E` | `e247a9c` | T04 存档/排行榜迁移接缝、T22 `modes/panelData.ts` 只读数据契约、T23 `modes/collection.ts`+`features/collect/canvasExport.ts` 明信片导出、T24 `features/collect/photoMode.ts` 1920×1080 拍照状态机与合成（6 测试） |

五分支同源于 `31eaca1`，文件范围几乎不相交。

**冲突处理 / Conflict resolution**：全部五次合并只有一处真正的文本冲突——合并 E 时 `game/src/core/audioEngine.ts` 为 `UU`：冲突块是 `./spatialAudio.ts` 导入（B-T20 在集成侧已存在；E 的 audioEngine 改动来自其 cherry-pick 的 T04 提交，不含该导入）。解决方式是保留集成侧的 B-T20 导入，同时保留 E 侧的 T04 规范 id 默认值与全部音频改动，冲突标记清除。其余重叠文件（`trackIds.ts`、`worldTypes.ts`、`gameEngine.ts`、`musicComposer.ts`、`trackIds.test.ts` 等）因 E 的 T04 副本就是 B `d1dded0` 的 cherry-pick，均自动合并。合并不存在「选一边丢另一边」。

### 1.2 集成侧契约收口提交 / Integration contract commits

合并后类型检查暴露出跨区接缝（`worldTypes.TrackId` 仍是旧联合 `'arcaneCastle' | 'tidepost' | 'nightCity2077'`，而 D 的 `rainlineCity.ts` 已用新字面量）。按「一个契约一个提交、主题 `contract: ...`」补齐跨区接线与语义闭环：

| 提交 Commit | 契约 Contract | 集成侧工作 Integration work |
| --- | --- | --- |
| `6aa1123` | B-T04 / D-T04 / E-T04 | `worldTypes.ts` 改为以 `trackIds.ts` 为唯一事实源（`TRACK_IDS=CANONICAL_TRACK_IDS`、`TrackId=CanonicalTrackId`、`isTrackId`、`nextTrack`）；迁移全部字面量接缝（世界、测试、视觉 harness）；`gameEngine` 构造改用 `parseTrackParam`，删除桥接三元；`launchParams.ts` 重写为 `resolveTrackId`；`worlds/index.ts` 经解析器取世界；排行榜查询参数类型化；旧存档 `nightCity2077` 经 `migrateStoredTrackId`/别名永久兼容 |
| `5bea7ad` | C-T15 | 启动交接参数全部走 T04 解析器与 `isChallengeModeId`；深链测试改为断言规范 id 与旧 v1 存档迁移 |
| `7816814` | C-T14 | `gameEngine.handleAimFire` 的 HUD 动作先经 `hud3d.handleSelection` 路由（座舱两级页/设置页跳转），未消费才回退旧 `handleHudAction`；确认音+触觉 |
| `7dd9d57` | C-T22 | 引擎每帧对 `SpatialPanelDeck` 做射线 `pick/activate/notePress` 与 hover 驱动；新增 `setSpatialPanelData`；`main.ts` 以 250 ms 节流用 E 的 `buildSpatialPanelData(locale,{leaderboard,collection},now)` 喂真实排行榜/称号/路线数据并随语言刷新 |
| `830e332` | E-T23 | 引擎新增终身 `postmarkStampIds` 集合（快照暴露、换线/重开/圈速重置清空、邮戳目标解析 `postmark-` 前缀）；`showToast` 改 public 并立即推快照；`main.ts` 接入「导出邮戳明信片」按钮（仅 `tidepost` 显示）、`CollectionStore` 进度、`buildTidepostPostcardData`+`exportPostcard`，投递顺序 Android `shareImagePng` 桥 → Web Share → 下载，结果映射双语 toast 并记录导出 |
| `a2d7e76` | E-T24 | 引擎新增 `captureFrame()`/`copyFrameToBuffer()`/`setFrameCaptureEnabled()`（在 `renderer.render` 后拷贝 `domElement` 到离屏 canvas，仅启用且尺寸就绪时返回）；`main.ts` 实现完整拍照状态机与 `#photo-bar`（提示/隐藏 HUD/快门/退出），照片 1920×1080、带路线主题色条与 caption，经同一导出管线分享/下载并记录 |
| `9a88a45` | D-T18 | `TargetKind` 增加 `'frog'`；奶蛙目标改 kind；命中分支播放原创双音「ribbit」（`audioEngine.playHit('frog',...)` 经世界点源）、`shot_hit` 触觉与双语发现 toast「呱！发现原创奶蛙 / Ribbit! Original Milk Frog found」；同步世界与管线测试 |
| `948412c` | B-T21 | 按代码实际能力重写中英 `controlsHintXr`/`controlsHintScenicXr`：手柄射线+扳机选择、握持键慢动作、无手柄时中心凝视兜底；删除未实现的 pinch/捏合宣称；新增 2 条守卫测试（文案不得含 pinch/捏合，必须含手柄/凝视与 controller ray/gaze） |
| `dc94932` | 构建同步 | `chore(android): refresh committed offline web bundle for integrated zones`：用合流后最终 `game/dist` 刷新 `android/app/src/main/assets/web/`（新哈希 `index-Cz24d_xc.js`、`index-3YTxz9pr.css`、`three-DCLKDYcS.js`、`GLTFLoader-FgtkRCvv.js`；三路线 `routes/*.webp` 与 `CREDITS.md` 更新） |
| 本次待提交 | 视觉/文档 | 9 套视觉基线按有意美术漂移与启发式收窄重生成并全绿；新增 `game/tests/visual/integration-shots.mjs`（6 场景+状态断言）；harness 夹具 canonical id 修正；归档 19 张截图与 `docs/iterate/shots/README.md`；本 PR 描述 |

### 1.3 对应用户/任务诉求 / Mapping to requested work

- **T04「2077」IP 与轨道 id 收口（P0，用户多次点名）**：内部 id、类型联合、深链参数、启动参数、存档迁移、世界文件名、排行榜查询、视觉夹具全部统一到 `rainlineCity`，旧 `nightCity2077` 仅作永久别名解析；用户可见文案为「雨线城 / Rainline City」。公开仓库旧媒体、GitHub 描述/Release、`vibelab.yaml` 的 `Cyberpunk` 标签、初始提交历史等 F 区/用户侧项未在本轮处理（见第 5 节）。
- **T14 XR 座舱操作两级化**：暂停主页只留继续/重开/回站三个大按钮 + 设置/空间面板入口，设置二级页覆盖舒适/玩法/路线/声音/语言；引擎路由已接通并有 25 条座舱 CDP/布局断言。
- **T15 安卓壳 → PICO 头显浏览器一次点击交接**：启动确认卡（VR/MR 双语）+ URL 参数归一 + A 区 `NeonDeepLink`/Kotlin 归一与 9 个 JVM 测试。
- **T16 异常深色截图归因**：复现并归因 320×568 英文 forced-colors 档位四特征（黑 `Canvas` 卡片、`ButtonText` 白描边、选中卡青色 `Highlight` 环、旧 `<img>` 图标 currentColor 失效；T16 内联 SVG 已修复）；本轮把非 forced 档位的像素启发式收窄到排除路线缩略图的 chrome 区域后，27 条断言全过——forced-colors 档位按基线断言签名复现（`attribution.reproduced=true`），普通档位断言签名不复现。归因文档归档到 kit 仓属 F 区。
- **T20 空间音频**：每帧 `AudioListener` 跟随相机、射击/命中/邮戳走 HRTF 点源与两级回退，12 个空间音频测试；奶蛙叫声同样走点源。
- **T21 输入声明与实现一致**：代码能力唯一事实表 + 文案校正 + 守卫测试；眼动/裸手捏合（T31）明确未做且文案不再谎称支持。
- **T22 XR 空间面板**：排行榜/称号墙/路线地图三页（中英、空态、悬停/按压），数据来自 E 区 `CollectionStore`+排行榜真实快照，26 条空间面板断言。
- **T23 邮戳明信片**：潮汐邮路三邮戳终身收集 → 1600×1000 明信片（路线名/日期/进度）→ Android 分享桥/ Web Share / 下载三级投递 → 导出记录；A 区分享桥 10 个 JVM 测试。
- **T24 拍照模式**：HUD 可隐藏的取景状态机、1920×1080 合成照片（主题色条+caption）、引擎帧拷贝接缝、快门/提示/退出完整 DOM 与双语。
- **T17 美术密度与选卡统一**：三路线选卡缩略图全部使用本仓实机渲染帧并统一调色，几何与 draw-call 预算测试不回归（雨线城 drawCalls=149、13 instanced meshes）。
- **T18 原创奶蛙彩蛋**：原创角色与专属反馈闭环，规避特定 IP 造型。
- **A 区发布工程**：根 `gradlew` 云打包入口、Manifest 权限与空间元数据、CI、Vibe Lab 预检、debug/release APK 均在合流树验证。

---

## 2. 测试与验证结果 / Test results

所有命令均在集成 worktree 内、离线约束下执行；Web 用 Node v26.13.1，Android 用 `JAVA_HOME=$HOME/.local/share/mise/installs/java/temurin-21`、`ANDROID_HOME=$HOME/Library/Android/sdk`、Gradle `--offline --max-workers=2`。

| 门禁 Gate | 命令 Command | 结果 Result |
| --- | --- | --- |
| Web 类型检查 | `game/ npm run typecheck`（`tsc --noEmit`，strict + noUnused*） | **0 error**（2026-12-04 21:53 复跑） |
| Web 单元测试 | `game/ npm test`（Vitest 3，node 环境） | **20 文件 / 198 用例全部通过**（21:53 复跑；合流修复后由 196→198，含新增 B-T21 守卫 2 例） |
| Web 生产构建 | `game/ npm run build`（Vite 6） | **成功**；产物同时用于集成截图与 Android 离线包刷新 |
| Android JVM 测试 | `android/ ./gradlew :app:testDebugUnitTest` | **22/22 通过，0 failure/0 error**：`NeonDeepLinkTest` 9、`ImageShareTest` 10、`LocalGameHttpServerTest` 3（读 `app/build/test-results` XML 汇总） |
| Android Lint | `:app:lintDebug` | **0 error，19 warnings**（`lint-results-debug.txt`） |
| Android APK | `:app:assembleDebug` / `:app:assembleRelease` | 均 **BUILD SUCCESSFUL**；`app-debug.apk` 12,957,217 B、`app-release-unsigned.apk` 10,518,712 B（21:40 产物） |
| Vibe Lab 预检 | `android/ node tools/check-vibelab.mjs` | **5 PASS / 1 WARN / 0 FAIL，verdict PASS**；唯一 WARN：`build.tech_stack='webxr_android'` 13 字符，网页表单「其他」限 10 字符，提交表单时缩短或选预设 |
| 视觉回归（9 套件 check 模式） | `game/tests/visual/*-baseline.mjs` | **全部 0 失败**（2026-12-04 21:53–21:57 九套件顺序复跑，各套件像素 diff 0.000%）；报告内 CDP 断言：responsive 45、focus 12、onboarding 22、launch 31、breach 25、anomaly 27、cockpit 25、spatial 26（合计 213），glass 另有 8 场景对比度/forced-colors/reduced-motion 检查；PNG 像素门通过 |
| 集成截图 sweep | `game/ node tests/visual/integration-shots.mjs` | **6/6 场景状态断言通过**，写出 `docs/iterate/shots/01–06` |

合流期间修复的合并导致失败（均有对应测试/夹具更新）：

1. `worldTypes.TrackId` 旧联合与 D 区新字面量冲突 → `6aa1123` 统一到 canonical 联合，typecheck 归零。
2. E-T23 快照新增 `postmarkStampIds` 后，`haptics.test.ts`（1 例）与 `xrComfort.test.ts`（8 例）用 `Object.create(engine.prototype)` 绕过构造器、类字段 `Set` 未初始化 → 在两个 harness 夹具补 `postmarkStampIds: new Set<string>()`，并在邮戳测试加 stamp-id 断言。
3. D-T18 把奶蛙目标 kind 从 `drone` 改为 `frog` 后，`worlds.test.ts` T18 管线期望同步更新。
4. 视觉基线大面积像素差异（14–67%）来自 D-T17 有意美术替换（`routes/*.webp` 成为全屏背景+缩略图）与新集成 UI；逐张目检确认非回归后用 `--update` 重生成，并把 anomaly 中被暗色霓虹美术误触发的粗粒度启发式改为排除路线缩略图矩形的 chrome 区域度量（阈值按报告数据标定）。
5. 目检发现 cockpit 基线标题渲染 `undefined`：harness 夹具仍传 `trackId:'nightCity2077'` 而字典键已改名 → 夹具改 `rainlineCity` 并重生成 cockpit/spatial 基线；归档截图 12 已复验显示「雨线城」。

---

## 3. 截图清单 / Screenshots

目录 `docs/iterate/shots/`（19 张 PNG + `README.md` 清单与复现命令）。全部为无头 Chromium + SwiftShader 的测试夹具/全新 profile 渲染，仅播种 onboarding 完成标记，无账号、无真实数据。

- `01-station-rainline-zh-1280x720.png` 中文站台宽屏，雨线城默认选中
- `02-station-rainline-en-390x844.png` 英文站台移动端
- `03-pause-tidepost-collect-zh-390x844.png` 潮汐邮路暂停面板（明信片+拍照入口）
- `04-photo-mode-bar-zh-390x844.png` 拍照模式底栏与快门
- `05-pause-rainline-actions-en-390x844.png` 雨线城英文暂停（明信片按钮按轨道隐藏）
- `06-launch-confirm-mr-zh-390x844.png` MR 启动确认卡
- `07-spatial-leaderboard-zh.png` / `08-spatial-titles-zh.png` / `09-spatial-routes-zh.png` 空间面板三页中文
- `10-spatial-leaderboard-en.png` 空间排行榜英文
- `11-spatial-empty-board-zh.png` 空间空排行榜态
- `12-cockpit-paused-three-actions-zh.png` 座舱暂停主页（标题「雨线城」+三大按钮）
- `13-cockpit-settings-level-zh.png` 座舱设置二级页
- `14-cockpit-paused-en-hover.png` 座舱英文暂停悬停态
- `15-launch-confirm-en-vr.png` VR 交接确认卡英文
- `16-forced-colors-high-contrast-en.png` 320×568 英文 forced-colors T16 回归帧
- `17-station-320-zh.png` 320px 窄屏站台
- `18-ride-hud-breach-zh-390.png` 骑行 HUD 慢动作充能
- `19-forced-colors-glass-zh-390.png` 390 中文 forced-colors 玻璃适配

`07–19` 与 `game/tests/visual/baselines/` 下最终绿基线逐字节 MD5 一致（清单 README 有映射表）。

---

## 4. 已知限制与真机待验 / Known limitations & real-device pending

本轮所有 XR/渲染证据来自桌面单测、CDP 断言与 SwiftShader 无头渲染，**不能替代 PICO 真机验收（T07）**。以下需用户在设备/账号侧完成：

1. **T07 同版真机验收**：连续 30 分钟无崩溃/卡死/数据丢失 soak；双目帧时与 GPU 完成时间；PICO 浏览器扬声器 HRTF 听感；手柄射线/扳机/握持与 `GamepadHapticBus` 触觉；无手柄中心凝视兜底；空间面板射线稳定性与悬停；MR 透视与遮挡；Android 分享选择器真实 PNG（`shareImagePng`）；头显浏览器内 `captureFrame` 非空与明信片/照片导出→分享/下载全链路；PICO 浏览器 forced-colors 表现。
2. **T31 眼动/裸手捏合未实现**：当前仅消费两个 6DoF 手柄与中心凝视；能力表中 `handPinchConsumed/eyeGazeConsumed` 恒 false，文案已如实降级。T32 MR 平面锚定/环境深度遮挡未做（维持轨道漂浮+透视 MR）。
3. **B-T20 可选尾部**：世界环境音锚点的 ambient panner 表未追加；核心交互点源（射击/命中/邮戳/奶蛙）已接线并测试。
4. **F 区明确不在本轮**：待办台账状态更新；`docs/media/` 等含旧「霓虹夜城 2077」品牌的 5 张旧媒体替换；GitHub 公开描述、v0.1.0 Release 正文/附件、`android/vibelab.yaml` 的 `Cyberpunk` 标签、初始提交历史等 IP 收口；商标检索与第三方授权/赛事 IP 权利保证；C-T16 归因文档写入 kit 仓 `docs/iterate/neoncoaster-visual-anomaly.md`；`README.md`、`skills/neon-coaster/SKILL.md`、`docs/CONTEST_SUBMISSION_KIT.md` 中 T04 旧 id 示例与 B-T21 能力措辞更新；商店横幅等 `android/assets/**` 媒体与法律/隐私文案；T07 验收编排。
5. **签名/账号/提交（用户 U1–U10）**：release 块仍硬编码 debug 签名且未开 minify，长期 release keystore 需用户本人生成并离线保管；PICO 开发者账号/实体、隐私政策 URL、赛事赛道分类（U5）、设备时间核对（U6）、GitHub PR 线程操作（U10）等均属用户事项。
6. **CI 未对合流头运行**：A 区 CI 工作流已在树中，但本轮按约束未 push、未开 PR；建议推送后由 CI 三作业（Web typecheck/test/build 上传 game-dist；Android testDebugUnitTest+lintDebug+assembleDebug 与 APK 离线包/arm64/16KB 对齐/图标校验；零泄漏与禁带二进制审计）复跑。

## 5. 风险 / Risks

- **基线重生成**：9 套视觉基线因 D-T17 有意美术替换与集成新 UI 而更新，旧基线像素差异大属预期；新基线全部通过断言并经人工目检（含修复 `undefined` 标题）。评审可重点看 `anomaly-baseline.mjs` 的度量收窄是否削弱了回归灵敏度——收窄后仍保留整图 cyan bbox、chrome 区域 darkRatio/cyan 像素与 forced-colors 四特征断言。
- **软件渲染差异**：SwiftShader 截图的色彩/性能不代表头显 GPU；截图仅证明布局、文案、接线与无回归。
- **本地提交未推送**：合流与契约系列相对基线 `31eaca1` 共 49 个提交（含 5 个 `merge zone Z`、8 个 `contract:`、1 个 Android 离线包 chore；该树相对基线 240 文件、+26,535/-360），本轮另加视觉基线/截图与本描述两个提交；全部在集成 worktree 本地。PR 描述与截图已就绪，是否推送/开 PR 由用户决定。
- **Android 离线包已刷新并提交**：`android/app/src/main/assets/web/` 跟踪的是合流后构建产物；后续 Web 改动需重新构建同步，否则 APK 内网页不是最新（CI 的 APK 校验会核对离线包）。
- **合并语义风险低但需评审过目**：唯一冲突在音频导入，已保留双方；跨区接缝主要由 `6aa1123/5bea7ad/7816814/7dd9d57/830e332/a2d7e76/9a88a45/948412c` 八个契约提交承载，每个提交主题与 `docs/iterate/contracts/` 下契约一一对应。

## 6. 建议评审顺序 / Suggested review order

1. `git log --oneline 31eaca1..HEAD`（5 个 merge + 8 个 contract + chore + 视觉/文档提交）
2. `docs/iterate/contracts/`（16 份契约）与本文件第 1.2 节提交映射
3. `game/src/core/trackIds.ts` → `worldTypes.ts` → `launchParams.ts` → `worlds/index.ts`（T04 单一事实源）
4. `game/src/core/gameEngine.ts` 中 C-T14/C-T22/E-T23/E-T24/D-T18 接缝
5. `game/src/core/main.ts` 的明信片/拍照/空间面板接线与 `game/index.html`、`style.css`、`i18n.ts`
6. `docs/iterate/shots/README.md` 与 19 张截图
7. 复跑第 2 节门禁命令
