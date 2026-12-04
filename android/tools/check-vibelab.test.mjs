// Tests for android/tools/check-vibelab.mjs — contract parser, rule engine and
// the committed android/vibelab.yaml regression. Run with: node --test android/tools/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  parseYaml,
  validateManifestData,
  checkManifestFile,
  readImageHeader,
  DEFAULT_MANIFEST,
  DEFAULT_MANIFEST_DIR,
  CONTRACT,
} from "./check-vibelab.mjs";

/** Build a minimal PNG buffer whose IHDR declares the given dimensions. */
function pngBuffer(width, height) {
  const buf = Buffer.alloc(33);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  sig.forEach((b, i) => buf.writeUInt8(b, i));
  buf.writeUInt32BE(13, 8); // IHDR chunk length
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf.writeUInt8(8, 24); // bit depth
  buf.writeUInt8(2, 25); // color type RGB
  return buf;
}

function writeFixture(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, content);
  }
}

const VALID_YAML = `
app:
  id: null
  name: "Test Coaster XR"
  slogan: "A short truthful slogan"
  description: |
    【PICO Space Program 参赛作品】
    A coaster game with three routes and controller support.
    - bullet one
    - bullet two
  tags:
    - vibelab_server_vibe_app_tag_action_shooter
  category: game
  icon: icon.png
  landscape: landscape.png
  detail_images:
    - detail-1.png
  videos: []
version:
  name: "0.1.0"
  notes: "Initial release notes."
build:
  repo_url: "https://github.com/owner/repo"
  repo_visibility: public
  tech_stack: android_spatial
  ai_tool: "Claude Code"
  ai_model: "Claude Sonnet"
  features:
    - controller_support
    - mixed_reality
  teammates: []
spatial:
  containers:
    - id: "TestStage"
      form: "planar"
      style: "1"
`;

const OLD_STYLE_YAML = `
app:
  name: "霓虹过山车 XR (Neon Coaster XR)"
  slogan: "Three offline coaster routes for PICO Space Pro"
  description: >
    Climb above Rainline City and dive 143 metres. Cast at targets on the
    moonlit Arcane Castle Express or collect postmarks along Tidepost Run.
  tags:
    - WebXR
    - Roller Coaster
    - VR Game
    - MR Passthrough
    - PICO Space Pro
    - Cyberpunk
    - Arcane
  category: Games
  icon: app/src/main/res/mipmap-xxxhdpi/ic_spatial_launcher.png
  videos: []
version:
  name: "V0.1.0"
  notes: "Three playable routes with Chinese and English menus."
build:
  repo_url: "https://github.com/Boulea7/neon-coaster-xr"
  repo_visibility: public
  tech_stack: webxr_android_hybrid
  ai_tool: antigravity
  ai_model: gemini-4-neon-xhigh
  features:
    - "Real Catmull-Rom spline physics with gravity energy conservation"
    - "Full VR, Comfort Vignette shader, and MR Passthrough Cockpit"
    - "Controller ray, gaze and touch rail shooting with combos"
    - "100% offline loopback HTTP server bundling Three.js build"
    - "PICO OS 6 3-layer 1024x1024 icon and 16 KB ELF alignment"
`;

test("parseYaml handles the committed manifest shape", () => {
  const data = parseYaml(readFileSync(DEFAULT_MANIFEST, "utf8"));
  assert.equal(data.app.category, "game");
  assert.deepEqual(data.app.tags, [CONTRACT.tagsPresetKeys[8]]);
  assert.equal(data.app.landscape, "assets/banner-wide-2560x1440.png");
  assert.deepEqual(data.app.detail_images, ["assets/banner-wide-2560x1440.png"]);
  assert.deepEqual(data.build.features, ["controller_support", "mixed_reality"]);
  assert.equal(data.build.ai_tool, "Claude Code");
  assert.equal(data.spatial.containers[0].id, "NeonCoasterStage");
  assert.equal(data.spatial.containers[0].form, "planar");
  assert.equal(data.build.abi[0], "arm64-v8a");
  assert.ok(data.app.description.startsWith(CONTRACT.contestPrefix));
  assert.ok(data.app.description.includes("雨线城"));
});

test("parseYaml supports block scalars, inline maps, null and flow empty", () => {
  const data = parseYaml(`
a: |
  line one
  line two
b: >
  folded
  words
c: null
d: []
e:
  - id: One
    form: planar
  - id: Two
    form: stage
f: "quoted: value"
`);
  assert.equal(data.a, "line one\nline two");
  assert.equal(data.b, "folded words");
  assert.equal(data.c, null);
  assert.deepEqual(data.d, []);
  assert.deepEqual(data.e, [
    { id: "One", form: "planar" },
    { id: "Two", form: "stage" },
  ]);
  assert.equal(data.f, "quoted: value");
});

