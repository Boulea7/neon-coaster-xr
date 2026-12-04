#!/usr/bin/env node
// T14 cockpit panel redesign: headless Three.js harness screenshots of the
// real CockpitHud3D class (two-level layout, hover/press states, bilingual)
// plus ray-free design-coordinate interaction checks that exercise
// hitTestUv -> handleSelection exactly as the engine seam will route them.
//
// Usage (from game/):
//   node tests/visual/cockpit-baseline.mjs              # bundle harness, capture, assert, diff
//   node tests/visual/cockpit-baseline.mjs --update    # (re)write baselines/cockpit/
//   node tests/visual/cockpit-baseline.mjs --no-build  # reuse tests/visual/out/harness
//
// Real controller ray hitability under high-speed sway and on-device glass
// look are folded into T07 (真机待验).

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  VISUAL_DIR,
  GAME_DIR,
  startStaticServer,
  launchChromeAndConnect,
  savePng,
  diffPng,
  parseArgs,
  writeJson,
  PIXEL_GATE,
} from './lib/visual.mjs';

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'cockpit');
const OUT_DIR = join(VISUAL_DIR, 'out', 'cockpit');
const HARNESS_DIR = join(VISUAL_DIR, 'out', 'harness');
const HARNESS_URL_PATH = '/cockpit.html';

const SCENARIOS = [
  { name: 'cockpit-paused-zh', scenario: 'paused-zh' },
  { name: 'cockpit-paused-en-hover-resume', scenario: 'paused-en-hover-resume' },
  { name: 'cockpit-settings-zh', scenario: 'settings-zh' },
  { name: 'cockpit-settings-en', scenario: 'settings-en' },
  { name: 'cockpit-riding-zh', scenario: 'riding-zh' },
  { name: 'cockpit-riding-en-breach-charging', scenario: 'riding-en-breach-charging' },
];

function buildHarness() {
  return new Promise((resolvePromise, reject) => {
    const viteBin = join(GAME_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
    const config = join(VISUAL_DIR, 'vite.harness.config.mjs');
    const child = spawn(process.execPath, [viteBin, 'build', '--config', config], {
      cwd: GAME_DIR,
      stdio: 'inherit',
      env: process.env,
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`harness vite build exited with ${code}`));
    });
  });
}

function addAssertion(report, name, pass, detail) {
  report.assertions.push({ name, pass: Boolean(pass), detail: detail ?? null });
  if (!pass) {
    report.failures++;
    console.error(`  ASSERT FAIL ${name} ${JSON.stringify(detail ?? '')}`);
  } else {
    console.log(`  assert ${name} PASS`);
  }
}

