import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname, posix } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const root = process.cwd();
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const UNCLEAR =
  "This doesn't show a difference either way yet. Keep logging, or talk it through with your prescriber.";
const UP = "\u2191";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function norm(src) {
  return src
    .replace(/&apos;|&#39;|&#x27;|&rsquo;|\u2019/g, "'")
    .replace(/\\'/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&uarr;|&#8593;|&#x2191;/g, UP)
    .replace(/\s+/g, " ");
}

const req = createRequire(join(root, "package.json"));

function resolveLocal(rel) {
  for (const ext of ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"]) {
    const p = join(root, rel + ext);
    if (existsSync(p) && statSync(p).isFile()) return rel + ext;
  }
  throw new Error(`cannot resolve ${rel}`);
}

async function compileTree(entryRel) {
  const ts = (await import("typescript")).default;
  const dir = mkdtempSync(join(tmpdir(), "dose-day-by-day-test-"));
  tmpDirs.push(dir);
  const done = new Map();
  async function compile(rel) {
    if (done.has(rel)) return done.get(rel);
    const out = join(dir, rel.replace(/\.(tsx?|mjs|js)$/, "") + ".mjs");
    done.set(rel, out);
    let js = ts.transpileModule(read(rel), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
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
  const mod = await import(pathToFileURL(entry).href);
  return { mod, done };
}

async function render(mutate) {
  const { mod, done } = await compileTree("components/DoseReport.tsx");
  if (mutate) {
    const libPath = done.get("src/lib/sample-report.ts");
    assert.ok(libPath, "DoseReport imports src/lib/sample-report");
    const lib = await import(pathToFileURL(libPath).href);
    mutate(lib.SAMPLE_REPORT);
  }
  const React = (await import("react")).default;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = renderToStaticMarkup(React.createElement(mod.default));
  const text = norm(html.replace(/<[^>]+>/g, " "));
  return { html, text };
}

let basePromise;
const base = () => (basePromise ??= render());

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

function chartFor(html, name) {
  const svgs = html.match(/<svg\b[^>]*>[\s\S]*?<\/svg>/g) || [];
  const hits = svgs.filter((s) => {
    const open = s.match(/<svg\b[^>]*>/)[0];
    return /role="img"/.test(open) && /aria-label="/.test(open) && open.includes(name);
  });
  assert.equal(hits.length, 1, `exactly one role="img" svg whose aria-label names "${name}" (got ${hits.length})`);
  return hits[0];
}

function dots(svg) {
  return [...svg.matchAll(/<circle\b[^>]*>/g)].map((m) => ({
    cx: Number((m[0].match(/\bcx="([^"]*)"/) || [])[1]),
    cy: Number((m[0].match(/\bcy="([^"]*)"/) || [])[1]),
  }));
}

function byDay(svg, points) {
  const ds = dots(svg);
  assert.equal(ds.length, points.length, `one dot per day (${points.length})`);
  for (const d of ds) assert.ok(Number.isFinite(d.cx) && Number.isFinite(d.cy), "dot coordinates are finite");
  const sortedDots = [...ds].sort((a, b) => a.cx - b.cx);
  const sortedPts = [...points].sort((a, b) => a.day - b.day);
  const m = new Map();
  sortedPts.forEach((p, i) => m.set(p.day, sortedDots[i]));
  return m;
}

const STEADY_POINTS = [34, 30, 36, 28, 26, 31, 24, 22, 27, 21, 23, 25, 19, 20].map((v, i) => ({ day: i + 1, value: v }));

test("DoseReport reads SAMPLE_REPORT.measures with plain property access, no obfuscated key", () => {
  const raw = read("components/DoseReport.tsx");
  assert.match(raw, /\bSAMPLE_REPORT\.measures\b/, "uses SAMPLE_REPORT.measures directly");
  assert.doesNotMatch(raw, /\[\s*["'`]meas["'`]/, "no joined-string key for the field name");
  assert.doesNotMatch(raw, /as unknown as Record</, "no cast to reach the field");
});

test("each item shows its result label, day-count line and an up=better axis label", async () => {
  const { text } = await base();
  assert.ok(text.includes("Response steadiness"), "shows the steadiness item name");
  assert.match(text, /(^|[^o] )Clear difference/, "shows the 'Clear difference' label");
  assert.ok(text.includes("No clear difference"), "shows the 'No clear difference' label");
  assert.ok(text.includes("Steadier after the dose on 11 of 14 days"), "steadiness day-count line");
  assert.ok(text.includes("Fewer slips after the dose on 6 of 14 days"), "slips day-count line");
  assert.ok(text.includes(`Steadier ${UP}`), "axis label 'Steadier \u2191'");
  assert.ok(text.includes(`Fewer slips ${UP}`), "axis label 'Fewer slips \u2191'");
});

test("the unclear line shows once, under the unclear item only, and is a one-line literal in the source", async () => {
  const { text } = await base();
  assert.equal(count(text, UNCLEAR), 1, "unclear line shows once (only 'Slips' is unclear)");
  const slipsLine = text.indexOf("Fewer slips after the dose on 6 of 14 days");
  assert.ok(text.indexOf(UNCLEAR) > slipsLine, "unclear line sits under the Slips card");
  const raw = read("components/DoseReport.tsx");
  assert.ok(raw.split(/\r?\n/).some((l) => norm(l).includes(UNCLEAR)), "unclear sentence is a literal on one source line");
});

test("daily chart: one dot per day, a light band, and lower-is-better values plotted higher", async () => {
  const { html } = await base();
  const svg = chartFor(html, "Response steadiness");
  assert.match(svg, /<(polygon|path|rect)\b[^>]*\b(opacity|fill-opacity)/, "a light shaded range band");
  const m = byDay(svg, STEADY_POINTS);
  assert.ok(m.get(13).cy < m.get(3).cy, "day 13 (19, lower is better) sits above day 3 (36)");
  assert.ok(m.get(1).cx < m.get(14).cx, "days run left to right");
});

test("edge data: empty, one-day, flat and out-of-band items render without NaN; higher-is-better plots higher values higher", async () => {
  const sharper = [
    { day: 1, value: 10, low: 5, high: 15 },
    { day: 2, value: 30, low: 25, high: 35 },
    { day: 3, value: 20, low: 22, high: 28 },
  ];
  const { html, text } = await render((r) => {
    r.measures.splice(
      0,
      r.measures.length,
      { name: "Reaction speed", result: "Clear difference", betterWord: "Sharper", daysBetter: 2, daysTotal: 3, lowerIsBetter: false, points: sharper },
      { name: "Empty item", result: "Not enough days yet", betterWord: "Calmer", daysBetter: 0, daysTotal: 0, lowerIsBetter: true, points: [] },
      { name: "One day", result: "Not enough days yet", betterWord: "Steadier", daysBetter: 1, daysTotal: 1, lowerIsBetter: true, points: [{ day: 1, value: 5, low: 5, high: 5 }] },
      {
        name: "Flat line",
        result: "No clear difference",
        betterWord: "Fewer slips",
        daysBetter: 2,
        daysTotal: 4,
        lowerIsBetter: true,
        points: [1, 2, 3, 4].map((day) => ({ day, value: 3, low: 3, high: 3 })),
      },
    );
  });
  assert.doesNotMatch(html, /NaN|Infinity/, "no NaN or Infinity in the markup");
  assert.equal(count(text, UNCLEAR), 3, "unclear line under each of the 3 unclear items, not the clear one");
  assert.ok(text.includes("Not enough days yet"), "shows 'Not enough days yet'");
  assert.ok(text.includes("Calmer after the dose on 0 of 0 days"), "day-count line for an empty item");
  assert.ok(text.includes("Steadier after the dose on 1 of 1 day"), "day-count line for one day");
  assert.ok(text.includes(`Sharper ${UP}`), "axis label for a higher-is-better item");
  const m = byDay(chartFor(html, "Reaction speed"), sharper);
  assert.ok(m.get(2).cy < m.get(3).cy && m.get(3).cy < m.get(1).cy, "higher is better: 30 above 20 above 10");
  byDay(chartFor(html, "One day"), [{ day: 1 }]);
  byDay(chartFor(html, "Flat line"), [1, 2, 3, 4].map((day) => ({ day })));
});

test("keeps the sample tags and adds no dose-advice wording", async () => {
  const { text } = await base();
  assert.ok(text.includes("Sample report"), "header 'Sample report' tag kept");
  assert.ok(text.includes("Day by day"), "new 'Day by day' block rendered");
  assert.ok(count(text, "Sample data") >= 2, "'Sample data' pill on the new block as well as the logged-effects one");
  assert.doesNotMatch(
    text,
    /\b(dose|medicine|medication) (works|is working)\b|should (start|stop|switch|change|increase|lower|raise)|right dose|best dose|validated/i,
    "no wording that says a dose works or should change",
  );
});
