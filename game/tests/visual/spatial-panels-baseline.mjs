#!/usr/bin/env node
// T22 spatial panels: headless Three.js harness screenshots of the real
// SpatialPanelDeck (leaderboard / title wall / route map, zh/en, empty state,
// hover) plus real Raycaster/UV interaction checks through the same
// deck.pick(ray) -> deck.activate(control) seam the B engine patch routes
// controller rays into (C-T22 contract).
//
// Usage (from game/):
//   node tests/visual/spatial-panels-baseline.mjs              # bundle, capture, assert, diff
//   node tests/visual/spatial-panels-baseline.mjs --update    # (re)write baselines/spatial/
//   node tests/visual/spatial-panels-baseline.mjs --no-build  # reuse tests/visual/out/harness
//
// On-device multi-panel placement, controller ray stability and draw-call
// budget inside the full coaster scene are folded into T07 (真机待验); the
// unit tests cover the pure layout/render core and worlds.test.ts guards the
// engine-level draw-call budget.

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  VISUAL_DIR,
  GAME_DIR,
  startStaticServer,
  launchChromeAndConnect,
  savePng,
  decodePng,
  diffPng,
  parseArgs,
  writeJson,
  PIXEL_GATE,
} from './lib/visual.mjs';

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'spatial');
const OUT_DIR = join(VISUAL_DIR, 'out', 'spatial');
const HARNESS_DIR = join(VISUAL_DIR, 'out', 'harness');
const HARNESS_URL_PATH = '/spatial.html';
const VIEW_W = 900;
const VIEW_H = 1200;

const SCENARIOS = [
  { name: 'spatial-leaderboard-zh', scenario: 'leaderboard-zh', active: 'leaderboard', interactive: true },
  { name: 'spatial-titles-zh', scenario: 'titles-zh', active: 'titles' },
  { name: 'spatial-routes-zh', scenario: 'routes-zh', active: 'routes' },
  { name: 'spatial-leaderboard-en', scenario: 'leaderboard-en', active: 'leaderboard' },
  { name: 'spatial-empty-zh', scenario: 'empty-zh', active: 'leaderboard' },
  { name: 'spatial-routes-hover-tab', scenario: 'routes-zh-hover-tab', active: 'routes', hover: 'tab-titles' },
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
    const ready = await session.evaluate('Boolean(window.__SPATIAL_HARNESS__ && window.__SPATIAL_HARNESS__.ready)').catch(() => false);
    if (ready) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Spatial harness did not become ready');
}

/** Coarse content signature: the panel is a near-white glass body with dark ink. */
function panelSignature(png) {
  const img = decodePng(png);
  const channels = img.channels;
  let light = 0;
  let dark = 0;
  let total = 0;
  for (let i = 0; i < img.data.length; i += channels) {
    const r = img.data[i];
    const g = img.data[i + 1];
    const b = img.data[i + 2];
    total++;
    if (r > 200 && g > 205 && b > 210) light++;
    if (r < 90 && g < 95 && b < 105) dark++;
  }
  return {
    width: img.width,
    height: img.height,
    lightRatio: Number((light / total).toFixed(4)),
    darkRatio: Number((dark / total).toFixed(4)),
  };
}

