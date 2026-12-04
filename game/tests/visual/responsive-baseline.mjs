#!/usr/bin/env node
// T09 visual + layout baseline: small/narrow screens, short 400x300 window,
// bilingual route names, unified select chevrons and the sticky sheet header.
//
// Usage:
//   node tests/visual/responsive-baseline.mjs              # build, capture, assert, diff
//   node tests/visual/responsive-baseline.mjs --update      # (re)write baselines/responsive/
//   node tests/visual/responsive-baseline.mjs --no-build   # reuse game/dist
//
// Exit code non-zero when a layout assertion fails or a baseline regresses.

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

// T10 first-run tour is exercised by onboarding-baseline.mjs; suppress it
// here so the responsive matrix stays focused on layout. Key mirrors
// ONBOARDING_STORAGE_KEY in game/src/core/onboarding.ts.
const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'responsive');
const OUT_DIR = join(VISUAL_DIR, 'out', 'responsive');

const SHOTS = [
  { name: 'responsive-320-zh', width: 320, height: 568, lang: 'zh-CN' },
  { name: 'responsive-320-en', width: 320, height: 568, lang: 'en' },
  { name: 'responsive-375-zh', width: 375, height: 667, lang: 'zh-CN' },
  { name: 'responsive-375-en', width: 375, height: 667, lang: 'en' },
  { name: 'responsive-390-zh', width: 390, height: 844, lang: 'zh-CN' },
  { name: 'responsive-390-en', width: 390, height: 844, lang: 'en' },
  { name: 'responsive-400x300-station', width: 400, height: 300, lang: 'zh-CN', assertShortStation: true },
  { name: 'responsive-400x300-settings', width: 400, height: 300, lang: 'zh-CN', openSettings: true, assertSelects: true },
  { name: 'responsive-400x300-settings-scrolled', width: 400, height: 300, lang: 'zh-CN', openSettings: true, scrollSettings: true, assertSticky: true },
];

const COLLECT_LAYOUT = `(() => {
  const rectOf = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  };
  const inViewport = (r) => !!r && r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5
    && r.left >= -0.5 && r.right <= window.innerWidth + 0.5;
  const settings = rectOf('#btn-settings');
  const settingsButton = document.getElementById('btn-settings');
  let settingsHitButton = false;
  let settingsHit = null;
  if (settingsButton) {
    const r = settingsButton.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    settingsHit = hit ? (hit.id || hit.tagName) : null;
    settingsHitButton = !!hit && typeof hit.closest === 'function' && !!hit.closest('#btn-settings');
  }
  const routeNames = [...document.querySelectorAll('.route-name')].map((el) => ({
    text: el.textContent, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
    overflow: el.scrollWidth > el.clientWidth + 1,
  }));
  const grid = document.querySelector('.route-grid');
  const gr = grid ? grid.getBoundingClientRect() : null;
  const selects = [...document.querySelectorAll('select')].map((el) => {
    const cs = getComputedStyle(el);
    return { id: el.id, appearance: cs.appearance || cs.webkitAppearance, chevron: (cs.backgroundImage || '').includes('data:image/svg+xml') };
  });
  const header = document.querySelector('.ride-sheet > header');
  const sheet = document.getElementById('ride-sheet');
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    settingsRect: settings,
    settingsInViewport: inViewport(settings),
    settingsHit,
    settingsHitButton,
    sheetRect: rectOf('#ride-sheet'),
    sheetInViewport: inViewport(rectOf('#ride-sheet')),
    routeNames,
    routeGridFits: !!gr && gr.right <= window.innerWidth + 0.5 && gr.left >= -0.5,
    selects,
    headerPosition: header ? getComputedStyle(header).position : null,
    sheetScrollable: sheet ? sheet.scrollHeight > sheet.clientHeight + 1 : false,
  };
})()`;

