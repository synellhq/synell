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
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function tokens(src) {
  return stripComments(src)
    .split(/[\s"'`{}(),;<>=]+/)
    .filter(Boolean);
}

const LOGO_IMPORT = /import\s*\{([^}]*)\}\s*from\s*["'](?:@\/src\/components\/brand\/Logo|(?:\.\.\/)+src\/components\/brand\/Logo)["']/;

test("styleguide imports Mark, Wordmark and Lockup from the brand Logo module", () => {
  const src = stripComments(read("app/styleguide/page.tsx"));
  const m = src.match(LOGO_IMPORT);
  assert.ok(m, "styleguide imports from src/components/brand/Logo");
  for (const name of ["Mark", "Wordmark", "Lockup"]) {
    assert.match(m[1], new RegExp(`\\b${name}\\b`), `imports ${name}`);
  }
});

test("styleguide shows the logo at 16, 32, 64 and 128 px with px captions", () => {
  const src = stripComments(read("app/styleguide/page.tsx"));
  const toks = tokens(src);
  for (const px of [16, 32, 64, 128]) {
    assert.match(src, new RegExp(`\\b${px}\\b`), `size ${px} listed`);
    const sized =
      toks.some((t) => t === `h-${px / 4}` || t.endsWith(`:h-${px / 4}`) || t === `h-[${px}px]`) ||
      new RegExp(`height\\s*:\\s*${px}\\b`).test(src);
    assert.ok(sized, `a ${px}px height is applied (h-${px / 4})`);
  }
  assert.ok(toks.includes("w-auto"), "logos keep their aspect ratio with w-auto");
  assert.match(src, /\}\s*px\b|\dpx\b(?!\])|\$\{[^}]+\}px/, "sizes are captioned in px");
});

test("styleguide shows light and dark panels, the dark one using the inverse variant", () => {
  const src = stripComments(read("app/styleguide/page.tsx"));
  const toks = tokens(src);
  assert.match(src, /\binverse\b/, "inverse prop used for the dark panel");
  assert.ok(toks.filter((t) => t === "bg-ink").length >= 2, "a dark bg-ink panel besides the swatch");
  assert.ok(toks.filter((t) => t === "bg-surface").length >= 2, "a light bg-surface panel besides the swatch");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{6}\b/, "no raw hex colours on the styleguide");
});

test("Nav uses <Lockup /> inside a single link to / instead of the text wordmark", () => {
  const src = stripComments(read("components/Nav.tsx"));
  const m = src.match(LOGO_IMPORT);
  assert.ok(m && /\bLockup\b/.test(m[1]), "Nav imports Lockup from src/components/brand/Logo");
  const link = src.match(/<a\b[^>]*\bhref=\{?["']\/["'][^>]*>\s*<Lockup\b[^>]*>/);
  assert.ok(link, "an <a href=\"/\"> wraps <Lockup />");
  assert.ok(/linkClass|min-h-(11|12)/.test(link[0]), "home link keeps the 44px tap target");
  assert.match(link[0], /<Lockup\b[^>]*className=\{?["'][^"']*\bh-\d+[^"']*\bw-auto\b|<Lockup\b[^>]*className=\{?["'][^"']*\bw-auto\b[^"']*\bh-\d+/, "Lockup sized by height with w-auto");
  const homeLinks = src.match(/\bhref=\{?["']\/["']/g) || [];
  assert.equal(homeLinks.length, 1, `exactly one link to /, found ${homeLinks.length}`);
  assert.doesNotMatch(src, /<a\b[^>]*>\s*synell\s*<\/a>/, "plain text wordmark link removed");
});
