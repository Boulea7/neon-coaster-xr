import type { Locale } from './worldTypes.ts';

const ZH_CN = {
  appTitle: '霓虹过山车',
  settings: '设置',
  back: '返回',
  paused: '已暂停',
  route: '选择路线',
  display: '显示方式',
  windowMode: '窗口',
  startRide: '开始乘坐',
  returnStation: '返回站台',
  playMode: '玩法',
  comfort: '转弯时收窄视野',
  sound: '声音',
  language: '语言',
  launching: '正在打开沉浸体验…',
  browserLaunch: '请在头显浏览器中点「开始乘坐」。',
  launchFailed: '未能开始沉浸体验。可以重试或选择窗口模式。',
  xrHeadsetGuidance: '当前浏览器只能窗口游玩。在 PICO 头显浏览器中打开本页，即可进入沉浸 VR 或透视 MR。',
  graphicsError: '此窗口无法运行 3D 画面。请开启硬件加速，或在头显浏览器中打开。',
  trackNames: { rainlineCity:'雨线城', arcaneCastle: '魔导城堡', tidepost: '潮汐邮路' },
  trackShort: { rainlineCity:'雨线城', arcaneCastle: '魔导城堡', tidepost: '潮汐邮路' },
  tidepostSections: { harbor: '归帆港', strait: '砂岩海峡', grotto: '蓝潮洞' },
  mailHint: '沿途瞄准邮戳牌盖章，返港时瞄准码头的红白接收环交袋。',
  mailKeyboardHint: '点按邮戳牌盖章，返港时点红白接收环交袋。靠近时也可按空格。',
  stampKey: '空格',
  mailPostcard: '途经归帆港、砂岩海峡和蓝潮洞。',
  postmarks: '邮戳',
  mailSetComplete: '三枚邮戳集齐 · +600',
  mailDelivered: '海邮已送达',
  mailNotDelivered: '本圈未交袋',
  comfortLabels: { full_vr: '完整视野', comfort_vignette: '舒适视野', mr_passthrough: '透视座舱' },
  enterVr: '沉浸 VR',
  enterMr: '透视 MR',
  exitXr: '退出沉浸',
  speedLabel: '时速',
  gForceLabel: '过载',
  scoreLabel: '得分',
  comboLabel: '连击',
  lapLabel: '圈数',
  breachLabel: '慢动作',
  breachReady: '开启慢动作',
  breachActive: '慢动作中',
  pause: '暂停',
  resume: '继续乘坐',
  restart: '重新开始',
  soundOn: '声音开',
  soundOff: '声音关',
  langToggle: 'English',
  controlsHintDesktop: '拖动可环顾四周，点按目标或按空格射击。按 P 暂停。',
  controlsHintXr: '用手柄或捏合选择目标。座舱面板可以暂停乘坐或返回站台。',
  controlsHintScenicDesktop: '静谧观光模式没有目标：拖动环顾四周，按 P 暂停即可。',
  controlsHintScenicXr: '静谧观光模式：用手柄或捏合环顾风景，座舱面板可暂停或返回站台。',
  onboardingTitle: '第一次乘坐？三步上手',
  onboardingStepRouteTitle: '第 1 步 · 选择路线',
  onboardingStepRouteText: '在三张路线卡中选一条：雨线城、魔导城堡或潮汐邮路。',
  onboardingStepStartTitle: '第 2 步 · 开始乘坐',
  onboardingStepStartText: '点「开始乘坐」进入窗口骑行；在 PICO 头显浏览器中还可选沉浸 VR 或透视 MR。',
  onboardingStepAimTitle: '第 3 步 · 瞄准与操作',
  onboardingStepAimText: '骑行中拖动环顾，点按目标或按空格射击，按 P 暂停。潮汐邮路要瞄准邮戳牌盖章。',
  onboardingKeyDrag: '拖动',
  onboardingNext: '下一步',
  onboardingFinish: '开始骑行',
  onboardingPrev: '上一步',
  onboardingSkip: '跳过引导',
  replayGuide: '重看新手引导',
  toastBoostCyber: '加速',
  toastBoostArcane: '加速',
  toastBreachCyber: '慢动作已开启',
  toastBreachArcane: '慢动作已开启',
  toastLapComplete: '完成一圈',
  toastComboMilestone: '连击',
  zoneLift: '爬升',
  zoneDrop: '俯冲',
  zoneCorkscrew: '翻滚',
  zoneBoost: '加速',
  zoneStation: '站台',
  zoneTunnel: '隧道',
  zoneScenic: '观景段',
  statusMrActive: '透视座舱',
  launchConfirmTitleVr: '准备进入沉浸 VR',
  launchConfirmTitleMr: '准备进入透视 MR',
  launchConfirmHint: '确认后将请求头显沉浸会话。若在安卓壳内打开，会转交 PICO 头显浏览器完成这一步。',
  launchConfirmOkVr: '进入沉浸 VR',
  launchConfirmOkMr: '进入透视 MR',
  cockpitSpatialEntry: '空间面板',
  spatialTabLeaderboard: '排行榜',
  spatialTabTitles: '称号墙',
  spatialTabRoutes: '路线地图',
  spatialEmptyBoard: '还没有成绩，完成一圈后即可上榜。',
  spatialBestScore: '最佳分',
  spatialBestLap: '最佳圈速',
  spatialPostmarks: '邮戳',
  spatialLapTime: '圈速',
  exportPostcard: '导出邮戳明信片',
  postcardExported: '明信片已生成，正在打开分享…',
  postcardShareCancelled: '已取消分享',
  postcardBridgeUnavailable: '分享不可用，明信片已改为下载',
  postcardFailed: '明信片导出失败，请重试',
};

