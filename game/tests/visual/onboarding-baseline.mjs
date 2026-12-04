#!/usr/bin/env node
// T10 visual + interaction baseline: first-run three-step onboarding tour,
// finish persistence across reload, replay entry from settings, and EN copy.
//
// Unlike the other baseline scripts this one launches Chrome with an EMPTY
// localStorage (no init script) so the first-run tour actually appears.
//
// Usage:
//   node tests/visual/onboarding-baseline.mjs              # capture + assert + diff
//   node tests/visual/onboarding-baseline.mjs --update      # write baselines/onboarding/
//   node tests/visual/onboarding-baseline.mjs --no-build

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
  waitForAppReady,
  PIXEL_GATE,
} from './lib/visual.mjs';

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'onboarding');
const OUT_DIR = join(VISUAL_DIR, 'out', 'onboarding');
const STORAGE_KEY = 'neon_coaster_xr_eyehand_guide_v1';

const COLLECT_TOUR = `(() => {
  const root = document.getElementById('onboarding');
  const activeDot = document.querySelector('#onboarding-dots .dot.active');
  return {
    hidden: root.hidden,
    stepTitle: document.getElementById('onboarding-step-title').textContent,
    text: document.getElementById('onboarding-text').textContent,
    nextLabel: document.getElementById('onboarding-next-label').textContent,
    prevHidden: document.getElementById('onboarding-prev').hidden,
    keysHidden: document.getElementById('onboarding-keys').hidden,
    activeDot: activeDot ? activeDot.dataset.step : null,
    storage: localStorage.getItem(${JSON.stringify(STORAGE_KEY)}),
    replayExists: !!document.getElementById('btn-replay-guide'),
  };
})()`;

async function collect(session) {
  return session.evaluate(COLLECT_TOUR);
}

async function shot(handle, name, outDir, report, assertions) {
  const pngPath = join(outDir, `${name}.png`);
  const png = await savePng(handle.session, pngPath);
  report.shots.push({ name, file: `${name}.png`, bytes: png.length });
  if (!report.updateMode) {
    const baselinePath = join(BASELINE_DIR, `${name}.png`);
    if (existsSync(baselinePath)) {
      const diff = diffPng(readFileSync(baselinePath), png);
      const pass = diff.changedRatio <= PIXEL_GATE.maxChangedRatio && diff.meanChannelDelta < PIXEL_GATE.maxMeanDelta;
      report.diffs.push({ shot: name, ...diff, pass });
      if (!pass) report.failures++;
      console.log(`  diff ${name} changed=${(diff.changedRatio * 100).toFixed(3)}% meanΔ=${diff.meanChannelDelta.toFixed(2)} ${pass ? 'PASS' : 'FAIL'}`);
    }
  }
}

