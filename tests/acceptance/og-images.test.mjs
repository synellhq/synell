import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import * as nodeModule from "node:module";

const root = process.cwd();
process.env.NODE_ENV = "test";

const ROOT_URL = pathToFileURL(root + "/").href;
const req = createRequire(join(root, "package.json"));
const ts = req("typescript");

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const STUBS = { "server-only": dataMod("export{}") };
const EMPTY = dataMod("export default {}");

function tryExt(spec, context, nextResolve, exts) {
  for (const e of exts) {
    try {
      return nextResolve(spec + e, context);
    } catch {}
  }
  return null;
}
const TS_EXTS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

assert.equal(typeof nodeModule.registerHooks, "function", "node:module registerHooks is available");
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    if (/\.css$/.test(specifier)) return { url: EMPTY, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const r = tryExt(new URL(specifier.slice(2), ROOT_URL).href, context, nextResolve, TS_EXTS);
      if (r) return r;
    }
    const noExt = !/\.[a-z]+$/i.test(specifier);
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && noExt) {
      const r = tryExt(specifier, context, nextResolve, TS_EXTS);
      if (r) return r;
    }
    const bareSubpath = /^(?:@[^/]+\/)?[^./@][^/:]*\/.+/.test(specifier) && noExt && !specifier.startsWith("node:");
    if (bareSubpath) {
      const r = tryExt(specifier, context, nextResolve, ["", ".js", "/index.js"]);
      if (r) return r;
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(ROOT_URL) && !url.includes("/node_modules/") && /\.tsx?$/.test(url) && !/\.d\.ts$/.test(url)) {
      const src = readFileSync(fileURLToPath(url), "utf8");
      const out = ts.transpileModule(src, {
        fileName: fileURLToPath(url),
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      });
      return { format: "module", source: out.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

async function load(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

function stripComments(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function expandHex(h) {
  let s = h.replace(/^#/, "").toLowerCase();
  if (s.length === 3 || s.length === 4) s = s.split("").map((c) => c + c).join("");
  return "#" + s.slice(0, 6);
}

const ALLOWED = new Set(["#f7f7f5", "#16181d", "#1f7a5c", "#d6eadf", "#6b6f76", "#ffffff"]);
const BANNED = /validated|proven|clinically|\bFDA\b|guarantee|accurate|testimonial/i;
const OG = "src/lib/og.tsx";
const HOME_OG = "app/opengraph-image.tsx";
const SOURCES_OG = "app/sources/opengraph-image.tsx";

function nearestOgFile(path) {
  const segs = path.split("/").filter(Boolean);
  for (let i = segs.length; i >= 0; i--) {
    const rel = ["app", ...segs.slice(0, i), "opengraph-image.tsx"].join("/");
    if (existsSync(join(root, rel))) return rel;
  }
  return null;
}

const rendered = new Map();
async function renderFile(rel) {
  if (rendered.has(rel)) return rendered.get(rel);
  const mod = await load(rel);
  assert.equal(typeof mod.default, "function", `${rel} has a default export function`);
  const res = await mod.default({ params: Promise.resolve({}) });
  assert.ok(res && typeof res.arrayBuffer === "function", `${rel} returns a Response`);
  const out = {
    status: res.status,
    type: res.headers.get("content-type"),
    bytes: Buffer.from(await res.arrayBuffer()),
  };
  rendered.set(rel, out);
  return out;
}

function pngSize(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.ok(buf.length > 24, "PNG has a header");
  assert.deepEqual([...buf.subarray(0, 8)], sig, "bytes are a PNG");
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test("src/lib/og.tsx exports renderOg, OG_SIZE and OG_CONTENT_TYPE", async () => {
  assert.ok(existsSync(join(root, OG)), `${OG} should exist`);
  const mod = await load(OG);
  assert.equal(typeof mod.renderOg, "function", "renderOg is exported");
  assert.deepEqual(mod.OG_SIZE, { width: 1200, height: 630 });
  assert.equal(mod.OG_CONTENT_TYPE, "image/png");
});

test("og.tsx uses the palette, lockup, sample line and stays offline and env-free", () => {
  const src = stripComments(read(OG));
  assert.match(src, /import\s*\{[^}]*\bImageResponse\b[^}]*\}\s*from\s*["']next\/og["']/, "imports ImageResponse from next/og");
  assert.match(src, /new\s+ImageResponse\(/, "returns an ImageResponse");
  const hexes = [...src.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)].map((m) => expandHex(m[0]));
  assert.deepEqual(hexes.filter((h) => !ALLOWED.has(h)), [], "only BRAND.md palette hexes");
  assert.ok(hexes.includes("#f7f7f5"), "surface background hex");
  assert.ok(hexes.includes("#1f7a5c"), "brand hex for the rule");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
  assert.doesNotMatch(src, BANNED, "no validation claims");
  assert.doesNotMatch(src, /src\/lib\/env/, "og.tsx does not import env");
  assert.doesNotMatch(src, /\bfetch\s*\(/, "no network font fetch");
  assert.doesNotMatch(src, /<title\b/, "no <title> inside the satori SVG");
  const lockup =
    (src.includes("M2 12 L4 7 L6 16 L8 9 L10 14 L12 12") && src.includes("M8 9.5 C7 8 3 8 3 10.5")) ||
    /from\s+["'][^"']*components\/brand\/Logo["']/.test(src);
  assert.ok(lockup, "draws the lockup mark and wordmark paths");
  assert.match(src, /from\s+["'][^"']*lib\/sample-report["']/, "imports sample-report");
  assert.match(src, /SAMPLE_REPORT/, "uses SAMPLE_REPORT");
  assert.match(src, /Sample data|loggedEffects\.label/, "labels the line 'Sample data'");
  assert.match(src, /from\s+["'][^"']*lib\/chart["']/, "reuses chart.ts scale helpers");
});

test("route files are thin: literal size, contentType, alt and a renderOg call", () => {
  for (const rel of [HOME_OG, SOURCES_OG]) {
    const src = stripComments(read(rel));
    assert.match(src, /export\s+const\s+size\s*=\s*\{\s*width\s*:\s*1200\s*,\s*height\s*:\s*630\s*\}/, `${rel} size`);
    assert.match(src, /export\s+const\s+contentType\s*=\s*["']image\/png["']/, `${rel} contentType`);
    assert.match(src, /export\s+const\s+alt\s*=/, `${rel} alt`);
    assert.match(src, /from\s+["'][^"']*lib\/og["']/, `${rel} imports src/lib/og`);
    assert.match(src, /\brenderOg\s*\(/, `${rel} calls renderOg`);
    assert.doesNotMatch(src, /src\/lib\/env/, `${rel} does not import env`);
  }
  assert.match(stripComments(read(HOME_OG)), /variant\s*:\s*["']home["']/, "home uses the home variant");
  const sources = stripComments(read(SOURCES_OG));
  assert.doesNotMatch(sources, /variant\s*:\s*["']home["']/, "/sources is not the home variant");
  assert.match(sources, /SITE_ROUTES|["']Sources["']/, "/sources title comes from SITE_ROUTES");
});

test("og:image for each live route returns 200, image/png, 1200x630", { timeout: 120_000 }, async () => {
  const { LIVE_ROUTES } = await load("src/lib/site.ts");
  assert.ok(LIVE_ROUTES.length >= 2, "live routes listed");
  for (const route of LIVE_ROUTES) {
    const rel = nearestOgFile(route.path);
    assert.ok(rel, `${route.path} has an opengraph-image`);
    const r = await renderFile(rel);
    assert.equal(r.status, 200, `${route.path} og:image status`);
    assert.match(String(r.type), /^image\/png/, `${route.path} og:image content-type`);
    assert.deepEqual(pngSize(r.bytes), { width: 1200, height: 630 }, `${route.path} og:image size`);
  }
});

test("home and /sources render different images", { timeout: 120_000 }, async () => {
  assert.ok(existsSync(join(root, SOURCES_OG)), `${SOURCES_OG} should exist`);
  const home = await renderFile(HOME_OG);
  const sources = await renderFile(SOURCES_OG);
  assert.ok(!home.bytes.equals(sources.bytes), "home (with sample line) differs from /sources");
});
