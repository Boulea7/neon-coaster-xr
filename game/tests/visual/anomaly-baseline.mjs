#!/usr/bin/env node
// T16 visual baseline + anomaly attribution.
//
// The recon report (ux20 / backlog section 5.5) recorded one anomalous dark
// screenshot at the 320x568 English tier: a pure-black card with a white
// stroke, a cyan ring and a missing settings icon. It could not be reproduced
// from the current source or the final built CSS at recon time because the
// capture was the forced-colors (high-contrast) tier. This script pins the
// exact tiers as repeatable baselines and runs a signature probe
// (black-card region, cyan Highlight ring, header-icon contrast) on every
// capture. T16 also inlined the Lucide icons so currentColor follows the
// forced system text color; the old <img>-SVG icons painted black inside the
// SVG document and vanished on dark high-contrast cards.
//
// Usage (from game/):
//   node tests/visual/anomaly-baseline.mjs              # build, capture, assert, diff
//   node tests/visual/anomaly-baseline.mjs --update   # (re)write baselines/anomaly/
//   node tests/visual/anomaly-baseline.mjs --no-build  # reuse game/dist
//
// Exit code non-zero when an attribution assertion fails or a baseline regresses.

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
  decodePng,
  parseArgs,
  writeJson,
  localStorageInit,
  PIXEL_GATE,
} from './lib/visual.mjs';

// T10 onboarding tour would cover the station; suppress it for the anomaly
// matrix so the captured tier matches the recon screenshot conditions.
const ONBOARDING_DONE_INIT = localStorageInit({ neon_coaster_xr_eyehand_guide_v1: 'done' });

const BASELINE_DIR = join(VISUAL_DIR, 'baselines', 'anomaly');
const OUT_DIR = join(VISUAL_DIR, 'out', 'anomaly');

const SHOTS = [
  { name: 'anomaly-320x568-en', width: 320, height: 568, lang: 'en-US' },
  { name: 'anomaly-320x568-en-settings', width: 320, height: 568, lang: 'en-US', openSettings: true },
  { name: 'anomaly-320x568-en-forced-colors', width: 320, height: 568, lang: 'en-US', forcedColors: true, forced: true },
  { name: 'anomaly-320x568-zh', width: 320, height: 568, lang: 'zh-CN' },
];

/**
 * DOM-side evidence for the anomaly signature. Pixel measurements are done in
 * Node from the PNG so the thresholds live next to the decoder.
 */
const COLLECT_EVIDENCE = `(() => {
  const rectOf = (target) => {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  };
  const iconInfo = (button) => {
    if (!button) return null;
    const svg = button.querySelector('svg.icon');
    const img = button.querySelector('img.icon');
    if (svg) return { kind: 'inline-svg', viewBox: svg.getAttribute('viewBox'), ariaHidden: svg.getAttribute('aria-hidden') };
    if (img) return { kind: 'img', src: img.getAttribute('src'), complete: img.complete, naturalWidth: img.naturalWidth };
    return null;
  };
  const settingsBtn = document.getElementById('btn-settings');
  const backBtn = document.getElementById('btn-back');
  // The settings gear is the anomaly's missing icon; once settings open the
  // gear is hidden and the back chevron is the visible header tool.
  const headerTool = (settingsBtn && !settingsBtn.hidden && rectOf(settingsBtn).w > 0)
    ? { id: 'btn-settings', rect: rectOf(settingsBtn), icon: iconInfo(settingsBtn) }
    : (backBtn && !backBtn.hidden && rectOf(backBtn).w > 0)
      ? { id: 'btn-back', rect: rectOf(backBtn), icon: iconInfo(backBtn) }
      : null;
  const sheet = document.getElementById('ride-sheet');
  const sheetCs = sheet ? getComputedStyle(sheet) : null;
  const images = [...document.querySelectorAll('#overlay-root img')].map((img) => ({
    src: img.getAttribute('src'),
    complete: img.complete,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
  }));
  // D-T17 replaced the route card art with dark neon rendered frames, which
  // contribute many cyan/dark pixels inside the sheet. The anomaly probes must
  // judge the glass chrome itself, so expose the route thumbnail rects to
  // exclude their imagery from the card-signature measurements.
  const routeImageRects = [...document.querySelectorAll('#track-choices .route-art')].map((img) => rectOf(img));
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    sheetRect: rectOf('#ride-sheet'),
    routeImageRects,
    sheetBackgroundImage: sheetCs ? sheetCs.backgroundImage.slice(0, 220) : null,
    sheetBackgroundColor: sheetCs ? sheetCs.backgroundColor : null,
    headerTool,
    images,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    forcedColors: window.matchMedia('(forced-colors: active)').matches,
  };
})()`;

