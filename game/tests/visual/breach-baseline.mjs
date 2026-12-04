#!/usr/bin/env node
// T11 visual + state baseline for the Breach slow-motion button.
//
// Two evidence layers:
//  1. Live running-ride flow in the real app: the authentic charging button
//     is asserted against the unit-tested describeBreachButton view model
//     (classes/disabled/label/charge bar) in zh and en and at 320px.
//     Full-viewport live shots contain the animated WebGL canvas and are
//     evidence-only (not pixel-gated).
//  2. A generated static fixture page that links the real built CSS and
//     renders every button state (charging/ready/active, zh + en). These
//     clips are deterministic (reduced-motion emulation) and pixel-gated.
//
// Usage:
//   node tests/visual/breach-baseline.mjs --update
//   node tests/visual/breach-baseline.mjs

import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  VISUAL_DIR,
  GAME_DIR,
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
import { describeBreachButton, breachButtonLabel } from '../../src/core/breachButton.ts';
import { getDictionary } from '../../src/core/i18n.ts';

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'breach');
const OUT_DIR = join(VISUAL_DIR, 'out', 'breach');
const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });

const HOURGLASS_SVG = `<svg class="breach-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M5 22h14"></path><path d="M5 2h14"></path>
  <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"></path>
  <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"></path>
</svg>`;

const COLLECT_BREACH = `(() => {
  const b = document.getElementById('btn-breach');
  const label = document.getElementById('breach-label');
  const fill = document.getElementById('breach-charge-fill');
  const snap = window.__NEON_COASTER__ ? window.__NEON_COASTER__.getSnapshot() : null;
  const r = b.getBoundingClientRect();
  const controls = document.querySelector('.ride-controls').getBoundingClientRect();
  return {
    hidden: b.hidden, disabled: b.disabled, classes: b.className,
    label: label.textContent, fillWidth: fill.style.width,
    charge: snap ? snap.breachCharge : null, active: snap ? snap.telemetry.breachActive : null,
    hudHidden: document.getElementById('ride-hud').hidden,
    rect: { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right },
    controlsRect: { left: controls.left, right: controls.right },
    viewport: { w: window.innerWidth, h: window.innerHeight },
  };
})()`;

const COLLECT_FIXTURE = `(() => {
  return [...document.querySelectorAll('.breach-btn')].map((b) => {
    const r = b.getBoundingClientRect();
    return {
      id: b.id || b.dataset.state,
      state: b.dataset.state,
      locale: b.dataset.locale,
      disabled: b.disabled,
      classes: b.className,
      label: b.querySelector('.breach-label').textContent,
      fillWidth: b.querySelector('.breach-charge-fill').style.width,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    };
  });
})()`;

