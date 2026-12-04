// Zero-dependency headless-Chromium driver for Neon Coaster visual baselines.
// Uses the Chrome DevTools Protocol over the built-in Node WebSocket (Node >= 22).
// No npm dependencies are required: the scripts build game/dist with the existing
// Vite toolchain and serve it with a tiny loopback static server.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

// This file lives at game/tests/visual/lib/visual.mjs: lib -> visual -> tests -> game.
export const VISUAL_LIB_DIR = dirname(fileURLToPath(import.meta.url));
export const VISUAL_DIR = resolve(VISUAL_LIB_DIR, '..');
export const GAME_DIR = resolve(VISUAL_LIB_DIR, '..', '..', '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

export function resolveChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'google-chrome';
}

export function buildGame({ log = true } = {}) {
  return new Promise((resolvePromise, reject) => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(npm, ['run', 'build'], {
      cwd: GAME_DIR,
      stdio: log ? 'inherit' : ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    if (!log) {
      child.stdout?.on('data', () => {});
      child.stderr?.on('data', () => {});
    }
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`npm run build exited with ${code}`));
    });
  });
}

export function startStaticServer(rootDir = join(GAME_DIR, 'dist')) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === '/') pathname = '/index.html';
      const filePath = normalize(join(rootDir, pathname));
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('forbidden');
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise((resolvePromise, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolvePromise({
        port,
        close: () => new Promise((closeResolve) => server.close(() => closeResolve())),
      });
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.eventListeners = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && this.pending.has(message.id)) {
        const entry = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) entry.reject(new Error(`CDP ${message.method ?? ''}: ${message.error.message}`));
        else entry.resolve(message.result);
      } else if (message.method) {
        this.eventListeners.get(message.method)?.forEach((fn) => fn(message.params));
      }
    };
  }

  static async connect(pageWsUrl) {
    const ws = new WebSocket(pageWsUrl);
    await new Promise((resolvePromise, reject) => {
      ws.onopen = () => resolvePromise();
      ws.onerror = () => reject(new Error('WebSocket connection failed'));
    });
    return new CdpSession(ws);
  }

  on(method, fn) {
    if (!this.eventListeners.has(method)) this.eventListeners.set(method, new Set());
    this.eventListeners.get(method).add(fn);
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    // CDP wraps the thrown expression as result.exceptionDetails while the
    // RemoteObject sits at result.result; check both shapes.
    const exceptionDetails = result.exceptionDetails ?? result.result?.exceptionDetails;
    if (exceptionDetails) {
      throw new Error('Page evaluation failed: ' + JSON.stringify(exceptionDetails));
    }
    return result.result?.value;
  }

  async screenshotPng() {
    const result = await this.send('Page.captureScreenshot', { format: 'png' });
    return Buffer.from(result.data, 'base64');
  }

  async close() {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
  }
}

export async function launchChromeAndConnect(options) {
  const chromeBin = resolveChrome();
  const userDataDir = mkdtempSync(join(tmpdir(), 'nc-visual-chrome-'));
  const args = [
    '--headless=new',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    '--force-color-profile=srgb',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const chrome = spawn(chromeBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let browserWsUrl = '';
  chrome.stderr.on('data', (chunk) => {
    const match = String(chunk).match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) browserWsUrl = match[1];
  });
  chrome.stdout.on('data', () => {});

  const deadline = Date.now() + 20000;
  while (!browserWsUrl && Date.now() < deadline) {
    if (chrome.exitCode !== null) throw new Error('Chrome exited before exposing DevTools endpoint');
    await sleep(100);
  }
  if (!browserWsUrl) {
    chrome.kill();
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error('Timed out waiting for Chrome DevTools endpoint');
  }
  const portMatch = browserWsUrl.match(/:(\d+)\//);
  const port = portMatch ? portMatch[1] : '';

  let pageTarget = null;
  const targetDeadline = Date.now() + 10000;
  while (Date.now() < targetDeadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) break;
    } catch {
      // DevTools HTTP endpoint not ready yet
    }
    await sleep(150);
  }
  if (!pageTarget) {
    chrome.kill();
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error('No usable Chrome page target');
  }

  const session = await CdpSession.connect(pageTarget.webSocketDebuggerUrl);
  try {
    await session.send('Page.enable');
    await session.send('Runtime.enable');
    if (options.initScript) {
      await session.send('Page.addScriptToEvaluateOnNewDocument', { source: options.initScript });
    }
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: options.width,
      height: options.height,
      deviceScaleFactor: options.deviceScaleFactor ?? 1,
      mobile: false,
    });
    const features = [];
    if (options.reducedMotion) features.push({ name: 'prefers-reduced-motion', value: 'reduce' });
    if (options.forcedColors) features.push({ name: 'forced-colors', value: 'active' });
    if (features.length) {
      await session.send('Emulation.setEmulatedMedia', { features });
    }
    await session.send('Page.navigate', { url: options.url });
    if (options.waitForApp === false) {
      await sleep(700);
    } else {
      await waitForAppReady(session);
    }
    return {
      session,
      close: async () => {
        await session.close();
        chrome.kill();
        await sleep(150);
        rmSync(userDataDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await session.close().catch(() => {});
    chrome.kill();
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error(`Chrome capture failed for ${options.url}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function waitForAppReady(session, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await session
      .evaluate(`Boolean(window.__NEON_COASTER__ && document.getElementById('ride-sheet'))`)
      .catch(() => false);
    if (ready) {
      await session.evaluate(`document.fonts ? document.fonts.ready : Promise.resolve()`).catch(() => {});
      await sleep(700);
      return;
    }
    await sleep(120);
  }
  throw new Error('App did not become ready in time');
}

/** Dispatch real Tab key events until the given selector is the active element. */
export async function tabFocus(session, selector, maxTabs = 14) {
  for (let i = 0; i < maxTabs; i++) {
    const matches = await session.evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return !!el && document.activeElement === el; })()`,
    );
    if (matches) return true;
    await session.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
    });
    await session.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9,
    });
    await sleep(90);
  }
  return false;
}

