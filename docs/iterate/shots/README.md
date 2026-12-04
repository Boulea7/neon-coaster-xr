# 集成截图清单 / Integration screenshot manifest

本轮（A–E 五区合流）在集成 worktree `claude/nc-xr-iterate` 上用本机无头
Chromium（Google Chrome，`--headless=new --enable-unsafe-swiftshader
--use-angle=swiftshader`，Node v26）重新渲染并归档的最新界面截图。

All shots are **test-fixture / fresh-profile renders only**: no accounts, no
real user data; the only localStorage seed is the first-run onboarding
dismissal key (`neon_coaster_xr_onboarding_v1=done`). 截图均为测试渲染，
不代表 PICO 头显真机画面；真机验收见 `../PR_DESCRIPTION.zh-en.md` 的
「已知限制 / 真机待验」。

## 截图列表 / Shots

| 文件 File | 内容 Content | 来源 Source |
| --- | --- | --- |
| `01-station-rainline-zh-1280x720.png` | 站台中文桌面宽屏；默认选中规范 id `rainlineCity`（雨线城）路线卡 | `integration-shots.mjs` 场景 1（真实 `game/dist`，`?lang=zh-CN`，1280×720） |
| `02-station-rainline-en-390x844.png` | 站台英文移动端窄屏 | `integration-shots.mjs` 场景 2（`?lang=en-US`，390×844） |
| `03-pause-tidepost-collect-zh-390x844.png` | 潮汐邮路骑行中暂停：暂停面板出现「导出邮戳明信片」与「拍照模式」入口 | `integration-shots.mjs` 场景 3（`?lang=zh-CN&track=tidepost` → 开始乘坐 → 暂停；含 DOM 状态断言） |
| `04-photo-mode-bar-zh-390x844.png` | E-T24 拍照模式底栏：构图提示、显示/隐藏 HUD、1920×1080 快门、退出拍照；背景为潮汐邮路实机渲染帧 | `integration-shots.mjs` 场景 4（进入拍照模式；断言 `#photo-bar` 可见、`photo-mode` class、快门可用） |
| `05-pause-rainline-actions-en-390x844.png` | 雨线城暂停面板英文：明信片按钮按轨道条件隐藏，拍照入口保留 | `integration-shots.mjs` 场景 5（`?lang=en-US&track=rainlineCity`；断言 postcard 按钮 `hidden`） |
| `06-launch-confirm-mr-zh-390x844.png` | C-T15 一次点击交接的 MR 启动确认卡（标题含「MR」） | `integration-shots.mjs` 场景 6（`?lang=zh-CN&display=immersive-ar&track=tidepost`；断言 `#launch-confirm` 可见且标题含 MR） |
| `07-spatial-leaderboard-zh.png` | C-T22/E-T22 XR 空间面板·排行榜（中文，真实 `SpatialPanelDeck` + E 数据快照） | `game/tests/visual/baselines/spatial/spatial-leaderboard-zh.png` |
| `08-spatial-titles-zh.png` | 空间面板·称号墙（中文） | `baselines/spatial/spatial-titles-zh.png` |
| `09-spatial-routes-zh.png` | 空间面板·路线地图（中文） | `baselines/spatial/spatial-routes-zh.png` |
| `10-spatial-leaderboard-en.png` | 空间面板·排行榜（英文） | `baselines/spatial/spatial-leaderboard-en.png` |
| `11-spatial-empty-board-zh.png` | 空间面板·空排行榜态（无成绩引导文案） | `baselines/spatial/spatial-empty-zh.png` |
| `12-cockpit-paused-three-actions-zh.png` | C-T14 座舱 3D 暂停主页：标题「雨线城」（T04 规范 id 字典解析）+ 继续乘坐/重新开始/返回站台三大按钮 + 设置/空间面板入口 | `baselines/cockpit/cockpit-paused-zh.png`（harness 夹具已改用 `trackId:'rainlineCity'`） |
| `13-cockpit-settings-level-zh.png` | 座舱设置二级页：返回 + 舒适/玩法/路线/声音/语言行 | `baselines/cockpit/cockpit-settings-zh.png` |
| `14-cockpit-paused-en-hover.png` | 座舱暂停页英文 + 「Resume ride」悬停高亮态 | `baselines/cockpit/cockpit-paused-en-hover-resume.png` |
| `15-launch-confirm-en-vr.png` | T15 VR 沉浸启动交接确认卡（英文） | `baselines/launch/launch-handoff-en-vr.png` |
| `16-forced-colors-high-contrast-en.png` | C-T16 异常归因档位：320×568 英文 `forced-colors: active` 高对比站台回归帧（黑卡片/白描边/青色选中环） | `baselines/anomaly/anomaly-320x568-en-forced-colors.png`（27 条 anomaly 断言之一，`signatureReproduced=false`） |
| `17-station-320-zh.png` | T09 响应式：320px 极窄屏中文站台 | `baselines/responsive/responsive-320-zh.png` |
| `18-ride-hud-breach-zh-390.png` | T11 骑行 HUD + 慢动作（breach）充能态（390px 中文） | `baselines/breach/breach-live-zh-390.png` |
| `19-forced-colors-glass-zh-390.png` | T08 玻璃体系在 390px 中文 + `forced-colors` 下的适配帧 | `baselines/glass/glass-390-light-forced-colors.png` |

## 复现命令 / Reproduction

```bash
cd game
export PATH="$HOME/.local/share/mise/installs/node/v26.13.1/bin:$PATH"   # Node 22+（本机用 v26）

# 01–06：构建 game/dist 并直接写出本目录 6 张集成截图（含 CDP 状态断言）
node tests/visual/integration-shots.mjs            # 首次/源码变更后带构建
node tests/visual/integration-shots.mjs --no-build # 复用已有 game/dist

# 07–19 的基线来源套件：check 模式做像素门 + CDP 断言；--update 重写基线
node tests/visual/spatial-panels-baseline.mjs
node tests/visual/cockpit-baseline.mjs
node tests/visual/launch-handoff-baseline.mjs
node tests/visual/anomaly-baseline.mjs
node tests/visual/responsive-baseline.mjs
node tests/visual/breach-baseline.mjs
node tests/visual/glass-baseline.mjs
node tests/visual/focus-baseline.mjs
node tests/visual/onboarding-baseline.mjs
node tests/visual/<suite>-baseline.mjs --update     # 仅在有意的视觉变更后重生成基线
```

07–19 是各套件基线 PNG 的 curated 副本（复制时与基线逐字节校验一致，
MD5 相同）；若重跑 `--update`，需重新复制对应文件到本目录。

本轮最终 check 结果：9 个视觉套件全部 0 失败，CDP 断言合计
responsive 45 / glass 对比度与媒体查询检查 / focus 12 / onboarding 22 /
launch 31 / breach 25 / anomaly 27 / cockpit 25 / spatial 26；
`integration-shots.mjs` 6 个场景的状态断言全部通过。

## 说明 / Notes

- 01、17 等站台背景使用 D-T17 升级后的三路线实机渲染帧（`routes/*.webp`
  同时用作路线卡缩略图与全屏站台背景），因此本轮按有意美术漂移重生成了
  全部像素基线，并把 anomaly 套件中会被暗色霓虹美术误触发的整图/面板
  像素启发式收窄到 chrome 区域（见 `anomaly-baseline.mjs`）。
- SwiftShader 软件渲染的色彩/帧时与 PICO 头显 GPU 不同；这些截图用于
  布局、文案、接线与回归，不构成 T07 真机帧时/双目/透视验收证据。