const lumaOf = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Measure the anomaly signature inside a decoded PNG. */
function measureSignature(pngBuffer, evidence) {
  const img = decodePng(pngBuffer);
  const { width, height, channels, data } = img;
  const px = (x, y) => {
    const i = (y * width + x) * channels;
    return [data[i], data[i + 1], data[i + 2]];
  };

  let darkPixels = 0;
  let cyanPixels = 0;
  let cyanMinX = width, cyanMinY = height, cyanMaxX = -1, cyanMaxY = -1;
  let sumLuma = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = px(x, y);
      const lum = lumaOf([r, g, b]);
      sumLuma += lum;
      if (r < 28 && g < 28 && b < 28) darkPixels++;
      // Cyan ring / Highlight outline signature: saturated cyan like #56f3ff / Highlight.
      if (r < 130 && g > 170 && b > 180 && (b - r) > 80 && (g - r) > 80) {
        cyanPixels++;
        if (x < cyanMinX) cyanMinX = x;
        if (x > cyanMaxX) cyanMaxX = x;
        if (y < cyanMinY) cyanMinY = y;
        if (y > cyanMaxY) cyanMaxY = y;
      }
    }
  }

  const regionStats = (rect) => {
    if (!rect || rect.w <= 0 || rect.h <= 0) return null;
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(height, Math.ceil(rect.y + rect.h));
    let pixels = 0;
    let dark = 0;
    let bright = 0;
    let lumaSum = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const lum = lumaOf(px(x, y));
        pixels++;
        lumaSum += lum;
        if (lum < 80) dark++;
        if (lum > 180) bright++;
      }
    }
    return {
      pixels,
      meanLuma: Number((lumaSum / pixels).toFixed(2)),
      darkRatio: Number((dark / pixels).toFixed(4)),
      brightRatio: Number((bright / pixels).toFixed(4)),
    };
  };

  // Same region statistics but skipping pixels inside the route thumbnail
  // rectangles (D-T17 dark neon rendered card art).
  const regionStatsExcluding = (rect, excludeRects) => {
    if (!rect || rect.w <= 0 || rect.h <= 0) return null;
    const excluded = (x, y) =>
      excludeRects.some(
        (r) => r && r.w > 0 && r.h > 0
          && x >= Math.floor(r.x) && y >= Math.floor(r.y)
          && x < Math.ceil(r.x + r.w) && y < Math.ceil(r.y + r.h),
      );
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(height, Math.ceil(rect.y + rect.h));
    let pixels = 0;
    let dark = 0;
    let bright = 0;
    let lumaSum = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (excluded(x, y)) continue;
        const lum = lumaOf(px(x, y));
        pixels++;
        lumaSum += lum;
        if (lum < 80) dark++;
        if (lum > 180) bright++;
      }
    }
    if (pixels === 0) return null;
    return {
      pixels,
      meanLuma: Number((lumaSum / pixels).toFixed(2)),
      darkRatio: Number((dark / pixels).toFixed(4)),
      brightRatio: Number((bright / pixels).toFixed(4)),
    };
  };

  const sheetRegion = regionStats(evidence?.sheetRect);
  const routeImageRects = Array.isArray(evidence?.routeImageRects) ? evidence.routeImageRects : [];
  const sheetChromeRegion = regionStatsExcluding(evidence?.sheetRect, routeImageRects);

  // Cyan Highlight-ring probe scoped to the glass sheet chrome outside the
  // route thumbnails: a forced-colors selection outline sits just outside the
  // card image, while D-T17 neon art lives inside the excluded thumbnails and
  // the full-screen backdrop lies outside the sheet rect.
  let sheetCyanPixels = 0;
  let sheetChromeCyanPixels = 0;
  if (evidence?.sheetRect && evidence.sheetRect.w > 0) {
    const rect = evidence.sheetRect;
    const isCyan = ([r, g, b]) => r < 130 && g > 170 && b > 180 && (b - r) > 80 && (g - r) > 80;
    const excluded = (x, y) =>
      routeImageRects.some(
        (r) => r && r.w > 0 && r.h > 0
          && x >= Math.floor(r.x) && y >= Math.floor(r.y)
          && x < Math.ceil(r.x + r.w) && y < Math.ceil(r.y + r.h),
      );
    for (let y = Math.max(0, Math.floor(rect.y)); y < Math.min(height, Math.ceil(rect.y + rect.h)); y++) {
      for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(width, Math.ceil(rect.x + rect.w)); x++) {
        if (!isCyan(px(x, y))) continue;
        sheetCyanPixels++;
        if (!excluded(x, y)) sheetChromeCyanPixels++;
      }
    }
  }

  const headerToolRegion = regionStats(evidence?.headerTool?.rect);
  // Icon strokes must contrast strongly with the card behind them. Before the
  // T16 inline-icon fix the forced-colors gear was black on the black Canvas
  // card, so this ratio was ~0.
  let iconContrastRatio = 0;
  if (sheetRegion && headerToolRegion) {
    const rect = evidence.headerTool.rect;
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(height, Math.ceil(rect.y + rect.h));
    let contrasting = 0;
    let counted = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        counted++;
        if (Math.abs(lumaOf(px(x, y)) - sheetRegion.meanLuma) > 100) contrasting++;
      }
    }
    iconContrastRatio = Number((contrasting / counted).toFixed(4));
  }

  const total = width * height;
  return {
    size: { width, height },
    wholeImage: {
      meanLuma: Number((sumLuma / total).toFixed(2)),
      darkRatio: Number((darkPixels / total).toFixed(4)),
      cyanPixels,
      cyanRatio: Number((cyanPixels / total).toFixed(5)),
      cyanBBox: cyanPixels > 0 ? { x: cyanMinX, y: cyanMinY, w: cyanMaxX - cyanMinX + 1, h: cyanMaxY - cyanMinY + 1 } : null,
    },
    sheetRegion,
    sheetChromeRegion,
    sheetCyanPixels,
    sheetChromeCyanPixels,
    headerToolRegion,
    iconContrastRatio,
    // The recon anomaly: the card itself was near-pure-black with a cyan ring.
    signatureReproduced: Boolean(
      sheetRegion
      && sheetRegion.darkRatio > 0.5
      && sheetRegion.meanLuma < 60
      && cyanPixels > 120,
    ),
  };
}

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
    console.log('[anomaly-baseline] building game/dist …');
    await buildGame({ log: false });
  }
  const server = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${server.port}/`;
  const health = await fetch(`${baseUrl}index.html`);
  if (!health.ok || !(await health.text()).includes('id="app"')) {
    await server.close();
    throw new Error(`Static server did not serve game/dist/index.html (HTTP ${health.status})`);
  }

  const report = {
    task: 'T16',
    generatedAt: new Date().toISOString(),
    anomalyDescription: '320x568 English forced-colors tier: pure-black card, white stroke, cyan Highlight ring, missing settings icon (recon ux20)',
    shots: [],
    assertions: [],
    diffs: [],
    attribution: null,
    failures: 0,
  };
  let failures = 0;
  let forcedReproduced = false;

  try {
    for (const shot of SHOTS) {
      const url = `${baseUrl}?lang=${encodeURIComponent(shot.lang)}`;
      console.log(`[anomaly-baseline] capture ${shot.name} (${shot.width}x${shot.height}, ${shot.lang}${shot.forcedColors ? ', forced-colors' : ''})`);
      const handle = await launchChromeAndConnect({
        width: shot.width,
        height: shot.height,
        url,
        initScript: ONBOARDING_DONE_INIT,
        forcedColors: Boolean(shot.forcedColors),
      });
      let evidence = null;
      let signature = null;
      try {
        if (shot.openSettings) {
          await clickSelector(handle.session, '#btn-settings');
          await new Promise((r) => setTimeout(r, 400));
        }
        evidence = await handle.session.evaluate(COLLECT_EVIDENCE);
        const png = await savePng(handle.session, join(outDir, `${shot.name}.png`));
        signature = measureSignature(png, evidence);
        if (shot.forced && signature.signatureReproduced) forcedReproduced = true;
        report.shots.push({ name: shot.name, file: `${shot.name}.png`, evidence, signature });

        // Every referenced raster image must decode (no broken-asset class of bug).
        const broken = evidence.images.filter((img) => !img.complete || img.naturalWidth === 0);
        addAssertion(report, shot, 'no-broken-overlay-images', broken.length === 0, { broken });

        // The visible header tool (settings gear or back chevron) must exist as
        // an inline SVG (T16) or a decoded icon image.
        addAssertion(report, shot, 'header-tool-icon-present',
          Boolean(evidence.headerTool && evidence.headerTool.icon), evidence.headerTool);
        // And its strokes must contrast with the card: the original anomaly's
        // settings icon was loaded but painted black-on-black.
        addAssertion(report, shot, 'header-tool-icon-contrasts',
          signature.iconContrastRatio > 0.004, { iconContrastRatio: signature.iconContrastRatio });

        if (shot.forced) {
          // The forced-colors tier is the anomaly's actual trigger: system
          // Canvas is black in the emulated high-contrast dark palette, the
          // ButtonText hairline is white and the checked route card uses the
          // cyan Highlight outline. These are correct forced-colors behavior;
          // the pinned baseline documents the reproduction.
          addAssertion(report, shot, 'forced-colors-emulation-active',
            evidence.forcedColors === true, { forcedColors: evidence.forcedColors });
          addAssertion(report, shot, 'anomaly-signature-reproduced-under-forced-colors',
            signature.signatureReproduced, signature);
          addAssertion(report, shot, 'forced-highlight-cyan-ring-present',
            signature.wholeImage.cyanPixels > 120, signature.wholeImage);
        } else {
          // Normal (non-forced) tiers keep the T08+ light liquid-glass sheet.
          // Judge the glass chrome outside the D-T17 route thumbnail art.
          if (signature.sheetChromeRegion) {
            addAssertion(report, shot, 'sheet-remains-light-glass',
              signature.sheetChromeRegion.meanLuma >= 150, signature.sheetChromeRegion);
            addAssertion(report, shot, 'no-pure-black-card',
              signature.sheetChromeRegion.darkRatio < 0.25, signature.sheetChromeRegion);
          }
          addAssertion(report, shot, 'no-cyan-ring-signature',
            signature.sheetChromeCyanPixels < 60, {
              sheetChromeCyanPixels: signature.sheetChromeCyanPixels,
              sheetCyanPixels: signature.sheetCyanPixels,
              wholeImageCyanPixels: signature.wholeImage.cyanPixels,
            });
          addAssertion(report, shot, 'anomaly-signature-not-reproduced',
            !signature.signatureReproduced, signature);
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

    report.attribution = forcedReproduced
      ? {
          reproduced: true,
          trigger: 'forced-colors (high-contrast dark) tier at 320x568 English',
          conclusion: 'The anomaly is reproducible on current HEAD only under forced-colors emulation: the T08 glass sheet correctly maps .glass to system Canvas (black in the dark high-contrast palette) with a ButtonText white hairline, and the checked route card shows the cyan Highlight outline (the reported cyan ring). The missing settings icon was a real defect: Lucide icons loaded via <img src="/lucide/*.svg"> use stroke="currentColor" inside an isolated SVG document, so they stayed black and vanished on the black card. T16 inlined the icons as <svg class="icon"> so currentColor inherits ButtonText/CanvasText; the header-icon-contrasts assertion guards the fix. The same signature is visible in the committed T08 glass-390-light-forced-colors baseline, so the screenshot was a forced-colors capture rather than a stale build.',
        }
      : {
          reproduced: false,
          conclusion: 'Anomaly signature not reproduced on any pinned tier; archive as a historical build artifact and keep this script as the repeatable guard.',
        };
    console.log(`[anomaly-baseline] attribution: ${report.attribution.trigger ?? 'no reproduction'}`);
  } finally {
    await server.close();
  }

  failures += report.failures;
  await writeJson(join(outDir, 'anomaly-report.json'), report);
  if (update) await writeJson(join(BASELINE_DIR, 'anomaly-report.json'), report);
  console.log(`[anomaly-baseline] ${report.assertions.length} assertions, ${report.failures} failures; output ${outDir}`);
  if (failures > 0) {
    console.error(`[anomaly-baseline] ${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('[anomaly-baseline] all checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
