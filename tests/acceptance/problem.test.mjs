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

function textOf(html) {
  return html.replace(/<[^>]*>/g, " ").replace(/[{}"'`]/g, "").replace(/\s+/g, " ").trim();
}

const problem = () => stripComments(read("components/Problem.tsx"));

test("Problem is a server component built on Section with h2 'Dose changes today' and no h1", () => {
  const src = problem();
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/|(?:\.\.?\/)+)components\/Section["']|import\s+Section\s+from\s+["']\.\/Section["']/, "imports Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*problem/, "renders <Section id=\"problem\">");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const m = src.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/);
  assert.ok(m, "has an h2");
  assert.equal(textOf(m[1]), "Dose changes today");
});

test("copy explains trial and error judged from memory at visits weeks apart", () => {
  const text = problem().replace(/\s+/g, " ");
  assert.match(text, /trial and error/i);
  assert.match(text, /memory/i);
  assert.match(text, /weeks apart/i);
});

test("inline SVG visual is accessible and labelled as sample data", () => {
  const src = problem();
  assert.match(src, /<svg\b/, "inline svg");
  assert.match(src, /viewBox=/, "has a viewBox");
  assert.match(src, /role=["']img["']/, "role=img");
  assert.match(src, /aria-label=|<title\b/, "aria-label or title");
  assert.match(src, /\bw-full\b|width=["']100%["']/, "svg scales to its container");
  assert.ok(src.includes("Visits only"), "'Visits only' label");
  assert.ok(src.includes("Daily data"), "'Daily data' label");
  assert.ok(src.includes("Sample data"), "'Sample data' label");
  assert.match(src, /Week/, "week labels");
});

test("both series are generated: 3 sparse visits and 21 daily points drawn as circles", () => {
  const src = problem();
  assert.doesNotMatch(src, /src\/lib\/chart/, "does not import chart.ts");
  const visits = src.match(/const\s+VISIT_DAYS\s*=\s*\[([^\]]*)\]/);
  assert.ok(visits, "const VISIT_DAYS = [...] array literal");
  const vd = visits[1].split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  assert.equal(vd.length, 3, `exactly 3 visit points, got ${vd.length}`);
  for (const d of vd) assert.ok(Number.isInteger(d) && d >= 0 && d <= 21, `visit day ${d} within 3 weeks`);
  assert.match(src, /const\s+DAILY_DAYS\s*=\s*Array\.from\(\s*\{\s*length\s*:\s*21\s*\}/, "DAILY_DAYS has 21 points via Array.from");
  assert.match(src, /VISIT_DAYS\.map\(/, "visit series rendered");
  assert.match(src, /DAILY_DAYS\.map\(/, "daily series rendered");
  assert.match(src, /<circle\b/, "points drawn as circles");
});

test("colours come from palette token classes only", () => {
  const src = problem();
  assert.match(src, /\b(fill|stroke)-(ink|brand|muted|brand-soft|border)\b/, "uses palette token classes");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(fill|stroke|color|stopColor)=["'{]+\s*(?!none\b|currentColor\b)[a-zA-Z#]/, "no literal colour attributes");
  assert.doesNotMatch(src, /\b(text|bg|fill|stroke|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default Tailwind palette colours");
});

test("app/page.tsx renders <Problem /> directly after <Hero />", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+Problem\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/Problem["']/, "imports Problem");
  const hero = src.search(/<Hero\b/);
  const prob = src.search(/<Problem\b/);
  assert.ok(hero >= 0, "renders <Hero />");
  assert.ok(prob > hero, "<Problem /> comes after <Hero />");
  const between = src.slice(hero, prob).replace(/<Hero\b[^>]*\/>/, "").trim();
  assert.equal(between, "", "nothing between <Hero /> and <Problem />");
  assert.doesNotMatch(src, /<h1\b/, "page has no h1 of its own");
});
