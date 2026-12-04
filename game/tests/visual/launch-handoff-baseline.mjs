#!/usr/bin/env node
// T15 visual + flow baseline: the APK WebView -> external PICO browser
// handoff must not require a second Start click. A handoff URL carrying
// track/mode/lang/display/challenge/muted auto-selects everything and opens
// the one-tap Web confirmation card; its OK button is the WebXR gesture.
//
// Usage (from game/):
//   node tests/visual/launch-handoff-baseline.mjs              # build, capture, assert, diff
//   node tests/visual/launch-handoff-baseline.mjs --update   # (re)write baselines/launch/
//   node tests/visual/launch-handoff-baseline.mjs --no-build  # reuse game/dist
//
// Headless Chrome has no WebXR device and no Android host bridge, so the OK
// path is asserted to run the launch routine and land on the launchFailed
// guidance; the real headset session request / one-tap handoff is folded
// into T07 device acceptance (marked 真机待验).

import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  VISUAL_DIR,
  buildGame,
  startStaticServer,
  launchChromeAndConnect,
  clickSelector,
  savePng,
  diffPng,
  parseArgs,
  writeJson,
  localStorageInit,
  PIXEL_GATE,
} from './lib/visual.mjs';

const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'launch');
const OUT_DIR = join(VISUAL_DIR, 'out', 'launch');

const COLLECT_CARD = `(() => {
  const card = document.getElementById('launch-confirm');
  const title = document.getElementById('launch-confirm-title');
  const summary = document.getElementById('launch-confirm-summary');
  const ok = document.getElementById('launch-confirm-ok');
  const okLabel = document.getElementById('launch-confirm-ok-label');
  const hint = document.getElementById('launch-confirm-hint');
  const status = document.getElementById('launch-status');
  const r = ok.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const snap = window.__NEON_COASTER__ ? window.__NEON_COASTER__.getSnapshot() : null;
  const cr = card.getBoundingClientRect();
  const box = document.querySelector('.launch-confirm-card').getBoundingClientRect();
  return {
    cardHidden: card.hidden,
    cardRect: { x: cr.x, y: cr.y, w: cr.width, h: cr.height, top: cr.top, bottom: cr.bottom },
    boxRect: { x: box.x, y: box.y, w: box.width, h: box.height, top: box.top, bottom: box.bottom, left: box.left, right: box.right },
    title: title.textContent,
    summary: summary.textContent,
    okLabel: okLabel.textContent,
    hint: hint.textContent,
    okRect: { x: r.x, y: r.y, w: r.width, h: r.height },
    okHitTag: hit ? (hit.id || hit.tagName) : null,
    okHitOnButton: Boolean(hit && typeof hit.closest === 'function' && hit.closest('#launch-confirm-ok')),
    statusHidden: status.hidden,
    statusText: status.textContent,
    onboardingHidden: document.getElementById('onboarding').hidden,
    snap: snap ? {
      trackId: snap.trackId, locale: snap.locale, challengeModeId: snap.challengeModeId,
      muted: snap.muted, xrSessionMode: snap.xrSessionMode, atStation: snap.atStation,
      vrSupported: snap.vrSupported, arSupported: snap.arSupported, xrSupportKnown: snap.xrSupportKnown,
    } : null,
  };
})()`;

const COLLECT_AFTER_OK = `(() => {
  const card = document.getElementById('launch-confirm');
  const status = document.getElementById('launch-status');
  const snap = window.__NEON_COASTER__ ? window.__NEON_COASTER__.getSnapshot() : null;
  return {
    cardHidden: card.hidden,
    statusHidden: status.hidden,
    statusText: status.textContent,
    xrSessionMode: snap ? snap.xrSessionMode : null,
  };
})()`;

const SCENARIOS = [
  {
    name: 'launch-handoff-en-vr',
    url: '?track=tidepost&mode=comfort_vignette&lang=en-US&display=immersive-vr&challenge=arcade&muted=1&horizon=1&limit=45&guide=done',
    gated: true,
    locale: 'en-US',
    width: 320,
    height: 568,
    expect: {
      title: 'Ready for Immersive VR',
      okLabel: 'Enter Immersive VR',
      summaryParts: ['Tidepost Run', 'Arcade Combo', 'Immersive VR'],
      snap: { trackId: 'tidepost', locale: 'en-US', challengeModeId: 'arcade', muted: true },
      action: 'ok',
    },
  },
  {
    name: 'launch-handoff-zh-mr',
    url: '?track=arcaneCastle&mode=mr_passthrough&lang=zh-CN&display=immersive-ar&challenge=scenic&muted=0',
    gated: true,
    locale: 'zh-CN',
    expect: {
      title: '准备进入透视 MR',
      okLabel: '进入透视 MR',
      summaryParts: ['魔导城堡', '静谧观光', '透视 MR'],
      snap: { trackId: 'arcaneCastle', locale: 'zh-CN', challengeModeId: 'scenic', muted: false },
      action: 'cancel',
    },
  },
  {
    name: 'launch-plain-station',
    url: '?lang=en-US',
    gated: false,
    locale: 'en-US',
    expect: { cardHidden: true, onboardingHidden: true, atStation: true },
  },
];