export type UiDictionary = typeof ZH_CN;
export type TextKey = { [K in keyof UiDictionary]: UiDictionary[K] extends string ? K : never }[keyof UiDictionary];

const EN_US: UiDictionary = {
  appTitle: 'Neon Coaster',
  settings: 'Settings',
  back: 'Back',
  paused: 'Ride paused',
  route: 'Choose a track',
  display: 'Display',
  windowMode: 'Window',
  startRide: 'Start ride',
  returnStation: 'Return to station',
  playMode: 'Play mode',
  comfort: 'Narrow the view on turns',
  sound: 'Sound',
  language: 'Language',
  launching: 'Opening immersive view…',
  browserLaunch: 'Select Start ride in the headset browser.',
  launchFailed: 'Immersive view could not start. Try again or choose Window.',
  xrHeadsetGuidance: 'Window mode only in this browser. Open this page in the PICO headset browser to enter immersive VR or passthrough MR.',
  graphicsError: '3D graphics are unavailable. Enable hardware acceleration or open this game in the headset browser.',
  trackNames: { rainlineCity:'Rainline City', arcaneCastle: 'Arcane Castle', tidepost: 'Tidepost Run' },
  trackShort: { rainlineCity:'Rainline City', arcaneCastle: 'Arcane Castle', tidepost: 'Tidepost Run' },
  tidepostSections: { harbor: 'Harbour Light', strait: 'Sandstone Strait', grotto: 'Blue Grotto' },
  mailHint: 'Aim at the postmark boards. On your return, aim at the red-and-cream dock hoop to deliver the bag.',
  mailKeyboardHint: 'Click the postmark boards, then the red-and-cream dock hoop to deliver. Space also works as you approach.',
  stampKey: 'Space',
  mailPostcard: 'Ride through Harbour Light, Sandstone Strait and the Blue Grotto.',
  postmarks: 'Postmarks',
  mailSetComplete: 'All three postmarks · +600',
  mailDelivered: 'Mail delivered',
  mailNotDelivered: 'Bag not delivered',
  comfortLabels: { full_vr: 'Full view', comfort_vignette: 'Comfort view', mr_passthrough: 'Passthrough' },
  enterVr: 'Immersive VR',
  enterMr: 'Passthrough MR',
  exitXr: 'Exit immersive view',
  speedLabel: 'Speed',
  gForceLabel: 'G-force',
  scoreLabel: 'Score',
  comboLabel: 'Combo',
  lapLabel: 'Lap',
  breachLabel: 'Slow motion',
  breachReady: 'Start slow motion',
  breachActive: 'In slow motion',
  pause: 'Pause',
  resume: 'Resume ride',
  restart: 'Restart ride',
  soundOn: 'Sound on',
  soundOff: 'Sound off',
  langToggle: '简体中文',
  controlsHintDesktop: 'Drag to look around. Click a target or press Space to shoot. Press P to pause.',
  controlsHintXr: 'Select a target with a controller or pinch. Use the cockpit panel to pause or return to the station.',
  controlsHintScenicDesktop: 'Scenic mode has no targets: drag to look around and press P to pause.',
  controlsHintScenicXr: 'Scenic mode: look around with a controller or pinch; the cockpit panel pauses or returns to the station.',
  onboardingTitle: 'First ride? Three quick steps',
  onboardingStepRouteTitle: 'Step 1 · Choose a track',
  onboardingStepRouteText: 'Pick one of the three route cards: Rainline City, Arcane Castle or Tidepost Run.',
  onboardingStepStartTitle: 'Step 2 · Start the ride',
  onboardingStepStartText: 'Press Start ride for a windowed ride; in the PICO headset browser you can also choose immersive VR or passthrough MR.',
  onboardingStepAimTitle: 'Step 3 · Aim and controls',
  onboardingStepAimText: 'While riding, drag to look, click a target or press Space to fire, and press P to pause. On Tidepost Run, aim at postmark boards to stamp them.',
  onboardingKeyDrag: 'Drag',
  onboardingNext: 'Next',
  onboardingFinish: 'Start riding',
  onboardingPrev: 'Back',
  onboardingSkip: 'Skip tour',
  replayGuide: 'Replay tutorial',
  toastBoostCyber: 'Boost',
  toastBoostArcane: 'Boost',
  toastBreachCyber: 'Slow motion on',
  toastBreachArcane: 'Slow motion on',
  toastLapComplete: 'Lap complete',
  toastComboMilestone: 'Combo',
  zoneLift: 'Lift',
  zoneDrop: 'Drop',
  zoneCorkscrew: 'Roll',
  zoneBoost: 'Boost',
  zoneStation: 'Station',
  zoneTunnel: 'Tunnel',
  zoneScenic: 'Scenic section',
  statusMrActive: 'Passthrough',
  launchConfirmTitleVr: 'Ready for Immersive VR',
  launchConfirmTitleMr: 'Ready for Passthrough MR',
  launchConfirmHint: 'Confirm to request the headset immersive session. Inside the Android shell this hands off to the PICO headset browser for the final step.',
  launchConfirmOkVr: 'Enter Immersive VR',
  launchConfirmOkMr: 'Enter Passthrough MR',
  cockpitSpatialEntry: 'Spatial panels',
  spatialTabLeaderboard: 'Leaderboard',
  spatialTabTitles: 'Title wall',
  spatialTabRoutes: 'Route map',
  spatialEmptyBoard: 'No scores yet — finish a lap to reach the board.',
  spatialBestScore: 'Best score',
  spatialBestLap: 'Best lap',
  spatialPostmarks: 'Postmarks',
  spatialLapTime: 'Lap',
  exportPostcard: 'Export postcard',
  postcardExported: 'Postcard ready — opening share…',
  postcardShareCancelled: 'Share cancelled',
  postcardBridgeUnavailable: 'Sharing unavailable — postcard downloaded instead',
  postcardFailed: 'Postcard export failed, please try again',
};

