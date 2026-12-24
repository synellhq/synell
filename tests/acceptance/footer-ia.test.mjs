import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import * as nodeModule from "node:module";

const root = process.cwd();
process.env.NODE_ENV = "test";

const ROOT_URL = pathToFileURL(root + "/").href;
const req = createRequire(join(root, "package.json"));
const ts = req("typescript");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
globalThis.__ftReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "server-only": dataMod("export{}"),
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__ftReact;const {href,children,prefetch,...rest}=p;return R.createElement('a',{...rest,href:typeof href==='string'?href:''},children);}",
  ),
};

function tryExt(spec, context, nextResolve) {
  for (const s of [spec, spec + ".ts", spec + ".tsx", spec + "/index.ts", spec + "/index.tsx"]) {
    try {
      return nextResolve(s, context);
    } catch {}
  }
  return null;
}

assert.equal(typeof nodeModule.registerHooks, "function", "node:module registerHooks is available");
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    if (/\.css$/.test(specifier)) return { url: EMPTY, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const r = tryExt(new URL(specifier.slice(2), ROOT_URL).href, context, nextResolve);
      if (r) return r;
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z]+$/i.test(specifier)) {
      const r = tryExt(specifier, context, nextResolve);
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

function stripComments(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function decode(s) {
  return s
    .replace(/&#x27;|&#39;|&apos;|&rsquo;|’/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&copy;|&#169;|&#xa9;/gi, "©")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;| /g, " ");
}

function textOf(html) {
  return decode(
    html
      .replace(/<title>[\s\S]*?<\/title>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

let cached;
async function render() {
  if (cached) return cached;
  const p = join(root, "components/Footer.tsx");
  assert.ok(existsSync(p), "components/Footer.tsx should exist");
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod.default, "function", "Footer has a default export");
  cached = renderToStaticMarkup(React.createElement(mod.default));
  return cached;
}

function homeSectionIds() {
  const page = read("app/page.tsx");
  const ids = new Set();
  const imports = [...page.matchAll(/import\s+\w+\s+from\s+["']@\/([^"']+)["']/g)].map((m) => m[1]);
  for (const rel of imports) {
    for (const ext of [".tsx", ".ts"]) {
      const p = join(root, rel + ext);
      if (existsSync(p)) {
        const src = readFileSync(p, "utf8");
        for (const m of src.matchAll(/\bid=\{?["']([\w-]+)["']/g)) ids.add(m[1]);
      }
    }
  }
  for (const m of page.matchAll(/\bid=\{?["']([\w-]+)["']/g)) ids.add(m[1]);
  return ids;
}

function routeExists(path) {
  if (path === "/") return existsSync(join(root, "app/page.tsx"));
  const clean = path.replace(/^\//, "").replace(/\/$/, "");
  return ["page.tsx", "page.ts", "route.ts", "route.tsx"].some((f) => existsSync(join(root, "app", clean, f)));
}

const PALETTE = /^(bg|text|border|outline|ring|fill|stroke|shadow|decoration|divide|from|via|to)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;

test("every footer href points to an existing route or a home-page section id", async () => {
  const html = await render();
  const hrefs = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => decode(m[1]));
  assert.ok(hrefs.length >= 9, `footer has at least 9 links, found ${hrefs.length}`);
  const ids = homeSectionIds();
  for (const href of hrefs) {
    const hash = href.match(/^\/?#([\w-]+)$/);
    if (hash) {
      assert.ok(ids.has(hash[1]), `footer anchor '${href}' matches a section id on the home page`);
      continue;
    }
    assert.match(href, /^\/[\w-]*$/, `footer href '${href}' is an internal path or home anchor`);
    assert.ok(routeExists(href), `footer href '${href}' points to an existing route`);
  }
});

test("Product, Company and Legal columns hold the required links", async () => {
  const html = await render();
  const text = textOf(html);
  for (const h of ["Product", "Company", "Legal"]) assert.match(text, new RegExp(`\\b${h}\\b`), `column heading '${h}'`);
  const hrefs = new Set([...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => decode(m[1]).replace(/^\/#/, "#")));
  for (const want of ["#how-it-works", "#dose-report", "#for-parents", "#faq", "/about", "/sources", "/privacy", "/terms", "/cookies"]) {
    assert.ok(hrefs.has(want), `footer links to ${want}`);
  }
  for (const label of ["How it works", "Dose Report", "For parents", "FAQ"]) assert.ok(text.includes(label), `Product link '${label}'`);
  const iP = text.indexOf("Product");
  const iC = text.indexOf("Company");
  const iL = text.indexOf("Legal");
  assert.ok(iP >= 0 && iC > iP && iL > iC, "columns in order Product, Company, Legal");
});

test("Cookie settings is a button that keeps data-cookie-settings", async () => {
  const html = await render();
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].filter((m) => /data-cookie-settings/.test(m[1]));
  assert.equal(buttons.length, 1, "exactly one data-cookie-settings button in the footer");
  assert.match(buttons[0][1], /type="button"/, "it is type=button");
  assert.equal(textOf(buttons[0][2]), "Cookie settings");
  assert.doesNotMatch(html, /<a\b[^>]*data-cookie-settings/, "no longer an anchor");
});

test("lockup, tagline, guardrail line and copyright are rendered", async () => {
  const html = await render();
  assert.match(html, /<footer\b/, "renders a <footer>");
  assert.match(html, /<svg\b[^>]*viewBox="0 0 80 24"/, "Logo lockup svg is rendered");
  const text = textOf(html);
  assert.ok(text.includes("The measurement layer for the brain, starting with ADHD medication."), "tagline");
  assert.ok(
    text.includes("Synell reports data. Your prescriber decides. Not a diagnosis or dosing tool. Not clinically validated yet."),
    "guardrail line",
  );
  assert.ok(text.includes("© 2026 Synell"), "copyright '© 2026 Synell'");
  const iTag = text.indexOf("The measurement layer");
  const iGuard = text.indexOf("Synell reports data.");
  const iCopy = text.indexOf("© 2026 Synell");
  assert.ok(iTag < iGuard && iGuard < iCopy, "order: tagline, guardrail, copyright");
});

test("footer is laid out asymmetrically on the .wrap grid with BRAND tokens only", () => {
  const src = stripComments(read("components/Footer.tsx"));
  const toks = src.split(/[\s"'`{}(),;<>=]+/).filter(Boolean);
  assert.ok(toks.includes("wrap"), "uses the .wrap container");
  assert.ok(toks.some((t) => /(^|:)grid$/.test(t)), "uses a grid");
  assert.ok(
    toks.some((t) => /^(sm|md|lg|xl):(col-span-\d+|grid-cols-(12|\[[^\]]+\]))$/.test(t)),
    "responsive asymmetric columns (col-span-N or a 12/custom column template)",
  );
  assert.deepEqual(toks.map((t) => t.split(":").pop()).filter((t) => PALETTE.test(t)), [], "no Tailwind palette colours");
  assert.doesNotMatch(src, /\b(bg|text|border|outline|ring|fill|stroke|decoration|divide)-\[/, "no arbitrary colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab)\(/i, "no raw colour functions");
});
