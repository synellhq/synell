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

const rawSrc = () => read("components/DoseReport.tsx");
const dr = () => stripComments(rawSrc());

test("DoseReport is a server component on Section id='dose-report' with h2 'The Dose Report' and no h1", () => {
  const src = dr();
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.doesNotMatch(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer)\s*\(/, "no hooks");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/components\/Section|\.\/Section|(?:\.\.\/)+components\/Section)["']/, "imports Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*dose-report/, "renders <Section id=\"dose-report\">");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const h2s = src.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  assert.equal(textOf(h2s[0].replace(/^<h2\b[^>]*>/, "").replace(/<\/h2>$/, "")), "The Dose Report");
});

test("renders from SAMPLE_REPORT and draws the chart with chart.ts", () => {
  const src = dr();
  assert.match(src, /import\s*\{[^}]*\bSAMPLE_REPORT\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/sample-report|(?:\.\.\/)+src\/lib\/sample-report)["']/, "imports SAMPLE_REPORT from sample-report");
  assert.match(src, /import\s*\{[^}]*\blinearScale\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/chart|(?:\.\.\/)+src\/lib\/chart)["']/, "imports linearScale from chart");
  assert.match(src, /\bseriesToPath\b/, "uses seriesToPath");
  assert.match(src, /seriesToPath\(/, "calls seriesToPath");
  assert.match(src, /<svg\b[^>]*viewBox/, "chart is an SVG with a viewBox");
  assert.match(src, /<path\b/, "chart draws paths");
  for (const field of ["header", "doses", "comparison", "sleep", "questions", "disclaimer"]) {
    assert.match(src, new RegExp(`SAMPLE_REPORT\\.${field}\\b`), `renders SAMPLE_REPORT.${field}`);
  }
  assert.match(src, /\.checksDone\b/, "header shows checks done");
  assert.match(src, /\.checksPlanned\b/, "header shows checks planned");
  assert.match(src, /\.sleepHours\b/, "sleep bars labelled by sleepHours");
  assert.match(src, /\.nextDayScore\b/, "sleep bars sized by nextDayScore");
});

test("has a visible 'Sample report' tag, a comparison <table> with th scope, questions list and the disclaimer", () => {
  const src = dr();
  assert.ok(src.includes("Sample report"), "shows a 'Sample report' tag");
  assert.match(src, /<table\b/, "comparison rendered as a <table>");
  assert.match(src, /<th\b[^>]*\bscope=/, "table header cells have scope");
  assert.match(src, /Questions to bring/, "has a 'Questions to bring' heading");
  assert.match(src, /<ol\b|<ul\b/, "questions rendered as a list");
  assert.match(src, /\{\s*SAMPLE_REPORT\.disclaimer\s*\}/, "disclaimer rendered from SAMPLE_REPORT.disclaimer");
});

test("no hard-coded report copy and no validation claims in the component", () => {
  const src = rawSrc();
  assert.doesNotMatch(src, /Not a diagnosis/, "disclaimer text not hard-coded");
  assert.doesNotMatch(src, /Sample teen/, "header subject not hard-coded");
  assert.doesNotMatch(src, /Kicks in|Wears off/, "comparison labels not hard-coded");
  assert.doesNotMatch(src, /validated|proven|clinically|accurate|FDA|guarantee/i, "no validation claims");
  assert.doesNotMatch(src, /testimonial/i, "no testimonials");
});

test("colours come from palette token classes only", () => {
  const src = dr();
  assert.match(src, /\b(bg|text|border|stroke|fill)-(ink|brand|muted|brand-soft|border|surface)\b/, "uses palette token classes");
  assert.match(src, /\bstroke-brand\b/, "one dose line in brand colour");
  assert.match(src, /\bstroke-ink\b/, "one dose line in ink colour");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(fill|stroke|color|stopColor)=["'{]+\s*(?!none\b|currentColor\b)[a-zA-Z#]/, "no literal colour attributes");
  assert.doesNotMatch(src, /\b(text|bg|fill|stroke|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default Tailwind palette colours");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
  assert.doesNotMatch(src, /<img\b|from\s+["']next\/image["']/, "no images");
});

test("app/page.tsx renders <DoseReport /> directly after <HowItWorks />", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+DoseReport\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/DoseReport["']/, "imports DoseReport");
  const hero = src.search(/<Hero\b/);
  const prob = src.search(/<Problem\b/);
  const how = src.search(/<HowItWorks\b/);
  const rep = src.search(/<DoseReport\b/);
  assert.ok(hero >= 0 && prob > hero && how > prob, "Hero, Problem, HowItWorks order kept");
  assert.ok(rep > how, "<DoseReport /> comes after <HowItWorks />");
  const between = src.slice(how, rep).replace(/<HowItWorks\b[^>]*\/>/, "").trim();
  assert.equal(between, "", "nothing between <HowItWorks /> and <DoseReport />");
  assert.doesNotMatch(src, /<h1\b/, "page has no h1 of its own");
});
