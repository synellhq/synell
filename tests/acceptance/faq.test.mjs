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

function textOf(src) {
  return src
    .replace(/&apos;|&#39;|&rsquo;|’/g, "'")
    .replace(/&quot;/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[{}"`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const faq = () => stripComments(read("components/FAQ.tsx"));
const faqText = () => textOf(faq());

test("FAQ renders Section id='faq' with one h2 and no h1", () => {
  const src = faq();
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/components\/Section|\.\/Section|(?:\.\.\/)+components\/Section)["']/, "imports Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*faq["'}]/, "renders <Section id=\"faq\"> to match the Nav #faq link");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const h2s = src.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  assert.match(textOf(h2s[0]), /FAQ|Frequently asked questions/i, "h2 names the FAQ");
});

test("FAQ is accessible: details/summary or buttons with aria-expanded, 44px tap targets", () => {
  const src = faq();
  const native = /<details\b/.test(src) && /<summary\b/.test(src);
  const buttons = /<button\b/.test(src) && /aria-expanded/.test(src) && /aria-controls/.test(src);
  assert.ok(native || buttons, "uses <details>/<summary> or buttons with aria-expanded and aria-controls");
  const tag = native ? /<summary\b[^>]*>/g : /<button\b[^>]*>/g;
  const triggers = src.match(tag) || [];
  assert.ok(triggers.length >= 1, "has toggle triggers");
  for (const t of triggers) {
    assert.match(t, /\bmin-h-(?:11|12|14|\[44px\]|\[48px\]|\[2\.75rem\]|\[3rem\])/, `trigger is at least 44px tall: ${t}`);
  }
});

test("FAQ covers no diagnosis or dosing advice", () => {
  const t = faqText();
  assert.match(t, /diagnosis/i, "mentions diagnosis");
  assert.match(t, /dosing advice/i, "mentions dosing advice");
  assert.match(t, /\b(no|not|never)\b[^.?!]{0,40}diagnosis/i, "says Synell gives no diagnosis");
});

test("FAQ covers who sees the data", () => {
  const t = faqText();
  assert.match(t, /who (can )?sees?\b/i, "has a 'who sees' entry");
  assert.match(t, /\bdata\b/i, "talks about the data");
});

test("FAQ covers parent or guardian consent for under-18s", () => {
  const t = faqText();
  assert.match(t, /under[ -]18/i, "mentions under 18");
  assert.match(t, /parent or guardian/i, "mentions parent or guardian");
  assert.match(t, /consent/i, "mentions consent");
});

test("FAQ says Synell is not clinically validated yet", () => {
  assert.match(faqText(), /not clinically validated yet|not yet clinically validated/i);
});

test("FAQ says the watch is optional", () => {
  assert.match(faqText(), /watch[\s\S]{0,120}optional|optional[\s\S]{0,120}watch/i);
});

test("FAQ says launch date and price are not set yet", () => {
  const t = faqText();
  assert.match(t, /launch date/i, "mentions launch date");
  assert.match(t, /\bprice|pricing\b/i, "mentions price");
  assert.match(t, /not (been )?set|not yet set|haven't (been )?set/i, "says they are not set");
});

test("FAQ makes no validation claims and gives no dosing advice", () => {
  const t = faqText();
  const scrubbed = t
    .replace(/not (yet )?clinically validated( yet)?/gi, "")
    .replace(/is synell clinically validated/gi, "")
    .replace(/is the 60-second check validated/gi, "");
  assert.doesNotMatch(scrubbed, /validat|proven|\bFDA\b|guarantee|accurate|approved|cleared/i, "no validation claims");
  assert.doesNotMatch(t, /\b(recommend|suggest)s?\s+(a|the|your|which)?\s*(dose|dosage)/i, "no dose recommendations");
  assert.doesNotMatch(t, /\b(adjust|increase|lower|raise|change|reduce)\s+(your|the|their)\s+(dose|dosage)/i, "no dose change advice");
  assert.doesNotMatch(t, /\b(right|optimal|best|ideal) (dose|dosage)/i, "no 'right dose' claims");
  assert.doesNotMatch(t, /Synell (can |will )?diagnoses?\b/i, "never says Synell diagnoses");
  assert.doesNotMatch(t, /testimonial/i, "no testimonials");
});

test("FAQ colours come from palette tokens only", () => {
  const src = faq();
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(text|bg|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default Tailwind colours");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
});

test("app/page.tsx renders <FAQ /> directly after <Interviews />", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+FAQ\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/FAQ["']/, "imports FAQ");
  const iv = src.search(/<Interviews\b/);
  const fq = src.search(/<FAQ\b/);
  assert.ok(iv >= 0, "Interviews still rendered");
  assert.ok(fq > iv, "<FAQ /> comes after <Interviews />");
  const between = src.slice(iv, fq).replace(/<Interviews\b[^>]*\/>/, "").trim();
  assert.equal(between, "", "nothing between <Interviews /> and <FAQ />");
});