export function getDictionary(locale: Locale): UiDictionary {
  return locale === 'en-US' ? EN_US : ZH_CN;
}

export function resolveInitialLocale(search?: string): Locale {
  const param = new URLSearchParams(search).get('lang')?.toLowerCase();
  return param === 'en' || param === 'en-us' ? 'en-US' : 'zh-CN';
}

export interface DiagnosticNoteInput {
  /** An explicit launch-flow note (launching / browser handoff / failure). */
  readonly launchNote?: TextKey;
  /** Whether XR capability detection has completed. */
  readonly xrSupportKnown: boolean;
  /** A URL/display preference asked for immersive mode but it fell back to window. */
  readonly requestedUnavailable?: boolean;
  /** Whether the settings panel is currently open. */
  readonly showingSettings: boolean;
  readonly vrAvailable: boolean;
  readonly arAvailable: boolean;
}

/**
 * Resolves the launch-status message for the diagnostic area. Explicit
 * launch notes always win. When XR support is known but no immersive mode is
 * available, the dead-end "window mode only" line is replaced by scenario
 * guidance telling the user to open the page in the headset browser.
 */
export function resolveDiagnosticNote(input: DiagnosticNoteInput): TextKey | undefined {
  if (input.launchNote) return input.launchNote;
  if (!input.xrSupportKnown) return undefined;
  const noImmersive = !input.vrAvailable && !input.arAvailable;
  if (input.requestedUnavailable || (input.showingSettings && noImmersive)) {
    return 'xrHeadsetGuidance';
  }
  return undefined;
}
