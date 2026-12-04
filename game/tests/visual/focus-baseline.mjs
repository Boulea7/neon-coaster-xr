#!/usr/bin/env node
// T12 visual baseline: soft themed keyboard focus rings.
// Drives real Tab key events via CDP so :focus-visible matches, asserts the
// computed 2px theme outline (and halo on route cards), and captures shots on
// light and dark backdrops plus settings controls.
//
// Usage:
//   node tests/visual/focus-baseline.mjs --update
//   node tests/visual/focus-baseline.mjs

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
  tabFocus,
  parseArgs,
  writeJson,
  localStorageInit,
  PIXEL_GATE,
} from './lib/visual.mjs';

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'focus');
const OUT_DIR = join(VISUAL_DIR, 'out', 'focus');
const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });
const FOCUS_RGB = 'rgb(47, 127, 209)'; // --focus #2f7fd1

const COLLECT_FOCUS = (selector, target = selector) => `(() => {
  const el = document.querySelector(${JSON.stringify(target)});
  if (!el) return { missing: true };
  const cs = getComputedStyle(el);
  const active = document.activeElement;
  return {
    selector: ${JSON.stringify(selector)},
    activeId: active ? (active.id || active.tagName) : null,
    isActive: active === el || el.contains(active),
    outlineWidth: cs.outlineWidth,
    outlineStyle: cs.outlineStyle,
    outlineColor: cs.outlineColor,
    boxShadow: cs.boxShadow,
    matchesFocusVisible: el.matches(':focus-visible'),
  };
})()`;

const SET_DARK_BACKDROP = `(() => {
  const bd = document.getElementById('station-backdrop');
  const img = document.getElementById('backdrop-art');
  if (img) img.style.visibility = 'hidden';
  bd.style.background = 'linear-gradient(160deg, #131c33 0%, #0a0f1c 55%, #060912 100%)';
  return true;
})()`;

function assert(report, name, pass, detail) {
  report.assertions.push({ name, pass: Boolean(pass), detail: detail ?? null });
  if (!pass) {
    report.failures++;
    console.error(`  ASSERT FAIL ${name} ${JSON.stringify(detail ?? '')}`);
  } else {
    console.log(`  assert ${name} PASS`);
  }
}

async function shot(session, name, outDir, report, update) {
  const png = await savePng(session, join(outDir, `${name}.png`));
  report.shots.push({ name, bytes: png.length });
  if (!update) {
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  const outDir = args.values.get('out') ?? (update ? BASELINE_DIR : OUT_DIR);
  mkdirSync(outDir, { recursive: true });

  if (!noBuild) {
    console.log('[focus-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.port}/?lang=zh-CN`;
  const report = { task: 'T12', generatedAt: new Date().toISOString(), shots: [], assertions: [], diffs: [], failures: 0 };

  const handle = await launchChromeAndConnect({ width: 390, height: 844, url: baseUrl, initScript: ONBOARDING_DONE_INIT });
  try {
    await new Promise((r) => setTimeout(r, 400));

    // 1. Settings gear button is the first Tab stop.
    let ok = await tabFocus(handle.session, '#btn-settings');
    let focus = await handle.session.evaluate(COLLECT_FOCUS('#btn-settings'));
    assert(report, 'Tab reaches settings button', ok && focus.isActive, focus);
    assert(report, 'settings focus ring is 2px theme', focus.outlineWidth === '2px' && focus.outlineColor === FOCUS_RGB, focus);
    assert(report, 'settings matches :focus-visible', focus.matchesFocusVisible === true, focus);
    await shot(handle.session, 'focus-settings', outDir, report, update);

    // 2. Route card radio -> ring on the .route-option card.
    ok = await tabFocus(handle.session, '#track-city');
    const routeFocus = await handle.session.evaluate(`(() => {
      const el = document.querySelector('.route-choice input:focus-visible + .route-option');
      if (!el) return { missing: true };
      const cs = getComputedStyle(el);
      return { outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor, boxShadow: cs.boxShadow, matchesFocusVisible: el.matches(':focus-visible') };
    })()`);
    assert(report, 'Tab reaches route radio and card ring renders', ok && !routeFocus.missing, routeFocus);
    assert(report, 'route ring is 2px theme', routeFocus.outlineWidth === '2px' && routeFocus.outlineColor === FOCUS_RGB, routeFocus);
    assert(report, 'route ring carries soft halo', routeFocus.boxShadow.includes('rgba(47, 127, 209'), routeFocus.boxShadow);
    await shot(handle.session, 'focus-route-light', outDir, report, update);

    // 3. Same route focus over a dark backdrop.
    await handle.session.evaluate(SET_DARK_BACKDROP);
    await new Promise((r) => setTimeout(r, 250));
    await shot(handle.session, 'focus-route-dark', outDir, report, update);
    await handle.session.evaluate(`(() => { const img = document.getElementById('backdrop-art'); if (img) img.style.visibility = ''; const bd = document.getElementById('station-backdrop'); bd.style.background = ''; })()`);

    // 4. Start button.
    ok = await tabFocus(handle.session, '#btn-board');
    focus = await handle.session.evaluate(COLLECT_FOCUS('#btn-board'));
    assert(report, 'Tab reaches start button', ok && focus.isActive, focus);
    assert(report, 'start focus ring is 2px theme', focus.outlineWidth === '2px' && focus.outlineColor === FOCUS_RGB, focus);
    await shot(handle.session, 'focus-start', outDir, report, update);

    // 5. Settings panel select and checkbox.
    await clickSelector(handle.session, '#btn-settings');
    await new Promise((r) => setTimeout(r, 300));
    ok = await tabFocus(handle.session, '#challenge');
    focus = await handle.session.evaluate(COLLECT_FOCUS('#challenge'));
    assert(report, 'Tab reaches challenge select in settings', ok && focus.isActive, focus);
    assert(report, 'select focus ring is 2px theme', focus.outlineWidth === '2px' && focus.outlineColor === FOCUS_RGB, focus);
    await shot(handle.session, 'focus-settings-select', outDir, report, update);

    ok = await tabFocus(handle.session, '#comfort');
    focus = await handle.session.evaluate(COLLECT_FOCUS('#comfort'));
    assert(report, 'Tab reaches comfort checkbox', ok && focus.isActive, focus);
    assert(report, 'checkbox focus ring is 2px theme', focus.outlineWidth === '2px' && focus.outlineColor === FOCUS_RGB, focus);
    await shot(handle.session, 'focus-settings-checkbox', outDir, report, update);
  } finally {
    await handle.close();
    await server.close();
  }

  await writeJson(join(outDir, 'focus-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'focus-report.json'), report);
  console.log(`[focus-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${outDir}`);
  if (report.failures > 0) {
    console.error('[focus-baseline] checks failed');
    process.exit(1);
  }
  console.log('[focus-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