function addAssertion(report, scenario, name, pass, detail) {
  report.assertions.push({ scenario: scenario.name, name, pass: Boolean(pass), detail: detail ?? null });
  if (!pass) {
    report.failures++;
    console.error(`  ASSERT FAIL [${scenario.name}] ${name} ${JSON.stringify(detail ?? '')}`);
  } else {
    console.log(`  assert ${name} PASS`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  mkdirSync(BASELINE_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });

  if (!noBuild) {
    console.log('[launch-handoff-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.port}/`;
  const health = await fetch(`${baseUrl}index.html`);
  if (!health.ok || !(await health.text()).includes('id="app"')) {
    await server.close();
    throw new Error(`Static server did not serve game/dist/index.html (HTTP ${health.status})`);
  }

  const report = { task: 'T15', generatedAt: new Date().toISOString(), scenarios: [], assertions: [], diffs: [], failures: 0 };
  let failures = 0;

  try {
    for (const scenario of SCENARIOS) {
      console.log(`[launch-handoff-baseline] ${scenario.name}`);
      const handle = await launchChromeAndConnect({
        width: scenario.width ?? 390,
        height: scenario.height ?? 844,
        url: `${baseUrl}${scenario.url}`,
        initScript: scenario.url.includes('guide=done') ? undefined : ONBOARDING_DONE_INIT,
      });
      let card = null;
      let after = null;
      try {
        card = await handle.session.evaluate(COLLECT_CARD);
        if (scenario.url.includes('guide=done')) {
          const snap = await handle.session.evaluate('window.__NEON_COASTER__.getSnapshot()');
          addAssertion(report, scenario, 'host-guide-and-comfort-carry-over', card.onboardingHidden && !card.cardHidden && snap.horizonAnchor && snap.speedLimit === 45, card);
        }
        report.scenarios.push({ name: scenario.name, card });

        if (scenario.expect.cardHidden) {
          addAssertion(report, scenario, 'confirm-card-stays-hidden-without-intent', card.cardHidden === true, card);
          addAssertion(report, scenario, 'onboarding-suppressed-by-storage', card.onboardingHidden === true, card);
          addAssertion(report, scenario, 'snapshot-at-station', card.snap?.atStation === true, card.snap);
        } else {
          addAssertion(report, scenario, 'confirm-card-visible', card.cardHidden === false && card.cardRect.w > 0, card.cardRect);
          addAssertion(report, scenario, 'confirm-card-fits-viewport',
            card.boxRect.top >= -0.5 && card.boxRect.bottom <= (scenario.height ?? 844) + 0.5
              && card.boxRect.right <= (scenario.width ?? 390) + 0.5 && card.boxRect.left >= -0.5,
            { boxRect: card.boxRect, viewport: { w: scenario.width ?? 390, h: scenario.height ?? 844 } });
          addAssertion(report, scenario, 'card-title-localized', card.title === scenario.expect.title, { actual: card.title });
          addAssertion(report, scenario, 'ok-label-localized', card.okLabel === scenario.expect.okLabel, { actual: card.okLabel });
          for (const part of scenario.expect.summaryParts) {
            addAssertion(report, scenario, `summary-contains:${part}`, card.summary.includes(part), { summary: card.summary });
          }
          for (const [key, value] of Object.entries(scenario.expect.snap)) {
            addAssertion(report, scenario, `snapshot-${key}`, card.snap?.[key] === value, { actual: card.snap?.[key], expected: value });
          }
          addAssertion(report, scenario, 'ok-button-receives-pointer-hit', card.okHitOnButton === true, { hitTag: card.okHitTag, rect: card.okRect });

          const baselinePath = join(BASELINE_DIR, `${scenario.name}.png`);
          const evidencePath = join(OUT_DIR, `${scenario.name}.png`);
          if (scenario.gated) {
            const png = await savePng(handle.session, update ? baselinePath : evidencePath);
            if (!update && existsSync(baselinePath)) {
              const diff = diffPng(readFileSync(baselinePath), png);
              const pass = diff.changedRatio <= PIXEL_GATE.maxChangedRatio && diff.meanChannelDelta < PIXEL_GATE.maxMeanDelta;
              if (!pass) failures++;
              report.diffs.push({ scenario: scenario.name, ...diff, pass });
              console.log(`  diff vs baseline changed=${(diff.changedRatio * 100).toFixed(3)}% meanΔ=${diff.meanChannelDelta.toFixed(2)} ${pass ? 'PASS' : 'FAIL'}`);
            }
          } else {
            await savePng(handle.session, evidencePath);
          }

          if (scenario.expect.action === 'ok') {
            await clickSelector(handle.session, '#launch-confirm-ok');
            await new Promise((r) => setTimeout(r, 700));
            after = await handle.session.evaluate(COLLECT_AFTER_OK);
            report.scenarios[report.scenarios.length - 1].afterOk = after;
            addAssertion(report, scenario, 'card-closes-after-confirm', after.cardHidden === true, after);
            // Headless has no XR device and no Android bridge: the launch
            // routine must run and surface the failure guidance instead of
            // silently doing nothing.
            addAssertion(report, scenario, 'launch-routine-surfaces-status',
              after.statusHidden === false && after.statusText.length > 0, after);
            addAssertion(report, scenario, 'headless-fallback-copy',
              /could not start|未能开始/.test(after.statusText), { statusText: after.statusText });
          } else if (scenario.expect.action === 'cancel') {
            await clickSelector(handle.session, '#launch-confirm-cancel');
            await new Promise((r) => setTimeout(r, 250));
            after = await handle.session.evaluate(COLLECT_AFTER_OK);
            report.scenarios[report.scenarios.length - 1].afterCancel = after;
            addAssertion(report, scenario, 'card-closes-after-cancel', after.cardHidden === true, after);
          }
        }
      } finally {
        await handle.close();
      }
    }
  } finally {
    await server.close();
  }

  failures += report.failures;
  await writeJson(join(OUT_DIR, 'launch-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'launch-report.json'), report);
  console.log(`[launch-handoff-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${OUT_DIR}`);
  if (failures > 0) {
    console.error(`[launch-handoff-baseline] ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('[launch-handoff-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
