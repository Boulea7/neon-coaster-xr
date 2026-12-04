import './style.css';
import { createMusicComposer } from '../audio/musicComposer.ts';
import {
  CHALLENGE_MODE_ORDER,
  CollectionStore,
  buildSpatialPanelData,
  createChallengeModeManager,
} from '../modes/index.ts';
import { NeonCoasterEngine, type EngineUiSnapshot } from './gameEngine.ts';
import { getDictionary, resolveDiagnosticNote, resolveInitialLocale, type TextKey } from './i18n.ts';
import { OnboardingState, pickControlsHintKey } from './onboarding.ts';
import { breachButtonLabel, describeBreachButton } from './breachButton.ts';
import { parseLaunchParams, type LaunchDisplayMode } from './launchParams.ts';
import { RAINLINE_CITY_TRACK_ID } from './trackIds.ts';
import { buildTidepostPostcardData, exportPostcard } from '../features/collect/postcardExport.ts';
import {
  captureAndExportPhoto,
  initialPhotoModeState,
  reducePhotoMode,
} from '../features/collect/photoMode.ts';
import type { ChallengeModeId, ComfortMode, Locale, TrackId } from './worldTypes.ts';

type DisplayMode = 'screen' | 'immersive-vr' | 'immersive-ar';

interface NeonCoasterAndroidHost {
  setBackEnabled?: (enabled: boolean) => void;
  openPicoBrowserForRide?: (track: TrackId, mode: ComfortMode, lang: Locale, challenge: ChallengeModeId, muted: boolean, horizon: boolean, speedLimit: number) => void;
  openPicoBrowserWithSettings?: (track: TrackId, mode: ComfortMode, lang: Locale, challenge: ChallengeModeId, muted: boolean) => void;
  openPicoBrowser?: (track: TrackId, mode: ComfortMode, lang: Locale) => void;
}

declare global {
  interface Window {
    NeonCoasterHost?: NeonCoasterAndroidHost;
    __NEON_COASTER__?: {
      getSnapshot: () => EngineUiSnapshot;
      getDiagnostics: NeonCoasterEngine['getDiagnostics'];
      switchTrack: (id: TrackId) => void;
      setComfortMode: (mode: ComfortMode) => void;
      setChallengeMode: (mode: ChallengeModeId) => void;
      setLocale: (locale: Locale) => void;
      fireCenterShot: () => void;
      triggerBreach: () => boolean;
      setPaused: (paused: boolean) => void;
      handleBack: () => boolean;
      restart: () => void;
    };
  }
}

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing element ' + id);
  return node as T;
}

function writeText(node: Element, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}

