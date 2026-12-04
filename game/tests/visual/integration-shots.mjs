#!/usr/bin/env node
// Integration screenshot sweep for the merged A-E tree (docs/iterate/shots/).
//
// Renders the real built game (game/dist) in headless Chromium + SwiftShader
// and captures only test-fixture / fresh-profile state: no accounts, no
// localStorage data beyond the first-run onboarding dismissal. The script also
// asserts the integrated wiring it screenshots (tidepost-only postcard button,
// photo mode bar). The XR spatial/cockpit panels are captured by their own
// harness suites (spatial-panels-baseline.mjs / cockpit-baseline.mjs) and the
// curated copies live alongside these shots.
//
// Usage (from game/):
//   node tests/visual/integration-shots.mjs              # build game/dist then shoot
//   node tests/visual/integration-shots.mjs --no-build   # reuse game/dist

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  GAME_DIR,
  buildGame,
  startStaticServer,
  launchChromeAndConnect,
  clickSelector,
  savePng,
  parseArgs,
  localStorageInit,
} from './lib/visual.mjs';

const SHOTS_DIR = join(GAME_DIR, '..', 'docs', 'iterate', 'shots');
const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(session, expression) {
  return session.evaluate(expression);
}

async function captureScenario(server, scenario) {
  const url = `http://127.0.0.1:${server.port}/?${scenario.query ?? ''}`;
  const handle = await launchChromeAndConnect({
    width: scenario.width,
    height: scenario.height,
    url,
    initScript: ONBOARDING_DONE_INIT,
  });
  try {
    await sleep(scenario.settleMs ?? 1800);
    if (scenario.steps) {
      for (const step of scenario.steps) {
        if (step.click) {
          await clickSelector(handle.session, step.click);
          await sleep(step.waitMs ?? 700);
        }
        if (step.eval) {
          await evaluate(handle.session, step.eval);
          await sleep(step.waitMs ?? 200);
        }
      }
    }
    if (scenario.assert) {
      const ok = await evaluate(handle.session, scenario.assert);
      if (!ok) throw new Error(`Scenario ${scenario.name} state assertion failed: ${scenario.assert}`);
    }
    const outPath = join(SHOTS_DIR, scenario.file);
    await savePng(handle.session, outPath);
    console.log(`[integration-shots] wrote ${scenario.file}`);
  } finally {
    await handle.close();
  }
}

const SCENARIOS = [
  {
    name: 'station-rainline-zh',
    file: '01-station-rainline-zh-1280x720.png',
    width: 1280, height: 720,
    query: 'lang=zh-CN',
    settleMs: 2600,
    assert: `!document.getElementById('station-controls').hidden && document.querySelector('input[name=track][value=rainlineCity]').checked`,
  },
  {
    name: 'station-rainline-en',
    file: '02-station-rainline-en-390x844.png',
    width: 390, height: 844,
    query: 'lang=en-US',
    settleMs: 2200,
    assert: `document.documentElement.lang === 'en-US'`,
  },
  {
    name: 'pause-tidepost-collect-zh',
    file: '03-pause-tidepost-collect-zh-390x844.png',
    width: 390, height: 844,
    query: 'lang=zh-CN&track=tidepost',
    settleMs: 2200,
    steps: [
      { click: '#btn-board', waitMs: 2200 },
      { click: '#btn-pause', waitMs: 800 },
    ],
    assert: `!document.getElementById('pause-controls').hidden
      && !document.getElementById('btn-export-postcard').hidden
      && !document.getElementById('btn-photo-pause').hidden
      && document.getElementById('btn-export-postcard').textContent.includes('明信片')`,
  },
  {
    name: 'photo-mode-bar-zh',
    file: '04-photo-mode-bar-zh-390x844.png',
    width: 390, height: 844,
    query: 'lang=zh-CN&track=tidepost',
    settleMs: 2200,
    steps: [
      { click: '#btn-board', waitMs: 2200 },
      { click: '#btn-pause', waitMs: 800 },
      { click: '#btn-photo-pause', waitMs: 900 },
    ],
    assert: `!document.getElementById('photo-bar').hidden
      && document.getElementById('overlay-root').classList.contains('photo-mode')
      && !document.getElementById('btn-photo-shutter').disabled`,
  },
  {
    name: 'pause-rainline-actions-en',
    file: '05-pause-rainline-actions-en-390x844.png',
    width: 390, height: 844,
    query: 'lang=en-US&track=rainlineCity',
    settleMs: 2200,
    steps: [
      { click: '#btn-board', waitMs: 2200 },
      { click: '#btn-pause', waitMs: 800 },
    ],
    assert: `!document.getElementById('pause-controls').hidden
      && document.getElementById('btn-export-postcard').hidden
      && !document.getElementById('btn-photo-pause').hidden`,
  },
  {
    name: 'launch-confirm-mr-zh',
    file: '06-launch-confirm-mr-zh-390x844.png',
    width: 390, height: 844,
    query: 'lang=zh-CN&display=immersive-ar&track=tidepost',
    settleMs: 1800,
    assert: `!document.getElementById('launch-confirm').hidden
      && document.getElementById('launch-confirm-title').textContent.includes('MR')`,
  },
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.flags.has('no-build')) {
    console.log('[integration-shots] building game/dist …');
    await buildGame({ log: false });
  }
  mkdirSync(SHOTS_DIR, { recursive: true });
  const server = await startStaticServer();
  try {
    for (const scenario of SCENARIOS) {
      await captureScenario(server, scenario);
    }
  } finally {
    await server.close();
  }
  console.log(`[integration-shots] ${SCENARIOS.length} shots in ${SHOTS_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
