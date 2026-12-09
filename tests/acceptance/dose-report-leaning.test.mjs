import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, posix } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const root = process.cwd();
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const LEAN = "Leans toward Dose B. Ranges overlap — talk it through with your prescriber.";
const FAQ_Q = "Can Synell tell which dose is best?";
const FAQ_A =
  "Not on its own. The check shows clearly when medication is working and when it wears off. Small differences between two doses take more data than a few weeks give, so the report shows which way the data leans and how sure it is. Your prescriber decides, together with what you see at home.";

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

function norm(src) {
  return src
    .replace(/&apos;|&#39;|&#x27;|&rsquo;|’/g, "'")
    .replace(/\\'/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
}

const req = createRequire(join(root, "package.json"));

async function getTs() {
  return (await import("typescript")).default;
}

function resolveLocal(rel) {
  for (const ext of ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"]) {
    const p = join(root, rel + ext);
    if (existsSync(p) && statSync(p).isFile()) return rel + ext;
  }
  throw new Error(`cannot resolve ${rel}`);
}

async function compileTree(entryRel) {
  const ts = await getTs();
  const dir = mkdtempSync(join(tmpdir(), "dose-leaning-test-"));
  tmpDirs.push(dir);
  const done = new Map();
  async function compile(rel) {
    if (done.has(rel)) return done.get(rel);
    const out = join(dir, rel.replace(/\.(tsx?|mjs|js)$/, "") + ".mjs");
    done.set(rel, out);
    let js = ts.transpileModule(read(rel), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    const re = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"']+)\2/g;
    const specs = new Set([...js.matchAll(re)].map((m) => m[3]));
    const map = new Map();
    for (const s of specs) {
      if (s.startsWith("@/") || s.startsWith("./") || s.startsWith("../")) {
        const base = s.startsWith("@/") ? s.slice(2) : posix.normalize(posix.join(posix.dirname(rel), s));
        const target = await compile(resolveLocal(base));
        map.set(s, pathToFileURL(target).href);
      } else {
        map.set(s, pathToFileURL(req.resolve(s)).href);
      }
    }
    js = js.replace(re, (all, pre, q, s) => `${pre}${q}${map.get(s) ?? s}${q}`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, js);
    return out;
  }
  const entry = await compile(entryRel);
  return import(pathToFileURL(entry).href);
}

let libPromise;
function loadLib() {
  if (!libPromise) libPromise = compileTree("src/lib/sample-report.ts");
  return libPromise;
}

let htmlPromise;
function renderReport() {
  if (!htmlPromise) {
    htmlPromise = (async () => {
      const mod = await compileTree("components/DoseReport.tsx");
      const React = (await import("react")).default;
      const { renderToStaticMarkup } = await import("react-dom/server");
      const html = renderToStaticMarkup(React.createElement(mod.default));
      const text = norm(html.replace(/<[^>]+>/g, " "));
      return { html: norm(html), text };
    })();
  }
  return htmlPromise;
}

const A = { name: "Dose A", weekly: { checks: 12, mean: 66, low: 58, high: 74 } };
const B = { name: "Dose B", weekly: { checks: 13, mean: 70, low: 63, high: 77 } };

test("sample data has a pre-dose (off) baseline band inside 0..100", async () => {
  const { SAMPLE_REPORT: r } = await loadLib();
  const b = r.baseline;
  assert.ok(b && typeof b === "object", "SAMPLE_REPORT.baseline exists");
  assert.equal(b.label, "Before dose (off)");
  assert.ok(Number.isFinite(b.low) && Number.isFinite(b.high), "low/high are numbers");
  assert.ok(b.low >= 0 && b.high <= 100 && b.low < b.high, "band inside 0..100 with width");
});

test("leaningLabel derives the sample label from the data", async () => {
  const mod = await loadLib();
  assert.equal(typeof mod.leaningLabel, "function", "exports leaningLabel");
  const r = mod.SAMPLE_REPORT;
  assert.equal(mod.leaningLabel(r.doses[0], r.doses[1], r.minChecks), LEAN);
  assert.equal(mod.leaningLabel(A, B, 10), LEAN);
});

test("leaningLabel handles no overlap, reversed lean, equal means and thin data", async () => {
  const mod = await loadLib();
  const f = mod.leaningLabel;
  assert.equal(typeof f, "function", "exports leaningLabel");
  const lo = { name: "Dose A", weekly: { checks: 20, mean: 50, low: 45, high: 55 } };
  const hi = { name: "Dose B", weekly: { checks: 20, mean: 70, low: 65, high: 75 } };
  assert.equal(f(lo, hi, 10), "Leans toward Dose B. Ranges don't overlap — talk it through with your prescriber.");
  const aHigh = { name: "Dose A", weekly: { checks: 15, mean: 72, low: 64, high: 80 } };
  assert.equal(f(aHigh, B, 10), "Leans toward Dose A. Ranges overlap — talk it through with your prescriber.");
  const same = { name: "Dose B", weekly: { checks: 15, mean: 66, low: 60, high: 72 } };
  const eq = f(A, same, 10);
  assert.ok(!eq.includes("Leans toward"), "equal means do not lean");
  assert.equal(eq, "No clear lean. Ranges overlap — talk it through with your prescriber.");
  const thin = { name: "Dose B", weekly: { checks: 4, mean: 90, low: 85, high: 95 } };
  const t = f(A, thin, 10);
  assert.equal(t, mod.SAMPLE_REPORT.thinDataNote, "thin data falls back to the thin-data note");
  assert.doesNotMatch(t, /lean/i);
  assert.doesNotMatch(f({ name: "Dose A", weekly: { checks: 0, mean: 0, low: 0, high: 0 } }, B, 10), /lean|NaN/i);
  for (const s of [eq, t, f(lo, hi, 10)]) assert.doesNotMatch(s, /best|better|right dose|works/i, "no best-dose wording");
});

test("rendered report: hours-since-dose panel first with baseline, then dose vs dose with the overlap label, then logged effects", async () => {
  const { text, html } = await renderReport();
  const iH = text.indexOf("Focus by hours since dose");
  const iBase = text.indexOf("Before dose (off)");
  const iD = text.indexOf("Dose vs dose");
  const iM = text.indexOf("Mood, appetite and sleep");
  assert.ok(iH >= 0, "'Focus by hours since dose' heading rendered");
  assert.ok(iBase >= 0, "baseline label 'Before dose (off)' rendered as visible text");
  assert.ok(iD >= 0, "'Dose vs dose' heading rendered");
  assert.ok(iM >= 0, "logged effects still rendered");
  assert.ok(iH < iBase && iBase < iD && iD < iM, "order: hours panel (with baseline), dose panel, logged effects");
  const iLean = text.indexOf(LEAN);
  assert.ok(iLean > iD, "overlap label rendered in the dose-vs-dose panel");
  assert.ok(text.indexOf("Dose A, 12 checks") > iD, "Dose A check count kept in dose panel");
  assert.ok(text.indexOf("Dose B, 13 checks") > iD, "Dose B check count kept in dose panel");
  assert.match(html, /aria-label="[^"]*before dose[^"]*"/i, "chart aria-label mentions the before-dose band");
});

test("DoseReport derives the label via leaningLabel and does not hard-code it", () => {
  const raw = read("components/DoseReport.tsx");
  const src = stripComments(raw);
  assert.match(src, /leaningLabel\(/, "calls leaningLabel");
  assert.ok(!raw.includes("Leans toward"), "leaning text is not hard-coded");
  assert.ok(!raw.includes("Before dose (off)"), "baseline label comes from data");
});

test("copy: prescriber line says on vs off, not dose vs dose", () => {
  const hiw = read("components/HowItWorks.tsx");
  assert.ok(hiw.includes("focus by hours since dose, on vs off, sleep"), "HowItWorks uses the new line");
  assert.doesNotMatch(hiw, /dose vs dose/i, "HowItWorks no longer says dose vs dose");
  const brand = read("BRAND.md");
  assert.match(brand, /focus by hours since dose, on vs off, sleep/, "BRAND.md report description updated");
});

function walk(rel, out = []) {
  const p = join(root, rel);
  if (!existsSync(p)) return out;
  for (const name of readdirSync(p)) {
    const child = join(rel, name);
    const st = statSync(join(root, child));
    if (st.isDirectory()) walk(child, out);
    else if (/\.(tsx?|mjs|js|md|json)$/.test(name)) out.push(child);
  }
  return out;
}

test("no best-dose claims anywhere in app, components or src", () => {
  const files = [...walk("app"), ...walk("components"), ...walk("src")];
  assert.ok(files.length > 0, "found source files");
  for (const f of files) {
    const s = readFileSync(join(root, f), "utf8");
    assert.doesNotMatch(s, /what each dose does|best dose|which dose works|right dose for you/i, `${f} has no best-dose claims`);
  }
});

test("FAQ has 'Can Synell tell which dose is best?' with the exact answer", () => {
  const s = norm(stripComments(read("components/FAQ.tsx")));
  const qi = s.indexOf(FAQ_Q);
  const ai = s.indexOf(FAQ_A);
  assert.ok(qi >= 0, "question present");
  assert.ok(ai > qi, "exact answer present after the question");
  const between = s.slice(qi + FAQ_Q.length, ai);
  assert.doesNotMatch(between, /\?/, "no other question in between");
  assert.ok(between.length < 80, "answer is in the same entry");
});