function bootstrap(): void {
  const overlay = element('overlay-root');
  const sheet = element('ride-sheet');
  const backdrop = element('station-backdrop');
  const backdropArt = element<HTMLImageElement>('backdrop-art');
  const routeArt: Record<TrackId, string> = {
    rainlineCity: element<HTMLImageElement>('art-city').src,
    arcaneCastle: element<HTMLImageElement>('art-castle').src,
    tidepost: element<HTMLImageElement>('art-tidepost').src,
  };
  const title = element('sheet-title');
  const station = element('station-controls');
  const paused = element('pause-controls');
  const settings = element('settings-controls');
  const settingsButton = element<HTMLButtonElement>('btn-settings');
  const back = element<HTMLButtonElement>('btn-back');
  const start = element<HTMLButtonElement>('btn-board');
  const resume = element<HTMLButtonElement>('btn-resume');
  const pause = element<HTMLButtonElement>('btn-pause');
  const returnToStation = element<HTMLButtonElement>('btn-station');
  const breach = element<HTMLButtonElement>('btn-breach');
  const breachLabel = element('breach-label');
  const breachFill = element<HTMLElement>('breach-charge-fill');
  const trackChoices = overlay.querySelectorAll<HTMLInputElement>('input[name="track"]');
  const trackNames = overlay.querySelectorAll<HTMLElement>('[data-track-name]');
  const display = element<HTMLSelectElement>('display');
  const displayRow = element('display-row');
  const challenge = element<HTMLSelectElement>('challenge');
  const language = element<HTMLSelectElement>('language');
  const audio = element<HTMLInputElement>('audio');
  const comfort = element<HTMLInputElement>('comfort');
  const hint = element('controls-hint');
  const status = element('launch-status');
  const summary = element('pause-summary');
  const hud = element('ride-hud');
  const rideTrack = element('ride-track');
  const rideSection = element('ride-section');
  const mailHint = element('mail-hint');
  const postmarkHud = element('postmark-hud');
  const postmarkCount = element('postmark-count');
  const stampKey = element('stamp-key');
  const speed = element('val-speed');
  const score = element('val-score');
  const crosshair = element('crosshair');
  const toast = element('ui-toast');
  const labels = overlay.querySelectorAll<HTMLElement>('[data-copy]');
  const onboardingRoot = element('onboarding');
  const onboardingStepTitle = element('onboarding-step-title');
  const onboardingText = element('onboarding-text');
  const onboardingDots = element('onboarding-dots');
  const onboardingKeys = element('onboarding-keys');
  const onboardingKeyDrag = element('onboarding-key-drag');
  const onboardingKeySpace = element('onboarding-key-space');
  const onboardingNext = element<HTMLButtonElement>('onboarding-next');
  const onboardingNextLabel = element('onboarding-next-label');
  const onboardingPrev = element<HTMLButtonElement>('onboarding-prev');
  const onboardingSkip = element<HTMLButtonElement>('onboarding-skip');
  const replayGuide = element<HTMLButtonElement>('btn-replay-guide');
  const launchConfirm = element('launch-confirm');
  const launchConfirmTitle = element('launch-confirm-title');
  const launchConfirmSummary = element('launch-confirm-summary');
  const launchConfirmOk = element<HTMLButtonElement>('launch-confirm-ok');
  const launchConfirmOkLabel = element('launch-confirm-ok-label');
  const launchConfirmCancel = element<HTMLButtonElement>('launch-confirm-cancel');
  const exportPostcardButton = element<HTMLButtonElement>('btn-export-postcard');
  const photoButton = element<HTMLButtonElement>('btn-photo');
  const photoPauseButton = element<HTMLButtonElement>('btn-photo-pause');
  const photoBar = element('photo-bar');
  const photoShutter = element<HTMLButtonElement>('btn-photo-shutter');
  const photoToggleHud = element<HTMLButtonElement>('btn-photo-toggle-hud');
  const photoToggleHudLabel = element('photo-toggle-hud-label');
  const photoExit = element<HTMLButtonElement>('btn-photo-exit');
  const onboarding = new OnboardingState();

  let engine: NeonCoasterEngine;
  try {
    engine = new NeonCoasterEngine(element<HTMLCanvasElement>('xr-canvas'));
  } catch {
    const locale = resolveInitialLocale(window.location.search);
    const dict = getDictionary(locale);
    document.documentElement.lang = locale;
    document.title = title.textContent = dict.appTitle;
    station.hidden = settingsButton.hidden = true;
    status.textContent = dict.graphicsError;
    status.hidden = false;
    return;
  }

  // T15: single parser for the Android handoff / deep-link parameters. The
  // engine constructor also applies track/mode/muted from the raw search; the
  // parsed snapshot here drives challenge selection, the display preference
  // and the one-tap confirmation card.
  const launch = parseLaunchParams(window.location.search);
  // The host and the external browser have separate storage. A rider who has
  // already passed the host guide should go straight to the XR confirmation.
  if (launch.immersiveIntent && new URLSearchParams(location.search).get('guide') === 'done') onboarding.finish();
  const modes = createChallengeModeManager({ initialMode: launch.challenge ?? undefined });
  engine.attachChallengeModeManager(modes);
  engine.attachMusicComposerFactory(createMusicComposer);
  for (const id of CHALLENGE_MODE_ORDER) challenge.add(new Option('', id));
  // T04/C-T15 closure: launch.track is already the canonical id (legacy
  // aliases and tolerant variants resolve inside launchParams/trackIds), and
  // the engine constructor applies the same parser to the raw search.
  if (launch.track && engine.getUiSnapshot().trackId !== launch.track) {
    engine.switchTrack(launch.track);
  }

  // E-T22/E-T23/E-T24: one lifetime CollectionStore shared by the spatial
  // panel snapshot, the postcard export and the photo export wiring.
  const collection = new CollectionStore();

  // T22 C-T22 / E-T22: feed the read-only snapshot into the XR spatial deck.
  // The UI snapshot loop emits at ~12.5 Hz; throttle rebuilds to 4 Hz and
  // force an immediate rebuild on locale switches and collection/export events.
  let lastSpatialFeedAt = 0;
  function refreshSpatialPanels(force = false): void {
    const now = performance.now();
    if (!force && now - lastSpatialFeedAt < 250) return;
    lastSpatialFeedAt = now;
    engine.setSpatialPanelData(
      buildSpatialPanelData(
        engine.getUiSnapshot().locale,
        { leaderboard: modes, collection },
        Date.now(),
      ),
    );
  }
  refreshSpatialPanels(true);

  const mrChallenge = [...challenge.options].find((option) => option.value === 'mr_cockpit')!;
  const host = window.NeonCoasterHost;
  const canOpenBrowser = typeof host?.openPicoBrowser === 'function';
  const keyboardHint = window.matchMedia('(any-pointer: fine)');
  let preferredDisplay: DisplayMode = launch.display;
  let chooseDisplay = !new URLSearchParams(location.search).has('display') && !launch.immersiveIntent;
  let deferredLaunch = launch.immersiveIntent;
  let showingSettings = false;
  let showingRanking = false;
  let rankingSignature = '';
  let pendingLaunch = false;
  let launchNote: TextKey | undefined;
  let launchCardMode: LaunchDisplayMode | null = null;
  let lastLocale: Locale | undefined;
  let lastView = '';
  let backTarget: HTMLButtonElement | undefined;

  function render(snap: EngineUiSnapshot): void {
    const dict = getDictionary(snap.locale);
    // T23: mirror this lap's stamped ids into the lifetime collection store.
    // recordPostmark is idempotent and only persists when a new stamp appears.
    for (const stampId of snap.postmarkStampIds) {
      collection.recordPostmark('tidepost', stampId);
    }
    const inXr = snap.xrSessionMode !== 'none';
    const atRest = snap.telemetry.paused;
    const view = inXr ? 'immersive' : !atRest ? 'ride' : showingRanking ? 'ranking' : showingSettings ? 'settings' : snap.atStation ? 'station' : 'paused';
    const couldHandleBack = Boolean(backTarget);
    backTarget = view === 'ride' ? pause : view === 'paused' ? returnToStation
      : (view === 'settings' || view === 'ranking') && !pendingLaunch ? back : undefined;
    if (couldHandleBack !== Boolean(backTarget)) host?.setBackEnabled?.(Boolean(backTarget));

    if (lastLocale !== snap.locale) {
      lastLocale = snap.locale;
      document.documentElement.lang = snap.locale;
      document.title = dict.appTitle;
      hud.setAttribute('aria-label', dict.appTitle);
      for (const label of labels) writeText(label, dict[label.dataset.copy as TextKey]);
      for (const label of trackNames) writeText(label, dict.trackNames[label.dataset.trackName as TrackId]);
      settingsButton.title = dict.settings;
      back.title = dict.back;
      for (const option of challenge.options) {
        const { name } = modes.getMode(option.value as ChallengeModeId);
        writeText(option, snap.locale === 'zh-CN' ? name.zh : name.en);
      }
      // Panel row copy is bilingual inside the snapshot, so a locale switch
      // must rebuild the data with the new locale immediately.
      refreshSpatialPanels(true);
      if (photoState.active) syncPhotoBar(dict);
    }

    overlay.hidden = inXr;
    backdrop.hidden = !snap.atStation || inXr;
    if (snap.atStation && backdropArt.src !== routeArt[snap.trackId]) {
      backdropArt.src = routeArt[snap.trackId];
    }
    hud.hidden = view !== 'ride';
    sheet.hidden = !atRest;
    station.hidden = view !== 'station';
    paused.hidden = view !== 'paused';
    element('ranking-controls').hidden = view !== 'ranking';
    if (view === 'ranking') {
      const entries = engine.getLeaderboard(8);
      const rows = entries.map(entry => dict.trackShort[entry.trackId] + ' · ' + entry.score + ' · ' + entry.lapTimeSec.toFixed(1) + ' s');
      const signature = rows.join('|');
      if (rankingSignature !== signature) {
        rankingSignature = signature;
        element('ranking-rows').replaceChildren(...rows.map(text => {
          const row = document.createElement('li');
          row.textContent = text;
          return row;
        }));
      }
      element('ranking-empty').hidden = rows.length > 0;
    }
    settings.hidden = view !== 'settings';
    // T23: the postcard export belongs to the Tidepost Run collection loop.
    exportPostcardButton.hidden = snap.trackId !== 'tidepost';
    mailHint.hidden = !snap.section;
    writeText(mailHint, snap.challengeModeId === 'scenic' ? dict.mailPostcard
      : !host && keyboardHint.matches && preferredDisplay === 'screen' ? dict.mailKeyboardHint : dict.mailHint);
    back.hidden = !showingSettings;
    settingsButton.hidden = showingSettings;
    writeText(title, showingRanking ? dict.spatialTabLeaderboard : showingSettings ? dict.settings : snap.atStation ? dict.appTitle : snap.result ? dict.results : dict.paused);
    for (const choice of trackChoices) {
      const selected = choice.value === snap.trackId;
      if (choice.checked !== selected) choice.checked = selected;
    }
    language.value = snap.locale;
    challenge.value = snap.challengeModeId;
    audio.checked = !snap.muted;
    element<HTMLInputElement>('horizon').checked = snap.horizonAnchor;
    element<HTMLSelectElement>('speed-limit').value = String(snap.speedLimit);
    writeText(element('drive-level'), dict.drive + ' ' + (snap.drive > 0 ? '+' : '') + snap.drive);

    const vr = snap.vrSupported || canOpenBrowser;
    const ar = snap.arSupported || canOpenBrowser;
    if (chooseDisplay && vr) { preferredDisplay = 'immersive-vr'; chooseDisplay = false; }
    display.options[1].hidden = display.options[1].disabled = !vr;
    display.options[2].hidden = display.options[2].disabled = !ar;
    mrChallenge.disabled = !ar;
    displayRow.hidden = !vr && !ar;
    display.value = (preferredDisplay === 'immersive-vr' && vr) || (preferredDisplay === 'immersive-ar' && ar)
      ? preferredDisplay : 'screen';
    comfort.disabled = snap.xrSessionMode === 'immersive-ar' || (snap.atStation && display.value === 'immersive-ar');
    comfort.checked = !comfort.disabled && snap.comfortMode === 'comfort_vignette';
    start.disabled = pendingLaunch;
    writeText(hint, dict[pickControlsHintKey({
      displayMode: display.value as DisplayMode,
      challengeModeId: snap.challengeModeId,
    })]);

    const requestedUnavailable = preferredDisplay !== 'screen' && display.value === 'screen';
    const note = resolveDiagnosticNote({
      launchNote,
      xrSupportKnown: snap.xrSupportKnown,
      requestedUnavailable,
      showingSettings,
      vrAvailable: vr,
      arAvailable: ar,
    });
    status.hidden = !note;
    writeText(status, note ? dict[note] : '');
    if (view === 'paused') {
      const details = [dict.trackNames[snap.trackId], dict.scoreLabel + ' ' + snap.telemetry.score, dict.lapLabel + ' ' + snap.telemetry.lap];
      if (snap.section && snap.challengeModeId !== 'scenic') {
        details.push(dict.postmarks + ' ' + snap.postmarks + '/3');
        if (snap.lastDelivery) details.push((snap.lastDelivery.handedOff ? dict.mailDelivered : dict.mailNotDelivered) + ' ' + snap.lastDelivery.postmarks + '/3 · ' + snap.lastDelivery.seconds.toFixed(1) + ' s');
      }
      if (snap.result) details.splice(1, 2, dict.scoreLabel + ' ' + snap.result.score, snap.result.seconds.toFixed(1) + ' s');
      writeText(summary, details.join(' · '));
    }
    if (view === 'ride') {
      writeText(rideTrack, dict.trackShort[snap.trackId]);
      rideSection.hidden = !snap.section;
      if (snap.section) writeText(rideSection, dict.tidepostSections[snap.section]);
      postmarkHud.hidden = !snap.section || snap.challengeModeId === 'scenic';
      if (!postmarkHud.hidden) writeText(postmarkCount, snap.postmarks + '/3');
      stampKey.hidden = !snap.keyboardStampReady || !keyboardHint.matches || Boolean(host);
      writeText(speed, Math.round(snap.telemetry.speedKmh) + ' km/h');
      writeText(score, snap.telemetry.score.toLocaleString(snap.locale));
      const scenic = snap.challengeModeId === 'scenic';
      const breachView = describeBreachButton({
        breachActive: snap.telemetry.breachActive,
        breachCharge: snap.breachCharge,
        scenic,
      });
      breach.hidden = breachView.hidden;
      crosshair.hidden = scenic;
      breach.disabled = breachView.disabled;
      breach.classList.toggle('is-charging', breachView.state === 'charging');
      breach.classList.toggle('is-ready', breachView.state === 'ready');
      breach.classList.toggle('is-active', breachView.state === 'active');
      writeText(breachLabel, breachButtonLabel(dict, breachView));
      breachFill.style.width = breachView.fillPercent + '%';
      crosshair.classList.toggle('hit', engine.wasRecentHit());
    }
    const message = view === 'ride' ? snap.toastMessage : null;
    toast.hidden = !message;
    writeText(toast, message ?? '');

    if (lastView && lastView !== view && !inXr) {
      const target = view === 'ride' ? hud : (view === 'settings' || view === 'ranking') ? back
        : lastView === 'settings' ? settingsButton : snap.atStation ? start : resume;
      target.focus({ preventScroll: true });
    }
    lastView = view;
    renderOnboarding(dict);
    renderLaunchConfirm(dict);
    refreshSpatialPanels();
  }

  function launchCardSummary(dict: ReturnType<typeof getDictionary>, mode: LaunchDisplayMode): string {
    const snap = engine.getUiSnapshot();
    const modeDescriptor = modes.getMode(snap.challengeModeId);
    const challengeName = snap.locale === 'zh-CN' ? modeDescriptor.name.zh : modeDescriptor.name.en;
    const displayName = mode === 'immersive-vr' ? dict.enterVr : dict.enterMr;
    return [
      dict.trackNames[snap.trackId],
      dict.playMode + ' ' + challengeName,
      dict.display + ' ' + displayName,
    ].join(' · ');
  }

  function renderLaunchConfirm(dict: ReturnType<typeof getDictionary>): void {
    if (launchConfirm.hidden) return;
    const mode: LaunchDisplayMode = launchCardMode ?? (preferredDisplay !== 'screen' ? preferredDisplay : 'immersive-vr');
    writeText(launchConfirmTitle, mode === 'immersive-vr' ? dict.launchConfirmTitleVr : dict.launchConfirmTitleMr);
    writeText(launchConfirmSummary, launchCardSummary(dict, mode));
    writeText(launchConfirmOkLabel, pendingLaunch
      ? dict.launching
      : mode === 'immersive-vr' ? dict.launchConfirmOkVr : dict.launchConfirmOkMr);
    launchConfirmOk.disabled = pendingLaunch;
  }

  function openLaunchConfirm(mode: LaunchDisplayMode): void {
    launchCardMode = mode;
    launchConfirm.hidden = false;
    renderLaunchConfirm(getDictionary(engine.getUiSnapshot().locale));
    launchConfirmOk.focus({ preventScroll: true });
  }

  function closeLaunchConfirm(): void {
    launchConfirm.hidden = true;
    launchCardMode = null;
  }

  function renderOnboarding(dict: ReturnType<typeof getDictionary>): void {
    onboardingRoot.hidden = !onboarding.active;
    if (!onboarding.active) return;
    const stepKey = onboarding.step;
    const art = element<HTMLImageElement>('gesture-art');
    const src = './assets/ride/gestures/' + stepKey + '.svg';
    if (art.getAttribute('src') !== src) art.setAttribute('src', src);
    const titleKey: TextKey = stepKey === 'look' ? 'onboardingStepRouteTitle'
      : stepKey === 'pinch' ? 'onboardingStepStartTitle' : 'onboardingStepAimTitle';
    const textKey: TextKey = stepKey === 'look' ? 'onboardingStepRouteText'
      : stepKey === 'pinch' ? 'onboardingStepStartText' : 'onboardingStepAimText';
    writeText(onboardingStepTitle, dict[titleKey]);
    writeText(onboardingText, dict[textKey]);
    writeText(onboardingNextLabel, onboarding.isLastStep ? dict.onboardingFinish : dict.onboardingNext);
    onboardingPrev.hidden = onboarding.stepIndex === 0;
    onboardingKeys.hidden = stepKey !== 'open';
    writeText(onboardingKeyDrag, dict.onboardingKeyDrag);
    writeText(onboardingKeySpace, '↑ ↓');
    for (const dot of onboardingDots.querySelectorAll<HTMLElement>('.dot')) {
      const index = Number(dot.dataset.step ?? '0');
      dot.classList.toggle('active', index === onboarding.stepIndex);
      dot.setAttribute('aria-current', index === onboarding.stepIndex ? 'step' : 'false');
    }
  }

  function openOnboarding(): void {
    onboarding.start();
    renderOnboarding(getDictionary(engine.getUiSnapshot().locale));
    onboardingNext.focus({ preventScroll: true });
  }

  function closeOnboarding(): void {
    onboarding.finish();
    renderOnboarding(getDictionary(engine.getUiSnapshot().locale));
    start.focus({ preventScroll: true });
    if (deferredLaunch) { openLaunchConfirm(deferredLaunch); deferredLaunch = null; }
  }

  function refresh(): void { render(engine.getUiSnapshot()); }

  function handleBack(): boolean {
    if (!backTarget) return false;
    backTarget.click();
    return true;
  }

  settingsButton.onclick = () => { showingSettings = true; launchNote = undefined; refresh(); };
  back.onclick = () => {
    if (showingRanking) showingRanking = false;
    else showingSettings = false;
    refresh();
    if (showingSettings) element('btn-ranking').focus();
  };
  element('btn-ranking').onclick = () => { showingRanking = true; refresh(); };
  element<HTMLInputElement>('horizon').onchange = event => engine.setHorizonAnchor((event.currentTarget as HTMLInputElement).checked);
  element<HTMLSelectElement>('speed-limit').onchange = event => engine.setSpeedLimit(Number((event.currentTarget as HTMLSelectElement).value));
  element('btn-accelerate').onclick = () => engine.changeDrive(1);
  element('btn-brake').onclick = () => engine.changeDrive(-1);
  for (const choice of trackChoices) {
    choice.onchange = () => {
      if (choice.checked) engine.switchTrack(choice.value as TrackId);
    };
  }
  display.onchange = () => { chooseDisplay = false; preferredDisplay = display.value as DisplayMode; launchNote = undefined; refresh(); };
  language.onchange = () => engine.setLocale(language.value as Locale);
  audio.onchange = () => engine.toggleMute();
  comfort.onchange = () => engine.setComfortMode(comfort.checked ? 'comfort_vignette' : 'full_vr');
  challenge.onchange = () => {
    if (challenge.value === 'mr_cockpit' && !display.options[2].disabled) preferredDisplay = 'immersive-ar';
    engine.setChallengeMode(challenge.value as ChallengeModeId);
  };

  async function performImmersiveLaunch(mode: LaunchDisplayMode): Promise<void> {
    if (pendingLaunch) return;
    launchNote = undefined;
    const snap = engine.getUiSnapshot();
    pendingLaunch = true;
    launchNote = 'launching';
    refresh();
    try {
      const supported = mode === 'immersive-vr' ? snap.vrSupported : snap.arSupported;
      if (supported && await engine.startXrSession(mode)) {
        launchNote = undefined;
      } else if (canOpenBrowser) {
        const comfortMode = mode === 'immersive-ar' ? 'mr_passthrough'
          : snap.comfortMode === 'full_vr' ? 'full_vr' : 'comfort_vignette';
        if (host?.openPicoBrowserForRide) {
          host.openPicoBrowserForRide(snap.trackId, comfortMode, snap.locale, snap.challengeModeId, snap.muted, snap.horizonAnchor, snap.speedLimit);
        } else if (host?.openPicoBrowserWithSettings) {
          host.openPicoBrowserWithSettings(snap.trackId, comfortMode, snap.locale, snap.challengeModeId, snap.muted);
        } else {
          host?.openPicoBrowser?.(snap.trackId, comfortMode, snap.locale);
        }
        launchNote = 'browserLaunch';
      } else {
        launchNote = 'launchFailed';
      }
    } catch {
      launchNote = 'launchFailed';
    } finally {
      pendingLaunch = false;
      refresh();
    }
  }

  start.onclick = () => {
    if (pendingLaunch) return;
    launchNote = undefined;
    const mode = display.value as DisplayMode;
    if (mode === 'screen') {
      engine.setPaused(false);
      return;
    }
    // T15: VR/MR passes through the Web confirmation card first. For the
    // URL handoff the card is already open on load; for the manual flow it
    // summarizes the selected route/mode/display before the session request.
    openLaunchConfirm(mode);
  };

  launchConfirmOk.onclick = () => {
    const mode = launchCardMode;
    if (!mode || pendingLaunch) return;
    closeLaunchConfirm();
    void performImmersiveLaunch(mode);
  };
  launchConfirmCancel.onclick = () => {
    closeLaunchConfirm();
    start.focus({ preventScroll: true });
  };

  pause.onclick = () => engine.setPaused(true);
  resume.onclick = () => engine.setPaused(false);
  element('btn-restart').onclick = () => engine.restartRide();
  returnToStation.onclick = () => { launchNote = undefined; engine.returnToStation(); };
  breach.onclick = () => engine.triggerBreachSlowMo();

  // T23/E-T23: compose the 1600x1000 Tidepost postcard from the lifetime
  // stamp collection and deliver via the A shareImagePng bridge, Web Share or
  // download (the E pipeline picks the channel and reports the outcome).
  let exportingPostcard = false;
  exportPostcardButton.onclick = () => {
    if (exportingPostcard) return;
    const snap = engine.getUiSnapshot();
    const dict = getDictionary(snap.locale);
    exportingPostcard = true;
    exportPostcardButton.disabled = true;
    void (async () => {
      try {
        const progress = collection.getTidepostProgress();
        const data = buildTidepostPostcardData({
          locale: snap.locale,
          collectedIds: progress.collectedIds,
          routeNameZh: getDictionary('zh-CN').trackNames.tidepost,
          routeNameEn: getDictionary('en-US').trackNames.tidepost,
        });
        const result = await exportPostcard({ data });
        collection.recordPostcardExport();
        refreshSpatialPanels(true);
        const message =
          result.via === 'share-cancelled'
            ? dict.postcardShareCancelled
            : result.via === 'download'
              ? dict.postcardBridgeUnavailable
              : dict.postcardExported;
        engine.showToast(message, 2.8);
      } catch {
        engine.showToast(dict.postcardFailed, 2.8);
      } finally {
        exportingPostcard = false;
        exportPostcardButton.disabled = false;
      }
    })();
  };

  // T24/E-T24: carriage photo mode. The pure state machine owns HUD hiding;
  // the engine supplies the post-render frame copy and the shared export
  // pipeline delivers the 1920x1080 PNG through the same bridge/share/download
  // chain as postcards.
  let photoState = initialPhotoModeState;
  let capturingPhoto = false;

  function syncPhotoBar(dict: ReturnType<typeof getDictionary>): void {
    photoBar.hidden = !photoState.active;
    overlay.classList.toggle('photo-mode', photoState.active);
    overlay.classList.toggle('photo-hud-hidden', photoState.active && photoState.hudHidden);
    writeText(photoToggleHudLabel, photoState.hudHidden ? dict.photoShowHud : dict.photoToggleHud);
    engine.setFrameCaptureEnabled(photoState.active);
  }

  function enterPhotoMode(): void {
    photoState = reducePhotoMode(photoState, { type: 'enter' });
    syncPhotoBar(getDictionary(engine.getUiSnapshot().locale));
    photoShutter.focus({ preventScroll: true });
  }

  function exitPhotoMode(): void {
    photoState = reducePhotoMode(photoState, { type: 'exit' });
    syncPhotoBar(getDictionary(engine.getUiSnapshot().locale));
    const snap = engine.getUiSnapshot();
    (snap.telemetry.paused ? photoPauseButton : photoButton).focus({ preventScroll: true });
  }

  async function capturePhoto(): Promise<void> {
    if (capturingPhoto) return;
    const snap = engine.getUiSnapshot();
    const dict = getDictionary(snap.locale);
    capturingPhoto = true;
    photoShutter.disabled = true;
    try {
      const accent = '#' + snap.accentColor.toString(16).padStart(6, '0');
      const result = await captureAndExportPhoto({
        frameSource: { captureFrame: () => engine.captureFrame() },
        meta: {
          locale: snap.locale,
          routeId: snap.trackId,
          routeNameZh: dict.trackNames[snap.trackId],
          routeNameEn: getDictionary('en-US').trackNames[snap.trackId],
          routeAccent: accent,
          capturedAt: new Date(),
          caption: snap.challengeModeLabel,
        },
        onExported: () => collection.recordPhotoExport(),
      });
      engine.showToast(result.ok ? dict.photoCaptured : dict.photoNoFrame, 2.8);
      if (result.ok) refreshSpatialPanels(true);
    } catch {
      engine.showToast(dict.photoFailed, 2.8);
    } finally {
      capturingPhoto = false;
      photoShutter.disabled = false;
    }
  }

  photoButton.onclick = enterPhotoMode;
  photoPauseButton.onclick = enterPhotoMode;
  photoExit.onclick = exitPhotoMode;
  photoToggleHud.onclick = () => {
    photoState = reducePhotoMode(photoState, { type: 'toggle-hud' });
    syncPhotoBar(getDictionary(engine.getUiSnapshot().locale));
  };
  photoShutter.onclick = () => {
    void capturePhoto();
  };

  onboardingNext.onclick = () => {
    const wasLast = onboarding.isLastStep;
    onboarding.next();
    if (wasLast) {
      closeOnboarding();
    } else {
      renderOnboarding(getDictionary(engine.getUiSnapshot().locale));
      onboardingNext.focus({ preventScroll: true });
    }
  };
  onboardingPrev.onclick = () => {
    onboarding.prev();
    renderOnboarding(getDictionary(engine.getUiSnapshot().locale));
    onboardingNext.focus({ preventScroll: true });
  };
  onboardingSkip.onclick = closeOnboarding;
  onboardingRoot.addEventListener('click', (event) => {
    if (event.target === onboardingRoot) closeOnboarding();
  });
  replayGuide.onclick = () => {
    showingSettings = false;
    refresh();
    openOnboarding();
  };

  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.metaKey || event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      if (onboarding.active) {
        event.preventDefault();
        closeOnboarding();
        return;
      }
      if (!launchConfirm.hidden) {
        event.preventDefault();
        closeLaunchConfirm();
        start.focus({ preventScroll: true });
        return;
      }
      if (photoState.active) {
        event.preventDefault();
        exitPhotoMode();
        return;
      }
      // Let the browser close an expanded picker before leaving its settings panel.
      if (event.target instanceof HTMLSelectElement && CSS.supports('selector(select:open)') && event.target.matches(':open')) return;
      if (handleBack()) event.preventDefault();
      return;
    }
    if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
    const snap = engine.getUiSnapshot();
    if (key === 'p' && !snap.atStation && !showingSettings) {
      engine.togglePaused();
      return;
    }
    if (snap.telemetry.paused) return;
    if (key === 'arrowup' || key === 'arrowdown') {
      event.preventDefault();
      engine.changeDrive(key === 'arrowup' ? 1 : -1);
    }
    if (event.code === 'Space') {
      if (event.target instanceof Element && event.target.closest('button')) return;
      event.preventDefault();
      engine.fireCenterShot();
    }
    if (key === 'b') engine.triggerBreachSlowMo();
    if (key === '1') engine.switchTrack(RAINLINE_CITY_TRACK_ID);
    if (key === '2') engine.switchTrack('arcaneCastle');
    if (key === '3') engine.switchTrack('tidepost');
    if (key === 'm') engine.cycleComfortMode();
    if (key === 'c') engine.cycleChallengeMode();
    if (key === 'r') engine.restartRide();
    if (key === 'l') engine.toggleLocale();
  });
  document.addEventListener('visibilitychange', () => {
    const snap = engine.getUiSnapshot();
    // An immersive session has its own visibility even when the browser mirror is hidden.
    if (document.hidden && !pendingLaunch && !snap.telemetry.paused && snap.xrSessionMode === 'none') {
      engine.pauseForSystem();
    }
  });
  window.__NEON_COASTER__ = {
    getSnapshot: () => engine.getUiSnapshot(),
    getDiagnostics: () => engine.getDiagnostics(),
    switchTrack: (id) => engine.switchTrack(id),
    setComfortMode: (mode) => engine.setComfortMode(mode),
    setChallengeMode: (mode) => engine.setChallengeMode(mode),
    setLocale: (locale) => engine.setLocale(locale),
    fireCenterShot: () => engine.fireCenterShot(),
    triggerBreach: () => engine.triggerBreachSlowMo(),
    setPaused: (value) => engine.setPaused(value),
    handleBack,
    restart: () => engine.restartRide(),
  };
  engine.onUiChange(render);
  engine.start();
  if (onboarding.shouldShowOnFirstRun) {
    openOnboarding();
  } else if (deferredLaunch) {
    openLaunchConfirm(deferredLaunch);
    deferredLaunch = null;
  }
}

bootstrap();
