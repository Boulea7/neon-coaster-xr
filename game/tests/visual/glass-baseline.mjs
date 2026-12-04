#!/usr/bin/env node
// T08 visual baseline: liquid-glass material system across 320/390/1280 widths
// and light/dark backgrounds, plus reduced-motion / forced-colors smoke shots.
//
// Usage (from game/ or repo root):
//   node tests/visual/glass-baseline.mjs              # build, capture to out/, compare baselines/
//   node tests/visual/glass-baseline.mjs --update    # (re)write baselines/glass/
//   node tests/visual/glass-baseline.mjs --out DIR   # capture into DIR instead
//   node tests/visual/glass-baseline.mjs --no-build  # reuse existing game/dist
//
// Exit code non-zero when WCAG spot checks fail or baseline pixel diff regresses.

import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  VISUAL_DIR,
  buildGame,
  startStaticServer,
  launchChromeAndConnect,
  savePng,
  diffPng,
  parseRgba,
  compositeOver,
  contrastRatio,
  gradientStops,
  parseArgs,
  writeJson,
  localStorageInit,
  PIXEL_GATE,
} from './lib/visual.mjs';

// T10 first-run tour must not cover the glass matrix; the key mirrors
// ONBOARDING_STORAGE_KEY in game/src/core/onboarding.ts.
const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'glass');
const OUT_DIR = join(VISUAL_DIR, 'out', 'glass');

const SHOTS = [
  { name: 'glass-320-light', width: 320, height: 568, background: 'light' },
  { name: 'glass-320-dark', width: 320, height: 568, background: 'dark' },
  { name: 'glass-390-light', width: 390, height: 844, background: 'light' },
  { name: 'glass-390-dark', width: 390, height: 844, background: 'dark' },
  { name: 'glass-1280-light', width: 1280, height: 720, background: 'light' },
  { name: 'glass-1280-dark', width: 1280, height: 720, background: 'dark' },
  { name: 'glass-390-light-reduced-motion', width: 390, height: 844, background: 'light', reducedMotion: true },
  { name: 'glass-390-light-forced-colors', width: 390, height: 844, background: 'light', forcedColors: true },
];

const TEXT_SELECTORS = [
  '#sheet-title',
  '#track-choices legend',
  '.route-name',
  '.route-length',
  '#btn-board',
  '#btn-settings',
];

const DARK_BACKDROP = [10, 15, 28];
const LIGHT_BACKDROP = [255, 255, 255];

const APPLY_BACKGROUND = (background) => `(() => {
  const bd = document.getElementById('station-backdrop');
  const img = document.getElementById('backdrop-art');
  if (!bd) return false;
  if (${JSON.stringify(background)} === 'dark') {
    if (img) img.style.visibility = 'hidden';
    bd.style.background = 'linear-gradient(160deg, #131c33 0%, #0a0f1c 55%, #060912 100%)';
  } else {
    if (img) img.style.visibility = '';
    bd.style.background = '';
  }
  return true;
})()`;

const COLLECT_CONTRAST = `(() => {
  return ${JSON.stringify(TEXT_SELECTORS)}.map((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { sel, missing: true };
    const cs = getComputedStyle(el);
    const glass = el.closest('.glass');
    const gcs = glass ? getComputedStyle(glass) : null;
    return {
      sel,
      color: cs.color,
      fontSizePx: parseFloat(cs.fontSize) || 16,
      fontWeight: parseInt(cs.fontWeight, 10) || 400,
      ownImage: cs.backgroundImage && cs.backgroundImage !== 'none' ? cs.backgroundImage : null,
      ownColor: cs.backgroundColor,
      glassImage: gcs && gcs.backgroundImage && gcs.backgroundImage !== 'none' ? gcs.backgroundImage : null,
      glassColor: gcs ? gcs.backgroundColor : null,
    };
  });
})()`;

