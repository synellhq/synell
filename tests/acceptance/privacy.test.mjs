import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import * as nodeModule from "node:module";

const root = process.cwd();
process.env.NODE_ENV = "test";
process.env.CONTACT_EMAIL = "  hello@contact.example  ";

const ROOT_URL = pathToFileURL(root + "/").href;
const req = createRequire(join(root, "package.json"));
const ts = req("typescript");
const React = req("react");
const { renderToStaticMarkup } = req("react-dom/server");
globalThis.__pvReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "server-only": dataMod("export{}"),
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__pvReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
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

function decode(s) {
  return s
    .replace(/&#x27;|&#39;|&apos;|&rsquo;|’/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ");
}

function textOf(html) {
  return decode(
    html
      .replace(/<([a-z0-9]+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

const HEADINGS = [
  "Who we are",
  "What we collect",
  "What we don't do",
  "Why and legal bases",
  "Children and teens",
  "Who processes it",
  "Where data is stored",
  "How long",
  "Security",
  "Your rights",
  "Cookies",
  "Changes",
  "Last updated",
];

let rendered;
async function render() {
  if (!rendered) {
    rendered = (async () => {
      const mod = await load("app/privacy/page.tsx");
      assert.equal(typeof mod.default, "function", "page has a default export");
      const el = await mod.default({});
      return { mod, html: renderToStaticMarkup(el) };
    })();
  }
  return rendered;
}

function h2s(html) {
  return [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].map((m) => ({ attrs: m[1], inner: m[2], text: textOf(m[2]) }));
}

test("CONTACT_EMAIL is optional, trimmed, and invalid values become undefined without throwing", async () => {
  const { parseEnv } = await load("src/lib/env-schema.ts");
  const unset = parseEnv({ NODE_ENV: "test" });
  assert.ok("CONTACT_EMAIL" in unset.env, "env has a CONTACT_EMAIL key");
  assert.equal(unset.env.CONTACT_EMAIL, undefined);
  assert.ok(!unset.warnings.some((w) => w.includes("CONTACT_EMAIL")), "no warning when unset");
  assert.equal(parseEnv({ NODE_ENV: "test", CONTACT_EMAIL: "  hi@x.example " }).env.CONTACT_EMAIL, "hi@x.example");
  for (const bad of ["", "   ", "not-an-email", "a@b"]) {
    let r;
    assert.doesNotThrow(() => {
      r = parseEnv({ NODE_ENV: "test", CONTACT_EMAIL: bad });
    }, `parseEnv does not throw on ${JSON.stringify(bad)}`);
    assert.equal(r.env.CONTACT_EMAIL, undefined, `${JSON.stringify(bad)} becomes undefined`);
  }
  const doc = read("docs/ENV.md");
  assert.ok(doc.split(/\r?\n/).some((l) => l.trim().startsWith("|") && l.includes("CONTACT_EMAIL")), "ENV.md table row");
});

test("src/lib/legal.ts: contactEmail falls back to privacy@synell.example; sections and date are constants", async () => {
  const legal = await load("src/lib/legal.ts");
  assert.equal(typeof legal.contactEmail, "function", "contactEmail exported");
  for (const v of [undefined, null, "", "   ", "not-an-email", "a@b"]) {
    assert.equal(legal.contactEmail(v), "privacy@synell.example", `fallback for ${JSON.stringify(v)}`);
  }
  assert.equal(legal.contactEmail(" hi@x.example "), "hi@x.example");
  assert.match(String(legal.LEGAL_LAST_UPDATED), /^\d{4}-\d{2}-\d{2}$/, "LEGAL_LAST_UPDATED is an ISO date");
  assert.ok(Array.isArray(legal.PRIVACY_SECTIONS), "PRIVACY_SECTIONS is an array");
  assert.deepEqual(legal.PRIVACY_SECTIONS.map((s) => s.title.replace(/’/g, "'")), HEADINGS);
  const ids = legal.PRIVACY_SECTIONS.map((s) => s.id);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `slug id ${id}`);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
});

test("metadata comes from the /privacy registry entry", async () => {
  const { mod } = await render();
  assert.ok(mod.metadata, "exports metadata");
  assert.equal(mod.metadata.title, "Privacy Policy");
  assert.equal(mod.metadata.alternates?.canonical, "/privacy");
});

test("one h1 'Privacy Policy' and every ticket section as an h2, in order, with no skipped levels", async () => {
  const { html } = await render();
  const levels = [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
  assert.equal(levels.filter((l) => l === 1).length, 1, "exactly one h1");
  assert.equal(levels[0], 1, "first heading is the h1");
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i]} after h${levels[i - 1]} skips a level`);
  }
  assert.equal(textOf(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)[1]), "Privacy Policy");
  assert.deepEqual(h2s(html).map((h) => h.text), HEADINGS);
});

test("TOC links match heading anchors one-to-one and come before the article", async () => {
  const { html } = await render();
  const legal = await load("src/lib/legal.ts");
  const ids = legal.PRIVACY_SECTIONS.map((s) => s.id);
  let last = -1;
  const firstH2 = html.search(/<h2\b/);
  for (const id of ids) {
    const idAttrs = html.split(`id="${id}"`).length - 1;
    assert.equal(idAttrs, 1, `exactly one element with id="${id}"`);
    const hrefs = html.split(`href="#${id}"`).length - 1;
    assert.ok(hrefs >= 2, `#${id} is linked from the TOC and the heading (got ${hrefs})`);
    const pos = html.indexOf(`href="#${id}"`);
    assert.ok(pos > last, `TOC link #${id} is in section order`);
    assert.ok(pos < firstH2, `TOC link #${id} comes before the first h2`);
    last = pos;
  }
  const headings = h2s(html);
  headings.forEach((h, i) => {
    assert.ok(h.inner.includes(`href="#${ids[i]}"`), `h2 '${h.text}' has an anchor link to #${ids[i]}`);
  });
});

test("content matches what the code does, with the env contact email and a /cookies link", async () => {
  const { html } = await render();
  const legal = await load("src/lib/legal.ts");
  const text = textOf(html);
  assert.ok(html.includes("mailto:hello@contact.example"), "contact email from CONTACT_EMAIL via env, as a mailto link");
  assert.ok(!text.includes("privacy@synell.example"), "fallback is not shown when CONTACT_EMAIL is set");
  assert.ok(html.includes('href="/cookies"'), "links /cookies");
  assert.ok(html.includes(String(legal.LEGAL_LAST_UPDATED)), "shows the last-updated constant");
  assert.match(text, /13 months/, "analytics retention 13 months");
  assert.match(text, /12 months/, "interview retention 12 months");
  assert.match(text, /health information/i, "says no health information is collected");
  assert.match(text, /COPPA/, "COPPA statement");
  assert.match(text, /\b13\b/, "under-13 deletion");
  assert.match(text, /third-party analytics/i, "no third-party analytics");
  assert.match(text, /\bUS\b|United States/, "data stored in the US");
  assert.match(text, /daily/i, "daily-rotating visitor hash");
  assert.match(text, /California/, "California rights");
});

test("no draft or counsel note on the page; docs/LEGAL.md carries it with facts to confirm", async () => {
  const { html, mod } = await render();
  const banned = /\bdraft\b|counsel/i;
  assert.doesNotMatch(textOf(html), banned, "no draft text in rendered page");
  assert.doesNotMatch(JSON.stringify(mod.metadata), banned, "no draft text in metadata");
  assert.doesNotMatch(read("src/components/LegalLayout.tsx"), banned, "no draft text in LegalLayout");
  assert.doesNotMatch(read("app/privacy/page.tsx"), banned, "no draft text in the page source");
  const doc = read("docs/LEGAL.md");
  assert.match(doc, /draft/i);
  assert.match(doc, /counsel review before launch/i);
  assert.ok(doc.split(/\r?\n/).filter((l) => /^\s*[-*]\s+\S/.test(l)).length >= 3, "lists facts to confirm");
});

test("layout: .wrap grid, 4/8 split at lg only, 68ch column, sticky TOC, print-hidden TOC, wrapping text", async () => {
  const { html } = await render();
  const classes = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
  assert.ok(classes.includes("wrap"), "uses the .wrap container");
  assert.ok(classes.includes("lg:grid-cols-12"), "12-column grid at lg");
  assert.ok(!classes.includes("grid-cols-12"), "no 12-column grid on mobile (collapses to one column)");
  assert.ok(classes.includes("lg:col-span-4"), "TOC spans 4 columns at lg");
  assert.ok(classes.includes("lg:col-span-8"), "article spans 8 columns at lg");
  assert.ok(classes.some((c) => c.includes("68ch")), "68ch reading column");
  assert.ok(classes.includes("lg:sticky"), "TOC is sticky on desktop only");
  assert.ok(classes.includes("print:hidden"), "TOC hidden in print");
  assert.ok(classes.some((c) => /^(break-words|break-all|wrap-anywhere|\[overflow-wrap:anywhere\])$/.test(c)), "long text wraps at 320px");
  assert.doesNotMatch(html, /gradient/i, "no gradients");
});