function assert(report, name, pass, detail) {
  report.assertions.push({ name, pass: Boolean(pass), detail: detail ?? null });
  if (!pass) {
    report.failures++;
    console.error(`  ASSERT FAIL ${name} ${JSON.stringify(detail ?? '')}`);
  } else {
    console.log(`  assert ${name} PASS`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  const outDir = args.values.get('out') ?? (update ? BASELINE_DIR : OUT_DIR);
  mkdirSync(outDir, { recursive: true });

  if (!noBuild) {
    console.log('[onboarding-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.port}/`;
  const health = await fetch(`${baseUrl}index.html`);
  if (!health.ok || !(await health.text()).includes('id="app"')) {
    await server.close();
    throw new Error(`Static server did not serve game/dist/index.html (HTTP ${health.status})`);
  }

  const report = { task: 'T10', generatedAt: new Date().toISOString(), updateMode: update, shots: [], assertions: [], diffs: [], failures: 0 };

  try {
    // ---- Chinese first-run flow in a fresh profile ----
    const zhUrl = `${baseUrl}?lang=zh-CN`;
    console.log('[onboarding-baseline] zh first-run flow');
    const zh = await launchChromeAndConnect({ width: 390, height: 844, url: zhUrl });
    try {
      await new Promise((r) => setTimeout(r, 500));
      let tour = await collect(zh.session);
      assert(report, 'zh tour visible on first run', tour.hidden === false, tour);
      assert(report, 'zh step 1 title', tour.stepTitle.includes('第 1 步'), tour.stepTitle);
      assert(report, 'zh step1 next label', tour.nextLabel === '下一步', tour.nextLabel);
      assert(report, 'zh step1 prev hidden', tour.prevHidden === true, tour.prevHidden);
      assert(report, 'zh no completion stored yet', tour.storage === null, tour.storage);
      await shot(zh, 'onboarding-zh-step1', outDir, report);

      await clickSelector(zh.session, '#onboarding-next');
      await new Promise((r) => setTimeout(r, 300));
      tour = await collect(zh.session);
      assert(report, 'zh step 2 title', tour.stepTitle.includes('第 2 步'), tour.stepTitle);
      assert(report, 'zh step2 prev visible', tour.prevHidden === false, tour.prevHidden);
      assert(report, 'zh active dot 1', tour.activeDot === '1', tour.activeDot);
      await shot(zh, 'onboarding-zh-step2', outDir, report);

      await clickSelector(zh.session, '#onboarding-next');
      await new Promise((r) => setTimeout(r, 300));
      tour = await collect(zh.session);
      assert(report, 'zh step 3 title', tour.stepTitle.includes('第 3 步'), tour.stepTitle);
      assert(report, 'zh step3 key chips visible', tour.keysHidden === false, tour.keysHidden);
      assert(report, 'zh final next label is finish', tour.nextLabel === '去选路线', tour.nextLabel);
      await shot(zh, 'onboarding-zh-step3', outDir, report);

      await clickSelector(zh.session, '#onboarding-next'); // finish
      await new Promise((r) => setTimeout(r, 400));
      tour = await collect(zh.session);
      assert(report, 'zh tour closed after finish', tour.hidden === true, tour.hidden);
      assert(report, 'zh completion persisted', tour.storage === 'done', tour.storage);
      await shot(zh, 'onboarding-zh-finished', outDir, report);

      // Reload: memory must keep the tour closed.
      await zh.session.send('Page.navigate', { url: zhUrl });
      await waitForAppReady(zh.session);
      await new Promise((r) => setTimeout(r, 500));
      tour = await collect(zh.session);
      assert(report, 'zh tour stays closed after reload', tour.hidden === true, tour.hidden);
      await shot(zh, 'onboarding-zh-reload-hidden', outDir, report);

      // Replay entry inside settings reopens the tour at step 1.
      await clickSelector(zh.session, '#btn-settings');
      await new Promise((r) => setTimeout(r, 350));
      await clickSelector(zh.session, '#btn-replay-guide');
      await new Promise((r) => setTimeout(r, 400));
      tour = await collect(zh.session);
      assert(report, 'replay opens tour', tour.hidden === false && tour.stepTitle.includes('第 1 步'), tour);
      await shot(zh, 'onboarding-replay-from-settings', outDir, report);
      await clickSelector(zh.session, '#onboarding-skip');
      await new Promise((r) => setTimeout(r, 300));
      tour = await collect(zh.session);
      assert(report, 'skip closes replay tour', tour.hidden === true, tour.hidden);
    } finally {
      await zh.close();
    }

    // ---- English copy in another fresh profile ----
    console.log('[onboarding-baseline] en first-run flow');
    const en = await launchChromeAndConnect({ width: 390, height: 844, url: `${baseUrl}?lang=en` });
    try {
      await new Promise((r) => setTimeout(r, 500));
      let tour = await collect(en.session);
      assert(report, 'en tour visible', tour.hidden === false, tour);
      assert(report, 'en step 1 title', tour.stepTitle.includes('Step 1'), tour.stepTitle);
      assert(report, 'en next label', tour.nextLabel === 'Next', tour.nextLabel);
      await shot(en, 'onboarding-en-step1', outDir, report);

      await clickSelector(en.session, '#onboarding-next');
      await new Promise((r) => setTimeout(r, 250));
      await clickSelector(en.session, '#onboarding-next');
      await new Promise((r) => setTimeout(r, 300));
      tour = await collect(en.session);
      assert(report, 'en step 3 title', tour.stepTitle.includes('Step 3'), tour.stepTitle);
      assert(report, 'en finish label', tour.nextLabel === 'Choose a route', tour.nextLabel);
      assert(report, 'en key chips visible', tour.keysHidden === false, tour.keysHidden);
      await shot(en, 'onboarding-en-step3', outDir, report);
    } finally {
      await en.close();
    }
  } finally {
    await server.close();
  }

  await writeJson(join(outDir, 'onboarding-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'onboarding-report.json'), report);
  console.log(`[onboarding-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${outDir}`);
  if (report.failures > 0) {
    console.error('[onboarding-baseline] checks failed');
    process.exit(1);
  }
  console.log('[onboarding-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