function worstCaseContrast(entry) {
  const ink = parseRgba(entry.color);
  if (!ink) return { minRatio: Infinity, cases: [] };
  const inkRgb = [ink[0], ink[1], ink[2]];
  const image = entry.ownImage ?? entry.glassImage;
  const stops = image ? gradientStops(image) : [];
  const cases = [];
  const backgrounds = stops.length
    ? stops
    : [parseRgba(entry.ownColor ?? entry.glassColor ?? 'rgb(255,255,255)') ?? [255, 255, 255, 1]];
  for (const stop of backgrounds) {
    for (const backdrop of [LIGHT_BACKDROP, DARK_BACKDROP]) {
      const effective = compositeOver(stop, backdrop);
      const ratio = contrastRatio(inkRgb, effective);
      cases.push({ stop, backdrop, effective, ratio });
    }
  }
  const minRatio = Math.min(...cases.map((c) => c.ratio));
  return { minRatio, cases };
}

function requiredRatio(entry) {
  const large = entry.fontSizePx >= 24 || (entry.fontSizePx >= 18.66 && entry.fontWeight >= 600);
  return large ? 3 : 4.5;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const update = args.flags.has('update');
  const noBuild = args.flags.has('no-build');
  const outDir = args.values.get('out') ?? (update ? BASELINE_DIR : OUT_DIR);
  mkdirSync(outDir, { recursive: true });

  if (!noBuild) {
    console.log('[glass-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.port}/`;
  const health = await fetch(`${baseUrl}index.html`);
  const healthText = await health.text();
  if (!health.ok || !healthText.includes('id="app"')) {
    await server.close();
    throw new Error(`Static server did not serve game/dist/index.html (HTTP ${health.status})`);
  }
  const report = { task: 'T08', generatedAt: new Date().toISOString(), shots: [], contrast: [], diffs: [] };
  let failures = 0;

  try {
    for (const shot of SHOTS) {
      const url = `${baseUrl}?lang=zh-CN`;
      console.log(`[glass-baseline] capture ${shot.name} (${shot.width}x${shot.height}, ${shot.background})`);
      const handle = await launchChromeAndConnect({
        width: shot.width,
        height: shot.height,
        url,
        reducedMotion: shot.reducedMotion,
        forcedColors: shot.forcedColors,
        initScript: ONBOARDING_DONE_INIT,
      });
      try {
        await handle.session.evaluate(APPLY_BACKGROUND(shot.background));
        await new Promise((r) => setTimeout(r, 350));
        const pngPath = join(outDir, `${shot.name}.png`);
        const png = await savePng(handle.session, pngPath);

        if (!shot.reducedMotion && !shot.forcedColors) {
          const entries = await handle.session.evaluate(COLLECT_CONTRAST);
          for (const entry of entries) {
            if (entry.missing) {
              report.contrast.push({ shot: shot.name, sel: entry.sel, missing: true, pass: false });
              failures++;
              continue;
            }
            const { minRatio } = worstCaseContrast(entry);
            const required = requiredRatio(entry);
            const pass = minRatio >= required;
            if (!pass) failures++;
            report.contrast.push({
              shot: shot.name, sel: entry.sel, color: entry.color,
              fontSizePx: entry.fontSizePx, fontWeight: entry.fontWeight,
              minRatio: Number(minRatio.toFixed(2)), required, pass,
            });
            console.log(`  contrast ${entry.sel.padEnd(22)} min ${minRatio.toFixed(2)} >= ${required} ${pass ? 'PASS' : 'FAIL'}`);
          }
        }

        if (!update) {
          const baselinePath = join(BASELINE_DIR, `${shot.name}.png`);
          if (existsSync(baselinePath)) {
            const diff = diffPng(readFileSync(baselinePath), png);
            const pass = diff.changedRatio <= PIXEL_GATE.maxChangedRatio && diff.meanChannelDelta < PIXEL_GATE.maxMeanDelta;
            if (!pass) failures++;
            report.diffs.push({ shot: shot.name, ...diff, pass });
            console.log(`  diff vs baseline changed=${(diff.changedRatio * 100).toFixed(3)}% meanΔ=${diff.meanChannelDelta.toFixed(2)} ${pass ? 'PASS' : 'FAIL'}`);
          }
        }
        report.shots.push({ name: shot.name, file: `${shot.name}.png`, bytes: png.length });
      } finally {
        await handle.close();
      }
    }
  } finally {
    await server.close();
  }

  await writeJson(join(outDir, 'report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'report.json'), report);
  console.log(`[glass-baseline] ${update ? 'baselines updated' : 'captures written'} to ${outDir}`);
  if (failures > 0) {
    console.error(`[glass-baseline] ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('[glass-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
