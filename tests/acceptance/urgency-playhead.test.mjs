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
globalThis.__phReact = React;

const dataMod = (src) => "data:text/javascript," + encodeURIComponent(src);
const EMPTY = dataMod("export default {}");
const STUBS = {
  "next/link": dataMod(
    "export default function Link(p){const R=globalThis.__phReact;return R.createElement('a',{href:typeof p.href==='string'?p.href:'',className:p.className},p.children);}",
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

const PH = "src/components/urgency/Playhead.tsx";
const LANES = "src/components/urgency/Lanes.tsx";
const NSM = "src/components/urgency/NextSixMonths.tsx";
const MEMORY_CARD = "'How has it been?' \u2014 answered from memory";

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
    .replace(/[\u2018\u2019]/g, "'");
}

function textOf(html) {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

async function monthly() {
  const u = await load("src/lib/urgency.ts");
  return u.buildUrgency({ ...u.DEFAULT_INPUT, cadence: "monthly" });
}

test("Playhead is a client component: ink line plus a clamped 'Week N' label positioned by --ph", async () => {
  const raw = read(PH);
  assert.match(raw.trimStart(), /^["']use client["']/, "'use client' first");
  const mod = await load(PH);
  assert.equal(typeof mod.default, "function", "Playhead is the default export");
  const r = (week) => decode(renderToStaticMarkup(React.createElement(mod.default, { week })));
  const h12 = r(12);
  assert.match(textOf(h12), /\bWeek 12\b/, "label reads 'Week 12'");
  assert.match(h12, /--ph:/, "positioned with the --ph CSS var");
  assert.doesNotMatch(h12, /--p:/, "never uses the lanes' --p var");
  assert.match(h12, /\bbg-ink\b/, "thin ink line");
  assert.notEqual(r(3), h12, "position and label follow the week");
  assert.match(textOf(r(40)), /\bWeek 26\b/, "clamped to 26");
  assert.match(textOf(r(-3)), /\bWeek 0\b/, "clamped to 0");
  assert.match(textOf(r(12.6)), /\bWeek 13\b/, "rounded to an integer week");
  const nan = r(NaN);
  assert.doesNotMatch(nan, /NaN/, "no NaN in markup");
  assert.match(textOf(nan), /\bWeek 26\b/, "non-finite week parks at 26");
});

test("countsByWeek counts visits and check-ins up to week N, clamped", async () => {
  const mod = await load(PH);
  assert.equal(typeof mod.countsByWeek, "function", "countsByWeek is exported from Playhead.tsx");
  const m = await monthly();
  assert.deepEqual(mod.countsByWeek(m, 26), { visits: 6, checkins: 130 });
  assert.deepEqual(mod.countsByWeek(m, 13), { visits: 3, checkins: 65 });
  assert.deepEqual(mod.countsByWeek(m, 3), { visits: 0, checkins: 15 });
  assert.deepEqual(mod.countsByWeek(m, 0), { visits: 0, checkins: 0 });
  assert.deepEqual(mod.countsByWeek(m, 99), { visits: 6, checkins: 130 });
  assert.deepEqual(mod.countsByWeek(m, -5), { visits: 0, checkins: 0 });
  assert.deepEqual(mod.countsByWeek(m, NaN), { visits: 6, checkins: 130 });
});

test("createCompletion fires once, only when scroll or a sweep reaches week 26", async () => {
  const mod = await load(PH);
  assert.equal(typeof mod.createCompletion, "function", "createCompletion is exported from Playhead.tsx");
  let n = 0;
  const report = mod.createCompletion(() => {
    n++;
  });
  report(26, "park");
  report(26, "reset");
  assert.equal(n, 0, "parking or Reset to 26 does not count as completion");
  report(10, "scroll");
  report(25, "sweep");
  report(NaN, "scroll");
  assert.equal(n, 0, "weeks before 26 do not fire");
  report(26, "sweep");
  assert.equal(n, 1, "first sweep to 26 fires");
  report(26, "scroll");
  report(0, "scroll");
  report(26, "scroll");
  report(26, "sweep");
  assert.equal(n, 1, "never fires again");
  let k = 0;
  const other = mod.createCompletion(() => {
    k++;
  });
  other(26, "scroll");
  other(26, "scroll");
  assert.equal(k, 1, "scroll reaching 26 fires once");
});

test("Lanes take a week: playhead and 'by week N' counters, lanes stay fully drawn", async () => {
  const L = await load(LANES);
  const m = await monthly();
  const render = (props) => decode(renderToStaticMarkup(React.createElement(L.default, { result: m, ...props })));
  const full = render({});
  const t26 = textOf(full);
  assert.match(t26, /\bWeek 26\b/, "default parks the playhead at week 26");
  assert.match(t26, /\b6 visits by week 26\b/, "visits counter by week 26");
  assert.match(t26, /\b130 check-ins by week 26\b/, "check-ins counter by week 26");
  const h13 = render({ week: 13 });
  const t13 = textOf(h13);
  assert.match(t13, /\bWeek 13\b/, "playhead label follows week");
  assert.match(t13, /\b3 visits by week 13\b/, "visits counted up to week 13");
  assert.match(t13, /\b65 check-ins by week 13\b/, "check-ins counted up to week 13");
  assert.match(textOf(render({ week: 4 })), /\b1 visit by week 4\b/, "singular visit");
  for (const week of [0, 13]) {
    const h = render({ week });
    assert.equal(count(h, "--p:"), count(full, "--p:"), `same positioned lane elements at week ${week}`);
    assert.equal(count(h, MEMORY_CARD), count(full, MEMORY_CARD), `all visit cards drawn at week ${week}`);
    assert.equal(count(h, "First Dose Report"), count(full, "First Dose Report"), `flag drawn at week ${week}`);
    assert.equal(count(h, "bg-brand-soft"), count(full, "bg-brand-soft"), `weekly bars drawn at week ${week}`);
  }
});

test("NextSixMonths renders Play six months (hidden under reduced motion) and Reset, parked at week 26", async () => {
  const mod = await load(NSM);
  const html = decode(renderToStaticMarkup(React.createElement(mod.default)));
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((b) => ({ attrs: b[1], text: textOf(b[2]).trim() }));
  const play = buttons.find((b) => b.text === "Play six months");
  assert.ok(play, `a 'Play six months' button (found ${JSON.stringify(buttons.map((b) => b.text))})`);
  assert.match(play.attrs, /type="button"/, "Play is type=button");
  assert.match(play.attrs, /motion-reduce:hidden/, "Play is hidden under prefers-reduced-motion without a flash");
  const reset = buttons.find((b) => b.text === "Reset");
  assert.ok(reset, "a 'Reset' button");
  assert.match(reset.attrs, /type="button"/, "Reset is type=button");
  const text = textOf(html);
  assert.match(text, /\bWeek 26\b/, "SSR default parks the playhead at week 26");
  assert.match(text, /\bby week 26\b/, "counters read 'by week 26'");
  assert.match(stripComments(read(NSM)), /<Lanes\b[^>]*\bweek=\{/, "passes week to Lanes");
});

test("Playhead wiring: scroll-progress helper, observer + rAF with cleanup, reduced motion, tracking, no scroll-jacking", () => {
  const src = stripComments(read(PH));
  assert.match(src, /from\s+["'][^"']*motion\/scroll-progress["']/, "imports the scroll-progress helper");
  for (const name of ["progressFromRect", "weekFromProgress", "createSweep", "IntersectionObserver", "requestAnimationFrame", "cancelAnimationFrame", "matchMedia"]) {
    assert.ok(src.includes(name), `uses ${name}`);
  }
  assert.match(src, /prefers-reduced-motion:\s*reduce/, "queries prefers-reduced-motion");
  assert.match(src, /\.disconnect\(\)/, "disconnects the IntersectionObserver");
  assert.match(src, /removeEventListener/, "removes listeners on cleanup");
  assert.match(src, /from\s+["'][^"']*client\/track["']/, "imports track()");
  assert.match(src, /["']interactive_completed["']/, "tracks interactive_completed");
  for (const rel of [PH, LANES, NSM]) {
    const s = stripComments(read(rel));
    assert.doesNotMatch(s, /\bsticky\b|scrollTo\s*\(|scrollBy\s*\(|scrollIntoView|preventDefault|["'](wheel|touchmove)["']/, `${rel}: no pinning or scroll-jacking`);
  }
});
