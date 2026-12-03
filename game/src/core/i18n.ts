import type { ComfortMode, Locale, TrackId } from './worldTypes.ts';

export interface UiDictionary {
  readonly appTitle: string;
  readonly appSubtitle: string;
  readonly trackNames: Record<TrackId, string>;
  readonly trackShort: Record<TrackId, string>;
  readonly comfortLabels: Record<ComfortMode, string>;
  readonly enterVr: string;
  readonly enterMr: string;
  readonly exitXr: string;
  readonly xrUnsupported: string;
  readonly speedLabel: string;
  readonly gForceLabel: string;
  readonly scoreLabel: string;
  readonly comboLabel: string;
  readonly lapLabel: string;
  readonly breachLabel: string;
  readonly breachReady: string;
  readonly breachActive: string;
  readonly pause: string;
  readonly resume: string;
  readonly restart: string;
  readonly soundOn: string;
  readonly soundOff: string;
  readonly langToggle: string;
  readonly controlsHintDesktop: string;
  readonly controlsHintXr: string;
  readonly toastBoostCyber: string;
  readonly toastBoostArcane: string;
  readonly toastBreachCyber: string;
  readonly toastBreachArcane: string;
  readonly toastLapComplete: string;
  readonly toastComboMilestone: string;
  readonly zoneLift: string;
  readonly zoneDrop: string;
  readonly zoneCorkscrew: string;
  readonly zoneBoost: string;
  readonly zoneStation: string;
  readonly statusMrActive: string;
}

const ZH_CN: UiDictionary = {
  appTitle: '霓虹夜城 2077 × 魔导城堡星夜快线',
  appSubtitle: 'PICO Space Pro 90fps VR / MR 交互式过山车',
  trackNames: {
    nightCity2077: '霓虹夜城 2077',
    arcaneCastle: '魔导高空城堡',
  },
  trackShort: {
    nightCity2077: '2077 夜城',
    arcaneCastle: '魔导城堡',
  },
  comfortLabels: {
    full_vr: '全沉浸 VR',
    comfort_vignette: '防晕视野',
    mr_passthrough: 'MR 透视座舱',
  },
  enterVr: '进入全沉浸 VR',
  enterMr: '进入 MR 透视',
  exitXr: '退出 XR',
  xrUnsupported: '当前浏览器为 2D 预览模式',
  speedLabel: '时速',
  gForceLabel: '过载',
  scoreLabel: '得分',
  comboLabel: '连击',
  lapLabel: '圈数',
  breachLabel: '时空骇入',
  breachReady: '已就绪 [B/握持]',
  breachActive: '时缓激活中',
  pause: '暂停',
  resume: '继续',
  restart: '重开',
  soundOn: '音效开',
  soundOff: '静音',
  langToggle: '中 / EN',
  controlsHintDesktop: '点击/空格射击无人机与幽影 · 拖动视角 · B 时缓 · 1/2 换轨 · M 舒适模式',
  controlsHintXr: '手柄射线或凝视捏合射击 · 握持键开启时缓 · 瞄准车头面板切换轨道与 MR',
  toastBoostCyber: '快速破解加速！OVERDRIVE',
  toastBoostArcane: '星辉魔环加速！SOLARIS SURGE',
  toastBreachCyber: '时空骇入 · 子弹时间',
  toastBreachArcane: '星辰凝滞 · 魔导时缓',
  toastLapComplete: '完赛圈数 +1 · 目标全面刷新',
  toastComboMilestone: '连击狂潮',
  zoneLift: '链条爬升',
  zoneDrop: '高空俯冲',
  zoneCorkscrew: '360° 螺旋翻滚',
  zoneBoost: '超频加速段',
  zoneStation: '启航站台',
  statusMrActive: 'MR 透视已启用',
};

const EN_US: UiDictionary = {
  appTitle: 'NEON COASTER 2077 × ARCANE EXPRESS',
  appSubtitle: 'PICO Space Pro 90fps VR / MR Interactive Roller Coaster',
  trackNames: {
    nightCity2077: 'Night-City 2077',
    arcaneCastle: 'Arcane Castle',
  },
  trackShort: {
    nightCity2077: '2077 City',
    arcaneCastle: 'Arcane',
  },
  comfortLabels: {
    full_vr: 'Full VR',
    comfort_vignette: 'Comfort Vignette',
    mr_passthrough: 'MR Passthrough',
  },
  enterVr: 'Enter Full VR',
  enterMr: 'Enter MR Cockpit',
  exitXr: 'Exit XR',
  xrUnsupported: '2D Preview Mode',
  speedLabel: 'SPEED',
  gForceLabel: 'G-FORCE',
  scoreLabel: 'SCORE',
  comboLabel: 'COMBO',
  lapLabel: 'LAP',
  breachLabel: 'BREACH TIME',
  breachReady: 'READY [B / GRIP]',
  breachActive: 'SLOW-MO ACTIVE',
  pause: 'Pause',
  resume: 'Resume',
  restart: 'Replay',
  soundOn: 'SFX On',
  soundOff: 'Muted',
  langToggle: '中 / EN',
  controlsHintDesktop: 'Click/Space to shoot targets · Drag to look · B Slow-Mo · 1/2 Tracks · M Comfort',
  controlsHintXr: 'Aim with controller or gaze+pinch · Grip for Slow-Mo · Point at dash to switch mode',
  toastBoostCyber: 'QUICKHACK OVERDRIVE BOOST!',
  toastBoostArcane: 'STARLIGHT RING SURGE!',
  toastBreachCyber: 'BREACH SLOW-MO ENGAGED',
  toastBreachArcane: 'CHRONO SPELL ENGAGED',
  toastLapComplete: 'LAP COMPLETE · TARGETS RESET',
  toastComboMilestone: 'COMBO OVERLOAD',
  zoneLift: 'CHAIN LIFT',
  zoneDrop: 'FREEFALL DROP',
  zoneCorkscrew: '360° CORKSCREW',
  zoneBoost: 'OVERDRIVE',
  zoneStation: 'STATION',
  statusMrActive: 'MR PASSTHROUGH',
};

const DICTIONARIES: Record<Locale, UiDictionary> = {
  'zh-CN': ZH_CN,
  'en-US': EN_US,
};

export function getDictionary(locale: Locale): UiDictionary {
  return DICTIONARIES[locale];
}

export function resolveInitialLocale(search?: string): Locale {
  if (search) {
    const params = new URLSearchParams(search);
    const param = params.get('lang')?.toLowerCase();
    if (param === 'en' || param === 'en-us') {
      return 'en-US';
    }
    if (param === 'zh' || param === 'zh-cn') {
      return 'zh-CN';
    }
  }
  // Simplified Chinese is the default for this release unless explicitly toggled to English.
  return 'zh-CN';
}
