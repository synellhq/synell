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
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
globalThis.__epReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__epReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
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

function decode(s) {
  return s
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function textOf(html) {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function render(Comp, props) {
  return decode(renderToStaticMarkup(React.createElement(Comp, props)));
}

function secretError(digest) {
  const e = new Error("SECRET-MESSAGE-123");
  e.stack = "SECRET-STACK-456";
  if (digest !== undefined) e.digest = digest;
  return e;
}

test("src/lib/error-page.ts: copy and digest formatting, no React/next/env", async () => {
  const src = stripComments(read("src/lib/error-page.ts"));
  assert.doesNotMatch(src, /from\s+["'](react|react-dom|next)(\/[^"']*)?["']/, "no React or next imports");
  assert.doesNotMatch(src, /lib\/env|process\.env/, "no env");
  const m = await load("src/lib/error-page.ts");
  assert.equal(m.ERROR_COPY.title, "Something went wrong");
  assert.equal(m.ERROR_COPY.retry, "Retry");
  assert.ok(typeof m.ERROR_COPY.body === "string" && m.ERROR_COPY.body.trim().length > 0, "error body copy");
  assert.equal(m.NOT_FOUND_COPY.title, "Page not found");
  assert.ok(typeof m.NOT_FOUND_COPY.body === "string" && m.NOT_FOUND_COPY.body.trim().length > 0, "not-found copy");
  assert.equal(m.formatDigest("abc123"), "Error reference: abc123");
  assert.equal(m.formatDigest("  abc123  "), "Error reference: abc123");
  assert.equal(m.formatDigest(undefined), null);
  assert.equal(m.formatDigest(""), null);
  assert.equal(m.formatDigest("   "), null);
  assert.ok(existsSync(join(root, "tests/unit/error-page.test.mjs")), "unit test for error-page.ts exists");
});

for (const rel of ["app/error.tsx", "app/global-error.tsx"]) {
  test(`${rel}: client component that never exposes message or stack`, async () => {
    const raw = read(rel);
    assert.match(raw.trimStart(), /^["']use client["']/, "first statement is 'use client'");
    const src = stripComments(raw);
    assert.doesNotMatch(src, /\.\s*(message|stack)\b/, "never reads .message or .stack");
    assert.doesNotMatch(src, /\[\s*["'`](message|stack)["'`]\s*\]/, "no bracket access to message/stack");
    assert.doesNotMatch(src, /\{[^}]*\b(message|stack)\b[^}]*\}\s*=\s*error\b/, "no destructuring of message/stack");
    assert.match(src, /reset\s*\(\s*\)|onClick=\{\s*reset\s*\}/, "Retry calls reset()");

    const mod = await load(rel);
    assert.equal(typeof mod.default, "function", "default export component");
    const html = render(mod.default, { error: secretError("d1g3st42"), reset: () => {} });
    assert.ok(!html.includes("SECRET-MESSAGE-123"), "error.message is not rendered");
    assert.ok(!html.includes("SECRET-STACK-456"), "error.stack is not rendered");
    assert.ok(textOf(html).includes("Something went wrong"), "shows 'Something went wrong'");
    assert.ok(textOf(html).includes("Error reference: d1g3st42"), "shows the digest");
    assert.match(html, /<button\b[^>]*>\s*Retry\s*<\/button>/, "Retry button");

    const none = render(mod.default, { error: secretError(undefined), reset: () => {} });
    assert.ok(!none.includes("Error reference"), "no digest line without a digest");
    assert.ok(!none.includes("SECRET-MESSAGE-123"), "message still hidden");
  });
}

test("global-error renders its own html and body; error.tsx does not", async () => {
  const g = await load("app/global-error.tsx");
  const gh = render(g.default, { error: secretError("x1"), reset: () => {} });
  assert.match(gh, /^<html\b[^>]*\blang="en"/, "global-error renders <html lang=\"en\">");
  assert.match(gh, /<body\b/, "global-error renders <body>");
  const e = await load("app/error.tsx");
  const eh = render(e.default, { error: secretError("x1"), reset: () => {} });
  assert.doesNotMatch(eh, /<html\b|<body\b/, "error.tsx renders inside the root layout");
});

test("not-found: Logo lockup, one h1 'Page not found', links to / and /sources", async () => {
  const src = stripComments(read("app/not-found.tsx"));
  assert.match(src, /import\s*\{[^}]*\bLockup\b[^}]*\}\s*from\s*["'][^"']*brand\/Logo["']/, "imports Lockup from brand/Logo");
  const mod = await load("app/not-found.tsx");
  assert.equal(typeof mod.default, "function", "default export component");
  const html = render(mod.default, {});
  const h1s = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) || [];
  assert.equal(h1s.length, 1, "exactly one h1");
  assert.equal(textOf(h1s[0]), "Page not found");
  assert.match(html, /<svg\b/, "renders the logo lockup");
  assert.match(html, /<a\b[^>]*\bhref="\/"[^>]*>[\s\S]*?<\/a>/, "link to /");
  assert.match(html, /<a\b[^>]*\bhref="\/sources"[^>]*>[\s\S]*?<\/a>/, "link to /sources");
});
