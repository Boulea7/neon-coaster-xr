#!/usr/bin/env node
// SPDX-License-Identifier: MIT
//
// check-vibelab.mjs — Neon Coaster XR local Vibe Lab manifest precheck.
//
// Validates android/vibelab.yaml against the PICO Vibe Lab submission contract
// evidenced on 2026-12-04:
//   - official @picoxr/pico-release-cli-cn@0.1.16 zod schema (enums/lengths)
//   - PICO Vibe Lab publishing guide asset specs (2560x1440 landscape/detail,
//     1024x1024 icon, byte limits, exact pixel dimensions)
//   - pico-space-pro-kit tools/spatial-lint Manifest <-> descriptor consistency
//     (SP-VIBELAB-001 asset bundle, SP-ANDROID-003 permission/capability match)
//
// Zero runtime dependencies: the YAML subset used by vibelab.yaml is parsed
// locally and PNG/JPEG headers are sniffed with Node built-ins. The companion
// check-vibelab.test.mjs covers the parser, the contract rules and the
// committed manifest.
//
// Usage:
//   node android/tools/check-vibelab.mjs                 # validate ../vibelab.yaml
//   node android/tools/check-vibelab.mjs --json          # machine-readable report
//   node android/tools/check-vibelab.mjs --manifest PATH # custom manifest path
//
// Exit code: 0 when there are no FAIL findings (WARN allowed), 1 otherwise.

import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, join, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CONTRACT = Object.freeze({
  nameMax: 50,
  sloganMax: 80,
  descriptionMax: 1000,
  versionNameMax: 50,
  notesMax: 1000,
  reviewNotesMax: 1000,
  contactEmailUtf8Max: 155,
  tagsCliCount: 1,
  tagsWebMax: 10,
  customTagMaxChars: 10,
  teammateMaxCount: 3,
  teammateCliMax: 20,
  customAiToolCliMax: 20,
  customAiToolWebMax: 10,
  customTechCliMax: 20,
  customTechWebMax: 10,
  videoMaxCount: 3,
  detailMin: 1,
  detailMax: 7,
  miB: 1024 * 1024,
  tagsPresetKeys: [
    "vibelab_server_vibe_app_tag_utility",
    "vibelab_server_vibe_app_tag_productivity",
    "vibelab_server_vibe_app_tag_education",
    "vibelab_server_vibe_app_tag_social_lifestyle",
    "vibelab_server_vibe_app_tag_media_entertainment",
    "vibelab_server_vibe_app_tag_strategy",
    "vibelab_server_vibe_app_tag_role_playing",
    "vibelab_server_vibe_app_tag_casual_puzzle",
    "vibelab_server_vibe_app_tag_action_shooter",
    "vibelab_server_vibe_app_tag_competitive",
    "vibelab_server_all_apps_type_other",
  ],
  categories: ["application", "game"],
  techPresets: ["android_spatial", "unity", "ue", "godot"],
  aiToolPresets: ["Claude Code", "Codex CLI", "Cursor", "Trae CLI", "GitHub Copilot"],
  features: [
    "body_tracking",
    "hand_tracking",
    "eye_tracking",
    "expression_simulation",
    "avatar",
    "mixed_reality",
    "mixed_reality_capture",
    "controller_support",
    "none",
  ],
  visibility: ["public", "private"],
  // PICO custom perception permissions that map to feature enums.
  featurePermissions: {
    eye_tracking: "com.picovr.permission.EYE_TRACKING",
    hand_tracking: "com.picovr.permission.HAND_TRACKING",
  },
  contestPrefix: "【PICO Space Program 参赛作品】",
});

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MANIFEST = resolve(SCRIPT_DIR, "..", "vibelab.yaml");
export const DEFAULT_MANIFEST_DIR = dirname(DEFAULT_MANIFEST);
export const DEFAULT_MANIFEST_XML = resolve(DEFAULT_MANIFEST_DIR, "app", "src", "main", "AndroidManifest.xml");

// ---------------------------------------------------------------------------
// Minimal YAML subset parser (block maps/sequences, | and > scalars, quoted
// and plain scalars, [] / {} empty flow values, comments and blank lines).
// ---------------------------------------------------------------------------

