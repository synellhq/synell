import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const SPEC = "tests/e2e/a11y.spec.ts";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

function blocks(css, re) {
  const out = [];
  for (const m of css.matchAll(re)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < css.length && depth > 0) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") depth--;
      i++;
    }
    out.push(css.slice(start, i - 1));
  }
  return out;
}

test("a11y spec runs axe with wcag2a/wcag2aa and fails on serious or critical", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /import\s+AxeBuilder\s+from\s+["']@axe-core\/playwright["']/, "imports AxeBuilder from @axe-core/playwright");
  assert.match(src, /withTags\(/, "uses withTags");
  assert.match(src, /["']wcag2a["']/, "wcag2a tag");
  assert.match(src, /["']wcag2aa["']/, "wcag2aa tag");
  assert.match(src, /["']serious["']/, "filters serious");
  assert.match(src, /["']critical["']/, "filters critical");
  assert.doesNotMatch(src, /disableRules\s*\(/, "no rules disabled (colour contrast stays on)");
});

test("a11y spec covers every SITE_ROUTES path plus 404 and /admin/login without a second hardcoded list", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /import\s*\{[^}]*\bSITE_ROUTES\b[^}]*\}\s*from\s*["'](?:\.\.\/)+src\/lib\/site(?:\.ts)?["']/, "imports SITE_ROUTES from src/lib/site by relative path");
  assert.doesNotMatch(src, /src\/lib\/env/, "does not import env");
  assert.match(src, /["']\/admin\/login["']/, "covers /admin/login");
  const known = ["/", "/about", "/sources", "/privacy", "/terms", "/cookies", "/admin/login"];
  const lits = [...src.matchAll(/["'](\/[^"'\s#]*)["']/g)].map((m) => m[1]);
  assert.ok(lits.some((l) => !known.includes(l) && !l.startsWith("/..")), "covers an unknown path for the 404 page");
  for (const p of ["/privacy", "/terms", "/cookies", "/sources"]) {
    assert.ok(!lits.includes(p), `${p} comes from SITE_ROUTES, not a hardcoded literal`);
  }
});

test("a11y spec checks one h1, skip link focus and reduced motion", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /["']h1["']/, "counts h1");
  assert.match(src, /Skip to content/, "checks the skip link");
  assert.match(src, /["']Tab["']/, "presses Tab");
  assert.match(src, /["']Enter["']/, "activates the skip link");
  assert.match(src, /["']main["']/, "checks focus lands on main");
  assert.match(src, /reducedMotion\s*:\s*["']reduce["']/, "uses reducedMotion: 'reduce'");
  assert.match(src, /getAnimations\(\)/, "inspects document.getAnimations()");
  assert.match(src, /["']running["']/, "filters running animations");
});

test("layout renders #main as a focusable <main> landmark", () => {
  const src = stripComments(read("app/layout.tsx"));
  const m = src.match(/<main\b[^>]*>/);
  assert.ok(m, "layout renders a <main>");
  assert.match(m[0], /id="main"/, "main has id=main");
  assert.match(m[0], /tabIndex=\{-1\}/, "main has tabIndex -1");
  assert.doesNotMatch(src, /<div\s+id="main"/, "old div#main removed");
  assert.match(src, /href="#main"[\s\S]*?Skip to content/, "skip link still targets #main");
});

test("no page nests a second <main> inside the layout's main", () => {
  const files = walk(join(root, "app")).filter((p) => relative(root, p) !== join("app", "layout.tsx"));
  for (const f of files) {
    const src = stripComments(readFileSync(f, "utf8"));
    assert.doesNotMatch(src, /<main\b/, `${relative(root, f)} must not render its own <main>`);
  }
});

test("styleguide logo grid can't push the page wider than a phone", () => {
  const src = stripComments(read("app/styleguide/page.tsx"));
  const grid = src.match(/className="([^"]*\bmd:grid-cols-2\b[^"]*)"/);
  assert.ok(grid, "logo grid with md:grid-cols-2 still present");
  assert.match(grid[1], /(^|\s)grid-cols-1(\s|$)/, "logo grid sets grid-cols-1 so the mobile track is minmax(0,1fr)");
  const tiles = [...src.matchAll(/className="([^"]*\bflex-wrap\b[^"]*\brounded-md\b[^"]*)"/g)].map((m) => m[1]);
  assert.equal(tiles.length, 2, "two logo tiles (light and dark)");
  for (const t of tiles) {
    assert.match(t, /(^|\s)min-w-0(\s|$)/, "tile has min-w-0");
    assert.match(t, /(^|\s)overflow-x-auto(\s|$)/, "tile scrolls its own overflow");
  }
});

test("reduced-motion block stops the hero entrance and leaves it visible", () => {
  const css = read("app/globals.css");
  const reduce = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*reduce[^{]*\{/g).join("\n");
  const rule = reduce.match(/\.hero-enter[^{]*\{([^}]*)\}/);
  assert.ok(rule, "reduce block has a .hero-enter rule");
  assert.match(rule[1], /animation\s*:\s*none\s*!important/, "hero-enter animation: none !important");
  assert.match(rule[1], /opacity\s*:\s*1/, "hero-enter stays visible");
  assert.match(reduce, /animation-duration\s*:\s*0\.01ms\s*!important/, "global reduce rule kept");
});
