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

const EMPTY = "data:text/javascript," + encodeURIComponent("export default {}");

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

const LANES = "src/components/urgency/Lanes.tsx";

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
  return decode(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ");
}

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

async function urgency() {
  return load("src/lib/urgency.ts");
}

async function render(result) {
  const mod = await load(LANES);
  assert.equal(typeof mod.default, "function", "Lanes is the default export");
  return renderToStaticMarkup(React.createElement(mod.default, { result }));
}

const MEMORY_CARD = "'How has it been?' — answered from memory";
const BRINGS_CARD = "Brings: focus by hours since dose, dose vs dose, sleep";

test("Lanes renders both lane labels, gap labels, flag and month ticks", async () => {
  const u = await urgency();
  const text = textOf(await render(u.buildUrgency(u.DEFAULT_INPUT)));
  for (const s of ["Guesswork", "With daily data", "decided from memory", "First Dose Report"]) {
    assert.ok(text.includes(s), `renders '${s}'`);
  }
  for (let m = 1; m <= 6; m++) assert.ok(text.includes(`Month ${m}`), `month tick 'Month ${m}'`);
});

test("visit cards carry the exact copy, one set per visit", async () => {
  const u = await urgency();
  const monthly = u.buildUrgency({ ...u.DEFAULT_INPUT, cadence: "monthly" });
  const quarterly = u.buildUrgency({ ...u.DEFAULT_INPUT, cadence: "quarterly" });
  const tm = textOf(await render(monthly));
  const tq = textOf(await render(quarterly));
  const mm = count(tm, MEMORY_CARD);
  const mq = count(tq, MEMORY_CARD);
  assert.ok(mm > 0, `renders "${MEMORY_CARD}"`);
  assert.equal(mm % monthly.guesswork.visits, 0, "one memory card per guesswork visit");
  assert.ok(mm > mq, "monthly shows more guesswork visit cards than quarterly");
  const bring = monthly.daily.visits.filter((v) => v.bringsReport).length;
  const bm = count(tm, BRINGS_CARD);
  assert.ok(bm > 0, `renders "${BRINGS_CARD}"`);
  assert.equal(bm % bring, 0, "one Brings card per report-carrying visit");
  const fewer = {
    ...monthly,
    daily: { ...monthly.daily, visits: monthly.daily.visits.map((v, i, a) => ({ ...v, bringsReport: i === a.length - 1 })) },
  };
  assert.ok(count(textOf(await render(fewer)), BRINGS_CARD) < bm, "Brings cards only for visits that bring a report");
});

test("positions follow the result: weekly bars and first report flag move with the data", async () => {
  const u = await urgency();
  const base = u.buildUrgency(u.DEFAULT_INPUT);
  const html = await render(base);
  const movedFlag = await render({ ...base, daily: { ...base.daily, firstReportWeek: base.daily.firstReportWeek + 5 } });
  const movedBars = await render({ ...base, daily: { ...base.daily, weeklySummaryFromWeek: base.daily.weeklySummaryFromWeek + 6 } });
  assert.notEqual(movedFlag, html, "flag position depends on firstReportWeek");
  assert.notEqual(movedBars, html, "weekly bars depend on weeklySummaryFromWeek");
  assert.notEqual(await render(u.buildUrgency({ ...u.DEFAULT_INPUT, cadence: "quarterly" })), html, "cadence changes the layout");
});

test("frame, colours and hatching use brand tokens only", async () => {
  const u = await urgency();
  const html = await render(u.buildUrgency(u.DEFAULT_INPUT));
  assert.match(html, /\b(bg-card|bg-white)\b/, "white frame");
  assert.match(html, /\brounded-(md|\[8px\])(?=[\s"])/, "8px radius");
  assert.match(html, /\bborder-(border|ink\/12)(?=[\s"])/, "ink 12% border");
  assert.match(html, /\b(text|stroke|bg|border)-brand(?=[\s"])/, "lane 2 in --brand");
  assert.match(html, /\bbg-brand-soft\b/, "brand-soft weekly bars");
  assert.match(html, /ink\/20/, "hatched gaps at ink 20%");
  const src = stripComments(read(LANES));
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(text|bg|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black)-\d/, "no default palette colours");
});

test("positions transition over 200ms ease and the layout fits 320px phones", async () => {
  const u = await urgency();
  const html = decode(await render(u.buildUrgency(u.DEFAULT_INPUT)));
  const inline = /200ms\s+ease\b(?!-)/.test(html);
  const classes = /\bduration-200\b/.test(html) && /\bease-(\[ease\]|in-out|out)\b/.test(html);
  assert.ok(inline || classes, "positions transition over 200ms ease");
  assert.match(html, /\b(sm|md):[a-z]/, "responsive breakpoint switches the axis direction");
  assert.doesNotMatch(html, /overflow-x-(auto|scroll)/, "no horizontal scroll");
  for (const m of html.matchAll(/\b(?:min-)?w-\[(\d+)px\]/g)) {
    assert.ok(Number(m[1]) <= 320, `fixed width ${m[1]}px fits 320px`);
  }
});
