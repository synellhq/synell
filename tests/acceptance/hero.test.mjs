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
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function stripCss(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "");
}

function count(src, re) {
  return (src.match(re) || []).length;
}

function blocks(css, openRe) {
  const out = [];
  for (const m of css.matchAll(openRe)) {
    const i = m.index + m[0].length;
    let depth = 1;
    let j = i;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    out.push({ start: m.index, end: j, body: css.slice(i, j - 1) });
  }
  return out;
}

function removeRanges(css, ranges) {
  const sorted = [...ranges].sort((a, b) => b.start - a.start);
  let s = css;
  for (const r of sorted) s = s.slice(0, r.start) + s.slice(r.end);
  return s;
}

const H1 = "ADHD medication, measured";
const SUBHEAD = "ADHD treatment is guesswork. Synell gives it data.";

test("app/page.tsx renders the Hero inside main, with no placeholder h1", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+Hero\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/Hero["']/, "imports Hero");
  assert.match(src, /<Hero\b/, "renders <Hero />");
  assert.match(src, /<main\b/, "wraps content in <main>");
  assert.doesNotMatch(src, /<h1\b/, "page has no h1 of its own");
  assert.doesNotMatch(src, /Sign up for an interview/, "placeholder CTA removed");
});

test("Hero has exactly one h1 with the exact text and the BRAND.md subhead", () => {
  const hero = stripComments(read("components/Hero.tsx"));
  const all = [hero, read("components/WaitlistForm.tsx"), read("components/FocusChart.tsx"), read("app/page.tsx")]
    .map(stripComments)
    .join("\n");
  assert.equal(count(all, /<h1\b/g), 1, "exactly one h1 across hero files");
  const m = hero.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(m, "h1 is in Hero.tsx");
  const text = m[1].replace(/<[^>]*>/g, " ").replace(/[{}"'`]/g, "").replace(/\s+/g, " ").trim();
  assert.equal(text, H1);
  assert.ok(hero.replace(/\s+/g, " ").includes(SUBHEAD), "subhead copied verbatim from BRAND.md");
  assert.match(hero, /prescriber decides/i, "guardrail line present");
  assert.doesNotMatch(hero, /^\s*["']use client["']/, "Hero is a server component");
  assert.match(hero, /<WaitlistForm\b/, "renders WaitlistForm");
  assert.match(hero, /<FocusChart\b/, "renders FocusChart");
});

test("hero fills the first screen and guards against overflow", () => {
  const hero = stripComments(read("components/Hero.tsx"));
  assert.match(hero, /className=["{`'][^"`']*\bwrap\b/, "uses the .wrap container");
  assert.match(hero, /min-h-(\[calc\(100(svh|dvh|vh)|svh|dvh|screen)/, "hero fills the first screen");
  assert.match(hero, /\bmin-w-0\b/, "grid children use min-w-0");
});

test("exactly one main action: the 'Join the waitlist' submit button in WaitlistForm", () => {
  const hero = stripComments(read("components/Hero.tsx"));
  const chart = stripComments(read("components/FocusChart.tsx"));
  const form = stripComments(read("components/WaitlistForm.tsx"));
  for (const [name, src] of [["Hero.tsx", hero], ["FocusChart.tsx", chart]]) {
    assert.equal(count(src, /<(a|button|Button|Link)\b/g), 0, `${name} has no links or buttons`);
  }
  const label = count(hero + form + chart, /Join the waitlist/g);
  assert.equal(label, 1, `exactly one 'Join the waitlist', found ${label}`);
  assert.equal(count(form, /<(button|Button)\b/g), 1, "WaitlistForm has exactly one button");
  assert.equal(count(form, /<a\b|<Link\b/g), 0, "WaitlistForm has no links");
  assert.match(form, /<(button|Button)\b[^>]*type=["{']*submit/, "the button submits the form");
  assert.doesNotMatch(form, /variant=["{']*secondary/, "no secondary action");
  assert.match(hero + form, /\bid=\{?["']waitlist["']/, "#waitlist target for the Nav link");
});

test("WaitlistForm is a client component with accessible validation and no backend call", () => {
  const form = stripComments(read("components/WaitlistForm.tsx"));
  assert.match(form, /^\s*["']use client["']/, "starts with 'use client'");
  assert.match(form, /<form\b/);
  assert.match(form, /<label\b/, "visible label");
  assert.match(form, /type=["']email["']/, "email input");
  assert.match(form, /aria-invalid=/, "aria-invalid on the input");
  assert.match(form, /role=["']alert["']/, "error announced with role=alert");
  assert.match(form, /\.trim\(\)/, "input is trimmed");
  assert.match(form, /EMAIL_RE\.test\(/, "validates with EMAIL_RE");
  assert.match(form, /thank/i, "thank-you state");
  assert.doesNotMatch(form, /\bfetch\(|axios|XMLHttpRequest/, "no backend call");
});

test("EMAIL_RE rejects malformed emails and accepts real ones", () => {
  const form = stripComments(read("components/WaitlistForm.tsx"));
  const m = form.match(/const\s+EMAIL_RE\s*=\s*\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^\/\n\[\\])+)\/([a-z]*)/);
  assert.ok(m, "top-level `const EMAIL_RE = /.../` regex literal");
  const re = new RegExp(m[1], m[2]);
  for (const bad of ["", "   ", "abc", "a@b", "a@b.", "a b@c.com", "@b.co", "a@.co"]) {
    assert.equal(re.test(bad), false, `should reject '${bad}'`);
  }
  for (const ok of ["a@b.co", "parent.name+tag@example.org"]) {
    assert.equal(re.test(ok), true, `should accept '${ok}'`);
  }
});

test("localStorage 'submitted' flag is read after mount and every access is in try/catch", () => {
  const form = stripComments(read("components/WaitlistForm.tsx"));
  assert.match(form, /["']submitted["']/, "uses the 'submitted' key");
  assert.match(form, /localStorage\.getItem\(/, "reads the flag");
  assert.match(form, /localStorage\.setItem\(/, "writes the flag");
  assert.match(form, /useEffect\(/, "reads the flag after mount");
  const tries = [...form.matchAll(/\btry\s*\{/g)].map((x) => x.index);
  const uses = [...form.matchAll(/localStorage\./g)].map((x) => x.index);
  assert.ok(uses.length >= 2);
  for (const i of uses) {
    const t = tries.filter((x) => x < i).pop();
    assert.ok(t !== undefined, `localStorage access at ${i} is not inside try`);
    const c = form.slice(t).search(/\bcatch\b/);
    assert.ok(c >= 0 && t + c > i, `localStorage access at ${i} is not inside a try block`);
  }
});

test("FocusChart is a server SVG built from chart.ts with tokens and a 'Sample data' label", () => {
  const src = stripComments(read("components/FocusChart.tsx"));
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.match(src, /from\s+["'](?:@\/|(?:\.\.\/)+)src\/lib\/chart["']/, "imports src/lib/chart");
  for (const fn of ["linearScale(", "seriesToPath(", "windowRect(", "SAMPLE_DAY"]) {
    assert.ok(src.includes(fn), `uses ${fn}`);
  }
  assert.match(src, /<svg\b/);
  assert.match(src, /viewBox=/, "has a viewBox");
  assert.match(src, /role=["']img["']/, "role=img");
  assert.match(src, /aria-label=/, "aria-label");
  assert.match(src, /\bw-full\b|width=["']100%["']/, "SVG scales to its container");
  assert.ok(src.includes("Sample data"), "'Sample data' label");
  assert.match(src, /\bstroke-ink\b|var\(--color-ink\)/, "ink line");
  assert.match(src, /\bfill-brand-soft\b|var\(--color-brand-soft\)/, "brand-soft working window");
  assert.match(src, /doseTime/, "dose marker");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch)\(/i, "no raw colour functions");
});

test("hero entrance runs once and rests under prefers-reduced-motion", () => {
  const css = stripCss(read("app/globals.css"));
  const hero = stripComments(read("components/Hero.tsx"));
  assert.match(hero, /\bhero-enter\b/, "Hero uses the .hero-enter class");
  assert.match(css, /\.hero-enter\b/, ".hero-enter defined in globals.css");
  assert.match(css, /@keyframes\s+[\w-]+/, "entrance keyframes");
  assert.doesNotMatch(css, /\binfinite\b/, "entrance runs once");

  const noPref = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*no-preference[^{]*\{/g);
  const reduce = blocks(css, /@media[^{]*prefers-reduced-motion\s*:\s*reduce[^{]*\{/g);
  const frames = blocks(css, /@keyframes[^{]*\{/g);
  assert.ok(noPref.length + reduce.length > 0, "has a prefers-reduced-motion media query");

  const outside = removeRanges(css, [...noPref, ...reduce, ...frames]);
  const animOutside = /\banimation(-name)?\s*:/.test(outside);
  const gatedByNoPref = noPref.some((b) => /\banimation(-name)?\s*:/.test(b.body) && /hero-enter/.test(b.body));
  const resetInReduce = reduce.some((b) => /\banimation(-name)?\s*:\s*none/.test(b.body));
  assert.ok(
    (gatedByNoPref && !animOutside) || resetInReduce,
    "animation only inside a no-preference query, or reset with animation: none under reduce",
  );
  const outsideMotion = removeRanges(css, [...noPref, ...frames]);
  assert.doesNotMatch(outsideMotion, /opacity\s*:\s*0(?![.\d])/, "default state is visible (no opacity: 0 outside motion rules)");
});