function parseScalar(raw) {
  const s = raw.trim();
  if (s === "") return null;
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
      (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
    const quote = s[0];
    const inner = s.slice(1, -1);
    return quote === '"'
      ? inner.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner.replace(/''/g, "'");
  }
  if (s === "null" || s === "~" || s === "Null" || s === "NULL") return null;
  if (s === "true" || s === "True" || s === "TRUE") return true;
  if (s === "false" || s === "False" || s === "FALSE") return false;
  if (s === "[]") return [];
  if (s === "{}") return {};
  if (/^-?\d+$/.test(s)) return Number.parseInt(s, 10);
  if (/^-?\d+\.\d+$/.test(s)) return Number.parseFloat(s);
  return s;
}

function isMapEntry(text) {
  return /^[A-Za-z0-9_.-]+\s*:(\s|$)/.test(text);
}

/**
 * Parse YAML text into JS values. Throws Error with a line hint on unsupported
 * constructs. Intentionally small: it covers the vibelab.yaml contract shape.
 */
export function parseYaml(input) {
  const rawLines = String(input).split(/\r?\n/);
  const rows = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    if (raw.trim() === "") continue;
    const text = raw.trimStart();
    if (text.startsWith("#")) continue;
    rows.push({ indent: raw.length - text.length, text, line: i + 1 });
  }

  let pos = 0;

  function parseBlockScalar(keyIndent, style) {
    const content = [];
    while (pos < rows.length && rows[pos].indent > keyIndent) {
      content.push(rows[pos].text);
      pos += 1;
    }
    if (style === "|") {
      return content.join("\n");
    }
    // Folded scalar: consecutive lines become spaces; blank-line separation
    // is already collapsed by the row filter, which is sufficient for notes.
    return content.join(" ");
  }

  function parseMap(indent, firstRow = null) {
    const obj = {};
    let row = firstRow;
    while (true) {
      if (!row) {
        if (pos >= rows.length) break;
        row = rows[pos];
        if (row.indent < indent) break;
        if (row.indent > indent) {
          throw new Error(`YAML parse error at line ${row.line}: unexpected indentation`);
        }
        if (row.text.startsWith("-")) break;
        pos += 1;
      }
      const current = row;
      row = null;
      const match = current.text.match(/^([A-Za-z0-9_.-]+):(?:\s*(.*))?$/);
      if (!match) {
        throw new Error(`YAML parse error at line ${current.line}: expected "key: value", got: ${current.text}`);
      }
      const key = match[1];
      const rest = (match[2] ?? "").trim();
      if (rest === "|" || rest === ">") {
        obj[key] = parseBlockScalar(current.indent, rest);
      } else if (rest === "") {
        if (pos < rows.length && rows[pos].indent > current.indent) {
          const childIndent = rows[pos].indent;
          if (rows[pos].text.startsWith("-")) {
            const [value, nextPos] = parseSequence(childIndent);
            obj[key] = value;
            pos = nextPos;
          } else {
            const [value, nextPos] = parseMap(childIndent);
            obj[key] = value;
            pos = nextPos;
          }
        } else {
          obj[key] = null;
        }
      } else {
        obj[key] = parseScalar(rest);
      }
    }
    return [obj, pos];
  }

  function parseSequence(indent) {
    const arr = [];
    while (pos < rows.length) {
      const row = rows[pos];
      if (row.indent !== indent || !row.text.startsWith("-")) break;
      pos += 1;
      const afterDash = row.text.slice(1).trimStart();
      if (afterDash === "") {
        if (pos < rows.length && rows[pos].indent > indent) {
          const childIndent = rows[pos].indent;
          if (rows[pos].text.startsWith("-")) {
            const [value, nextPos] = parseSequence(childIndent);
            arr.push(value);
            pos = nextPos;
          } else {
            const [value, nextPos] = parseMap(childIndent);
            arr.push(value);
            pos = nextPos;
          }
        } else {
          arr.push(null);
        }
      } else if (isMapEntry(afterDash)) {
        // Inline first map entry of a sequence item, e.g. "- id: X".
        // The entry text starts two columns after the dash's indent ("- key").
        const contentIndent = row.indent + 2;
        const virtual = { indent: contentIndent, text: afterDash, line: row.line };
        const [mapValue, nextPos] = parseMap(contentIndent, virtual);
        arr.push(mapValue);
        pos = nextPos;
      } else {
        arr.push(parseScalar(afterDash));
      }
    }
    return [arr, pos];
  }

  if (rows.length === 0) return {};
  if (rows[0].text.startsWith("-")) {
    const [value] = parseSequence(rows[0].indent);
    return value;
  }
  const [root] = parseMap(rows[0].indent);
  return root;
}