const SCROLL_SETTINGS = `(async () => {
  const sheet = document.getElementById('ride-sheet');
  sheet.scrollTop = sheet.scrollHeight;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const back = document.getElementById('btn-back');
  const header = document.querySelector('.ride-sheet > header');
  const rb = back.getBoundingClientRect();
  const rh = header.getBoundingClientRect();
  const rs = sheet.getBoundingClientRect();
  return {
    scrollTop: sheet.scrollTop,
    sheetTop: rs.top,
    headerTop: rh.top,
    headerRect: { top: rh.top, bottom: rh.bottom, left: rh.left, right: rh.right },
    backRect: { top: rb.top, bottom: rb.bottom, left: rb.left, right: rb.right },
    backInViewport: rb.top >= -0.5 && rb.bottom <= window.innerHeight + 0.5,
    headerPinsToSheetTop: Math.abs(rh.top - rs.top) <= 1.5,
    headerPosition: getComputedStyle(header).position,
  };
})()`;

function addAssertion(report, shot, name, pass, detail) {
  report.assertions.push({ shot: shot.name, name, pass: Boolean(pass), detail: detail ?? null });
  if (!pass) {
    report.failures++;
    console.error(`  ASSERT FAIL [${shot.name}] ${name} ${JSON.stringify(detail ?? '')}`);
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
    console.log('[responsive-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.port}/`;
  const health = await fetch(`${baseUrl}index.html`);
  if (!health.ok || !(await health.text()).includes('id="app"')) {
    await server.close();
    throw new Error(`Static server did not serve game/dist/index.html (HTTP ${health.status})`);
  }

  const report = { task: 'T09', generatedAt: new Date().toISOString(), shots: [], assertions: [], diffs: [], failures: 0 };
  let failures = 0;

  try {
    for (const shot of SHOTS) {
      const url = `${baseUrl}?lang=${encodeURIComponent(shot.lang)}`;
      console.log(`[responsive-baseline] capture ${shot.name} (${shot.width}x${shot.height}, ${shot.lang})`);
      const handle = await launchChromeAndConnect({ width: shot.width, height: shot.height, url, initScript: ONBOARDING_DONE_INIT });
      let layout = null;
      let scrolled = null;
      try {
        if (shot.openSettings) {
          await clickSelector(handle.session, '#btn-settings');
          await new Promise((r) => setTimeout(r, 350));
        }
        layout = await handle.session.evaluate(COLLECT_LAYOUT);

        if (shot.scrollSettings) {
          scrolled = await handle.session.evaluate(SCROLL_SETTINGS);
        }
        const pngPath = join(outDir, `${shot.name}.png`);
        const png = await savePng(handle.session, pngPath);
        report.shots.push({ name: shot.name, file: `${shot.name}.png`, bytes: png.length, layout, scrolled });

        // Bilingual route names must never overflow their cards.
        for (const name of layout.routeNames) {
          addAssertion(report, shot, `route-name-no-overflow:${name.text}`, !name.overflow, name);
        }
        addAssertion(report, shot, 'route-grid-fits-viewport', layout.routeGridFits, { right: layout.routeNames });

        if (shot.assertShortStation) {
          addAssertion(report, shot, 'settings-entry-in-viewport', layout.settingsInViewport, layout.settingsRect);
          addAssertion(report, shot, 'settings-entry-clickable-hit', layout.settingsHitButton, { hit: layout.settingsHit });
          addAssertion(report, shot, 'sheet-in-viewport', layout.sheetInViewport, layout.sheetRect);
          addAssertion(report, shot, 'header-sticky', layout.headerPosition === 'sticky', { position: layout.headerPosition });
        }
        if (shot.assertSelects) {
          for (const select of layout.selects) {
            addAssertion(report, shot, `select-chevron:${select.id}`, select.appearance === 'none' && select.chevron, select);
          }
        }
        if (shot.assertSticky && scrolled) {
          addAssertion(report, shot, 'sticky-back-visible-after-scroll', scrolled.backInViewport && scrolled.headerPosition === 'sticky', scrolled);
          addAssertion(report, shot, 'sticky-header-pins-to-sheet-top', scrolled.headerPinsToSheetTop, { sheetTop: scrolled.sheetTop, headerTop: scrolled.headerTop });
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
      } finally {
        await handle.close();
      }
    }
  } finally {
    await server.close();
  }

  failures += report.failures;
  await writeJson(join(outDir, 'layout-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'layout-report.json'), report);
  console.log(`[responsive-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${outDir}`);
  if (failures > 0) {
    console.error(`[responsive-baseline] ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('[responsive-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