async function runInteractionBlock(session, report) {
  // Real ray/UV picks at the documented 768x960 design centers.
  const picks = await session.evaluate(`(() => {
    const h = window.__SPATIAL_HARNESS__;
    return {
      close: h.pickDesign(696, 64),
      tabLeaderboard: h.pickDesign(148, 170),
      tabTitles: h.pickDesign(384, 170),
      tabRoutes: h.pickDesign(620, 170),
      miss: h.pickDesign(400, 600),
    };
  })()`);
  const isControl = (pick, control) => Boolean(pick && pick.panelId === 'leaderboard' && pick.control === control);
  addAssertion(report, 'ray-pick-close', isControl(picks.close, 'close'), picks.close);
  addAssertion(report, 'ray-pick-tab-leaderboard', isControl(picks.tabLeaderboard, 'tab-leaderboard'), picks.tabLeaderboard);
  addAssertion(report, 'ray-pick-tab-titles', isControl(picks.tabTitles, 'tab-titles'), picks.tabTitles);
  addAssertion(report, 'ray-pick-tab-routes', isControl(picks.tabRoutes, 'tab-routes'), picks.tabRoutes);
  addAssertion(report, 'ray-pick-miss-null', picks.miss === null, picks.miss);

  const hovered = await session.evaluate(`window.__SPATIAL_HARNESS__.hoverDesign(620, 170)`);
  const hoverState = await session.evaluate('window.__SPATIAL_HARNESS__.state()');
  addAssertion(report, 'hover-tab-routes', hovered === 'tab-routes' && hoverState.hoverControl === 'tab-routes',
    { hovered, hoverControl: hoverState.hoverControl });

  // Select the routes tab through activate(); the deck switches active panel.
  const clickRoutes = await session.evaluate(`window.__SPATIAL_HARNESS__.clickDesign(620, 170)`);
  const afterRoutes = await session.evaluate('window.__SPATIAL_HARNESS__.state()');
  addAssertion(report, 'click-tab-routes-switches',
    clickRoutes.activation?.type === 'tab' && clickRoutes.activation.panel === 'routes' && afterRoutes.activeId === 'routes',
    { clickRoutes, activeId: afterRoutes.activeId });
  await savePng(session, join(OUT_DIR, 'spatial-after-tab-routes.png'));

  // Tab geometry is shared across panels; click the titles tab on the routes page.
  const clickTitles = await session.evaluate(`window.__SPATIAL_HARNESS__.clickDesign(384, 170)`);
  const afterTitles = await session.evaluate('window.__SPATIAL_HARNESS__.state()');
  addAssertion(report, 'click-tab-titles-switches',
    clickTitles.activation?.type === 'tab' && clickTitles.activation.panel === 'titles' && afterTitles.activeId === 'titles',
    { clickTitles, activeId: afterTitles.activeId });

  // Close button dismisses the whole deck and hides every panel mesh.
  const clickClose = await session.evaluate(`window.__SPATIAL_HARNESS__.clickDesign(696, 64)`);
  const afterClose = await session.evaluate('window.__SPATIAL_HARNESS__.state()');
  addAssertion(report, 'click-close-dismisses',
    clickClose.activation?.type === 'close' && afterClose.activeId === null && afterClose.visiblePanels.length === 0,
    { clickClose, state: afterClose });

  // Slot placement offsets (left/center/right) in deck-local metres.
  const slots = await session.evaluate(`(() => {
    const h = window.__SPATIAL_HARNESS__;
    h.scenario('leaderboard-zh');
    h.setSlot('left');
    const left = h.state().activePosition.x;
    h.setSlot('right');
    const right = h.state().activePosition.x;
    h.setSlot('center');
    const center = h.state().activePosition.x;
    return { left, right, center };
  })()`);
  addAssertion(report, 'slot-placement-offsets',
    Math.abs(slots.left + 0.62) < 1e-6 && Math.abs(slots.right - 0.62) < 1e-6 && Math.abs(slots.center) < 1e-6, slots);

  // Panels are a pause surface: resuming the ride dismisses them; paused keeps them.
  const ride = await session.evaluate(`(() => {
    const h = window.__SPATIAL_HARNESS__;
    h.scenario('leaderboard-zh');
    h.syncPaused(false);
    const closedByResume = h.state().activeId;
    h.scenario('leaderboard-zh');
    h.syncPaused(true);
    const staysWhenPaused = h.state().activeId;
    return { closedByResume, staysWhenPaused };
  })()`);
  addAssertion(report, 'ride-resume-dismisses-deck',
    ride.closedByResume === null && ride.staysWhenPaused === 'leaderboard', ride);

  // Deck-only scene renders exactly the one visible panel mesh.
  const drawCalls = await session.evaluate('window.__SPATIAL_HARNESS__.drawCalls()');
  addAssertion(report, 'deck-draw-calls-bounded', Number.isInteger(drawCalls) && drawCalls >= 1 && drawCalls <= 2, drawCalls);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  mkdirSync(BASELINE_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });

  if (!noBuild) {
    console.log('[spatial-baseline] bundling inspection harness …');
    await buildHarness();
  }
  if (!existsSync(join(HARNESS_DIR, 'spatial.html'))) {
    throw new Error(`Harness build missing at ${HARNESS_DIR}/spatial.html (run without --no-build)`);
  }
  const server = await startStaticServer(HARNESS_DIR);
  const baseUrl = `http://127.0.0.1:${server.port}`;

  const report = { task: 'T22', generatedAt: new Date().toISOString(), shots: [], assertions: [], diffs: [], signatures: [], failures: 0 };
  let failures = 0;

  try {
    for (const scenario of SCENARIOS) {
      console.log(`[spatial-baseline] capture ${scenario.name}`);
      const handle = await launchChromeAndConnect({
        width: scenario.width ?? VIEW_W,
        height: scenario.height ?? VIEW_H,
        url: baseUrl + HARNESS_URL_PATH,
        waitForApp: false,
      });
      try {
        await waitForHarness(handle.session);
        await handle.session.evaluate(`window.__SPATIAL_HARNESS__.scenario(${JSON.stringify(scenario.scenario)})`);
        await new Promise((r) => setTimeout(r, 400));

        const state = await handle.session.evaluate('window.__SPATIAL_HARNESS__.state()');
        report.shots.push({ name: scenario.name, scenario: scenario.scenario, state });
        addAssertion(report, `scenario-active-${scenario.name}`, state.activeId === scenario.active, state);
        if (scenario.hover) {
          addAssertion(report, `scenario-hover-${scenario.name}`, state.hoverControl === scenario.hover, state.hoverControl);
        }
        addAssertion(report, `deck-mesh-count-${scenario.name}`, state.meshCount === 3, state.meshCount);

        const png = await savePng(handle.session, join(update ? BASELINE_DIR : OUT_DIR, `${scenario.name}.png`));
        const signature = panelSignature(png);
        report.signatures.push({ shot: scenario.name, ...signature });
        if (scenario.name === 'spatial-leaderboard-zh') {
          addAssertion(report, 'leaderboard-pixel-content',
            signature.width === VIEW_W && signature.height === VIEW_H
              && signature.lightRatio >= 0.25 && signature.darkRatio >= 0.002,
            signature);
        }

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

        if (scenario.interactive) {
          await runInteractionBlock(handle.session, report);
        }
      } finally {
        await handle.close();
      }
    }
  } finally {
    await server.close();
  }

  failures += report.failures;
  await writeJson(join(OUT_DIR, 'spatial-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'spatial-report.json'), report);
  console.log(`[spatial-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${OUT_DIR}`);
  if (failures > 0) {
    console.error(`[spatial-baseline] ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('[spatial-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