// ---------------------------------------------------------------------------
// Image header sniffing (PNG IHDR / JPEG SOF). No image decoding needed.
// ---------------------------------------------------------------------------

export function readImageHeader(filePath) {
  let buf;
  try {
    buf = readFileSync(filePath);
  } catch {
    return null;
  }
  if (buf.length >= 24 &&
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return { format: "png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < buf.length && buf[offset] === 0xff) offset += 1;
      const marker = buf[offset];
      offset += 1;
      // SOF0..SOF15 except DHT(0xC4), JPG(0xC8), DAC(0xCC) carry dimensions.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        return { format: "jpeg", width, height, bytes: buf.length };
      }
      if (offset + 2 > buf.length) break;
      const segmentLength = buf.readUInt16BE(offset);
      offset += segmentLength;
    }
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return { format: "webp", width: 0, height: 0, bytes: buf.length };
  }
  return null;
}

// ---------------------------------------------------------------------------
// AndroidManifest extraction (small regex reader; the manifest is authored by us).
// ---------------------------------------------------------------------------

export function readManifestFacts(manifestPath) {
  const facts = { exists: existsSync(manifestPath), windowContainerIds: [], permissions: [], raw: "" };
  if (!facts.exists) return facts;
  const raw = readFileSync(manifestPath, "utf8");
  facts.raw = raw;
  const idRe = /pico\.spatial\.windowcontainer\.id"\s+android:value="([^"]+)"/g;
  for (const m of raw.matchAll(idRe)) facts.windowContainerIds.push(m[1]);
  const permRe = /<uses-permission[^>]*android:name="([^"]+)"/g;
  for (const m of raw.matchAll(permRe)) facts.permissions.push(m[1]);
  return facts;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const cpLength = (s) => [...String(s)].length;

function finding(id, status, message, hint = "") {
  return { id, status, message, hint };
}

function checkAsset(findings, role, relPath, manifestDir, { width, height, maxBytes, exts, required = true }) {
  if (relPath === undefined || relPath === null || String(relPath).trim() === "") {
    if (required) findings.push(finding("media", "FAIL", `${role} 路径为空或缺失`, "填写相对 vibelab.yaml 所在目录的文件路径。"));
    return;
  }
  const rel = String(relPath).trim();
  if (rel.startsWith("uri:")) {
    findings.push(finding("media", "PASS", `${role}：远程资产 ${rel.slice(0, 48)}…，跳过本地校验`));
    return;
  }
  const abs = isAbsolute(rel) ? rel : join(manifestDir, rel);
  const ext = rel.split(".").pop().toLowerCase();
  if (!existsSync(abs)) {
    findings.push(finding("media", "FAIL", `${role} 文件不存在：${rel}`, "修正路径或先构建/导出该物料。"));
    return;
  }
  const header = readImageHeader(abs);
  if (!header || (header.format !== "png" && header.format !== "jpeg")) {
    findings.push(finding("media", "FAIL", `${role}（${rel}）无法识别为 JPEG/PNG`, "重新导出为 JPG/JPEG/PNG。"));
    return;
  }
  const problems = [];
  if (!exts.includes(ext)) problems.push(`扩展名 .${ext} 不在允许列表 ${exts.join("/")}`);
  const extMismatch = (header.format === "jpeg" && !["jpg", "jpeg"].includes(ext)) ||
    (header.format === "png" && ext !== "png");
  if (extMismatch) {
    findings.push(finding("media", "WARN", `${role} ${rel}：内容为 ${header.format.toUpperCase()}，扩展名 .${ext} 与内容不一致`, "按真实格式改扩展名或重新导出。"));
  }
  if (header.width !== width || header.height !== height) {
    problems.push(`尺寸 ${header.width}x${header.height}，要求精确 ${width}x${height}`);
  }
  if (header.bytes > maxBytes) {
    problems.push(`体积 ${(header.bytes / CONTRACT.miB).toFixed(2)} MiB 超过上限 ${maxBytes / CONTRACT.miB} MiB`);
  }
  const detail = `${rel}：${header.format.toUpperCase()} ${header.width}x${header.height}，${(header.bytes / 1024).toFixed(0)} KiB`;
  if (problems.length) {
    findings.push(finding("media", "FAIL", `${role} ${detail}；问题：${problems.join("；")}`, "按官方规格用精确像素重新导出。"));
  } else {
    findings.push(finding("media", "PASS", `${role} ${detail}`));
  }
}

/**
 * Validate a parsed manifest object. `manifestDir` is the directory the asset
 * paths are resolved against (the directory containing vibelab.yaml).
 */
export function validateManifestData(data, manifestDir, manifestPath = join(manifestDir, "vibelab.yaml")) {
  const findings = [];
  const C = CONTRACT;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    findings.push(finding("manifest", "FAIL", "vibelab.yaml 顶层必须是映射（app/version/build 三段）", "对照 android/vibelab.yaml 结构。"));
    return { findings, data };
  }
  const app = data.app && typeof data.app === "object" ? data.app : {};
  const version = data.version && typeof data.version === "object" ? data.version : {};
  const build = data.build && typeof data.build === "object" ? data.build : {};
  if (!data.app) findings.push(finding("manifest", "FAIL", "缺少 app 段", "补齐 app.name/slogan/description/tags/category/物料。"));
  if (!data.version) findings.push(finding("manifest", "FAIL", "缺少 version 段", "补齐 version.name 与 version.notes。"));
  if (!data.build) findings.push(finding("manifest", "FAIL", "缺少 build 段", "补齐 repo_url/visibility/tech_stack/ai_tool/ai_model/features。"));

  const strField = (section, key, max, label, { required = true, codePoints = false } = {}) => {
    const val = section[key];
    if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
      if (required) findings.push(finding("manifest", "FAIL", `${label}（${key}）缺失或为空`, `填写 ${key}，长度 1-${max} 字符。`));
      return null;
    }
    if (typeof val !== "string") {
      findings.push(finding("manifest", "FAIL", `${label}（${key}）必须是字符串，当前为 ${Array.isArray(val) ? "array" : typeof val}`, "改成字符串。"));
      return null;
    }
    const len = codePoints ? cpLength(val) : [...val].length;
    if (len > max) findings.push(finding("manifest", "FAIL", `${label}（${key}）${len} 字符，超过上限 ${max}`, `精简到 ${max} 字符以内。`));
    return val;
  };

  const name = strField(app, "name", C.nameMax, "应用名称");
  const slogan = strField(app, "slogan", C.sloganMax, "一句话简介");
  const description = strField(app, "description", C.descriptionMax, "应用简介", { codePoints: true });
  strField(version, "name", C.versionNameMax, "版本名");
  const notes = strField(version, "notes", C.notesMax, "版本说明", { codePoints: true });

  if (description) {
    const forbidden = [];
    if (/!\[[^\]]*\]\(/.test(description)) forbidden.push("图片");
    if (/^\s*#{4,}\s/m.test(description)) forbidden.push("四级以上标题");
    if (/^\s*>\s?/m.test(description)) forbidden.push("引用块");
    if (/~~[^~]+~~/.test(description)) forbidden.push("删除线");
    if (/<\/?[a-zA-Z][^>]*>/.test(description)) forbidden.push("原始 HTML");
    // A Markdown table needs a pipe delimiter row (---|---).
    if (/\|[-\s:|]+\|/.test(description) && /^\s*\|?[-\s:|]+\|?\s*$/m.test(description)) {
      forbidden.push("表格");
    }
    if (forbidden.length) {
      findings.push(finding("manifest", "WARN", `app.description 可能使用了白名单外 Markdown：${[...new Set(forbidden)].join("、")}`, "仅允许 H1-H3、加粗、有序/无序列表、超链接、代码块。"));
    }
    const firstLine = description.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
    if (!firstLine.startsWith(C.contestPrefix)) {
      findings.push(finding("contest_prefix", "WARN", `app.description 首行未发现参赛前缀 ${C.contestPrefix}`, "参加 2026 PICO Space Program 时按团队口径在简介首行加该前缀；提交前以当期表单/FAQ 为准。"));
    }
  }

  // category
  if (app.category === undefined || app.category === null) {
    findings.push(finding("manifest", "FAIL", "app.category 缺失", "设置 category: application 或 game。"));
  } else if (C.categories.includes(app.category)) {
    // ok
  } else if (app.category === "应用" || app.category === "游戏") {
    findings.push(finding("manifest", "WARN", `app.category 使用中文值 '${app.category}'；CLI yaml 契约要求小写枚举`, "改为 application 或 game。"));
  } else {
    findings.push(finding("manifest", "FAIL", `app.category='${app.category}' 非法，必须是 ${C.categories.join(" / ")}`, "改为 application（应用）或 game（游戏）。"));
  }

  // tags — CLI 0.1.16 contract: exactly one deduped preset key.
  const tags = app.tags;
  if (tags === undefined || tags === null) {
    findings.push(finding("manifest", "FAIL", "app.tags 缺失", "至少 1 个标签；CLI yaml 路线去重后必须恰好 1 个官方预设键。"));
  } else if (!Array.isArray(tags) || tags.length === 0) {
    findings.push(finding("manifest", "FAIL", "app.tags 必须是非空数组", "从官方 11 个预设键中选择。"));
  } else {
    const tagStrings = tags.map(String);
    for (const t of tagStrings) {
      if (!C.tagsPresetKeys.includes(t)) {
        findings.push(finding("manifest", "FAIL", `app.tags 含非官方预设键 '${t}'`, "改用 CONTRACT.tagsPresetKeys 中的官方键；网页表单可另选字典大类与 <=10 字符自定义标签。"));
      }
    }
    const unique = [...new Set(tagStrings)];
    if (unique.length !== C.tagsCliCount) {
      findings.push(finding("manifest", "FAIL", `app.tags 去重后有 ${unique.length} 个键（${unique.join(", ")}）；CLI 0.1.16 契约要求恰好 1 个预设键`, "CLI/yaml 路线只保留 1 个最贴切的预设键；网页表单路线可多选最多 10 个标签。"));
    }
  }

  // media fields
  checkAsset(findings, "app.icon 图标", app.icon, manifestDir, {
    width: 1024, height: 1024, maxBytes: 4 * C.miB, exts: ["jpg", "jpeg", "png"], required: false,
  });
  checkAsset(findings, "app.landscape 宽海报", app.landscape, manifestDir, {
    width: 2560, height: 1440, maxBytes: 5 * C.miB, exts: ["jpg", "jpeg", "png"], required: true,
  });
  const details = app.detail_images;
  if (details === undefined || details === null) {
    findings.push(finding("media", "FAIL", "app.detail_images 缺失（必填 1-7 张 2560x1440 详情图）", "列出 1-7 张精确 2560x1440 的 JPG/PNG。"));
  } else if (!Array.isArray(details) || details.length < C.detailMin || details.length > C.detailMax) {
    findings.push(finding("media", "FAIL", `app.detail_images 数量非法：${JSON.stringify(details)}；要求 ${C.detailMin}-${C.detailMax} 张`, "提供 1-7 张 2560x1440、每张 <=5 MiB 的图片。"));
  } else {
    details.forEach((p, idx) => {
      checkAsset(findings, `app.detail_images[${idx + 1}] 详情图`, p, manifestDir, {
        width: 2560, height: 1440, maxBytes: 5 * C.miB, exts: ["jpg", "jpeg", "png"], required: true,
      });
    });
  }

  // videos
  const videos = app.videos ?? [];
  if (!Array.isArray(videos)) {
    findings.push(finding("manifest", "FAIL", "app.videos 必须是数组", "无视频写 videos: []。"));
  } else if (videos.length > C.videoMaxCount) {
    findings.push(finding("manifest", "FAIL", `app.videos 最多 ${C.videoMaxCount} 个，当前 ${videos.length}`, "删减到 3 个以内。"));
  } else {
    videos.forEach((item, idx) => {
      if (!item || typeof item !== "object" || !item.file || !item.cover) {
        findings.push(finding("manifest", "FAIL", `app.videos[${idx + 1}] 必须含 file 与 cover 两个非空路径`, "视频为 MP4 1080p/1440p <=500 MiB，封面 2560x1440 <=5 MiB。"));
        return;
      }
      checkAsset(findings, `app.videos[${idx + 1}].cover 封面`, item.cover, manifestDir, {
        width: 2560, height: 1440, maxBytes: 5 * C.miB, exts: ["jpg", "jpeg", "png"], required: true,
      });
      const videoAbs = isAbsolute(item.file) ? item.file : join(manifestDir, String(item.file));
      if (!existsSync(videoAbs)) {
        findings.push(finding("media", "WARN", `app.videos[${idx + 1}].file 视频当前不存在：${item.file}`, "T25 成片入库后该检查转为内容校验。"));
      }
    });
  }

  // version optional fields
  const email = version.contact_email;
  if (email) {
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      findings.push(finding("manifest", "FAIL", `version.contact_email=${JSON.stringify(email)} 不是合法邮箱`, "填写合法邮箱或删除该字段。"));
    } else if (Buffer.byteLength(email, "utf8") > C.contactEmailUtf8Max) {
      findings.push(finding("manifest", "FAIL", "version.contact_email UTF-8 字节数超过 155", "缩短邮箱。"));
    }
  }
  if (typeof version.review_notes === "string" && cpLength(version.review_notes) > C.reviewNotesMax) {
    findings.push(finding("manifest", "FAIL", "version.review_notes 超过 1000 字符", "精简测试路径说明。"));
  }

  // build section
  const repoUrl = build.repo_url;
  if (!repoUrl || typeof repoUrl !== "string") {
    findings.push(finding("manifest", "FAIL", "build.repo_url 缺失", "填写 https://github.com/<owner>/<repo>。"));
  } else if (!/^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+(?:\.git)?\/?$/.test(repoUrl.trim())) {
    findings.push(finding("manifest", "FAIL", `build.repo_url=${JSON.stringify(repoUrl)} 不符合 GitHub 仓库 URL 契约`, "格式 https://github.com/<用户名>/<仓库名>。"));
  }
  if (!C.visibility.includes(build.repo_visibility)) {
    findings.push(finding("manifest", "FAIL", `build.repo_visibility=${JSON.stringify(build.repo_visibility)} 非法，必须是 public / private`, "公开仓填 public。"));
  }
  const sha = build.commit_sha;
  if (sha !== undefined && sha !== null && String(sha).trim() !== "") {
    const shaStr = String(sha).trim();
    if (!/^[0-9a-fA-F]{40}$/.test(shaStr) || /^0{40}$/.test(shaStr)) {
      findings.push(finding("manifest", "FAIL", `build.commit_sha=${shaStr} 不是合法 40 位 SHA（或为全零占位）`, "用 git rev-parse HEAD 取完整 SHA；省略时 CLI 使用本地 HEAD。"));
    }
  }
  const tech = build.tech_stack;
  if (!tech || typeof tech !== "string") {
    findings.push(finding("manifest", "FAIL", "build.tech_stack 缺失", "填预设 android_spatial/unity/ue/godot 或 <=20 字符自定义值。"));
  } else if (!C.techPresets.includes(tech)) {
    if ([...tech].length > C.customTechCliMax) {
      findings.push(finding("manifest", "FAIL", `build.tech_stack=${JSON.stringify(tech)} 既非预设也超过 CLI 自定义上限 20 字符`, "改用预设或缩短自定义名称。"));
    } else if ([...tech].length > C.customTechWebMax) {
      findings.push(finding("manifest", "WARN", `build.tech_stack 自定义值 '${tech}' 为 ${[...tech].length} 字符：CLI 允许 <=20，但网页表单“其他”限 <=10`, "网页表单提交时缩短到 10 字符内，或按赛道结论选择预设。"));
    }
  }
  const aiTool = build.ai_tool;
  if (!aiTool || typeof aiTool !== "string") {
    findings.push(finding("manifest", "FAIL", "build.ai_tool 缺失（必填且面向用户展示）", "按真实生产工具填预设或 <=20 字符自定义值。"));
  } else if (!C.aiToolPresets.includes(aiTool)) {
    if ([...aiTool].length > C.customAiToolCliMax) {
      findings.push(finding("manifest", "FAIL", `build.ai_tool=${JSON.stringify(aiTool)} 超过 CLI 自定义上限 20 字符`, "改用预设名或缩短。"));
    } else if ([...aiTool].length > C.customAiToolWebMax) {
      findings.push(finding("manifest", "WARN", `build.ai_tool 自定义值 '${aiTool}' 为 ${[...aiTool].length} 字符：网页表单“其他”限 <=10`, "优先使用官方预设 Claude Code / Codex CLI / Cursor / Trae CLI / GitHub Copilot。"));
    }
  }
  const aiModel = build.ai_model;
  if (!aiModel || typeof aiModel !== "string" || aiModel.trim() === "") {
    findings.push(finding("manifest", "FAIL", "build.ai_model 缺失（必填且面向用户展示）", "填写真实使用的主要模型名。"));
  }
  const features = build.features;
  if (features === undefined || features === null) {
    findings.push(finding("manifest", "FAIL", "build.features 缺失（至少 1 项枚举）", "从 9 个特性枚举中选择真机已实现并有降级路径的能力。"));
  } else if (!Array.isArray(features) || features.length === 0) {
    findings.push(finding("manifest", "FAIL", "build.features 必须是非空数组", "至少声明 1 项枚举。"));
  } else {
    const feats = features.map(String);
    for (const f of feats) {
      if (!C.features.includes(f)) {
        findings.push(finding("manifest", "FAIL", `build.features 含非法枚举 '${f}'`, "只接受 9 个枚举键：body_tracking/hand_tracking/eye_tracking/expression_simulation/avatar/mixed_reality/mixed_reality_capture/controller_support/none。"));
      }
    }
    if (feats.includes("none") && new Set(feats).size > 1) {
      findings.push(finding("manifest", "FAIL", "build.features 中 'none' 不可与其他特性组合", "无声明能力时只保留 none。"));
    }
  }
  const teammates = build.teammates ?? [];
  if (!Array.isArray(teammates)) {
    findings.push(finding("manifest", "FAIL", "build.teammates 必须是数组", "无队友写 []。"));
  } else {
    if (teammates.length > C.teammateMaxCount) {
      findings.push(finding("manifest", "FAIL", `build.teammates 最多 ${C.teammateMaxCount} 人，当前 ${teammates.length}`, "删减到 3 人以内。"));
    }
    const names = teammates.map(String);
    if (new Set(names).size !== names.length) {
      findings.push(finding("manifest", "FAIL", "build.teammates 有重复成员", "去重。"));
    }
    for (const t of names) {
      if (!t.trim()) findings.push(finding("manifest", "FAIL", "build.teammates 含空名", "每项填写成员名。"));
      else if ([...t].length > C.teammateCliMax) findings.push(finding("manifest", "FAIL", `队友名 '${t}' 超过 CLI 上限 20 字符`, "缩短。"));
    }
  }

  // Team extension cross-checks (WARN level; these are CI/release hints).
  if (build.apk_path && typeof build.apk_path === "string") {
    const apkAbs = isAbsolute(build.apk_path) ? build.apk_path : join(manifestDir, build.apk_path);
    if (!existsSync(apkAbs)) {
      findings.push(finding("release", "WARN", `build.apk_path 指向的产物当前不存在：${build.apk_path}`, "提交前在 android/ 执行 ./gradlew :app:assembleRelease 生成该 APK；云构建会自行产出。"));
    }
  }
  if (build.page_size_kb !== undefined && build.page_size_kb !== 16) {
    findings.push(finding("release", "WARN", `build.page_size_kb=${build.page_size_kb}；团队 enforce 口径要求 16`, "设置 page_size_kb: 16。"));
  }

  // Manifest <-> descriptor consistency (spatial-lint SP-VIBELAB / SP-ANDROID-003).
  const manifestXmlPath = join(manifestDir, "app", "src", "main", "AndroidManifest.xml");
  const facts = readManifestFacts(manifestXmlPath);
  if (!facts.exists) {
    findings.push(finding("manifest_consistency", "WARN", `未找到 AndroidManifest.xml：${manifestXmlPath}`, "跳过 Manifest 一致性核对。"));
  } else {
    const spatial = data.spatial;
    const containers = spatial && typeof spatial === "object" && Array.isArray(spatial.containers) ? spatial.containers : [];
    for (const c of containers) {
      if (!c || typeof c !== "object" || !c.id || !["planar", "stage"].includes(c.form)) {
        findings.push(finding("manifest_consistency", "FAIL", `spatial.containers 项结构非法：${JSON.stringify(c)}`, "每项形如 - id: \"NeonCoasterStage\" / form: \"planar\"。"));
        continue;
      }
      if (!facts.windowContainerIds.includes(c.id)) {
        findings.push(finding("manifest_consistency", "FAIL", `vibelab spatial.containers 声明窗口 '${c.id}'，但 AndroidManifest 的 pico.spatial.windowcontainer.id 为 [${facts.windowContainerIds.join(", ")}]`, "两处窗口容器 ID 必须一致。"));
      } else {
        findings.push(finding("manifest_consistency", "PASS", `空间窗口容器 '${c.id}' 与 AndroidManifest meta-data 一致`));
      }
    }
    for (const id of facts.windowContainerIds) {
      if (!containers.some((c) => c && c.id === id)) {
        findings.push(finding("manifest_consistency", "WARN", `AndroidManifest 声明窗口容器 '${id}'，vibelab spatial.containers 未列出`, "团队扩展建议同步列出；官方 CLI 不读 spatial 段。"));
      }
    }
    const feats = Array.isArray(build.features) ? build.features.map(String) : [];
    for (const [feature, permission] of Object.entries(C.featurePermissions)) {
      if (feats.includes(feature) && !facts.permissions.includes(permission)) {
        findings.push(finding("manifest_consistency", "FAIL", `build.features 声明 ${feature} 但 AndroidManifest 缺少 ${permission}`, "补齐权限声明，或从 features 移除未实现/未授权的能力。"));
      }
    }
  }

  const failCount = findings.filter((f) => f.status === "FAIL").length;
  const warnCount = findings.filter((f) => f.status === "WARN").length;
  const passCount = findings.filter((f) => f.status === "PASS").length;
  if (failCount === 0) {
    findings.push(finding("manifest", "PASS", `vibelab.yaml 契约校验通过（${passCount} PASS / ${warnCount} WARN）`, warnCount ? "WARN 项为提交表单前的人工确认项，不阻断预检。" : ""));
  }
  return { findings, data, summary: { PASS: passCount + (failCount === 0 ? 0 : 0), WARN: warnCount, FAIL: failCount } };
}

