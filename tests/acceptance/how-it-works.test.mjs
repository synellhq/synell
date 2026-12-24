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

const rawSrc = () => read("components/HowItWorks.tsx");
const hiw = () => stripComments(rawSrc());

function fnBody(src, name) {
  const start = src.search(new RegExp(`function\\s+${name}\\s*\\(`));
  assert.ok(start >= 0, `defines local function ${name}`);
  const rest = src.slice(start + 1);
  const next = rest.search(/\n(?:export\s+)?(?:default\s+)?function\s+\w+\s*\(|\nconst\s+[A-Z_]+\s*=/);
  return next >= 0 ? src.slice(start, start + 1 + next) : src.slice(start);
}

test("HowItWorks is a server component on Section id='how-it-works' with h2 'How Synell works' and no h1", () => {
  const src = hiw();
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/|(?:\.\.?\/)+)components\/Section["']|import\s+Section\s+from\s+["']\.\/Section["']/, "imports Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*how-it-works/, "renders <Section id=\"how-it-works\">");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const h2s = src.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  assert.equal(textOf(h2s[0].replace(/^<h2\b[^>]*>/, "").replace(/<\/h2>$/, "")), "How Synell works");
});

test("STEPS holds exactly three steps in order: 60-second check, watch + one-tap dose, Dose Report", () => {
  const src = hiw();
  const m = src.match(/const\s+STEPS\b[^=]*=\s*\[([\s\S]*?)\n\];?/) || src.match(/const\s+STEPS\b[^=]*=\s*\[([\s\S]*?)\];/);
  assert.ok(m, "module-level const STEPS = [...]");
  const block = m[1];
  const titles = block.match(/\btitle\s*:/g) || [];
  assert.equal(titles.length, 3, `exactly 3 steps with title, got ${titles.length}`);
  const a = block.search(/60-second check/i);
  const b = block.search(/one-tap dose/i);
  const c = block.search(/Dose Report/);
  assert.ok(a >= 0, "step 1 mentions 60-second check");
  assert.ok(b >= 0, "step 2 mentions one-tap dose");
  assert.ok(c >= 0, "step 3 mentions Dose Report");
  assert.ok(a < b && b < c, "steps are in order: check, dose, report");
  assert.match(block, /watch/i, "step 2 mentions the watch");
  assert.match(src, /<ol\b/, "steps rendered as an ordered list");
  assert.match(src, /STEPS\.map\(/, "STEPS is rendered");
});

test("each step has a local HTML mock (CheckMock, DoseMock, ReportMock), aria-hidden, with no images", () => {
  const src = hiw();
  for (const name of ["CheckMock", "DoseMock", "ReportMock"]) {
    const body = fnBody(src, name);
    assert.match(body, /<(div|span|button|p|ul|li)\b/, `${name} returns HTML elements`);
    assert.match(body, /aria-hidden/, `${name} is aria-hidden`);
    assert.doesNotMatch(body, /<img\b|<Image\b/, `${name} uses no image`);
    const uses = src.split(name).length - 1;
    assert.ok(uses >= 2, `${name} is defined and used`);
  }
  assert.match(fnBody(src, "CheckMock"), /check/i, "CheckMock shows a check screen");
  assert.match(fnBody(src, "DoseMock"), /Log dose/, "DoseMock shows a 'Log dose' button");
  assert.match(fnBody(src, "ReportMock"), /Dose Report/, "ReportMock shows a 'Dose Report' title");
  assert.ok(src.includes("Sample data"), "mock data labelled 'Sample data'");
  assert.doesNotMatch(src, /<img\b/, "no <img>");
  assert.doesNotMatch(src, /from\s+["']next\/image["']/, "no next/image");
  assert.doesNotMatch(src, /\.(png|jpe?g|gif|webp|svg)["']/i, "no image files");
});

test("no validation or clinical claims", () => {
  const src = rawSrc();
  assert.doesNotMatch(src, /validated|proven|clinically|accurate|FDA|diagnos|guarantee/i, "no validation claims");
  assert.doesNotMatch(src, /testimonial|\d[\d,]*\+?\s+(families|users|parents)/i, "no testimonials or user counts");
});

test("colours come from palette token classes only", () => {
  const src = hiw();
  assert.match(src, /\b(bg|text|border)-(ink|brand|muted|brand-soft|border|surface)\b/, "uses palette token classes");
  assert.match(src, /\bbg-brand\b/, "brand colour used for the dose action");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(fill|stroke|color|stopColor)=["'{]+\s*(?!none\b|currentColor\b)[a-zA-Z#]/, "no literal colour attributes");
  assert.doesNotMatch(src, /\b(text|bg|fill|stroke|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default Tailwind palette colours");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
});

test("app/page.tsx renders <HowItWorks /> directly after <Problem />", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+HowItWorks\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/HowItWorks["']/, "imports HowItWorks");
  const hero = src.search(/<Hero\b/);
  const prob = src.search(/<Problem\b/);
  const how = src.search(/<HowItWorks\b/);
  assert.ok(hero >= 0 && prob > hero, "Hero then Problem");
  assert.ok(how > prob, "<HowItWorks /> comes after <Problem />");
  const between = src.slice(prob, how).replace(/<Problem\b[^>]*\/>/, "").trim();
  assert.equal(between, "<NextSixMonths />", "only <NextSixMonths /> between <Problem /> and <HowItWorks />");
  assert.doesNotMatch(src, /<h1\b/, "page has no h1 of its own");
});
