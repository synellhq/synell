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
globalThis.__rcuReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__rcuReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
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

const LABEL = "check-ins your prescriber can see (about 5 a week)";
const EPS = 1e-6;
const pct = (w) => (w / 26) * 100;

async function load(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

function decode(s) {
  return s
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[\u2018\u2019]/g, "'");
}

function textOf(html) {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

async function renderLanes(result) {
  const mod = await load("src/components/urgency/Lanes.tsx");
  return renderToStaticMarkup(React.createElement(mod.default, { result }));
}

function lane2(html) {
  const i = html.indexOf("With daily data");
  assert.ok(i >= 0, "Lane 2 'With daily data' is rendered");
  return html.slice(i);
}

// Tick marks: aria-hidden elements in lane 2 placed by a single --p percentage (no --s span).
function tickPositions(html) {
  const out = [];
  for (const m of lane2(html).matchAll(/<([a-z]+)\b([^>]*)>/g)) {
    const attrs = m[2];
    if (!/aria-hidden="true"/.test(attrs)) continue;
    const st = attrs.match(/style="([^"]*)"/);
    if (!st) continue;
    if (/--s:/.test(st[1])) continue;
    const p = st[1].match(/--p:\s*([\d.]+)%/);
    if (!p) continue;
    out.push(Number(p[1]));
  }
  return out;
}

function flagPosition(html) {
  const s = lane2(html);
  const at = s.indexOf("First Dose Report");
  assert.ok(at >= 0, "First Dose Report flag is rendered in lane 2");
  const all = [...s.slice(0, at).matchAll(/--p:\s*([\d.]+)%/g)];
  assert.ok(all.length > 0, "flag has a --p position");
  return Number(all[all.length - 1][1]);
}

test("model: Lane 2 is 5 check-ins a week, 130 over 26 weeks, first report at week 4", async () => {
  const u = await load("src/lib/urgency.ts");
  assert.equal(u.CHECKINS_PER_WEEK, 5, "exports CHECKINS_PER_WEEK = 5");
  assert.equal(u.FIRST_REPORT_WEEK, 4, "exports FIRST_REPORT_WEEK = 4");
  for (const who of ["child", "me"]) {
    for (const cadence of ["monthly", "quarterly", "unsure"]) {
      const input = { ...u.withWho(u.DEFAULT_INPUT, who), cadence };
      const r = u.buildUrgency(input);
      const tag = JSON.stringify(input);
      assert.equal(r.daily.checkins, 130, `week 26 gives 130 check-ins ${tag}`);
      assert.equal(r.daily.checkins, u.CHECKINS_PER_WEEK * u.HORIZON_WEEKS, "checkins = 5 x weeks");
      assert.equal(r.daily.checksPerWeek, 5, `checksPerWeek ${tag}`);
      assert.ok(!("checksPerDay" in r.daily), "stale checksPerDay removed");
      assert.equal(r.daily.checkinsLabel, LABEL);
      assert.equal(r.daily.firstReportWeek, 4, `first report at week 4 ${tag}`);
      assert.equal(r.daily.weeklySummaryFromWeek, 2, "weekly summary start unchanged");
      assert.deepEqual(
        r.daily.visits,
        r.guesswork.visitWeeks.map((week) => ({ week, bringsReport: week >= 4 })),
        `bringsReport is week >= 4 ${tag}`,
      );
    }
  }
  const m = u.buildUrgency({ ...u.DEFAULT_INPUT, cadence: "monthly" });
  assert.deepEqual(m.guesswork.visitWeeks, [4, 8, 13, 17, 21, 26], "Lane 1 unchanged");
  assert.equal(m.guesswork.weekdaysBetweenVisits, 22, "Lane 1 unchanged");
});

test("Lanes: tick count equals the counter and grows 5 per week (weeks 0, 4, 13, 26)", async () => {
  const u = await load("src/lib/urgency.ts");
  for (const cadence of ["monthly", "quarterly"]) {
    const r = u.buildUrgency({ ...u.DEFAULT_INPUT, cadence });
    const ticks = tickPositions(await renderLanes(r));
    assert.equal(ticks.length, r.daily.checkins, `rendered ticks equal the counter (${cadence})`);
    for (const w of [0, 4, 13, 26]) {
      const before = ticks.filter((p) => p < pct(w) - EPS).length;
      assert.equal(before, 5 * w, `ticks before week ${w} = ${5 * w} (${cadence})`);
    }
  }
});

test("Lanes: the First Dose Report flag sits on the week-4 tick, not week 3", async () => {
  const u = await load("src/lib/urgency.ts");
  const r = u.buildUrgency(u.DEFAULT_INPUT);
  const html = await renderLanes(r);
  const flag = flagPosition(html);
  assert.ok(Math.abs(flag - pct(4)) < EPS, `flag at week 4 (${pct(4)}%), got ${flag}%`);
  assert.ok(Math.abs(flag - pct(3)) > 1, "flag is not at the old week-3 position");
  assert.ok(tickPositions(html).some((p) => Math.abs(p - flag) < EPS), "a tick sits exactly at the flag position");
});

test("NextSixMonths: counter shows 130 with the new label, once, and the old copy is gone", async () => {
  const mod = await load("src/components/urgency/NextSixMonths.tsx");
  const html = decode(renderToStaticMarkup(React.createElement(mod.default)));
  const dds = [...html.matchAll(/<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => textOf(m[1]).trim());
  const counter = dds.find((t) => /^130\b/.test(t));
  assert.ok(counter, `a counter shows 130 (found ${JSON.stringify(dds)})`);
  assert.equal(counter, `130 ${LABEL}`, "counter reads '130 check-ins your prescriber can see (about 5 a week)'");
  assert.ok(!dds.some((t) => /\b364\b/.test(t)), "no 364 counter");
  const text = textOf(html);
  assert.doesNotMatch(text, /if both daily checks are done/, "old label removed");
  const live = html.match(/<([a-z]+)\b[^>]*aria-live="polite"[^>]*>([\s\S]*?)<\/\1>/);
  assert.ok(live, "aria-live summary exists");
  assert.match(textOf(live[2]), /\b130\b/, "summary mentions 130 check-ins");
});
