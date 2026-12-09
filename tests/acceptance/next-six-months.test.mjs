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
globalThis.__nsmReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__nsmReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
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

const NSM = "src/components/urgency/NextSixMonths.tsx";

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
    .replace(/&amp;/g, "&")
    .replace(/[‘’]/g, "'");
}

function textOf(html) {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

let cached;
async function render() {
  if (cached) return cached;
  const mod = await load(NSM);
  assert.equal(typeof mod.default, "function", "NextSixMonths is the default export");
  cached = renderToStaticMarkup(React.createElement(mod.default));
  return cached;
}

test("NextSixMonths is a client section with the heading, subline and disclaimer above the panel", async () => {
  const raw = read(NSM);
  assert.match(raw.trimStart(), /^["']use client["']/, "first statement is 'use client'");
  const { DISCLAIMER } = await load("src/lib/urgency.ts");
  const html = await render();
  assert.match(html, /<section\b[^>]*id="next-six-months"/, "section id next-six-months");
  assert.match(html, /<h2\b[^>]*>\s*Your next six months\s*<\/h2>/, "h2 'Your next six months'");
  assert.doesNotMatch(html, /<h1\b/, "no h1 in the section");
  const dec = decode(html);
  const di = dec.indexOf(DISCLAIMER);
  assert.ok(di >= 0, "renders the DISCLAIMER");
  const openTag = dec.slice(0, di).match(/<[a-z]+\b[^>]*>\s*$/);
  assert.ok(openTag, "disclaimer is the direct text of an element");
  assert.match(openTag[0], /\btext-sm\b/, "disclaimer is 14px (text-sm)");
  assert.match(openTag[0], /\btext-muted\b/, "disclaimer is muted");
  const panel = dec.indexOf('role="group"');
  assert.ok(panel > di, "disclaimer sits above the Lanes panel");
  const h2 = dec.indexOf("Your next six months");
  const between = textOf(dec.slice(h2 + "Your next six months".length, di)).trim();
  assert.ok(between.length > 20, "a subline sits between the h2 and the disclaimer");
});

test("controls take 4/12 and lanes 8/12 of the grid", async () => {
  const html = await render();
  assert.match(html, /\b(md|lg):grid-cols-12\b/, "12-column grid");
  assert.match(html, /\b(md|lg):col-span-4\b/, "controls column is 4/12");
  assert.match(html, /\b(md|lg):col-span-8\b/, "lanes column is 8/12");
  assert.match(html, /role="radiogroup"/, "renders Controls");
  assert.match(textOf(html), /Guesswork/, "renders Lanes");
});

test("defaults render 3 / 43 / 364 in tabular numerals with labels", async () => {
  const html = await render();
  const nums = [...html.matchAll(/<[a-z]+\b[^>]*class="[^"]*\btabular-nums\b[^"]*"[^>]*>\s*([^<]*?)\s*</g)].map((m) => m[1]);
  for (const n of ["3", "43", "364"]) assert.ok(nums.includes(n), `tabular-nums counter shows ${n} (found ${JSON.stringify(nums)})`);
  const i3 = nums.indexOf("3");
  const i43 = nums.indexOf("43");
  const i364 = nums.indexOf("364");
  assert.ok(i3 < i43 && i43 < i364, "counters ordered visits, weekdays between visits, check-ins");
  const text = textOf(html).toLowerCase();
  assert.match(text, /visits/, "visits label");
  assert.match(text, /weekdays between visits/, "weekdays between visits label");
  assert.match(text, /check-ins your prescriber can see/, "check-ins label");
});

test("aria-live polite summary reflects the current result", async () => {
  const html = decode(await render());
  const m = html.match(/<([a-z]+)\b[^>]*aria-live="polite"[^>]*>([\s\S]*?)<\/\1>/);
  assert.ok(m, "an aria-live=polite element exists");
  const sentence = textOf(m[2]).trim();
  assert.ok(sentence.length > 20, "summary is a sentence");
  assert.match(sentence, /\b3\b/, "summary mentions the 3 visits");
  assert.match(sentence, /\b364\b/, "summary mentions the 364 check-ins");
});

test("ending line and CTA wording, href and data-source", async () => {
  const html = decode(await render());
  assert.ok(textOf(html).includes("Six months is a long time to guess."), "ending line");
  const wait = html.match(/<a\b[^>]*href="#waitlist"[^>]*>([\s\S]*?)<\/a>/);
  assert.ok(wait, "link to #waitlist");
  assert.equal(textOf(wait[1]).trim(), "Join the waitlist", "primary CTA text");
  assert.match(wait[0], /data-source="interactive"/, "primary CTA data-source=interactive");
  assert.match(wait[0], /\bbg-brand\b/, "primary CTA uses the primary variant");
  const iv = html.match(/<a\b[^>]*href="#interviews"[^>]*>([\s\S]*?)<\/a>/);
  assert.ok(iv, "link to #interviews");
  assert.equal(textOf(iv[1]).trim(), "Book a 20-minute interview", "secondary CTA text");
  assert.match(iv[0], /\bborder-brand\b/, "secondary CTA uses the secondary variant");
  assert.ok(html.indexOf("Six months is a long time to guess.") < html.indexOf('href="#waitlist"'), "ending line comes before the CTAs");
});

test("no storage, no fetch; context strip cites facts with <Cite>", () => {
  const src = stripComments(read(NSM));
  assert.doesNotMatch(src, /\bfetch\s*\(|localStorage|sessionStorage|indexedDB|document\.cookie|sendBeacon/, "no fetch or storage");
  assert.doesNotMatch(src, /src\/lib\/env/, "no env import");
  assert.match(src, /import\s+Cite\s+from\s+["'][^"']*components\/Cite["']/, "imports Cite");
  assert.match(src, /contextFactIds/, "uses result.contextFactIds");
  assert.match(src, /<Cite\b[^>]*\bid=\{/, "renders <Cite id={...}>");
  assert.match(src, /from\s+["'][^"']*lib\/facts["']/, "reads facts from facts.ts");
});

test("home places NextSixMonths between Problem and HowItWorks with a single h1", () => {
  const page = stripComments(read("app/page.tsx"));
  assert.match(page, /import\s+NextSixMonths\s+from\s+["']@\/src\/components\/urgency\/NextSixMonths["']/, "imports NextSixMonths");
  const p = page.indexOf("<Problem />");
  const n = page.indexOf("<NextSixMonths />");
  const h = page.indexOf("<HowItWorks />");
  assert.ok(p >= 0 && h >= 0, "Problem and HowItWorks still on the page");
  assert.ok(n > p && n < h, "NextSixMonths sits between Problem and HowItWorks");
  assert.equal(page.split("<NextSixMonths />").length - 1, 1, "rendered once");
  let h1s = (page.match(/<h1\b/g) || []).length;
  for (const m of page.matchAll(/from\s+["']@\/([^"']+)["']/g)) {
    const rel = m[1] + ".tsx";
    if (existsSync(join(root, rel))) h1s += (stripComments(readFileSync(join(root, rel), "utf8")).match(/<h1\b/g) || []).length;
  }
  assert.equal(h1s, 1, "exactly one h1 across the home page sections");
});
