import './style.css';
import { createMusicComposer } from '../audio/musicComposer.ts';
import { createChallengeModeManager } from '../modes/index.ts';
import { NeonCoasterEngine, type EngineUiSnapshot } from './gameEngine.ts';
import { getDictionary } from './i18n.ts';
import type { ChallengeModeId, ComfortMode, Locale, TrackId } from './worldTypes.ts';

interface NeonCoasterAndroidHost {
  isAndroidHost?: () => boolean;
  openPicoBrowser?: (track: TrackId, mode: ComfortMode, lang: Locale) => void;
}

declare global {
  interface Window {
    NeonCoasterHost?: NeonCoasterAndroidHost;
    __NEON_COASTER__?: {
      getSnapshot: () => EngineUiSnapshot;
      switchTrack: (id: TrackId) => void;
      setComfortMode: (mode: ComfortMode) => void;
      setChallengeMode: (mode: ChallengeModeId) => void;
      setLocale: (locale: Locale) => void;
      fireCenterShot: () => void;
      triggerBreach: () => boolean;
      setPaused: (paused: boolean) => void;
      restart: () => void;
    };
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('xr-canvas') as HTMLCanvasElement | null;
  const overlayRoot = document.getElementById('overlay-root');
  if (!canvas || !overlayRoot) {
    throw new Error('Missing #xr-canvas or #overlay-root container');
  }

  const engine = new NeonCoasterEngine(canvas);
  engine.attachChallengeModeManager(createChallengeModeManager());
  engine.attachMusicComposerFactory(createMusicComposer);

  // Build crisp 2D/WebView overlay HUD (automatically hides during immersive XR sessions).
  overlayRoot.innerHTML = `
    <div class="hud-top-bar">
      <div class="hud-panel" id="telemetry-card">
        <div class="brand-title" id="ui-title"></div>
        <div class="brand-sub" id="ui-subtitle"></div>
        <div class="telemetry-strip">
          <div class="metric-box">
            <span class="metric-label" id="lbl-speed"></span>
            <span class="metric-value" id="val-speed">0</span>
          </div>
          <div class="metric-box">
            <span class="metric-label" id="lbl-g"></span>
            <span class="metric-value" id="val-g">1.0G</span>
          </div>
          <div class="metric-box">
            <span class="metric-label" id="lbl-score"></span>
            <span class="metric-value" id="val-score">0</span>
          </div>
          <div class="metric-box">
            <span class="metric-label" id="lbl-combo"></span>
            <span class="metric-value" id="val-combo">x1</span>
          </div>
          <div class="metric-box">
            <span class="metric-label" id="lbl-lap"></span>
            <span class="metric-value" id="val-lap">1</span>
          </div>
        </div>
      </div>

      <div class="hud-panel" id="mode-card">
        <div class="control-row">
          <button class="pill-btn" id="btn-track-cyber" type="button"></button>
          <button class="pill-btn" id="btn-track-arcane" type="button"></button>
          <button class="pill-btn" id="btn-lang" type="button"></button>
        </div>
        <div class="control-row" style="margin-top:8px;">
          <button class="pill-btn" id="btn-comfort-vr" type="button"></button>
          <button class="pill-btn" id="btn-comfort-vig" type="button"></button>
          <button class="pill-btn" id="btn-comfort-mr" type="button"></button>
          <button class="pill-btn" id="btn-challenge-mode" type="button"></button>
        </div>
      </div>
    </div>

    <div class="crosshair" id="ui-crosshair"></div>
    <div class="banner-toast" id="ui-toast"></div>

    <div class="hud-bottom-bar">
      <div class="hud-panel" id="action-card">
        <div class="control-row">
          <div class="breach-meter-wrap">
            <span class="metric-label" id="lbl-breach"></span>
            <div class="breach-bar-bg"><div class="breach-bar-fill" id="val-breach-bar"></div></div>
          </div>
          <button class="pill-btn" id="btn-breach" type="button"></button>
          <button class="pill-btn" id="btn-pause" type="button"></button>
          <button class="pill-btn" id="btn-restart" type="button"></button>
          <button class="pill-btn" id="btn-audio" type="button"></button>
        </div>
        <div class="hint-line" id="ui-hint"></div>
      </div>

      <div class="hud-panel" id="xr-card">
        <div class="control-row">
          <button class="pill-btn xr-primary" id="btn-enter-vr" type="button"></button>
          <button class="pill-btn xr-mr" id="btn-enter-mr" type="button"></button>
        </div>
      </div>
    </div>
  `;

  const el = {
    telemetryCard: document.getElementById('telemetry-card')!,
    modeCard: document.getElementById('mode-card')!,
    actionCard: document.getElementById('action-card')!,
    xrCard: document.getElementById('xr-card')!,
    title: document.getElementById('ui-title')!,
    subtitle: document.getElementById('ui-subtitle')!,
    lblSpeed: document.getElementById('lbl-speed')!,
    valSpeed: document.getElementById('val-speed')!,
    lblG: document.getElementById('lbl-g')!,
    valG: document.getElementById('val-g')!,
    lblScore: document.getElementById('lbl-score')!,
    valScore: document.getElementById('val-score')!,
    lblCombo: document.getElementById('lbl-combo')!,
    valCombo: document.getElementById('val-combo')!,
    lblLap: document.getElementById('lbl-lap')!,
    valLap: document.getElementById('val-lap')!,
    lblBreach: document.getElementById('lbl-breach')!,
    valBreachBar: document.getElementById('val-breach-bar')!,
    hint: document.getElementById('ui-hint')!,
    crosshair: document.getElementById('ui-crosshair')!,
    toast: document.getElementById('ui-toast')!,
    btnTrackCyber: document.getElementById('btn-track-cyber') as HTMLButtonElement,
    btnTrackArcane: document.getElementById('btn-track-arcane') as HTMLButtonElement,
    btnLang: document.getElementById('btn-lang') as HTMLButtonElement,
    btnComfortVr: document.getElementById('btn-comfort-vr') as HTMLButtonElement,
    btnComfortVig: document.getElementById('btn-comfort-vig') as HTMLButtonElement,
    btnComfortMr: document.getElementById('btn-comfort-mr') as HTMLButtonElement,
    btnChallengeMode: document.getElementById('btn-challenge-mode') as HTMLButtonElement,
    btnBreach: document.getElementById('btn-breach') as HTMLButtonElement,
    btnPause: document.getElementById('btn-pause') as HTMLButtonElement,
    btnRestart: document.getElementById('btn-restart') as HTMLButtonElement,
    btnAudio: document.getElementById('btn-audio') as HTMLButtonElement,
    btnEnterVr: document.getElementById('btn-enter-vr') as HTMLButtonElement,
    btnEnterMr: document.getElementById('btn-enter-mr') as HTMLButtonElement,
  };

  el.btnTrackCyber.addEventListener('click', () => engine.switchTrack('nightCity2077'));
  el.btnTrackArcane.addEventListener('click', () => engine.switchTrack('arcaneCastle'));
  el.btnLang.addEventListener('click', () => engine.toggleLocale());
  el.btnComfortVr.addEventListener('click', () => engine.setComfortMode('full_vr'));
  el.btnComfortVig.addEventListener('click', () => engine.setComfortMode('comfort_vignette'));
  el.btnComfortMr.addEventListener('click', () => engine.setComfortMode('mr_passthrough'));
  el.btnChallengeMode.addEventListener('click', () => engine.cycleChallengeMode());
  el.btnBreach.addEventListener('click', () => engine.triggerBreachSlowMo());
  el.btnPause.addEventListener('click', () => engine.togglePaused());
  el.btnRestart.addEventListener('click', () => engine.restartRide());
  el.btnAudio.addEventListener('click', () => engine.toggleMute());

  const hasAndroidHost = (): boolean =>
    typeof window.NeonCoasterHost?.openPicoBrowser === 'function';

  el.btnEnterVr.addEventListener('click', () => {
    const snap = engine.getUiSnapshot();
    if (snap.xrSessionMode !== 'none') {
      void engine.exitXrSession();
      return;
    }
    if (snap.vrSupported) {
      void engine.startXrSession('immersive-vr').then((ok) => {
        if (!ok && hasAndroidHost()) {
          const targetMode: ComfortMode =
            snap.comfortMode === 'mr_passthrough' ? 'comfort_vignette' : snap.comfortMode;
          window.NeonCoasterHost?.openPicoBrowser?.(snap.trackId, targetMode, snap.locale);
        }
      });
    } else if (hasAndroidHost()) {
      const targetMode: ComfortMode =
        snap.comfortMode === 'mr_passthrough' ? 'comfort_vignette' : snap.comfortMode;
      window.NeonCoasterHost?.openPicoBrowser?.(snap.trackId, targetMode, snap.locale);
    }
  });

  el.btnEnterMr.addEventListener('click', () => {
    const snap = engine.getUiSnapshot();
    if (snap.xrSessionMode !== 'none') {
      void engine.exitXrSession();
      return;
    }
    if (snap.arSupported) {
      void engine.startXrSession('immersive-ar').then((ok) => {
        if (!ok && hasAndroidHost()) {
          window.NeonCoasterHost?.openPicoBrowser?.(snap.trackId, 'mr_passthrough', snap.locale);
        }
      });
    } else if (hasAndroidHost()) {
      window.NeonCoasterHost?.openPicoBrowser?.(snap.trackId, 'mr_passthrough', snap.locale);
    }
  });

  // Keyboard shortcuts for desktop testing & PICO Bluetooth keyboard play.
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      engine.fireCenterShot();
    } else if (e.key === 'b' || e.key === 'B') {
      engine.triggerBreachSlowMo();
    } else if (e.key === '1') {
      engine.switchTrack('nightCity2077');
    } else if (e.key === '2') {
      engine.switchTrack('arcaneCastle');
    } else if (e.key === 'm' || e.key === 'M') {
      engine.cycleComfortMode();
    } else if (e.key === 'c' || e.key === 'C') {
      engine.cycleChallengeMode();
    } else if (e.key === 'p' || e.key === 'P') {
      engine.togglePaused();
    } else if (e.key === 'r' || e.key === 'R') {
      engine.restartRide();
    } else if (e.key === 'l' || e.key === 'L') {
      engine.toggleLocale();
    }
  });

  engine.onUiChange((snap) => {
    const dict = getDictionary(snap.locale);
    const isArcane = snap.theme === 'arcane';
    const inXr = snap.xrSessionMode !== 'none';

    overlayRoot.classList.toggle('xr-hidden', inXr);
    for (const card of [el.telemetryCard, el.modeCard, el.actionCard, el.xrCard]) {
      card.classList.toggle('arcane-theme', isArcane);
    }

    el.title.textContent = dict.appTitle;
    el.subtitle.textContent = dict.appSubtitle;
    el.lblSpeed.textContent = dict.speedLabel;
    el.valSpeed.textContent = `${Math.round(snap.telemetry.speedKmh)} km/h`;
    el.lblG.textContent = dict.gForceLabel;
    el.valG.textContent = `${snap.telemetry.gForce.toFixed(1)}G`;
    el.lblScore.textContent = dict.scoreLabel;
    el.valScore.textContent = snap.telemetry.score.toLocaleString();
    el.lblCombo.textContent = dict.comboLabel;
    el.valCombo.textContent = `x${Math.max(1, snap.telemetry.combo)}`;
    el.valCombo.classList.toggle('combo-hot', snap.telemetry.combo >= 3);
    el.lblLap.textContent = dict.lapLabel;
    el.valLap.textContent = `${snap.telemetry.lap}`;

    el.btnTrackCyber.textContent = dict.trackNames.nightCity2077;
    el.btnTrackCyber.classList.toggle('active', snap.trackId === 'nightCity2077');
    el.btnTrackArcane.textContent = dict.trackNames.arcaneCastle;
    el.btnTrackArcane.classList.toggle('active', snap.trackId === 'arcaneCastle');
    el.btnLang.textContent = dict.langToggle;

    el.btnComfortVr.textContent = dict.comfortLabels.full_vr;
    el.btnComfortVr.classList.toggle('active', snap.comfortMode === 'full_vr');
    el.btnComfortVig.textContent = dict.comfortLabels.comfort_vignette;
    el.btnComfortVig.classList.toggle('active', snap.comfortMode === 'comfort_vignette');
    el.btnComfortMr.textContent = dict.comfortLabels.mr_passthrough;
    el.btnComfortMr.classList.toggle('active', snap.comfortMode === 'mr_passthrough');
    const bestTag = snap.locale === 'zh-CN' ? '最高' : 'BEST';
    el.btnChallengeMode.textContent =
      snap.bestScore > 0
        ? `${snap.challengeModeLabel} · ${bestTag} ${snap.bestScore.toLocaleString()}`
        : snap.challengeModeLabel;
    el.btnChallengeMode.classList.toggle('active', snap.challengeModeId !== 'arcade');

    const pct = Math.round(snap.breachCharge * 100);
    el.lblBreach.textContent = snap.telemetry.breachActive
      ? dict.breachActive
      : `${dict.breachLabel} ${pct}%`;
    el.valBreachBar.style.width = `${pct}%`;

    el.btnBreach.textContent = snap.telemetry.breachActive
      ? dict.breachActive
      : snap.breachCharge >= 0.5
        ? dict.breachReady
        : dict.breachLabel;
    el.btnBreach.disabled = !snap.telemetry.breachActive && snap.breachCharge < 0.5;
    el.btnBreach.classList.toggle('active', snap.telemetry.breachActive);

    el.btnPause.textContent = snap.telemetry.paused ? dict.resume : dict.pause;
    el.btnRestart.textContent = dict.restart;
    el.btnAudio.textContent = snap.muted ? dict.soundOff : dict.soundOn;
    el.hint.textContent =
      snap.vrSupported || snap.arSupported ? dict.controlsHintXr : dict.controlsHintDesktop;

    const androidHostAvailable = hasAndroidHost();
    el.btnEnterVr.textContent = inXr ? dict.exitXr : dict.enterVr;
    el.btnEnterVr.disabled = !inXr && !snap.vrSupported && !androidHostAvailable;
    el.btnEnterMr.textContent = inXr ? dict.exitXr : dict.enterMr;
    el.btnEnterMr.disabled = !inXr && !snap.arSupported && !androidHostAvailable;

    if (!snap.vrSupported && !snap.arSupported && !androidHostAvailable) {
      el.btnEnterVr.title = dict.xrUnsupported;
      el.btnEnterMr.title = dict.xrUnsupported;
    }

    el.crosshair.classList.toggle('arcane', isArcane);
    el.crosshair.classList.toggle('hit', engine.wasRecentHit());

    if (snap.toastMessage) {
      el.toast.textContent = snap.toastMessage;
      el.toast.classList.add('visible');
    } else {
      el.toast.classList.remove('visible');
    }
  });

  window.__NEON_COASTER__ = {
    getSnapshot: () => engine.getUiSnapshot(),
    switchTrack: (id) => engine.switchTrack(id),
    setComfortMode: (mode) => engine.setComfortMode(mode),
    setChallengeMode: (mode) => engine.setChallengeMode(mode),
    setLocale: (locale) => engine.setLocale(locale),
    fireCenterShot: () => engine.fireCenterShot(),
    triggerBreach: () => engine.triggerBreachSlowMo(),
    setPaused: (paused) => engine.setPaused(paused),
    restart: () => engine.restartRide(),
  };

  engine.start();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
