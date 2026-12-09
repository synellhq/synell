import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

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

function stringLiterals(src) {
  return [...src.matchAll(/(["'`])((?:(?!\1)[\s\S])*?)\1/g)].map((m) => m[2]);
}

const MIN_H = /\bmin-h-(?:11|12|14|\[44px\]|\[48px\]|\[2\.75rem\]|\[3rem\])(?![\w-])/;

test("globals.css has a global prefers-reduced-motion: reduce rule that stops animation, transitions and smooth scroll", () => {
  const css = stripCss(read("app/globals.css"));
  const reduce = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*reduce[^{]*\{/g);
  assert.ok(reduce.length >= 1, "has an @media (prefers-reduced-motion: reduce) block");
  const body = reduce.map((b) => b.body).join("\n");
  assert.match(body, /(^|[\s,{}])\*(\s*,|\s*\{|::?before|::?after)/, "the reduce block targets every element with *");
  assert.match(body, /animation-duration\s*:|animation\s*:\s*none/, "the reduce block cuts animations");
  assert.match(body, /transition-duration\s*:|transition\s*:\s*none/, "the reduce block cuts transitions");
  assert.match(body, /scroll-behavior\s*:\s*auto/, "the reduce block turns off smooth scroll");
});

test("globals.css guards against sideways overflow at 320px", () => {
  const css = stripCss(read("app/globals.css"));
  const media = blocks(css, /@media[^{]*\{/g);
  const frames = blocks(css, /@keyframes[^{]*\{/g);
  const outside = removeRanges(css, [...media, ...frames]);
  const rules = [...outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const rootRules = rules.filter((r) => /(^|[\s,])(html|body)(?![\w-])/.test(r.sel));
  assert.ok(
    rootRules.some((r) => /overflow-x\s*:\s*(clip|hidden)/.test(r.body)),
    "html or body sets overflow-x: clip (or hidden)"
  );
  assert.ok(
    rootRules.some((r) => /(overflow-wrap|word-wrap)\s*:\s*(break-word|anywhere)/.test(r.body)),
    "html or body sets overflow-wrap: break-word so long words wrap"
  );
});

test("Button, Nav, FAQ, WaitlistForm and InterviewForm keep 44px tap targets", () => {
  for (const f of [
    "components/Button.tsx",
    "components/Nav.tsx",
    "components/FAQ.tsx",
    "components/WaitlistForm.tsx",
    "components/InterviewForm.tsx",
  ]) {
    assert.match(stripComments(read(f)), MIN_H, `${f} has a min-h-11 tap target`);
  }
  const faq = stripComments(read("components/FAQ.tsx"));
  for (const t of faq.match(/<summary\b[^>]*>/g) || []) {
    assert.match(t, MIN_H, `FAQ toggle is 44px tall: ${t}`);
  }
  const button = stripComments(read("components/Button.tsx"));
  assert.match(button, /motion-safe:transition/, "Button keeps its motion-safe: gated transition");
});

test("every Nav tap target is at least 44px wide as well as tall", () => {
  const nav = stripComments(read("components/Nav.tsx"));
  const withMinH = stringLiterals(nav).filter((s) => MIN_H.test(s));
  assert.ok(withMinH.length >= 2, "Nav has class strings with min-h-11");
  for (const s of withMinH) {
    assert.match(s, /\bmin-w-(?:11|12|\[44px\]|\[2\.75rem\])(?![\w-])/, `Nav tap target also has min-w-11: "${s.trim()}"`);
  }
});

test("form inputs use a border with at least 3:1 contrast, not the 12% border token", () => {
  const strong = /\bborder-(?:muted|ink(?:\/(?:[5-9]\d|100))?)(?![\w/-])/;
  for (const f of ["components/WaitlistForm.tsx", "components/InterviewForm.tsx"]) {
    const src = stripComments(read(f));
    assert.match(src, strong, `${f} inputs use border-muted or border-ink/50+`);
    assert.doesNotMatch(src, /\bborder-border\b/, `${f} no longer uses the low-contrast border-border on inputs`);
  }
  const wl = stripComments(read("components/WaitlistForm.tsx"));
  const input = wl.match(/<input\b[\s\S]*?\/>/);
  assert.ok(input, "WaitlistForm has an input");
  assert.match(input[0], MIN_H, "waitlist input is 44px tall");
  assert.match(input[0], /\bmin-w-0\b/, "waitlist input can shrink (min-w-0)");
});

test("secondary Button hover text passes AA on brand-soft", () => {
  const src = stripComments(read("components/Button.tsx"));
  const m = src.match(/secondary\s*:\s*["'`]([^"'`]+)["'`]/);
  assert.ok(m, "secondary variant class string");
  const cls = m[1];
  if (/hover:bg-brand-soft\b/.test(cls)) {
    assert.match(cls, /hover:text-(?:brand-pressed|ink)\b/, "hover text on brand-soft is brand-pressed or ink (brand alone is ~4.2:1)");
  }
});

test("FocusChart fits its container and has no text under 12px", () => {
  const src = stripComments(read("components/FocusChart.tsx"));
  const svg = src.match(/<svg\b[\s\S]*?>/);
  assert.ok(svg, "FocusChart renders an svg");
  assert.match(svg[0], /\bmax-w-full\b/, "svg has max-w-full");
  assert.match(svg[0], /\bw-full\b/, "svg keeps w-full");
  const sizes = [...src.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)].map((m) => Number(m[1]));
  for (const s of sizes) assert.ok(s >= 12, `chart text is at least 12px, found ${s}px`);
});
