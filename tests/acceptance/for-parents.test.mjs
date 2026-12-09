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

const rawSrc = () => read("components/ForParents.tsx");
const fp = () => stripComments(rawSrc());

test("ForParents is a server component on Section id='for-parents' with h2 'For parents' and no h1", () => {
  const src = fp();
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.doesNotMatch(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer)\s*\(/, "no hooks");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/components\/Section|\.\/Section|(?:\.\.\/)+components\/Section)["']/, "imports Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*for-parents/, "renders <Section id=\"for-parents\">");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const h2s = src.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  assert.equal(textOf(h2s[0].replace(/^<h2\b[^>]*>/, "").replace(/<\/h2>$/, "")), "For parents");
});

test("phone-sized parent view frame labelled as sample data, with a list of weekly trends", () => {
  const src = fp();
  assert.ok(src.includes("Sample data"), "shows a 'Sample data' label");
  assert.ok(src.includes("Parent view"), "frame header reads 'Parent view'");
  assert.match(src, /\b(?:max-)?w-\[3\d\dpx\]|\bmax-w-xs\b|\bw-80\b/, "phone frame is about 320px wide");
  assert.match(src, /\bmax-w-full\b/, "phone frame never wider than its container");
  assert.match(src, /<ul\b|<ol\b/, "weekly trends rendered as a list");
  assert.match(src, /\.map\(/, "trend rows rendered from data");
});

test("shows the guardrail line and the shared disclaimer, with no hard-coded report copy or claims", () => {
  const src = fp();
  assert.ok(textOf(src).includes("Synell reports data, the prescriber decides."), "guardrail sentence present");
  assert.match(src, /import\s*\{[^}]*\bSAMPLE_REPORT\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/sample-report|(?:\.\.\/)+src\/lib\/sample-report)["']/, "imports SAMPLE_REPORT");
  assert.match(src, /\{\s*SAMPLE_REPORT\.disclaimer\s*\}/, "disclaimer rendered from SAMPLE_REPORT.disclaimer");
  const raw = rawSrc();
  assert.doesNotMatch(raw, /Not a diagnosis/, "disclaimer text not hard-coded");
  assert.doesNotMatch(raw, /Sample teen/, "subject not hard-coded");
  assert.doesNotMatch(raw, /Kicks in|Wears off/, "report labels not hard-coded");
  assert.doesNotMatch(raw, /validated|proven|clinically|accurate|FDA|guarantee/i, "no validation claims");
  assert.doesNotMatch(raw, /testimonial/i, "no testimonials");
});

test("colours come from palette token classes only", () => {
  const src = fp();
  assert.match(src, /\b(bg|text|border)-(ink|brand|muted|brand-soft|border|surface)\b/, "uses palette token classes");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(text|bg|fill|stroke|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default Tailwind palette colours");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
  assert.doesNotMatch(src, /<img\b|from\s+["']next\/image["']/, "no images");
});

test("app/page.tsx renders <ForParents /> directly after <DoseReport />", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+ForParents\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/ForParents["']/, "imports ForParents");
  const how = src.search(/<HowItWorks\b/);
  const rep = src.search(/<DoseReport\b/);
  const par = src.search(/<ForParents\b/);
  assert.ok(how >= 0 && rep > how, "HowItWorks, DoseReport order kept");
  assert.ok(par > rep, "<ForParents /> comes after <DoseReport />");
  const between = src.slice(rep, par).replace(/<DoseReport\b[^>]*\/>/, "").trim();
  assert.equal(between, "", "nothing between <DoseReport /> and <ForParents />");
  assert.doesNotMatch(src, /<h1\b/, "page has no h1 of its own");
});