test("valid fixture with exact-size assets and matching manifest has zero FAIL", () => {
  const dir = mkdtempSync(join(tmpdir(), "vibelab-valid-"));
  try {
    writeFixture(dir, {
      "vibelab.yaml": VALID_YAML,
      "icon.png": pngBuffer(1024, 1024),
      "landscape.png": pngBuffer(2560, 1440),
      "detail-1.png": pngBuffer(2560, 1440),
      "app/src/main/AndroidManifest.xml": `<?xml version="1.0"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application>
    <activity android:name=".MainActivity">
      <meta-data android:name="pico.spatial.windowcontainer.id" android:value="TestStage" />
    </activity>
  </application>
</manifest>`,
    });
    const result = checkManifestFile(join(dir, "vibelab.yaml"));
    const fails = result.findings.filter((f) => f.status === "FAIL");
    assert.deepEqual(fails.map((f) => f.message), [], `unexpected FAILs: ${JSON.stringify(fails, null, 2)}`);
    assert.equal(result.summary.FAIL, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the original 16 contract violations are all detected", () => {
  const dir = mkdtempSync(join(tmpdir(), "vibelab-old-"));
  try {
    writeFixture(dir, {
      "vibelab.yaml": OLD_STYLE_YAML,
      // The old manifest referenced the real 1024 launcher icon path; provide it
      // so icon asset validation does not add an extra failure.
      "app/src/main/res/mipmap-xxxhdpi/ic_spatial_launcher.png": pngBuffer(1024, 1024),
    });
    const result = checkManifestFile(join(dir, "vibelab.yaml"));
    const allFails = result.findings.filter((f) => f.status === "FAIL");
    // Parity with the reference checker's original 16 FAIL summary:
    // 1 category + 7 non-preset tags + 1 tag-count + 1 landscape field +
    // 1 detail_images field + 5 illegal features = 16.
    assert.equal(allFails.length, 16, allFails.map((f) => `[${f.id}] ${f.message}`).join("\n"));
    const messages = allFails.map((f) => f.message).join("\n");
    assert.ok(messages.includes("app.category='Games' 非法"));
    assert.ok(messages.includes("'Cyberpunk'"));
    assert.ok(messages.includes("去重后有 7 个键"));
    assert.ok(messages.includes("app.landscape 宽海报"));
    assert.ok(messages.includes("app.detail_images 缺失"));
    assert.ok(messages.includes("含非法枚举 'Real Catmull-Rom"));
    // The two length-bound custom AI/tech values are WARNs, not FAILs.
    assert.ok(result.findings.some((f) => f.status === "WARN" && f.message.includes("webxr_android_hybrid")));
    assert.ok(result.findings.some((f) => f.status === "WARN" && f.message.includes("antigravity")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("wrong asset dimensions and missing container consistency fail", () => {
  const dir = mkdtempSync(join(tmpdir(), "vibelab-bad-"));
  try {
    writeFixture(dir, {
      "vibelab.yaml": VALID_YAML.replace("landscape.png", "landscape-small.png"),
      "icon.png": pngBuffer(1024, 1024),
      "landscape-small.png": pngBuffer(1280, 720),
      "detail-1.png": pngBuffer(2560, 1440),
      "app/src/main/AndroidManifest.xml": `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application><activity android:name=".MainActivity">
    <meta-data android:name="pico.spatial.windowcontainer.id" android:value="DifferentId" />
  </activity></application></manifest>`,
    });
    const result = checkManifestFile(join(dir, "vibelab.yaml"));
    const messages = result.findings.filter((f) => f.status === "FAIL").map((f) => f.message).join("\n");
    assert.ok(messages.includes("尺寸 1280x720，要求精确 2560x1440"), messages);
    assert.ok(messages.includes("'TestStage'"), messages);
    assert.ok(messages.includes("DifferentId"), messages);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("feature/permission mismatch is a consistency FAIL", () => {
  const data = parseYaml(VALID_YAML.replace(
    "    - mixed_reality\n",
    "    - mixed_reality\n    - eye_tracking\n",
  ));
  const dir = mkdtempSync(join(tmpdir(), "vibelab-perm-"));
  try {
    writeFixture(dir, {
      "icon.png": pngBuffer(1024, 1024),
      "landscape.png": pngBuffer(2560, 1440),
      "detail-1.png": pngBuffer(2560, 1440),
      "app/src/main/AndroidManifest.xml": `<manifest xmlns:android="http://schemas.android.com/apk/res/android"/>`,
    });
    const { findings } = validateManifestData(data, dir);
    assert.ok(findings.some((f) => f.status === "FAIL" && f.message.includes("eye_tracking") && f.message.includes("EYE_TRACKING")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readImageHeader sniffs the real committed banner and icon", () => {
  const banner = readImageHeader(join(DEFAULT_MANIFEST_DIR, "assets", "banner-wide-2560x1440.png"));
  assert.equal(banner.format, "png");
  assert.equal(banner.width, 2560);
  assert.equal(banner.height, 1440);
  const icon = readImageHeader(join(DEFAULT_MANIFEST_DIR, "app", "src", "main", "res", "mipmap-xxxhdpi", "ic_spatial_launcher.png"));
  assert.equal(icon.width, 1024);
  assert.equal(icon.height, 1024);
});

test("the committed android/vibelab.yaml passes the precheck with zero FAIL", () => {
  const result = checkManifestFile(DEFAULT_MANIFEST);
  const fails = result.findings.filter((f) => f.status === "FAIL");
  assert.deepEqual(fails.map((f) => f.message), [], `committed manifest has FAILs: ${JSON.stringify(fails, null, 2)}`);
  assert.equal(result.summary.FAIL, 0);
});

test("CLI exits 0 with --json on the committed manifest", () => {
  const out = execFileSync(process.execPath, [new URL("./check-vibelab.mjs", import.meta.url).pathname, "--json"], {
    encoding: "utf8",
  });
  const report = JSON.parse(out);
  assert.equal(report.summary.FAIL, 0);
  assert.ok(report.findings.some((f) => f.id === "manifest_consistency" && f.status === "PASS"));
});
