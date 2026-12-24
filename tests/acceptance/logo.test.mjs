import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

const BASES = ["synell-mark", "synell-wordmark", "synell-lockup"];
const FILES = BASES.flatMap((b) => [`${b}.svg`, `${b}-inverse.svg`]);

function brandHexes() {
  const md = read("BRAND.md");
  const set = new Set((md.match(/#[0-9A-Fa-f]{6}\b/g) || []).map((h) => h.toUpperCase()));
  assert.ok(set.size >= 5, "BRAND.md lists palette hexes");
  return set;
}

function assertOnlyBrandHexes(src, label, allowed) {
  const found = src.match(/#[0-9A-Fa-f]{3,8}\b/g) || [];
  for (const h of found) {
    assert.ok(/^#[0-9A-Fa-f]{6}$/.test(h), `${label}: ${h} must be a 6-digit BRAND.md hex`);
    assert.ok(allowed.has(h.toUpperCase()), `${label}: ${h} is not a BRAND.md hex`);
  }
}

test("all six SVG files exist under public/brand", () => {
  for (const f of FILES) {
    assert.ok(existsSync(join(root, "public/brand", f)), `public/brand/${f} should exist`);
  }
});

test("each SVG is under 3 KB with viewBox only, role=img and <title>Synell</title>", () => {
  for (const f of FILES) {
    const rel = `public/brand/${f}`;
    const src = read(rel);
    assert.ok(statSync(join(root, rel)).size < 3072, `${f} must be under 3 KB`);
    const rootTag = src.match(/<svg\b[^>]*>/);
    assert.ok(rootTag, `${f} has a root <svg>`);
    assert.match(rootTag[0], /\sviewBox\s*=\s*"[^"]+"/, `${f} root has a viewBox`);
    assert.doesNotMatch(rootTag[0], /\s(width|height)\s*=/, `${f} root has no width/height (viewBox only)`);
    assert.match(rootTag[0], /\srole\s*=\s*"img"/, `${f} root has role="img"`);
    assert.match(src, /<title>\s*Synell\s*<\/title>/, `${f} has <title>Synell</title>`);
  }
});

test("the mark sits on a 24-unit grid", () => {
  for (const f of ["synell-mark.svg", "synell-mark-inverse.svg"]) {
    const rootTag = read(`public/brand/${f}`).match(/<svg\b[^>]*>/);
    assert.ok(rootTag, `${f} has a root <svg>`);
    assert.match(rootTag[0], /viewBox\s*=\s*"0 0 24 24"/, `${f} uses viewBox 0 0 24 24`);
  }
});

test("SVGs use only BRAND.md hex colours, no gradients or scripts", () => {
  const allowed = brandHexes();
  for (const f of FILES) {
    const src = read(`public/brand/${f}`);
    assertOnlyBrandHexes(src, f, allowed);
    assert.doesNotMatch(src, /gradient|url\(/i, `${f} has no gradients`);
    assert.doesNotMatch(src, /<script|<image|<foreignObject/i, `${f} has no script/image/foreignObject`);
    assert.doesNotMatch(src, /rgba?\(|hsla?\(/i, `${f} uses no rgb()/hsl() colours`);
    for (const m of src.matchAll(/\b(fill|stroke|stop-color|color)\s*[=:]\s*["']?([^"';\s>]+)/gi)) {
      const v = m[2];
      assert.ok(v === "none" || /^#[0-9A-Fa-f]{6}$/.test(v), `${f}: ${m[1]}=${v} must be a BRAND hex or none`);
    }
  }
});

test("normal variants use ink or brand green; inverse variants differ and use a light colour", () => {
  for (const b of BASES) {
    const normal = read(`public/brand/${b}.svg`);
    const inverse = read(`public/brand/${b}-inverse.svg`);
    assert.match(normal, /#16181D|#1F7A5C/i, `${b}.svg uses ink or brand green`);
    assert.notEqual(normal, inverse, `${b}-inverse.svg differs from ${b}.svg`);
    assert.match(inverse, /#F7F7F5|#FFFFFF/i, `${b}-inverse.svg uses a light colour for dark backgrounds`);
  }
});

test("Logo.tsx exports Mark, Wordmark and Lockup as accessible inline SVGs", () => {
  const src = read("src/components/brand/Logo.tsx");
  for (const name of ["Mark", "Wordmark", "Lockup"]) {
    assert.match(src, new RegExp(`export\\s+(?:function|const)\\s+${name}\\b`), `Logo.tsx exports ${name}`);
  }
  assert.match(src, /<svg\b/, "renders inline svg");
  assert.match(src, /role="img"/, "svg has role=img");
  assert.match(src, /<title>/, "svg has a <title>");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
  assertOnlyBrandHexes(src, "Logo.tsx", brandHexes());
});

test("docs/BRAND-ASSETS.md lists the files and states the clear-space rule", () => {
  const md = read("docs/BRAND-ASSETS.md");
  assert.match(md, /clear[\s-]?space/i, "states a clear-space rule");
  for (const f of FILES) assert.ok(md.includes(f), `BRAND-ASSETS.md mentions ${f}`);
  assert.ok(md.includes("Logo.tsx"), "mentions the Logo components");
});
