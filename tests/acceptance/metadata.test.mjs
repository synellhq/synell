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

function expandHex(h) {
  let s = h.replace(/^#/, "").toLowerCase();
  if (s.length === 3 || s.length === 4) s = s.split("").map((c) => c + c).join("");
  return "#" + s.slice(0, 6);
}

function stripComments(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const ALLOWED = new Set(["#f7f7f5", "#16181d", "#1f7a5c", "#d6eadf", "#6b6f76", "#ffffff"]);
const BANNED = /validated|proven|clinically|\bFDA\b|guarantee|accurate|testimonial/i;

function metadataBlock() {
  const src = stripComments(read("app/layout.tsx"));
  const i = src.search(/export\s+async\s+function\s+generateMetadata\b/);
  assert.ok(i >= 0, "layout exports generateMetadata");
  return src;
}

test("layout metadata has title 'Synell' and the BRAND.md description", () => {
  const src = metadataBlock();
  assert.ok(src.includes('default: "Synell — Brain data your doctor can use"'), "default title");
  assert.ok(src.includes('template: "%s · Synell"'), "title template");
  assert.ok(
    /from\s+["']@\/src\/lib\/site["']/.test(src) || src.includes("ADHD treatment is guesswork. Synell gives it data."),
    "description comes from SITE_ROUTES or the BRAND.md one-liner",
  );
  assert.doesNotMatch(src, /Synell is in development/, "placeholder description removed");
  assert.doesNotMatch(src, BANNED, "no validation claims in metadata");
});

test("layout metadata sets metadataBase, openGraph and twitter", () => {
  const src = metadataBlock();
  assert.match(src, /metadataBase\s*:\s*new\s+URL\(\s*env\.SITE_URL/, "metadataBase from env.SITE_URL");
  assert.match(src, /await\s+import\(\s*["']@\/src\/lib\/env["']\s*\)/, "env imported lazily");
  assert.doesNotMatch(src, /^\s*import\s[^;]*from\s*["']@\/src\/lib\/env["']/m, "no top-level env import");
  assert.match(src, /export\s+const\s+viewport\b[\s\S]*#F7F7F5/i, "viewport themeColor");
  assert.match(src, /openGraph\s*:\s*\{/, "openGraph set");
  assert.match(src, /twitter\s*:\s*\{/, "twitter set");
  assert.match(src, /card\s*:\s*["'`]summary_large_image["'`]/, "twitter card is summary_large_image");
});

test("layout keeps font, html and body attributes", () => {
  const src = read("app/layout.tsx");
  assert.match(src, /Inter_Tight\(/);
  assert.match(src, /<html\b[^>]*lang="en"[^>]*data-kind="software"/);
  assert.match(src, /<Nav\s*\/>/);
  assert.match(src, /<Footer\s*\/>/);
});

function checkImageFile(rel) {
  const raw = read(rel);
  const src = stripComments(raw);
  assert.match(src, /import\s*\{[^}]*\bImageResponse\b[^}]*\}\s*from\s*["']next\/og["']/, `${rel} imports ImageResponse from next/og`);
  assert.match(src, /export\s+default\s+(async\s+)?function/, `${rel} has a default export function`);
  assert.match(src, /new\s+ImageResponse\(/, `${rel} returns an ImageResponse`);
  assert.match(src, /export\s+const\s+contentType\s*=\s*["']image\/png["']/, `${rel} is a PNG`);
  const hexes = [...src.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)].map((m) => expandHex(m[0]));
  assert.ok(hexes.length >= 2, `${rel} uses palette hexes`);
  const bad = hexes.filter((h) => !ALLOWED.has(h));
  assert.deepEqual(bad, [], `${rel} uses only palette hexes`);
  assert.doesNotMatch(src, /gradient/i, `${rel} has no gradients`);
  assert.doesNotMatch(src, BANNED, `${rel} has no validation claims`);
  return src;
}

test("app/opengraph-image.tsx is a 1200x630 PNG with the lowercase wordmark", () => {
  const og = "src/lib/og.tsx";
  const lib = stripComments(read(og));
  assert.match(lib, /import\s*\{[^}]*\bImageResponse\b[^}]*\}\s*from\s*["']next\/og["']/, `${og} imports ImageResponse from next/og`);
  assert.match(lib, /new\s+ImageResponse\(/, `${og} returns an ImageResponse`);
  const hexes = [...lib.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)].map((m) => expandHex(m[0]));
  assert.ok(hexes.length >= 2, `${og} uses palette hexes`);
  assert.deepEqual(hexes.filter((h) => !ALLOWED.has(h)), [], `${og} uses only palette hexes`);
  assert.doesNotMatch(lib, /gradient/i, `${og} has no gradients`);
  assert.doesNotMatch(lib, BANNED, `${og} has no validation claims`);
  assert.ok(lib.toLowerCase().includes("#1f7a5c"), "uses the brand green");

  for (const rel of ["app/opengraph-image.tsx", "app/sources/opengraph-image.tsx"]) {
    const src = stripComments(read(rel));
    assert.match(src, /export\s+const\s+size\s*=\s*\{\s*width\s*:\s*1200\s*,\s*height\s*:\s*630\s*\}/, `${rel} size 1200x630`);
    assert.match(src, /export\s+const\s+contentType\s*=\s*["']image\/png["']/, `${rel} is a PNG`);
    assert.match(src, /export\s+const\s+alt\s*=/, `${rel} exports alt text`);
  }
});

test("app/icon.svg and app/icon.tsx carry the Synell mark", () => {
  assert.ok(read("app/icon.svg").includes("M2 12 L4 7 L6 16 L8 9 L10 14 L12 12"), "icon.svg draws the mark");
  const src = stripComments(read("app/icon.tsx"));
  assert.match(src, /export\s+const\s+size\s*=\s*\{\s*width\s*:\s*32\s*,\s*height\s*:\s*32\s*\}/, "size 32x32");
  assert.match(src, /export\s+const\s+contentType\s*=\s*["']image\/png["']/, "icon is a PNG");
  assert.match(src, /export\s+default\s+(async\s+)?function/, "default export function");
  assert.ok(/new\s+ImageResponse\(/.test(src) || /renderMarkIcon\(/.test(src), "renders an image");
  const lib = stripComments(read("src/lib/icons.tsx"));
  const hexes = [...lib.matchAll(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)].map((m) => expandHex(m[0]));
  assert.ok(hexes.length >= 2, "icons.tsx uses palette hexes");
  assert.deepEqual(hexes.filter((h) => !ALLOWED.has(h)), [], "icons.tsx uses only palette hexes");
  assert.doesNotMatch(lib, /gradient/i, "no gradients");
  assert.doesNotMatch(lib, BANNED, "no validation claims");
});