export function checkManifestFile(manifestPath = DEFAULT_MANIFEST) {
  const text = readFileSync(manifestPath, "utf8");
  let data;
  try {
    data = parseYaml(text);
  } catch (err) {
    return {
      manifestPath,
      data: null,
      findings: [finding("manifest", "FAIL", `vibelab.yaml 解析失败：${err.message}`, "检查缩进（仅空格）、冒号后空格与块标量缩进。")],
      summary: { PASS: 0, WARN: 0, FAIL: 1 },
    };
  }
  const manifestDir = dirname(resolve(manifestPath));
  const result = validateManifestData(data, manifestDir, manifestPath);
  // The aggregate PASS line already counts; recompute summary including it.
  const counts = { PASS: 0, WARN: 0, FAIL: 0 };
  for (const f of result.findings) counts[f.status] += 1;
  result.summary = counts;
  result.manifestPath = manifestPath;
  return result;
}

function printHuman(result) {
  const order = { FAIL: 0, WARN: 1, PASS: 2 };
  const lines = [];
  lines.push(`Vibe Lab manifest precheck: ${result.manifestPath}`);
  for (const f of [...result.findings].sort((a, b) => order[a.status] - order[b.status])) {
    lines.push(`[${f.status.padEnd(4)}] ${f.id} :: ${f.message}`);
    if (f.hint && f.status !== "PASS") lines.push(`         hint: ${f.hint}`);
  }
  const { PASS, WARN, FAIL } = result.summary;
  lines.push("");
  lines.push(`Summary: ${PASS} PASS, ${WARN} WARN, ${FAIL} FAIL — verdict: ${FAIL > 0 ? "FAIL" : "PASS"}`);
  if (FAIL === 0 && WARN > 0) {
    lines.push("WARN items are non-blocking draft confirmations (web-form limits, pending assets/builds).");
  }
  process.stdout.write(lines.join("\n") + "\n");
}

function main() {
  const args = process.argv.slice(2);
  let manifestPath = DEFAULT_MANIFEST;
  let asJson = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--json") asJson = true;
    else if (arg === "--manifest") manifestPath = resolve(args[++i]);
    else if (arg === "-h" || arg === "--help") {
      process.stdout.write("Usage: node android/tools/check-vibelab.mjs [--json] [--manifest PATH]\n");
      return;
    } else {
      process.stderr.write(`Unknown argument: ${arg}\n`);
      process.exit(2);
    }
  }
  const result = checkManifestFile(manifestPath);
  if (asJson) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } else {
    printHuman(result);
  }
  process.exitCode = result.summary.FAIL > 0 ? 1 : 0;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (invokedPath === import.meta.url) {
  main();
}
