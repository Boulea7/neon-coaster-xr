# Neon Coaster XR · 2077 × Arcane Express

简体中文 · [繁體中文](README.zh-TW.md) · [English](README.en.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

在 PICO Space Pro（PICO OS 6）上坐进过山车，追击夜城无人机，或在城堡里施法驱散幽灵。也能直接用桌面浏览器试玩。

[**离线 APK 和头显实录 · v0.1.0**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0) · MP4 1920×1080 @ 30 fps · [MIT](LICENSE) · [CI](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml)

<!-- VR_DEMO_SHOWCASE_START -->
![PICO Space Pro · Night-City 2077 × Arcane Castle Express](docs/media/neon-coaster-xr-preview.webp)

| 霓虹夜城 · 约 1,163 米 | 魔导城堡 · 约 1,066 米 |
| --- | --- |
| ![Night-City 2077](docs/media/neon-coaster-xr-poster.png) | ![Arcane Castle Express](docs/media/neon-coaster-xr-arcane-poster.png) |
| 沿高塔爬升，俯冲 143 米，再冲进发光的螺旋隧道。瞄准加速门争取更快圈速。 | 穿过悬浮烛光大厅，绕过天文塔，飞出龙焰晶洞。用魔弹点亮星环。 |
<!-- VR_DEMO_SHOWCASE_END -->

## 第一次乘坐

1. 安装上方 APK 后打开应用。游戏资源已打包，无需电脑常驻。内嵌 WebView 无法启动 XR 时，应用会尝试打开 PICO 浏览器。
2. 选择 VR 或 MR 进入沉浸模式。真实透视需要浏览器支持 `immersive-ar`。切换舒适设置只改变画面。换会话时先退出当前会话。
3. 用手柄射线瞄准，扳机射击或点击仪表盘，握把键触发时缓。支持手势选择的设备也能用捏合操作。

## 桌面试玩与按键

从仓库根目录运行，使用 Node.js 22。

```sh
cd game
npm ci
npm run dev
```

打开 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)

拖动视角，点击目标射击，空格键向画面中心射击。按 `2` 切到城堡，检查场景与仪表盘是否一起变换。

- `1` / `2` 夜城 / 城堡 · `B` 时缓 · `P` / `R` 暂停 / 重开
- `L` 游戏界面仅支持简体中文和英语
- `M` 完整视野 / 动态暗角 / 透视画面
- `C` 循环切换挑战 · Arcade (1×) → Time Trial (1.22×) → Scenic (0.82×) → MR Cockpit (0.96×)

街机连击最高 ×8，竞速按圈速加分，观光关闭战斗目标，MR 座舱启用透视画面。每条轨道、每种挑战的最佳成绩保存在本地，另有 9 个称号可解锁。

## 构建和验证离线 APK

JDK 21 · Android SDK 35 · Build Tools 35.0.0 · Platform Tools

停止开发服务器后，在 `game/` 中继续。每次改动后都要重新生成 `dist/index.html`，否则 Gradle 可能跳过同步或打包旧内容。

```sh
npm run typecheck
npm test
npm run build
test -f dist/index.html
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

将 `SERIAL` 换成已授权头显的设备号。启动后断网重开，确认两条轨道都能加载。

```sh
adb devices
adb -s SERIAL install -r app/build/outputs/apk/debug/app-debug.apk
adb -s SERIAL shell am start -n dev.neoncoaster.xr/.MainActivity
```

## 开发与贡献

项目由 Gemini 4 Neon XHigh 构建。90 FPS 是设计目标，实际帧率取决于设备和运行环境。

- [开发与贡献 · WebXR / ADB / Android](CONTRIBUTING.md) · [Agent Skill](skills/neon-coaster/SKILL.md)
- [PICO Vibe Lab · 参赛材料](docs/CONTEST_SUBMISSION_KIT.md) · [宽幅海报](android/assets/banner-wide-2560x1440.png) · [方形海报](android/assets/banner-square-1024x1024.png)
- PICO Space Pro · [pico-space-pro-kit](https://github.com/Boulea7/pico-space-pro-kit) · [NetSight MR](https://github.com/Boulea7/netsight-mr) · [HoloVoice XR](https://github.com/Boulea7/holovoice-xr) · [GazeDrop XR](https://github.com/Boulea7/gazedrop-xr)
