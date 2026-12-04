# 雨线城的眼手操作

首次进入时完成「看、捏、张手」三步引导。看向路线后捏合，再选择开始乘坐。座舱的加速和刹车各有三档，中心档随轨道坡度行驶。暂停时可以继续、重开、回站、打开排行榜或设置。每圈终点会停车，显示本圈时间和得分，并把成绩存入当前设备的路线排行榜。

有手部骨骼时，抬手到胸前、指尖朝上并张开约半秒即可暂停。放下手可以重新触发。所有运行时都可以用座舱的暂停按钮。转弯视野收窄、地平线锚和速度上限可独立调整。地平线锚保留头部转动和路线转向。限速档为 45、75 km/h 和沿用路线速度。手柄的射线与扳机选择同一组按钮。桌面用 Tab 和 Enter 操作菜单，↑ 与 ↓ 调速，P 暂停，空格触发目标。

## PICO 浏览器与 Android 宿主

以下是对接口的查证及本项目的处理方式，查证日期为 2026-12-05。设备、权限、浏览器版本和会话模式决定实际公开哪些输入源。

| 运行位置或输入源 | 本项目如何消费 |
| --- | --- |
| PICO OS 6 平面网页 | 系统将注视加捏合或直接触碰转换为标准 Touch / Pointer 事件。路线选择、按钮、设置控件和首次引导使用原生 HTML 控件。网页无需采集原始眼动。 [PICO Web 自然交互](https://developer.picoxr.com/document/web/interaction/) |
| 沉浸式 WebXR 的瞬时指针 | `XRInputSource.targetRayMode === "transient-pointer"` 可仅在动作期间出现。游戏在会话的 `selectstart` 中从 **该事件自己的** `event.frame` 读取 `getPose(inputSource.targetRaySpace, referenceSpace)`，再将射线变换到行驶中的车厢坐标。空姿态忽略该次选择。 [W3C WebXR 输入源与选择事件](https://www.w3.org/TR/webxr/#xrinputsource-interface) |
| 持续凝视与头部朝向 | 浏览器公开 `targetRayMode === "gaze"` 时，用其射线定位目标。来源可以是眼睛或头部。只有手部关节时，捏合使用持续凝视射线或 `getViewerPose` 的头部中心方向。瞬时指针的最终落点以选择时的射线为准。 [W3C 目标射线模式](https://www.w3.org/TR/webxr/#enumdef-xrtargetraymode) |
| WebXR Hand Input | 规范名称是 WebXR Hand Input，`requestSession` 的可选特性名是 **`hand-tracking`**。检查 `source.hand` 与 `frame.getJointPose`，通过指尖距离识别捏合，通过腕部高度和四指伸展识别抬掌。每只手独立去抖，原生选择优先。追踪中断清除未完成手势。只公开选择事件的运行时仍可捏合暂停。 [W3C WebXR Hand Input](https://www.w3.org/TR/webxr-hand-input-1/) |
| Android APK | Kotlin 宿主提供本地 HTTP 游戏和 WebView。页面先探测 `navigator.xr.isSessionSupported`。宿主支持所选模式时直接请求会话，否则把路线、玩法、语言、静音、视野、地平线和限速传给已安装的 PICO 浏览器。宿主已完成引导时，外部浏览器直接显示进入沉浸模式的确认按钮。 [PICO Web Runtime](https://developer.picoxr.com/document/web/) |
| 原生 Android / OpenXR | 采用 PICO Spatial SDK 的原生应用可经运行时授权读取 `EyeTrackingProvider`。OpenXR 应用可查询设备的 `XR_EXT_eye_gaze_interaction` 与 `XR_EXT_hand_tracking` 扩展。这些接口属于原生应用。这个 APK 的 JS 桥只负责启动和分享，眼手输入由网页运行时提供。 [PICO EyeTrackingProvider](https://developer.picoxr.com/spatial-api/6.3.4/trackingpack/tracking/com.pico.spatial.tracking.eye/-eye-tracking-provider/index.html) · [PICO OpenXR 眼动](https://developer-cn.picoxr.com/document/unreal-openxr/eye-tracking/) · [PICO OpenXR 手部追踪](https://developer.picoxr.com/document/unreal-openxr/hand-tracking/) |

## 场景、声音和性能

三条路线复用实例化轨道连接件、车厢和登车设施。雨线城新增商业街楼体、上海外滩 HDR 环境光、金属板及沥青的颜色、法线和粗糙度贴图。雨滴与霓虹光点共用一次粒子绘制。车轮声在车底，风声在前侧，雨声在车外，音乐在车内。车速驱动轮轨声的节奏与风量，暂停和静音会收起声场。所有文件随网页和 APK 离线分发。作品、作者、处理方式和许可见[素材清单](../../game/public/assets/ride/CREDITS.md)。

72 Hz 每帧预算为 13.89 ms，90 Hz 为 11.11 ms。XR 使用 0.9 倍渲染尺寸和运行时支持的固定注视点渲染，保留系统已选的 72 / 90 Hz。楼群、站台构件和轨道连接件按模型批绘制，四路音频复用声源，车厢声源位置约每秒更新 22 次。桌面浏览器的单眼实景抽样如下，双眼耗时须在头显测量。

| 桌面 900 × 524，启程段抽样 | 绘制调用 | 三角形 |
| --- | ---: | ---: |
| 雨线城 | 79 | 104,508 |
| 魔导城堡 | 66 | 97,340 |
| 潮汐邮路 | 48 | 104,050 |

## 验收

- 同一视口、同一出站位置的[改造前](ride-before.png)和[改造后](ride-after.png)。三步引导的[改造前](guide-before.png)和[改造后](guide-after.png)。截图来自浏览器。
- 在 `game` 目录运行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`。运行 `node tests/visual/eyehand-ride.mjs` 可在桌面浏览器驱动真实页面和座舱，注入选择事件、手关节和终点位置，验证零手柄流程。
- 现有视觉脚本继续使用仓库的像素阈值。三步引导的图示和文案、设置菜单的新控件、座舱的调速按钮及双列设置需要更新对应基线。
- 真机复验时，收起手柄，选择路线并入座，用捏合调速，用抬掌或座舱按钮暂停，完成一圈后查看榜单。分别在受支持的 72 和 90 Hz 档测量帧时间，并验证低头或手离开视野不会误暂停。本次 ADB 头显通道离线，实体眼动落点、抬掌手感、双耳定位和持续帧率待验。浏览器内的 `window.__NEON_COASTER__.getDiagnostics()` 可查看当前输入类型、已解码声部、绘制调用、三角形和会话的目标刷新率。