export async function clickSelector(session, selector) {
  await session.evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
  await sleep(250);
}

export async function savePng(session, filePath) {
  const png = await session.screenshotPng();
  await writeFile(filePath, png);
  return png;
}

// ---- Minimal PNG decoder (8-bit, color type 2 RGB or 6 RGBA, non-interlaced) ----

export function decodePng(buffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buffer.subarray(0, 8).equals(signature)) throw new Error('Not a PNG file');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const data = buffer.subarray(dataStart, dataStart + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataStart + length + 4;
  }
  if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth ${bitDepth}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  if (!channels) throw new Error(`Unsupported PNG color type ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(height * stride);
  let pos = 0;
  const prev = new Uint8Array(stride);
  const line = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    for (let x = 0; x < stride; x++) line[x] = raw[pos++];
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let value = line[x];
      switch (filter) {
        case 0: break;
        case 1: value = (value + a) & 255; break;
        case 2: value = (value + b) & 255; break;
        case 3: value = (value + ((a + b) >> 1)) & 255; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          value = (value + pr) & 255;
          break;
        }
        default: throw new Error(`Unsupported PNG filter ${filter}`);
      }
      // Write the reconstructed byte back so later pixels in this row use
      // the reconstructed left predictor (Sub/Paeth), not the raw byte.
      line[x] = value;
      out[y * stride + x] = value;
    }
    prev.set(line);
  }
  return { width, height, channels, data: out };
}

export function diffPng(baseline, current, deltaThreshold = 12) {
  const a = decodePng(baseline);
  const b = decodePng(current);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`Baseline size ${a.width}x${a.height} != current ${b.width}x${b.height}`);
  }
  const channels = Math.min(a.channels, b.channels);
  let changed = 0;
  let totalDelta = 0;
  const pixels = a.width * a.height;
  for (let i = 0; i < pixels; i++) {
    let maxDelta = 0;
    let sumDelta = 0;
    for (let c = 0; c < channels; c++) {
      const d = Math.abs(a.data[i * a.channels + c] - b.data[i * b.channels + c]);
      maxDelta = Math.max(maxDelta, d);
      sumDelta += d;
    }
    totalDelta += sumDelta / channels;
    if (maxDelta > deltaThreshold) changed++;
  }
  return {
    width: a.width,
    height: a.height,
    comparedPixels: pixels,
    changedPixels: changed,
    changedRatio: changed / pixels,
    meanChannelDelta: totalDelta / pixels,
  };
}

// ---- WCAG contrast helpers for the glass spot checks ----

export function parseRgba(color) {
  const match = color.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1].split(',').map((p) => p.trim());
  const r = Number(parts[0]);
  const g = Number(parts[1]);
  const b = Number(parts[2]);
  const a = parts[3] === undefined ? 1 : Number(parts[3]);
  if ([r, g, b, a].some((n) => Number.isNaN(n))) return null;
  return [r, g, b, a];
}

export function compositeOver(fg, bg) {
  const alpha = fg[3];
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function channelLuminance(value) {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function contrastRatio(a, b) {
  const la = 0.2126 * channelLuminance(a[0]) + 0.7152 * channelLuminance(a[1]) + 0.0722 * channelLuminance(a[2]);
  const lb = 0.2126 * channelLuminance(b[0]) + 0.7152 * channelLuminance(b[1]) + 0.0722 * channelLuminance(b[2]);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Extract color stops from a CSS linear-gradient string (best effort). */
export function gradientStops(backgroundImage) {
  const stops = [];
  const matches = backgroundImage.match(/rgba?\([^)]+\)/g) ?? [];
  for (const match of matches) {
    const parsed = parseRgba(match);
    if (parsed) stops.push(parsed);
  }
  return stops;
}

/**
 * Pixel-diff gate for committed baselines. Sub-2% changed pixels with tiny
 * mean delta are tolerated as headless anti-aliasing/scroll-blur noise; real
 * layout or material regressions move far more pixels.
 */
export const PIXEL_GATE = { maxChangedRatio: 0.02, maxMeanDelta: 2 };

export function parseArgs(argv) {
  const flags = new Set();
  const values = new Map();
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        values.set(key, argv[++i]);
      } else {
        flags.add(key);
      }
    } else {
      positional.push(arg);
    }
  }
  return { flags, values, positional };
}

export async function writeJson(filePath, value) {
  await writeFile(filePath, JSON.stringify(value, null, 2) + '\n');
}

/** Build a document-start script that seeds localStorage (e.g. onboarding done). */
export function localStorageInit(entries) {
  const statements = Object.entries(entries)
    .map(([key, value]) => `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)});`)
    .join('');
  return `try { ${statements} } catch (error) { /* storage unavailable */ }`;
}
