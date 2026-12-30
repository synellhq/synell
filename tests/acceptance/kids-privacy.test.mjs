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
globalThis.__kpReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "server-only": dataMod("export{}"),
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__kpReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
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

const ADULT = "For parents, caregivers and adults 18+. Please don't enter your child's name or details.";
const FAQ_Q = "What about my child's privacy?";
const FAQ_A =
  "This website is for parents, caregivers and adults 18+. Please don't enter your child's name or details in any form. We only ask for your own contact details. If a child's details reach us by mistake, we delete them.";
const EMAIL = "kids@contact.example";
const P1 = "This website is for parents, caregivers and adults 18+. Please don't enter your child's name or details in any form or email.";
const P2 = `We do not knowingly collect personal information from children, and never from children under 13, in line with the US Children's Online Privacy Protection Act (COPPA). If we learn that we hold a child's details, we delete them. If you think this has happened, write to ${EMAIL}.`;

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
  return decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").replace(/\s+([.,?])/g, "$1").trim();
}

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

async function renderDefault(rel, props = {}) {
  const mod = await load(rel);
  assert.equal(typeof mod.default, "function", `${rel} has a default export`);
  return renderToStaticMarkup(React.createElement(mod.default, props));
}

function paragraphWith(html, wanted) {
  for (const m of html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    if (textOf(m[2]) === wanted) return { attrs: m[1] };
  }
  return null;
}

function oneLine(rel, wanted) {
  const lines = read(rel).split("\n").map((l) => decode(l).replace(/\s+/g, " "));
  return lines.some((l) => l.includes(wanted));
}

for (const source of ["hero", "final"]) {
  test(`WaitlistForm (${source}) shows the adults-only line once, under the submit button, outside the alerts`, async () => {
    const html = await renderDefault("components/WaitlistForm.tsx", { source });
    const text = textOf(html);
    assert.equal(count(text, ADULT), 1, "adults-only line rendered exactly once");
    const btn = text.indexOf("Join the waitlist");
    assert.ok(btn >= 0, "submit button rendered");
    assert.ok(text.indexOf(ADULT) > btn, "line comes after the submit button");
    const p = paragraphWith(html, ADULT);
    assert.ok(p, "line is its own <p>");
    assert.doesNotMatch(p.attrs, /role=|aria-live/, "not an alert or live region");
  });
}

test("InterviewForm shows the adults-only line once, under the submit button, outside the alerts", async () => {
  const html = await renderDefault("components/InterviewForm.tsx");
  const text = textOf(html);
  assert.equal(count(text, ADULT), 1, "adults-only line rendered exactly once");
  const btn = text.indexOf("Book an interview");
  assert.ok(btn >= 0, "submit button rendered");
  assert.ok(text.indexOf(ADULT) > btn, "line comes after the submit button");
  const p = paragraphWith(html, ADULT);
  assert.ok(p, "line is its own <p>");
  assert.doesNotMatch(p.attrs, /role=|aria-live/, "not an alert or live region");
});

test("adults-only line sits on one source line in both forms", () => {
  assert.ok(oneLine("components/WaitlistForm.tsx", ADULT), "WaitlistForm keeps the line on one source line");
  assert.ok(oneLine("components/InterviewForm.tsx", ADULT), "InterviewForm keeps the line on one source line");
});

test("FAQ has the kids' privacy entry right after the teens entry", async () => {
  const html = await renderDefault("components/FAQ.tsx");
  const pairs = [...html.matchAll(/<summary\b[^>]*>([\s\S]*?)<\/summary>\s*<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => ({ q: textOf(m[1]), a: textOf(m[2]) }));
  const qs = pairs.map((p) => p.q);
  const i = qs.indexOf(FAQ_Q);
  assert.ok(i >= 0, `FAQ has the question '${FAQ_Q}'`);
  assert.equal(pairs[i].a, FAQ_A, "exact answer");
  const teens = qs.indexOf("Can teens use Synell?");
  assert.ok(teens >= 0, "teens entry still there");
  assert.equal(i, teens + 1, "kids' privacy entry comes right after the teens entry");
  assert.equal(new Set(qs).size, qs.length, "questions stay unique");
});

test("/privacy children-and-teens section has the new text and the contact email", async () => {
  const { privacySections } = await load("src/content/privacy.tsx");
  const sec = privacySections(EMAIL).find((s) => s.id === "children-and-teens");
  assert.ok(sec, "children-and-teens section exists");
  const html = renderToStaticMarkup(React.createElement(React.Fragment, null, sec.body));
  assert.ok(html.includes(`mailto:${EMAIL}`), "uses the contact email as a mailto link");
  const paras = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => textOf(m[1]));
  assert.deepEqual(paras, [P1, P2]);
  assert.ok(!textOf(html).includes("This site is for parents and adults"), "old paragraph removed");
});