async function waitForHarness(session, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await session.evaluate('Boolean(window.__COCKPIT_HARNESS__ && window.__COCKPIT_HARNESS__.ready)').catch(() => false);
    if (ready) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Cockpit harness did not become ready');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  mkdirSync(BASELINE_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });

  if (!noBuild) {
    console.log('[cockpit-baseline] bundling inspection harness …');
    await buildHarness();
  }
  if (!existsSync(join(HARNESS_DIR, 'cockpit.html'))) {
    throw new Error(`Harness build missing at ${HARNESS_DIR}/cockpit.html (run without --no-build)`);
  }
  const server = await startStaticServer(HARNESS_DIR);
  const baseUrl = `http://127.0.0.1:${server.port}`;

  const report = { task: 'T14/T22', generatedAt: new Date().toISOString(), shots: [], assertions: [], diffs: [], failures: 0 };
  let failures = 0;

  try {
    for (const scenario of SCENARIOS) {
      console.log(`[cockpit-baseline] capture ${scenario.name}`);
      const handle = await launchChromeAndConnect({
        width: 1280, height: 720, url: baseUrl + HARNESS_URL_PATH, waitForApp: false,
      });
      try {
        await waitForHarness(handle.session);
        await handle.session.evaluate(`window.__COCKPIT_HARNESS__.scenario(${JSON.stringify(scenario.scenario)})`);
        await new Promise((r) => setTimeout(r, 350));

        const layout = await handle.session.evaluate('window.__COCKPIT_HARNESS__.layout()');
        report.shots.push({ name: scenario.name, page: layout.page, hitCount: layout.hits.length, hits: layout.hits });

        const png = await savePng(handle.session, join(update ? BASELINE_DIR : OUT_DIR, `${scenario.name}.png`));
        if (!update) {
          const baselinePath = join(BASELINE_DIR, `${scenario.name}.png`);
          if (existsSync(baselinePath)) {
            const diff = diffPng(readFileSync(baselinePath), png);
            const pass = diff.changedRatio <= PIXEL_GATE.maxChangedRatio && diff.meanChannelDelta < PIXEL_GATE.maxMeanDelta;
            if (!pass) failures++;
            report.diffs.push({ shot: scenario.name, ...diff, pass });
            console.log(`  diff vs baseline changed=${(diff.changedRatio * 100).toFixed(3)}% meanΔ=${diff.meanChannelDelta.toFixed(2)} ${pass ? 'PASS' : 'FAIL'}`);
          }
        }

        if (scenario.name === 'cockpit-paused-zh') {
          // Structural assertions on the pristine paused-main layout.
          addAssertion(report, 'paused-main-page', layout.page === 'main', layout.page);
          addAssertion(report, 'paused-main-hit-count-5', layout.hits.length === 5, layout.hits.map((h) => h.action));
          const primaries = layout.hits.filter((h) => h.kind === 'primary').map((h) => h.action).sort();
          addAssertion(report, 'paused-three-primary-actions',
            JSON.stringify(primaries) === JSON.stringify(['restart', 'return_station', 'toggle_pause']), primaries);
          const navActions = layout.hits.filter((h) => h.kind === 'nav').map((h) => h.action).sort();
          addAssertion(report, 'paused-two-nav-entries',
            JSON.stringify(navActions) === JSON.stringify(['open_settings', 'open_spatial']), navActions);

          // Design-coordinate ray/UV equivalent of controller hits.
          // T22 nav pills: settings center (350,338), spatial center (674,338).
          const picks = await handle.session.evaluate(`(() => {
            const h = window.__COCKPIT_HARNESS__;
            return {
              resume: h.pickDesign(188, 192),
              restart: h.pickDesign(512, 192),
              station: h.pickDesign(836, 192),
              settings: h.pickDesign(350, 338),
              spatial: h.pickDesign(674, 338),
              outside: h.pickDesign(10, 10),
            };
          })()`);
          addAssertion(report, 'pick-resume-center', picks.resume === 'toggle_pause', picks);
          addAssertion(report, 'pick-restart-center', picks.restart === 'restart', picks);
          addAssertion(report, 'pick-station-center', picks.station === 'return_station', picks);
          addAssertion(report, 'pick-settings-entry', picks.settings === 'open_settings', picks);
          addAssertion(report, 'pick-spatial-entry', picks.spatial === 'open_spatial', picks);
          addAssertion(report, 'pick-outside-null', picks.outside === null, picks);

          // Activate the settings entry through the same selection API the B seam calls.
          const nav = await handle.session.evaluate(`window.__COCKPIT_HARNESS__.activateDesign(350, 338)`);
          addAssertion(report, 'activate-settings-nav', nav === 'open_settings', nav);
          const settingsLayout = await handle.session.evaluate('window.__COCKPIT_HARNESS__.layout()');
          addAssertion(report, 'settings-page-opened', settingsLayout.page === 'settings' && settingsLayout.hits.length === 8,
            { page: settingsLayout.page, actions: settingsLayout.hits.map((h) => h.action) });

          const rowPicks = await handle.session.evaluate(`(() => {
            const h = window.__COCKPIT_HARNESS__;
            return {
              comfort: h.pickDesign(256, 118),
              horizon: h.pickDesign(750, 118),
              limit: h.pickDesign(256, 198),
              challenge: h.pickDesign(750, 198),
              track: h.pickDesign(256, 278),
              audio: h.pickDesign(750, 278),
              lang: h.pickDesign(256, 358),
              back: h.pickDesign(120, 43),
            };
          })()`);
          addAssertion(report, 'comfort-options', rowPicks.horizon === 'toggle_horizon' && rowPicks.limit === 'cycle_limit', rowPicks);
          addAssertion(report, 'settings-row-comfort', rowPicks.comfort === 'cycle_comfort', rowPicks);
          addAssertion(report, 'settings-row-challenge', rowPicks.challenge === 'cycle_challenge', rowPicks);
          addAssertion(report, 'settings-row-track', rowPicks.track === 'toggle_track', rowPicks);
          addAssertion(report, 'settings-row-audio', rowPicks.audio === 'toggle_audio', rowPicks);
          addAssertion(report, 'settings-row-lang', rowPicks.lang === 'toggle_lang', rowPicks);
          addAssertion(report, 'settings-back-target', rowPicks.back === 'close_settings', rowPicks);

          const backNav = await handle.session.evaluate(`window.__COCKPIT_HARNESS__.activateDesign(120, 43)`);
          addAssertion(report, 'activate-back-nav', backNav === 'close_settings', backNav);
          const mainAgain = await handle.session.evaluate('window.__COCKPIT_HARNESS__.layout()');
          addAssertion(report, 'back-returns-to-main', mainAgain.page === 'main' && mainAgain.hits.length === 5, mainAgain.page);

          // T22: the second nav pill opens the spatial deck through the same
          // handleSelection path; the deck starts on the leaderboard tab and
          // owns exactly three panel meshes (one visible at a time).
          const spatialNav = await handle.session.evaluate(`window.__COCKPIT_HARNESS__.activateDesign(674, 338)`);
          addAssertion(report, 'activate-spatial-entry', spatialNav === 'open_spatial', spatialNav);
          const deckState = await handle.session.evaluate('window.__COCKPIT_HARNESS__.spatialState()');
          addAssertion(report, 'spatial-deck-opens-leaderboard',
            deckState.activeId === 'leaderboard' && deckState.meshCount === 3 && deckState.visiblePanels.length === 1,
            deckState);
          await handle.session.evaluate(`window.__COCKPIT_HARNESS__.spatialClose()`);
          const deckClosed = await handle.session.evaluate('window.__COCKPIT_HARNESS__.spatialState()');
          addAssertion(report, 'spatial-deck-closes', deckClosed.activeId === null && deckClosed.visiblePanels.length === 0, deckClosed);

          // Transient press feedback frame (evidence only, not pixel-gated).
          await handle.session.evaluate(`window.__COCKPIT_HARNESS__.press('restart')`);
          await savePng(handle.session, join(OUT_DIR, 'cockpit-press-restart.png'));
        }

        if (scenario.name === 'cockpit-settings-zh') {
          addAssertion(report, 'settings-zh-layout', layout.page === 'settings' && layout.hits.length === 8,
            { page: layout.page, actions: layout.hits.map((h) => h.action) });
        }
        if (scenario.name === 'cockpit-riding-zh') {
          const actions = layout.hits.map((h) => h.action).sort();
          addAssertion(report, 'riding-layout-pause-breach',
            JSON.stringify(actions) === JSON.stringify(['accelerate', 'brake', 'toggle_pause', 'trigger_breach']), actions);
        }
      } finally {
        await handle.close();
      }
    }
  } finally {
    await server.close();
  }

  failures += report.failures;
  await writeJson(join(OUT_DIR, 'cockpit-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'cockpit-report.json'), report);
  console.log(`[cockpit-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${OUT_DIR}`);
  if (failures > 0) {
    console.error(`[cockpit-baseline] ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('[cockpit-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
