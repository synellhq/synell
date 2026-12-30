import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const PAGE = "app/about/page.tsx";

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

function textOf(src) {
  return src
    .replace(/&apos;|&#39;|&rsquo;|’/g, "'")
    .replace(/&quot;/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[{}"`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const page = () => stripComments(read(PAGE));

test("/about is live in the route registry", async () => {
  const site = await import(pathToFileURL(join(root, "src/lib/site.ts")).href);
  const about = site.SITE_ROUTES.find((r) => r.path === "/about");
  assert.ok(about, "/about route exists");
  assert.equal(about.live, true, "/about is live");
  assert.equal(about.title, "About Synell");
  assert.deepEqual(site.LIVE_ROUTES.map((r) => r.path).sort(), ["/", "/about", "/sources"]);
});

test("metadata comes from the /about registry entry", () => {
  const src = page();
  assert.match(src, /export\s+const\s+metadata\b/, "exports metadata");
  assert.match(src, /SITE_ROUTES/, "uses SITE_ROUTES");
  assert.match(src, /["']\/about["']/, "looks up /about");
  assert.match(src, /canonical\s*:\s*["']\/about["']/, "canonical /about");
  assert.doesNotMatch(src, /src\/lib\/env|from\s+["']next\/headers["']/, "no env or headers import");
});

test("exactly one h1 'About Synell', the four h2 sections, heading levels step by one", () => {
  const src = page();
  const levels = [...src.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
  assert.equal(levels.filter((l) => l === 1).length, 1, "exactly one h1");
  assert.equal(levels[0], 1, "first heading is the h1");
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i] <= levels[i - 1] + 1, `heading h${levels[i]} after h${levels[i - 1]} skips a level`);
  }
  const h1 = src.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  assert.equal(textOf(h1[1]), "About Synell");
  const h2s = [...src.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => textOf(m[1]));
  assert.deepEqual(h2s, ["What we're building", "Why it matters", "How we work", "Where we are"]);
});

test("Why it matters cites F6 and F7 via components/Cite", () => {
  const src = page();
  assert.match(src, /import\s+Cite\s+from\s+["'](?:@\/components\/Cite|(?:\.\.\/)+components\/Cite)["']/, "imports Cite");
  const start = src.search(/<h2\b[^>]*>\s*Why it matters/);
  const end = src.search(/<h2\b[^>]*>\s*How we work/);
  assert.ok(start >= 0 && end > start, "Why it matters precedes How we work");
  const block = src.slice(start, end);
  assert.match(block, /<Cite\b[^>]*\bid=["{']*F6["'}]/, "cites F6 in Why it matters");
  assert.match(block, /<Cite\b[^>]*\bid=["{']*F7["'}]/, "cites F7 in Why it matters");
});

test("both CTAs with their labels and home anchors", () => {
  const src = page();
  const text = textOf(src);
  assert.ok(text.includes("Join the waitlist"), "'Join the waitlist' CTA");
  assert.ok(text.includes("Book a 20-minute interview"), "'Book a 20-minute interview' CTA");
  assert.match(src, /import\s+Button\s+from\s+["'](?:@\/components\/Button|(?:\.\.\/)+components\/Button)["']/, "uses Button");
  assert.match(src, /href=["{']*\/#waitlist["'}]/, "waitlist CTA links /#waitlist");
  assert.match(src, /href=["{']*\/#interviews["'}]/, "interview CTA links /#interviews");
});

test("editorial 8/4 layout in Section .wrap with one thin brand rule, no images or icons", () => {
  const src = page();
  assert.match(src, /import\s+Section\s+from/, "uses Section (.wrap)");
  assert.match(src, /<Section\b[^>]*\bid=["{']*about["'}]/, "Section id about");
  assert.match(src, /\bgrid-cols-12\b/, "12-column grid");
  assert.match(src, /\bcol-span-8\b/, "8-column main");
  assert.match(src, /\bcol-span-4\b/, "4-column aside");
  assert.equal((src.match(/\bborder-brand\b/g) || []).length, 1, "exactly one --brand rule");
  assert.doesNotMatch(src, /<img\b|<Image\b|next\/image/, "no images");
  assert.doesNotMatch(src, /lib\/icons|lucide|heroicons|<svg\b/, "no icons");
});

test("no people: no titles, roles or founder names", () => {
  const text = textOf(page());
  assert.doesNotMatch(text, /\bDr\.|\b(Mr|Mrs|Ms|Prof)\.\s|\bCEO\b|\bCTO\b|\bCOO\b|\bco-?founders?\b|\bfounders?\b|\bour team\b|\bmeet the\b/i);
});
