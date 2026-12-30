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
    out.push({ start: m.index, end: j, body: css.slice(i, j - 1) });
  }
  return out;
}

function removeRanges(css, ranges) {
  const sorted = [...ranges].sort((a, b) => b.start - a.start);
  let s = css;
  for (const r of sorted) s = s.slice(0, r.start) + s.slice(r.end);
  return s;
}

function drawRules(css) {
  return [...css.matchAll(/([^{}]*\.draw-line\b[^{}]*)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1], body: m[2] }));
}

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: expected ${b}, got ${a}`);

async function loadDraw() {
  const p = join(root, "src/lib/motion/draw.ts");
  assert.ok(existsSync(p), "src/lib/motion/draw.ts should exist");
  return import(pathToFileURL(p).href);
}

test("drawOffset: 1 before entry, 0 once half the element is in view, linear between", async () => {
  const mod = await loadDraw();
  assert.equal(typeof mod.drawOffset, "function", "draw.ts exports drawOffset");
  const d = mod.drawOffset;
  const h = 400;
  const vh = 1000;
  near(d({ top: 2000, height: h }, vh), 1, "far below the viewport");
  near(d({ top: 1000, height: h }, vh), 1, "top edge at the viewport bottom");
  near(d({ top: 900, height: h }, vh), 0.5, "a quarter of the element in view");
  near(d({ top: 800, height: h }, vh), 0, "half the element in view");
  near(d({ top: 500, height: h }, vh), 0, "past 50% in view stays drawn");
  near(d({ top: -3000, height: h }, vh), 0, "scrolled past stays drawn");
  const a = d({ top: 950, height: h }, vh);
  const b = d({ top: 850, height: h }, vh);
  assert.ok(a > b && a < 1 && b > 0, "offset decreases as the element scrolls in");
});

test("drawOffset falls back to fully drawn on invalid input", async () => {
  const { drawOffset } = await loadDraw();
  near(drawOffset({ top: 500, height: 400 }, 0), 0, "viewportH 0");
  near(drawOffset({ top: NaN, height: 400 }, 1000), 0, "NaN top");
  near(drawOffset({ top: 500, height: Infinity }, 1000), 0, "infinite height");
});

test("draw.ts reuses progressFromRect and has a unit test", () => {
  const src = stripComments(read("src/lib/motion/draw.ts"));
  assert.match(src, /import\s*\{[^}]*\bprogressFromRect\b[^}]*\}\s*from\s*["'][^"']*scroll-progress(?:\.ts)?["']/, "imports progressFromRect from scroll-progress");
  assert.match(src, /progressFromRect\(/, "calls progressFromRect");
  assert.doesNotMatch(src, /\b(window|document)\./, "draw.ts is pure");
  const unit = read("tests/unit/draw.test.mjs");
  assert.match(unit, /node:test/, "unit test uses node:test");
  assert.match(unit, /drawOffset/, "unit test covers drawOffset");
});

test("globals.css: .draw-line defaults to fully drawn outside motion rules", () => {
  const css = stripCss(read("app/globals.css"));
  const media = blocks(css, /@media[^{]*\{/g);
  const supports = blocks(css, /@supports[^{]*\{/g);
  const frames = blocks(css, /@keyframes[^{]*\{/g);
  const outside = removeRanges(css, [...media, ...supports, ...frames]);
  const rules = drawRules(outside);
  assert.ok(rules.length > 0, "a top-level .draw-line rule exists");
  const body = rules.map((r) => r.body).join("\n");
  assert.match(body, /stroke-dasharray\s*:\s*1(?![\d.])/, ".draw-line has stroke-dasharray: 1");
  assert.match(body, /stroke-dashoffset\s*:\s*0(?![\d.])/, ".draw-line default stroke-dashoffset: 0 (fully drawn)");
  assert.doesNotMatch(outside, /animation-timeline\s*:\s*view\(/, "no ungated scroll-driven animation");
  assert.doesNotMatch(css, /\binfinite\b/, "no infinite animations");
});

test("globals.css: view() timeline is gated by @supports and prefers-reduced-motion: no-preference", () => {
  const css = stripCss(read("app/globals.css"));
  const noPref = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*no-preference[^{]*\{/g);
  const supports = blocks(css, /@supports[^{]*animation-timeline\s*:\s*view\(\s*\)[^{]*\{/g);
  assert.ok(supports.length > 0, "@supports (animation-timeline: view()) block exists");
  const decls = [...css.matchAll(/animation-timeline\s*:\s*view\([^)]*\)\s*[;}]/g)];
  assert.ok(decls.length > 0, "an animation-timeline: view() declaration exists");
  for (const d of decls) {
    const inNoPref = noPref.some((b) => d.index > b.start && d.index < b.end);
    const inSupports = supports.some((b) => d.index > b.start && d.index < b.end);
    assert.ok(inNoPref, "animation-timeline: view() sits inside a no-preference media block");
    assert.ok(inSupports, "animation-timeline: view() sits inside @supports (animation-timeline: view())");
  }
  const gated = supports.map((b) => b.body).join("\n");
  assert.match(gated, /\.draw-line\b/, "the gated rule targets .draw-line");
  assert.match(gated, /animation-range\s*:[^;}]*entry[^;}]*50%/, "animation-range ends at entry 50%");
  const frames = blocks(css, /@keyframes[^{]*\{/g);
  assert.ok(
    frames.some((f) => /stroke-dashoffset\s*:\s*1(?![\d.])/.test(f.body) && /stroke-dashoffset\s*:\s*0(?![\d.])/.test(f.body)),
    "a keyframe animates stroke-dashoffset from 1 to 0",
  );
});

test("globals.css: reduced motion turns the draw off and shows the full line", () => {
  const css = stripCss(read("app/globals.css"));
  const reduce = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*reduce[^{]*\{/g);
  const rules = drawRules(reduce.map((b) => b.body).join("\n"));
  assert.ok(rules.length > 0, "a .draw-line rule inside the reduce block");
  const body = rules.map((r) => r.body).join("\n");
  assert.match(body, /animation\s*:\s*none/, "animation: none under reduce");
  assert.match(body, /stroke-dashoffset\s*:\s*0(?![\d.])/, "stroke-dashoffset: 0 under reduce");
  const all = reduce.map((b) => b.body).join("\n");
  assert.match(all, /animation-duration\s*:\s*0\.01ms\s*!important/, "existing global reduce rule kept");
});

function pathTags(src) {
  return src.match(/<path\b[\s\S]*?\/>/g) || [];
}

test("FocusChart line path is drawable and gets the ScrollDraw fallback", () => {
  const src = stripComments(read("components/FocusChart.tsx"));
  assert.doesNotMatch(src, /^\s*["']use client["']/, "FocusChart stays a server component");
  const line = pathTags(src).find((p) => /seriesToPath\(/.test(p));
  assert.ok(line, "FocusChart has the seriesToPath line path");
  assert.match(line, /pathLength=\{\s*1\s*\}|pathLength=["']1["']/, "line path has pathLength=1");
  assert.match(line, /\bdraw-line\b/, "line path has the draw-line class");
  assert.match(line, /\bstroke-ink\b/, "line keeps stroke-ink");
  assert.match(src, /import\s+ScrollDraw\s+from\s+["'](?:@\/src|(?:\.\.\/)+src)\/components\/motion\/ScrollDraw["']/, "imports ScrollDraw");
  assert.match(src, /<ScrollDraw\b/, "renders <ScrollDraw />");
});

test("DoseReport dose paths are drawable and get the ScrollDraw fallback", () => {
  const src = stripComments(read("components/DoseReport.tsx"));
  assert.doesNotMatch(src, /^\s*["']use client["']/, "DoseReport stays a server component");
  assert.doesNotMatch(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer)\s*\(/, "no hooks in DoseReport");
  const line = pathTags(src).find((p) => /seriesToPath\(/.test(p));
  assert.ok(line, "DoseReport has the seriesToPath dose paths");
  assert.match(line, /pathLength=\{\s*1\s*\}|pathLength=["']1["']/, "dose path has pathLength=1");
  assert.match(line, /draw-line/, "dose path has the draw-line class");
  assert.match(line, /LINE_CLASSES/, "dose path keeps its stroke colour class");
  assert.match(src, /import\s+ScrollDraw\s+from\s+["'](?:@\/src|(?:\.\.\/)+src)\/components\/motion\/ScrollDraw["']/, "imports ScrollDraw");
  assert.match(src, /<ScrollDraw\b/, "renders <ScrollDraw />");
});

test("ScrollDraw is a client fallback: no-op with native support or reduced motion, observer-gated passive scroll, cleaned up", () => {
  const src = stripComments(read("src/components/motion/ScrollDraw.tsx"));
  assert.match(src, /^\s*["']use client["']/, "starts with 'use client'");
  assert.match(src, /export\s+default\s+function\s+ScrollDraw\b/, "default export ScrollDraw");
  assert.match(src, /useEffect\(/, "DOM work happens in useEffect");
  assert.match(src, /CSS\.supports\(\s*["'`]animation-timeline\s*:\s*view\(\)["'`]\s*\)/, "checks CSS.supports('animation-timeline: view()')");
  assert.match(src, /matchMedia\([^)]*prefers-reduced-motion\s*:\s*reduce/, "checks prefers-reduced-motion: reduce");
  assert.match(src, /new\s+IntersectionObserver\(/, "uses an IntersectionObserver");
  assert.match(src, /addEventListener\(\s*["']scroll["'][\s\S]*?passive\s*:\s*true/, "passive scroll listener");
  assert.match(src, /removeEventListener\(\s*["']scroll["']/, "removes the scroll listener");
  assert.match(src, /\.disconnect\(\)/, "disconnects the observer");
  assert.match(src, /import\s*\{[^}]*\bdrawOffset\b[^}]*\}\s*from\s*["'][^"']*src\/lib\/motion\/draw["']/, "uses drawOffset from src/lib/motion/draw");
  assert.match(src, /strokeDashoffset|stroke-dashoffset/, "drives stroke-dashoffset");
  assert.match(src, /return\s+null|\bhidden\b/, "renders nothing visible");
});
