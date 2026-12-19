# Neon Coaster XR · 2077 × Arcane Express

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · [日本語](README.ja.md) · Русский

На американских горках можно сбивать дроны над ночным городом или разгонять призраков заклинаниями в лунном замке. Обе трассы доступны на PICO Space Pro (PICO OS 6) и в браузере на компьютере.

[**Автономный APK и запись игры на гарнитуре · v0.1.0**](https://github.com/Boulea7/neon-coaster-xr/releases/tag/v0.1.0) · MP4 1920×1080 @ 30 fps · [MIT](LICENSE) · [CI](https://github.com/Boulea7/neon-coaster-xr/actions/workflows/ci.yml)

<!-- VR_DEMO_SHOWCASE_START -->
![PICO Space Pro · Night-City 2077 × Arcane Castle Express](docs/media/neon-coaster-xr-preview.webp)

| Неоновый город · около 1 163 м | Лунный замок · около 1 066 м |
| --- | --- |
| ![Night-City 2077](docs/media/neon-coaster-xr-poster.png) | ![Arcane Castle Express](docs/media/neon-coaster-xr-arcane-poster.png) |
| После подъёма на башню вас ждут спуск на 143 м и светящийся спиральный тоннель. Цельтесь в ворота ускорения, чтобы пройти круг быстрее. | Пролетите между парящими свечами, обогните башню обсерватории и вырвитесь из кристальной пещеры. Зажигайте звёздные кольца магическими зарядами. |
<!-- VR_DEMO_SHOWCASE_END -->

## Первый заезд

1. Установите APK по ссылке выше и запустите приложение. Все ресурсы уже в пакете, компьютер для игры не нужен. Если WebView не может запустить XR, приложение попробует открыть браузер PICO.
2. Выберите VR или MR. Для показа реальной комнаты нужна поддержка `immersive-ar`. Настройка комфорта меняет только отрисовку. Перед сменой сеанса завершите текущий.
3. Наведите луч и нажмите на спуск, чтобы выстрелить или выбрать кнопку на панели. Кнопка хвата замедляет время. Жест щипка работает, если система передаёт его как команду выбора WebXR.

## Запуск на компьютере и управление

Выполните команды из корня репозитория с Node.js 22.

```sh
cd game
npm ci
npm run dev
```

Откройте [http://127.0.0.1:5173/](http://127.0.0.1:5173/)

Перетаскивайте мышь для обзора, щёлкайте по цели для выстрела или нажмите пробел, чтобы стрелять по центру экрана. Нажмите `2` и убедитесь, что оформление сцены и панели изменилось.

- `1` / `2` Город / замок · `B` Замедление времени · `P` / `R` Пауза / начать заново
- `L` В игре доступны только упрощённый китайский и английский
- `M` Полный обзор / динамическое затемнение краёв / сквозной обзор
- `C` Смена испытания · Arcade (1×) → Time Trial (1.22×) → Scenic (0.82×) → MR Cockpit (0.96×)

В аркаде множитель серии достигает ×8, а в гонке на время быстрые круги приносят бонусы. В прогулочном режиме нет боевых целей. Кабина MR включает сквозной обзор. Рекорды хранятся локально для каждой трассы и каждого испытания. Можно открыть девять званий.

## Сборка и проверка автономного APK

JDK 21 · Android SDK 35 · Build Tools 35.0.0 · Platform Tools

Остановите сервер разработки и продолжайте в `game/`. После каждого изменения заново собирайте `dist/index.html`, иначе Gradle может пропустить синхронизацию или упаковать старые файлы.

```sh
npm run typecheck
npm test
npm run build
test -f dist/index.html
cd ../android
./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

Замените `SERIAL` идентификатором гарнитуры с разрешённой отладкой. Повторно запустите приложение без сети и проверьте обе трассы.

```sh
adb devices
adb -s SERIAL install -r app/build/outputs/apk/debug/app-debug.apk
adb -s SERIAL shell am start -n dev.neoncoaster.xr/.MainActivity
```

## Разработка и участие

Проект создан с помощью Gemini 4 Neon XHigh. Целевые 90 кадров/с зависят от устройства и среды выполнения.

- [Разработка и участие · WebXR / ADB / Android](CONTRIBUTING.md) · [Agent Skill](skills/neon-coaster/SKILL.md)
- [PICO Vibe Lab · Материалы конкурса](docs/CONTEST_SUBMISSION_KIT.md) · [Широкий постер](android/assets/banner-wide-2560x1440.png) · [Квадратный постер](android/assets/banner-square-1024x1024.png)
- PICO Space Pro · [pico-space-pro-kit](https://github.com/Boulea7/pico-space-pro-kit) · [NetSight MR](https://github.com/Boulea7/netsight-mr) · [HoloVoice XR](https://github.com/Boulea7/holovoice-xr) · [GazeDrop XR](https://github.com/Boulea7/gazedrop-xr)
