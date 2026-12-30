import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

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

function stripCss(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "");
}

function blocks(css, openRe) {
  const out = [];
  for (const m of css.matchAll(openRe)) {
    const i = m.index + m[0].length;
    let depth = 1;
    let j = i;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    out.push({ start: m.index, end: j, head: m[0], body: css.slice(i, j - 1) });
  }
  return out;
}

function removeRanges(css, ranges) {
  const sorted = [...ranges].sort((a, b) => b.start - a.start);
  let s = css;
  for (const r of sorted) s = s.slice(0, r.start) + s.slice(r.end);
  return s;
}

function rulesFor(css, cls) {
  const re = new RegExp(`([^{}]*\\.${cls}(?![\\w-])[^{}]*)\\{([^{}]*)\\}`, "g");
  return [...css.matchAll(re)].map((m) => ({ sel: m[1], body: m[2] }));
}

async function loadRail() {
  const p = join(root, "src/lib/motion/rail.ts");
  assert.ok(existsSync(p), "src/lib/motion/rail.ts should exist");
  return import(pathToFileURL(p).href);
}

test("railFill clamps progress to 0-1 and is NaN-safe", async () => {
  const mod = await loadRail();
  assert.equal(typeof mod.railFill, "function", "rail.ts exports railFill");
  const f = mod.railFill;
  assert.equal(f(0), 0);
  assert.equal(f(0.25), 0.25);
  assert.equal(f(1), 1);
  assert.equal(f(-2), 0);
  assert.equal(f(5), 1);
  assert.equal(f(NaN), 0);
  assert.equal(f(Infinity), 1);
  assert.equal(f(-Infinity), 0);
});

test("activeStep maps progress to a step index 0-2 (thirds), clamped and NaN-safe", async () => {
  const mod = await loadRail();
  assert.equal(typeof mod.activeStep, "function", "rail.ts exports activeStep");
  const a = mod.activeStep;
  assert.equal(a(0), 0);
  assert.equal(a(0.2), 0);
  assert.equal(a(0.34), 1);
  assert.equal(a(0.5), 1);
  assert.equal(a(0.7), 2);
  assert.equal(a(1), 2, "full progress is the last step, not 3");
  assert.equal(a(-1), 0);
  assert.equal(a(9), 2);
  assert.equal(a(NaN), 0);
  assert.equal(a(0.6, 5), 3, "count parameter respected");
  assert.equal(a(1, 5), 4);
});

test("rail.ts is pure and has a unit test", () => {
  const src = stripComments(read("src/lib/motion/rail.ts"));
  assert.doesNotMatch(src, /\b(window|document)\./, "rail.ts touches no DOM");
  const unit = read("tests/unit/rail.test.mjs");
  assert.match(unit, /node:test/, "unit test uses node:test");
  assert.match(unit, /railFill/, "unit test covers railFill");
  assert.match(unit, /activeStep/, "unit test covers activeStep");
});

