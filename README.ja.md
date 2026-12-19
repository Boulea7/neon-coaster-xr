# Neon Coaster XR · 2077 × Arcane Express

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · 日本語 · [Русский](README.ru.md)

夜の街を駆け抜けてドローンを撃ち落とすか、月明かりに照らされた城で魔法を使って亡霊を追い払うか。PICO Space Pro（PICO OS 6）向けのコースターを PC のブラウザーでも試せます。

[**オフライン APK と実機映像 · v0.1.0**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0) · MP4 1920×1080 @ 30 fps · [MIT](LICENSE) · [CI](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml)

<!-- VR_DEMO_SHOWCASE_START -->
![PICO Space Pro · Night-City 2077 × Arcane Castle Express](docs/media/neon-coaster-xr-preview.webp)

| ネオン街 · 約 1,163 m | 月夜の城 · 約 1,066 m |
| --- | --- |
| ![Night-City 2077](docs/media/neon-coaster-xr-poster.png) | ![Arcane Castle Express](docs/media/neon-coaster-xr-arcane-poster.png) |
| 塔を上り、143 m の急降下から光のらせんトンネルへ。加速ゲートを狙ってタイムを縮めましょう。 | 宙に浮くろうそくの間を抜け、天文塔を回って水晶の洞窟へ。魔法弾で星のリングを灯せます。 |
<!-- VR_DEMO_SHOWCASE_END -->

## 初めての乗車

1. 上の APK をインストールして起動します。ゲームはアプリに同梱され、PC なしで遊べます。内蔵 WebView で XR を開始できない場合は PICO ブラウザーでの起動を試みます。
2. VR または MR を選んで開始します。実際の部屋を映すには `immersive-ar` の対応が必要です。快適性の設定で変わるのは描画だけです。切り替える前に現在のセッションを終了してください。
3. コントローラーの光線を向け、トリガーで射撃やパネルの選択、グリップでスロー再生ができます。WebXR の選択操作に対応した環境ではピンチも使えます。

## PC での試遊とキー操作

Node.js 22 を使い、リポジトリのルートで実行します。

```sh
cd game
npm ci
npm run dev
```

プレビュー [http://127.0.0.1:5173/](http://127.0.0.1:5173/)

ドラッグで視点を動かし、クリックで狙った場所、スペースで画面中央に撃ちます。`2` を押して景色と計器盤が城のテーマに切り替わることを確認します。

- `1` / `2` 街 / 城 · `B` 時間を遅くする · `P` / `R` 一時停止 / やり直し
- `L` ゲーム内の表示言語は簡体字中国語と英語のみ
- `M` 全視野 / 周辺減光 / パススルー描画
- `C` チャレンジを切り替え · Arcade (1×) → Time Trial (1.22×) → Scenic (0.82×) → MR Cockpit (0.96×)

アーケードは最大 ×8 のコンボ、タイムアタックは周回タイムで加点されます。観光では敵が消え、MR コックピットではパススルー描画になります。コースと種目別の最高得点は端末に保存され、称号は全 9 種です。

## オフライン APK のビルドと検証

JDK 21 · Android SDK 35 · Build Tools 35.0.0 · Platform Tools

開発サーバーを止め、`game/` で続けます。変更のたびに `dist/index.html` を生成し直してください。古い内容が入ったり、Gradle が同期を省略したりする場合があります。

```sh
npm run typecheck
npm test
npm run build
test -f dist/index.html
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

「SERIAL」を接続許可済みのヘッドセットの識別子に置き換えます。オフラインでアプリを再起動し、両コースが読み込めるか確認します。

```sh
adb devices
adb -s SERIAL install -r app/build/outputs/apk/debug/app-debug.apk
adb -s SERIAL shell am start -n dev.neoncoaster.xr/.MainActivity
```

## 開発と貢献

開発は Gemini 4 Neon XHigh。90 FPS は目標値で、実際のフレームレートは端末と実行環境によって変わります。

- [開発と貢献 · WebXR / ADB / Android](CONTRIBUTING.md) · [Agent Skill](skills/neon-coaster/SKILL.md)
- [PICO Vibe Lab · 応募資料](docs/CONTEST_SUBMISSION_KIT.md) · [横長ポスター](android/assets/banner-wide-2560x1440.png) · [正方形ポスター](android/assets/banner-square-1024x1024.png)
- PICO Space Pro · [pico-space-pro-kit](https://github.com/Boulea7/pico-space-pro-kit) · [NetSight MR](https://github.com/Boulea7/netsight-mr) · [HoloVoice XR](https://github.com/Boulea7/holovoice-xr) · [GazeDrop XR](https://github.com/Boulea7/gazedrop-xr)