async function captureClip(session, name, outDir, rect, pad = 8) {
  const clip = {
    x: Math.max(0, rect.x - pad),
    y: Math.max(0, rect.y - pad),
    width: Math.min(rect.w + pad * 2, 4096),
    height: Math.min(rect.h + pad * 2, 4096),
    scale: 1,
  };
  const result = await session.send('Page.captureScreenshot', { format: 'png', clip });
  const png = Buffer.from(result.data, 'base64');
  writeFileSync(join(outDir, `${name}.png`), png);
  return png;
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

function gateDiff(report, name, png, update) {
  if (update) return;
  const baselinePath = join(BASELINE_DIR, `${name}.png`);
  if (!existsSync(baselinePath)) return;
  const diff = diffPng(readFileSync(baselinePath), png);
  const pass = diff.changedRatio <= PIXEL_GATE.maxChangedRatio && diff.meanChannelDelta < PIXEL_GATE.maxMeanDelta;
  report.diffs.push({ shot: name, ...diff, pass });
  if (!pass) report.failures++;
  console.log(`  diff ${name} changed=${(diff.changedRatio * 100).toFixed(3)}% meanΔ=${diff.meanChannelDelta.toFixed(2)} ${pass ? 'PASS' : 'FAIL'}`);
}

function breachButtonMarkup({ id, state, locale, label, percent, disabled }) {
  return `<button id="${id}" class="breach-btn is-${state}" data-state="${state}" data-locale="${locale}" type="button"${disabled ? ' disabled' : ''}>
    ${HOURGLASS_SVG}
    <span class="breach-label">${label}</span>
    <span class="breach-charge" aria-hidden="true"><span class="breach-charge-fill" style="width:${percent}%"></span></span>
  </button>`;
}

function buildFixture() {
  const assetsDir = join(GAME_DIR, 'dist', 'assets');
  const cssFile = readdirSync(assetsDir).find((f) => /^index-.*\.css$/.test(f));
  if (!cssFile) throw new Error('Built CSS bundle not found in game/dist/assets');
  const zh = getDictionary('zh-CN');
  const en = getDictionary('en-US');
  const zhCharging = describeBreachButton({ breachActive: false, breachCharge: 0.35 });
  const zhReady = describeBreachButton({ breachActive: false, breachCharge: 0.75 });
  const zhActive = describeBreachButton({ breachActive: true, breachCharge: 0.3 });
  const enReady = describeBreachButton({ breachActive: false, breachCharge: 0.75 });
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="/assets/${cssFile}" />
<style>
  body { margin:0; min-height:100vh; display:flex; flex-direction:column; gap:22px;
    align-items:center; justify-content:center; padding:28px 16px;
    background: linear-gradient(160deg,#1c2c47 0%,#0a0f1c 58%,#111a2e 100%); }
  .fixture-caption { color:#e8edf5; font:600 13px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
    letter-spacing:.04em; text-transform:uppercase; opacity:.8; }
  .ride-controls { padding:6px; }
</style>
</head>
<body>
  <p class="fixture-caption">T11 breach button states · 中文</p>
  <div class="ride-controls glass">
    ${breachButtonMarkup({ id: 'fx-zh-charging', state: 'charging', locale: 'zh', label: breachButtonLabel(zh, zhCharging), percent: zhCharging.fillPercent, disabled: true })}
    ${breachButtonMarkup({ id: 'fx-zh-ready', state: 'ready', locale: 'zh', label: breachButtonLabel(zh, zhReady), percent: zhReady.fillPercent, disabled: false })}
    ${breachButtonMarkup({ id: 'fx-zh-active', state: 'active', locale: 'zh', label: breachButtonLabel(zh, zhActive), percent: zhActive.fillPercent, disabled: true })}
  </div>
  <p class="fixture-caption">English</p>
  <div class="ride-controls glass">
    ${breachButtonMarkup({ id: 'fx-en-ready', state: 'ready', locale: 'en', label: breachButtonLabel(en, enReady), percent: enReady.fillPercent, disabled: false })}
    ${breachButtonMarkup({ id: 'fx-en-active', state: 'active', locale: 'en', label: breachButtonLabel(en, zhActive), percent: 100, disabled: true })}
  </div>
</body>
</html>`;
  const fixturePath = join(GAME_DIR, 'dist', 'breach-states.html');
  writeFileSync(fixturePath, html);
  return fixturePath;
}

async function runLive({ locale, width, height, report, outDir, update }) {
  const dict = getDictionary(locale);
  const lang = locale === 'en-US' ? 'en' : 'zh-CN';
  const langTag = locale === 'en-US' ? 'en' : 'zh';
  const url = `http://127.0.0.1:${report.port}/?lang=${lang}`;
  console.log(`[breach-baseline] live ${locale} ${width}x${height}`);
  const handle = await launchChromeAndConnect({ width, height, url, initScript: ONBOARDING_DONE_INIT });
  try {
    await new Promise((r) => setTimeout(r, 400));
    await clickSelector(handle.session, '#btn-board');
    await new Promise((r) => setTimeout(r, 1500));
    const live = await handle.session.evaluate(COLLECT_BREACH);
    report.live.push({ locale, width, ...live });

    const expected = describeBreachButton({ breachActive: live.active ?? false, breachCharge: live.charge ?? 0.45 });
    const expectedLabel = breachButtonLabel(dict, expected);
    assert(report, `${langTag}@${width} hud visible in ride`, live.hudHidden === false, live.hudHidden);
    assert(report, `${langTag}@${width} breach visible`, live.hidden === false, live.hidden);
    assert(report, `${langTag}@${width} live state matches model (${expected.state})`,
      live.classes.includes(`is-${expected.state}`) && live.disabled === expected.disabled,
      { live, expected: expected.state });
    assert(report, `${langTag}@${width} live label matches model`, live.label === expectedLabel, { live: live.label, expected: expectedLabel });
    assert(report, `${langTag}@${width} live fill matches model`, live.fillWidth === `${expected.fillPercent}%`, { live: live.fillWidth, expected: expected.fillPercent });
    if (width <= 320) {
      assert(report, `${langTag}@${width} breach fits width`, live.rect.right <= width + 0.5 && live.rect.x >= -0.5, live.rect);
      assert(report, `${langTag}@${width} controls pill fits viewport`, live.controlsRect.right <= width + 0.5, live.controlsRect);
    }

    const fullName = `breach-live-${langTag}-${width}`;
    const fullPng = await savePng(handle.session, join(outDir, `${fullName}.png`));
    report.shots.push({ name: fullName, bytes: fullPng.length, gated: false });

    const chargingName = `breach-${langTag}-charging-clip-${width}`;
    const chargingClip = await captureClip(handle.session, chargingName, outDir, live.rect);
    report.shots.push({ name: chargingName, bytes: chargingClip.length, gated: false });
  } finally {
    await handle.close();
  }
}

async function runFixture({ report, outDir, update }) {
  console.log('[breach-baseline] deterministic state fixture');
  buildFixture();
  const url = `http://127.0.0.1:${report.port}/breach-states.html`;
  const handle = await launchChromeAndConnect({ width: 480, height: 560, url, waitForApp: false, reducedMotion: true });
  try {
    const states = await handle.session.evaluate(COLLECT_FIXTURE);
    report.fixture = states;
    const byId = Object.fromEntries(states.map((s) => [s.id, s]));
    const zhCharging = byId['fx-zh-charging'];
    const zhReady = byId['fx-zh-ready'];
    const zhActive = byId['fx-zh-active'];
    const enReady = byId['fx-en-ready'];
    const enActive = byId['fx-en-active'];
    assert(report, 'fixture renders 5 state buttons', states.length === 5, states.length);
    assert(report, 'zh charging disabled + class', zhCharging?.disabled === true && zhCharging.classes.includes('is-charging'), zhCharging);
    assert(report, 'zh ready enabled + class', zhReady?.disabled === false && zhReady.classes.includes('is-ready'), zhReady);
    assert(report, 'zh active disabled + class', zhActive?.disabled === true && zhActive.classes.includes('is-active'), zhActive);
    assert(report, 'zh ready label', zhReady?.label === getDictionary('zh-CN').breachReady, zhReady?.label);
    assert(report, 'zh active label', zhActive?.label === getDictionary('zh-CN').breachActive, zhActive?.label);
    assert(report, 'en ready label', enReady?.label === getDictionary('en-US').breachReady, enReady?.label);
    assert(report, 'en active label', enActive?.label === getDictionary('en-US').breachActive, enActive?.label);

    const composite = await savePng(handle.session, join(outDir, 'breach-states-fixture.png'));
    report.shots.push({ name: 'breach-states-fixture', bytes: composite.length, gated: true });
    gateDiff(report, 'breach-states-fixture', composite, update);

    for (const [id, name] of [
      ['fx-zh-charging', 'breach-zh-charging'],
      ['fx-zh-ready', 'breach-zh-ready'],
      ['fx-zh-active', 'breach-zh-active'],
      ['fx-en-ready', 'breach-en-ready'],
      ['fx-en-active', 'breach-en-active'],
    ]) {
      const state = byId[id];
      const clip = await captureClip(handle.session, name, outDir, state.rect);
      report.shots.push({ name, bytes: clip.length, gated: true });
      gateDiff(report, name, clip, update);
    }
  } finally {
    await handle.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  const outDir = args.values.get('out') ?? (update ? BASELINE_DIR : OUT_DIR);
  mkdirSync(outDir, { recursive: true });

  if (!noBuild) {
    console.log('[breach-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const report = { task: 'T11', generatedAt: new Date().toISOString(), updateMode: update, port: server.port, shots: [], assertions: [], diffs: [], live: [], failures: 0 };

  try {
    await runLive({ locale: 'zh-CN', width: 390, height: 844, report, outDir, update });
    await runLive({ locale: 'en-US', width: 390, height: 844, report, outDir, update });
    await runLive({ locale: 'zh-CN', width: 320, height: 568, report, outDir, update });
    await runFixture({ report, outDir, update });
  } finally {
    await server.close();
  }

  await writeJson(join(outDir, 'breach-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'breach-report.json'), report);
  console.log(`[breach-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${outDir}`);
  if (report.failures > 0) {
    console.error('[breach-baseline] checks failed');
    process.exit(1);
  }
  console.log('[breach-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
