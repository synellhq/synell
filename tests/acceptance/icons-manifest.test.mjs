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

async function png(res, label) {
  assert.ok(res && typeof res.arrayBuffer === "function", `${label} returns a Response`);
  assert.equal(res.status, 200, `${label} status 200`);
  assert.match(String(res.headers.get("content-type")), /^image\/png/, `${label} content-type image/png`);
  const buf = Buffer.from(await res.arrayBuffer());
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.ok(buf.length > 24, `${label} has a PNG header`);
  assert.deepEqual([...buf.subarray(0, 8)], sig, `${label} bytes are a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const ICON_ROUTE = "app/icons/[size]/route.tsx";
const APPLE_ROUTE = "app/apple-icon.png/route.tsx";

test("app/icon.svg is the Synell mark from public/brand/synell-mark.svg", () => {
  const svg = read("app/icon.svg");
  assert.equal(svg, read("public/brand/synell-mark.svg"), "icon.svg is an unmodified copy of the brand mark");
  assert.ok(svg.includes("M2 12 L4 7 L6 16 L8 9 L10 14 L12 12"), "draws the mark");
});

test("src/lib/icons.tsx exports renderMarkIcon using palette hexes only and no env", async () => {
  const src = stripComments(read("src/lib/icons.tsx"));
  assert.match(src, /new\s+ImageResponse\(/, "builds an ImageResponse");
  const hexes = [...src.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)].map((m) => expandHex(m[0]));
  assert.ok(hexes.includes("#1f7a5c"), "uses the brand green");
  assert.deepEqual(hexes.filter((h) => !ALLOWED.has(h)), [], "only palette hexes");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
  assert.doesNotMatch(src, /src\/lib\/env/, "no env import");
  assert.doesNotMatch(src, /\bfetch\s*\(/, "no network fetch");
  const mod = await load("src/lib/icons.tsx");
  assert.equal(typeof mod.renderMarkIcon, "function", "renderMarkIcon is exported");
});

test("app/icon.tsx renders a 32x32 PNG fallback", { timeout: 120_000 }, async () => {
  const src = stripComments(read("app/icon.tsx"));
  assert.match(src, /export\s+const\s+size\s*=\s*\{\s*width\s*:\s*32\s*,\s*height\s*:\s*32\s*\}/, "size 32x32");
  assert.match(src, /export\s+const\s+contentType\s*=\s*["']image\/png["']/, "contentType image/png");
  assert.doesNotMatch(src, /[>"'`]\s*s\s*[<"'`]/, "no 's' glyph any more");
  const mod = await load("app/icon.tsx");
  assert.equal(typeof mod.default, "function", "default export function");
  assert.deepEqual(await png(await mod.default(), "/icon"), { width: 32, height: 32 });
});

test("/apple-icon.png returns a 180x180 PNG", { timeout: 120_000 }, async () => {
  const mod = await load(APPLE_ROUTE);
  assert.equal(typeof mod.GET, "function", "apple icon route exports GET");
  const res = await mod.GET(new Request("http://localhost/apple-icon.png"));
  assert.deepEqual(await png(res, "/apple-icon.png"), { width: 180, height: 180 });
});

test("/icons/192 and /icons/512 return maskable PNGs at the right size; other sizes 404", { timeout: 120_000 }, async () => {
  const mod = await load(ICON_ROUTE);
  assert.equal(typeof mod.GET, "function", "icons route exports GET");
  for (const n of [192, 512]) {
    const res = await mod.GET(new Request(`http://localhost/icons/${n}`), { params: Promise.resolve({ size: String(n) }) });
    assert.deepEqual(await png(res, `/icons/${n}`), { width: n, height: n });
  }
  for (const bad of ["100", "abc", "1920"]) {
    const res = await mod.GET(new Request(`http://localhost/icons/${bad}`), { params: Promise.resolve({ size: bad }) });
    assert.equal(res.status, 404, `/icons/${bad} is 404`);
  }
  assert.equal(typeof mod.generateStaticParams, "function", "generateStaticParams exported");
  const params = (await mod.generateStaticParams()).map((p) => String(p.size)).sort();
  assert.deepEqual(params, ["192", "512"], "static params are 192 and 512");
});

test("/manifest.webmanifest has the Synell name, colours and maskable 192/512 icons", async () => {
  const src = stripComments(read("app/manifest.ts"));
  assert.doesNotMatch(src, /src\/lib\/env/, "manifest does not import env");
  const mod = await load("app/manifest.ts");
  assert.equal(typeof mod.default, "function", "manifest default export");
  const m = await mod.default();
  assert.equal(m.name, "Synell");
  assert.equal(String(m.background_color).toUpperCase(), "#F7F7F5");
  assert.equal(String(m.theme_color).toUpperCase(), "#1F7A5C");
  assert.ok(Array.isArray(m.icons), "icons listed");
  const bySize = Object.fromEntries(m.icons.map((i) => [i.sizes, i]));
  for (const n of [192, 512]) {
    const icon = bySize[`${n}x${n}`];
    assert.ok(icon, `${n}x${n} icon listed`);
    assert.equal(icon.type, "image/png", `${n} icon is a PNG`);
    assert.match(String(icon.purpose), /maskable/, `${n} icon is maskable`);
    assert.equal(icon.src, `/icons/${n}`, `${n} icon served by the icons route`);
  }
  for (const k of ["short_name", "shortcuts", "screenshots"]) assert.ok(!(k in m), `no ${k}`);
});

test("layout metadata links the apple icon", () => {
  const src = stripComments(read("app/layout.tsx"));
  assert.match(src, /icons\s*:\s*\{[^}]*apple\s*:\s*["']\/apple-icon\.png["']/, "metadata.icons.apple is /apple-icon.png");
});