test("RailSync is a client fallback: guarded, observer-gated passive scroll, sets --rail-fill and data-active, cleaned up", () => {
  const src = stripComments(read("src/components/motion/RailSync.tsx"));
  assert.match(src, /^\s*["']use client["']/, "starts with 'use client'");
  assert.match(src, /export\s+default\s+function\s+RailSync\b/, "default export RailSync");
  assert.match(src, /useEffect\(/, "DOM work happens in useEffect");
  assert.match(src, /CSS\.supports\(\s*["'`]animation-timeline\s*:\s*view\(\)["'`]\s*\)/, "checks CSS.supports('animation-timeline: view()')");
  assert.match(src, /matchMedia\([^)]*prefers-reduced-motion\s*:\s*reduce/, "checks prefers-reduced-motion: reduce");
  assert.match(src, /new\s+IntersectionObserver\(/, "uses an IntersectionObserver");
  assert.match(src, /addEventListener\(\s*["']scroll["'][\s\S]*?passive\s*:\s*true/, "passive scroll listener");
  assert.match(src, /removeEventListener\(\s*["']scroll["']/, "removes the scroll listener");
  assert.match(src, /\.disconnect\(\)/, "disconnects the observer");
  assert.match(src, /\bprogressFromRect\b/, "uses progressFromRect");
  assert.match(src, /\brailFill\b/, "uses railFill");
  assert.match(src, /\bactiveStep\b/, "uses activeStep");
  assert.match(src, /from\s*["'][^"']*src\/lib\/motion\/rail["']/, "imports from src/lib/motion/rail");
  assert.match(src, /setProperty\(\s*["']--rail-fill["']/, "writes the --rail-fill CSS var");
  assert.match(src, /dataset\.active|["']data-active["']/, "sets data-active");
  assert.match(src, /removeProperty\(\s*["']--rail-fill["']/, "cleanup removes --rail-fill");
  assert.match(src, /return\s+null|\bhidden\b/, "renders nothing visible");
});

test("HowItWorks stays a server component and renders an aria-hidden rail plus RailSync, default final", () => {
  const src = stripComments(read("components/HowItWorks.tsx"));
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.doesNotMatch(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer)\s*\(/, "no hooks in HowItWorks");
  assert.match(src, /import\s+RailSync\s+from\s+["'](?:@\/src|(?:\.\.\/)+src)\/components\/motion\/RailSync["']/, "imports RailSync");
  assert.match(src, /<RailSync\b/, "renders <RailSync />");
  assert.match(src, /<Section\b[^>]*className=["{'`]*[^>]*\brail-section\b/, "Section has the rail-section class");
  const railTag = (src.match(/<div\b[^>]*className=["{'`]*[^"'`}]*\brail\b(?!-)[^>]*>/) || [])[0];
  assert.ok(railTag, "a div with class 'rail' exists");
  assert.match(railTag, /aria-hidden/, "the rail is aria-hidden");
  assert.match(src, /className=["{'`]*[^"'`}]*\brail-fill\b/, "a rail-fill element exists");
  assert.match(src, /<ol\b[^>]*\brail-steps\b/, "the ol has the rail-steps class");
  assert.match(src, /className=["{'`]*[^"'`}]*\brail-num\b/, "step number has the rail-num class");
  assert.doesNotMatch(src, /data-active\s*=/, "no data-active in server markup: every step is final by default");
  assert.doesNotMatch(src, /\bopacity-0\b|opacity\s*:\s*0(?![.\d])/, "nothing has opacity 0");
});

test("globals.css: rail is full by default, outside any media/supports block", () => {
  const css = stripCss(read("app/globals.css"));
  const media = blocks(css, /@media[^{]*\{/g);
  const supports = blocks(css, /@supports[^{]*\{/g);
  const frames = blocks(css, /@keyframes[^{]*\{/g);
  const outside = removeRanges(css, [...media, ...supports, ...frames]);
  const rules = rulesFor(outside, "rail-fill");
  assert.ok(rules.length > 0, "a top-level .rail-fill rule exists");
  const body = rules.map((r) => r.body).join("\n");
  assert.match(body, /scale[XY]?\(\s*var\(\s*--rail-fill\s*,\s*1\s*\)\s*\)/, ".rail-fill scales by var(--rail-fill, 1), so it defaults to full");
  assert.doesNotMatch(outside, /animation-timeline\s*:/, "no ungated scroll-driven animation");
  assert.doesNotMatch(css, /\binfinite\b/, "no infinite animations");
});

test("globals.css: section view-timeline drives the fill, gated by @supports and no-preference", () => {
  const css = stripCss(read("app/globals.css"));
  const noPref = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*no-preference[^{]*\{/g);
  const supports = blocks(css, /@supports[^{]*animation-timeline\s*:\s*view\(\s*\)[^{]*\{/g);
  const inBoth = (idx) =>
    noPref.some((b) => idx > b.start && idx < b.end) && supports.some((b) => idx > b.start && idx < b.end);
  const vt = [...css.matchAll(/view-timeline(?:-name)?\s*:\s*--[\w-]+/g)];
  assert.ok(vt.length > 0, "a named view-timeline is declared");
  for (const m of vt) assert.ok(inBoth(m.index), "view-timeline sits inside no-preference and @supports");
  const gated = supports.map((b) => b.body).join("\n");
  const sectionRules = rulesFor(gated, "rail-section");
  assert.ok(sectionRules.some((r) => /view-timeline/.test(r.body)), "the view-timeline is set on .rail-section");
  const fillRules = rulesFor(gated, "rail-fill");
  assert.ok(fillRules.some((r) => /animation-timeline\s*:\s*--[\w-]+/.test(r.body)), ".rail-fill uses the named timeline");
  for (const m of css.matchAll(/animation-timeline\s*:/g)) {
    assert.ok(inBoth(m.index), "every animation-timeline is gated");
  }
  const frames = blocks(css, /@keyframes\s+[\w-]*rail[\w-]*\s*\{/g);
  assert.ok(frames.some((f) => /scale[XY]?\(\s*0\s*\)/.test(f.body)), "a rail keyframe grows the fill from scale 0");
});

test("globals.css: active step number turns brand via [data-active]; nothing on the rail uses opacity 0", () => {
  const css = stripCss(read("app/globals.css"));
  const active = [...css.matchAll(/([^{}]*\[data-active[^{}]*\.rail-num[^{}]*)\{([^{}]*)\}/g)];
  assert.ok(active.length > 0, "a [data-active] ... .rail-num rule exists");
  assert.ok(active.some((m) => /var\(\s*--color-brand\s*\)/.test(m[2])), "active step number uses var(--color-brand)");
  const railRules = [...css.matchAll(/([^{}]*rail[^{}]*)\{([^{}]*)\}/g)];
  for (const m of railRules) {
    assert.doesNotMatch(m[2], /opacity\s*:\s*0(?![.\d])/, `no opacity 0 in '${m[1].trim()}'`);
  }
  for (const f of blocks(css, /@keyframes\s+[\w-]*rail[\w-]*\s*\{/g)) {
    assert.doesNotMatch(f.body, /opacity/, "rail keyframes do not animate opacity");
  }
});
