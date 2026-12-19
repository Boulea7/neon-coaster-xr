# Neon Coaster XR · 2077 × Arcane Express

[简体中文](README.md) · 繁體中文 · [English](README.en.md) · [日本語](README.ja.md) · [Русский](README.ru.md)

戴上 PICO Space Pro（PICO OS 6），搭雲霄飛車追擊夜城的無人機，或在城堡裡施法驅散幽靈。也能用桌面瀏覽器試玩。

[**離線 APK 與頭戴裝置實錄 · v0.1.0**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0) · MP4 1920×1080 @ 30 fps · [MIT](LICENSE) · [CI](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml)

<!-- VR_DEMO_SHOWCASE_START -->
![PICO Space Pro · Night-City 2077 × Arcane Castle Express](docs/media/neon-coaster-xr-preview.webp)

| 霓虹夜城 · 約 1,163 公尺 | 魔導城堡 · 約 1,066 公尺 |
| --- | --- |
| ![Night-City 2077](docs/media/neon-coaster-xr-poster.png) | ![Arcane Castle Express](docs/media/neon-coaster-xr-arcane-poster.png) |
| 沿著高塔爬升，俯衝 143 公尺，再鑽進發光的螺旋隧道。瞄準加速門來縮短單圈時間。 | 穿越浮燭大廳，繞過天文塔，飛出龍焰晶洞。用魔法點亮星環。 |
<!-- VR_DEMO_SHOWCASE_END -->

## 第一次搭乘

1. 安裝上方的 APK 並開啟應用程式。遊戲資源已內建，不用讓電腦保持開機。內嵌 WebView 無法啟動 XR 時，程式會嘗試開啟 PICO 瀏覽器。
2. 選 VR 或 MR 進入沉浸模式。實景透視需要瀏覽器支援 `immersive-ar`。舒適度設定只會改變畫面。要切換工作階段，請先退出目前的模式。
3. 用控制器射線瞄準，扣扳機射擊或點選儀表板，按握把鍵放慢時間。支援手勢選取的裝置也可用捏合操作。

## 桌面試玩與快速鍵

請在儲存庫根目錄執行，使用 Node.js 22。

```sh
cd game
npm ci
npm run dev
```

開啟 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)

拖曳轉動視角，點選目標射擊，空白鍵朝畫面中央射擊。按 `2` 切換到城堡，確認場景和儀表板一起改變。

- `1` / `2` 夜城 / 城堡 · `B` 時間減速 · `P` / `R` 暫停 / 重新開始
- `L` 遊戲介面僅支援簡體中文和英文
- `M` 完整視野 / 動態暗角 / 透視畫面
- `C` 循環切換挑戰 · Arcade (1×) → Time Trial (1.22×) → Scenic (0.82×) → MR Cockpit (0.96×)

街機連擊最高 ×8，競速依單圈時間加分，觀光關閉戰鬥目標，MR 座艙啟用透視畫面。每條軌道、每種挑戰的最佳成績都存在本機，另有 9 個稱號可解鎖。

## 建置與驗證離線 APK

JDK 21 · Android SDK 35 · Build Tools 35.0.0 · Platform Tools

停止開發伺服器後，在 `game/` 繼續。每次修改都要重新產生 `dist/index.html`，否則 Gradle 可能略過同步或打包舊內容。

```sh
npm run typecheck
npm test
npm run build
test -f dist/index.html
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

將 `SERIAL` 換成已授權頭戴裝置的序號。啟動後斷網重開，確認兩條軌道都能載入。

```sh
adb devices
adb -s SERIAL install -r app/build/outputs/apk/debug/app-debug.apk
adb -s SERIAL shell am start -n dev.neoncoaster.xr/.MainActivity
```

## 開發與貢獻

專案由 Gemini 4 Neon XHigh 建置。90 FPS 是設計目標，實際幀率取決於裝置和執行環境。

- [開發與貢獻 · WebXR / ADB / Android](CONTRIBUTING.md) · [Agent Skill](skills/neon-coaster/SKILL.md)
- [PICO Vibe Lab · 參賽資料](docs/CONTEST_SUBMISSION_KIT.md) · [橫幅海報](android/assets/banner-wide-2560x1440.png) · [方形海報](android/assets/banner-square-1024x1024.png)
- PICO Space Pro · [pico-space-pro-kit](https://github.com/Boulea7/pico-space-pro-kit) · [NetSight MR](https://github.com/Boulea7/netsight-mr) · [HoloVoice XR](https://github.com/Boulea7/holovoice-xr) · [GazeDrop XR](https://github.com/Boulea7/gazedrop-xr)
