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

const NUM = (n) => `0?${n.replace(".", "\\.")}0*`;

function css() {
  return stripCss(read("app/globals.css"));
}

function noPrefBlocks(c) {
  return blocks(c, /@media[^{]*prefers-reduced-motion\s*:\s*no-preference[^{]*\{/g);
}

test("motion tokens are defined with the exact values", () => {
  const c = css();
  const ease = new RegExp(
    `--ease-out\\s*:\\s*cubic-bezier\\(\\s*${NUM(".2")}\\s*,\\s*${NUM(".7")}\\s*,\\s*${NUM(".2")}\\s*,\\s*1(?:\\.0*)?\\s*\\)`,
  );
  assert.match(c, ease, "--ease-out: cubic-bezier(.2,.7,.2,1)");
  assert.match(c, /--dur-1\s*:\s*150ms\b/, "--dur-1: 150ms");
  assert.match(c, /--dur-2\s*:\s*250ms\b/, "--dur-2: 250ms");
  assert.match(c, /--dur-3\s*:\s*400ms\b/, "--dur-3: 400ms");
});

test("smooth scroll is only enabled under prefers-reduced-motion: no-preference", () => {
  const c = css();
  const noPref = noPrefBlocks(c);
  assert.ok(
    noPref.some((b) => /\bhtml\b[^{]*\{[^}]*scroll-behavior\s*:\s*smooth/.test(b.body)),
    "html { scroll-behavior: smooth } inside a no-preference media query",
  );
  const outside = removeRanges(c, noPref);
  assert.doesNotMatch(outside, /scroll-behavior\s*:\s*smooth/, "no ungated smooth scroll");
});

test("reduced-motion block is kept", () => {
  const c = css();
  const reduce = blocks(c, /@media[^{]*prefers-reduced-motion\s*:\s*reduce[^{]*\{/g);
  assert.ok(reduce.length > 0, "has a reduce media query");
  const body = reduce.map((b) => b.body).join("\n");
  assert.match(body, /scroll-behavior\s*:\s*auto\s*!important/);
  assert.match(body, /animation-duration\s*:\s*0\.01ms\s*!important/);
  assert.match(body, /transition-duration\s*:\s*0\.01ms\s*!important/);
});

test("anchor targets get scroll-margin-top from a nav-height CSS variable", () => {
  const c = css();
  const m = c.match(/\[id\][^{]*\{[^}]*scroll-margin-top\s*:\s*var\(\s*(--[\w-]+)/);
  assert.ok(m, "[id] { scroll-margin-top: var(--...) }");
  const name = m[1];
  assert.match(name, /nav/i, "the variable is a nav height token");
  assert.match(c, new RegExp(`${name}\\s*:\\s*[^;]+;`), `${name} is defined`);
});

test("hero entrance uses --dur-3 and --ease-out with a 60ms stagger", () => {
  const c = css();
  const noPref = noPrefBlocks(c);
  const body = noPref.map((b) => b.body).join("\n");
  const heroRules = [...body.matchAll(/([^{}]*\.hero-enter[^{}]*)\{([^}]*)\}/g)].map((m) => m[2]).join("\n");
  assert.match(heroRules, /animation\s*:[^;]*hero-enter/, "hero-enter animation in no-preference block");
  assert.match(heroRules, /var\(\s*--dur-3\s*\)/, "uses var(--dur-3)");
  assert.match(heroRules, /var\(\s*--ease-out\s*\)/, "uses var(--ease-out)");
  assert.match(heroRules, /60ms/, "60ms stagger");
  assert.doesNotMatch(c, /600ms/, "old 600ms timing removed");
  const hero = read("components/Hero.tsx");
  assert.match(hero, /\bhero-enter\b/, "Hero still uses hero-enter");
});
