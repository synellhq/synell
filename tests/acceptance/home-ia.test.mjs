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

function text(src) {
  return src.replace(/&apos;|&#39;|&#x27;|[‘’]/g, "'").replace(/\s+/g, " ");
}

const ORDER = [
  "Hero",
  "Problem",
  "NextSixMonths",
  "HowItWorks",
  "DoseReport",
  "ForParents",
  "ByTheNumbers",
  "Interviews",
  "FAQ",
  "FinalCta",
];

const FILES = {
  Hero: "components/Hero.tsx",
  Problem: "components/Problem.tsx",
  NextSixMonths: "src/components/urgency/NextSixMonths.tsx",
  HowItWorks: "components/HowItWorks.tsx",
  DoseReport: "components/DoseReport.tsx",
  ForParents: "components/ForParents.tsx",
  ByTheNumbers: "src/components/sections/ByTheNumbers.tsx",
  Interviews: "components/Interviews.tsx",
  FAQ: "components/FAQ.tsx",
  FinalCta: "components/FinalCta.tsx",
};

function mainTags() {
  const src = stripComments(read("app/page.tsx"));
  const m = src.match(/<div\b[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(m, "app/page.tsx renders a wrapper div");
  return [...m[1].matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)].map((x) => x[1]);
}

function sectionTag(src) {
  const m = src.match(/<Section\b[^>]*>/);
  return m ? m[0] : null;
}

test("home renders sections in order, ending with the final waitlist band after FAQ", () => {
  assert.deepEqual(mainTags(), ORDER);
  const page = stripComments(read("app/page.tsx"));
  assert.match(page, /import\s+FinalCta\s+from\s+["'](?:@\/components\/FinalCta|\.\.?\/components\/FinalCta)["']/, "imports FinalCta");
  assert.equal(page.split("<FinalCta").length - 1, 1, "FinalCta rendered once");
});

test("FinalCta is a server Section with one h2 'Join the waitlist', the final form and the exact line", () => {
  const src = stripComments(read(FILES.FinalCta));
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/components\/Section|\.\/Section)["']/, "imports Section");
  const tag = sectionTag(src);
  assert.ok(tag, "renders <Section>");
  assert.match(tag, /\bid=\{?["'][\w-]+["']/, "Section has an id");
  const h2s = src.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  const h2 = h2s[0].replace(/<[^>]*>/g, " ").replace(/[{}"'`]/g, "").replace(/\s+/g, " ").trim();
  assert.equal(h2, "Join the waitlist");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  assert.match(src, /<WaitlistForm\b[^>]*\bsource=(?:["']final["']|\{\s*["']final["']\s*\})/, "WaitlistForm source='final'");
  assert.ok(text(src).includes("We'll email you once when Synell opens. Nothing else."), "exact closing line");
});

test("two WaitlistForms can share the page: no hard-coded ids, and every home id is unique", () => {
  const form = stripComments(read("components/WaitlistForm.tsx"));
  assert.doesNotMatch(form, /\bid=\{?["'`]/, "WaitlistForm has no string-literal ids");
  assert.doesNotMatch(form, /\bhtmlFor=\{?["'`]/, "WaitlistForm label htmlFor is not a literal");

  const files = [...Object.values(FILES), "components/InterviewForm.tsx"];
  const counts = new Map();
  for (const f of files) {
    const src = stripComments(read(f));
    for (const m of src.matchAll(/\bid=\{?["']([\w-]+)["']/g)) {
      counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    }
  }
  const dupes = [...counts].filter(([, n]) => n > 1).map(([id]) => id);
  assert.deepEqual(dupes, [], "no duplicate ids across home sections");
  assert.equal(counts.get("waitlist"), 1, "exactly one #waitlist target for the Nav link");

  const footer = read("components/Footer.tsx");
  const anchors = [...footer.matchAll(/href:\s*["']\/#([\w-]+)["']/g)].map((m) => m[1]);
  assert.ok(anchors.length >= 4, "footer has home anchors");
  for (const a of anchors) assert.equal(counts.get(a), 1, `footer anchor #${a} matches one section id`);
});

test("one --section-py token drives section padding through a shared band class", () => {
  const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal((css.match(/--section-py\s*:/g) || []).length, 1, "--section-py defined once");
  const bandClasses = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/padding(?:-block|-top|-bottom)?\s*:[^;]*var\(--section-py\)/.test(m[2])) {
      for (const c of m[1].matchAll(/\.([\w-]+)/g)) bandClasses.push(c[1]);
    }
  }
  assert.ok(bandClasses.length > 0, "a class applies padding from var(--section-py)");
  const uses = (src) => bandClasses.some((c) => new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(src));
  assert.ok(uses(read("components/Section.tsx")), "Section applies the band class");
  const hero = stripComments(read(FILES.Hero));
  const heroTag = (hero.match(/<section\b[^>]*>/) || [""])[0];
  assert.ok(uses(heroTag), "Hero's <section> uses the band class");

  for (const [name, f] of Object.entries(FILES)) {
    const src = stripComments(read(f));
    const tag = name === "Hero" ? heroTag : sectionTag(src);
    assert.ok(tag, `${name} renders a section`);
    assert.doesNotMatch(tag, /(?<![\w-])(?:[a-z]+:)*p[ytb]-/, `${name} section tag has no own py/pt/pb padding: ${tag}`);
  }
});

test("Section offers surface tone and 7-5 / 8-4 splits that collapse on mobile", () => {
  const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const surfaceClasses = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/background(?:-color)?\s*:\s*var\(--color-surface\)/.test(m[2])) {
      for (const c of m[1].matchAll(/\.([\w-]+)/g)) surfaceClasses.push(c[1]);
    }
  }
  const sec = stripComments(read("components/Section.tsx"));
  assert.match(sec, /\btone\b/, "Section has a tone prop");
  assert.match(sec, /\bsplit\b/, "Section has a split prop");
  assert.match(sec, /["']7-5["']/, "split '7-5'");
  assert.match(sec, /["']8-4["']/, "split '8-4'");
  assert.ok(
    /(?<![\w-])bg-surface(?![\w-])/.test(sec) || surfaceClasses.some((c) => new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(sec)),
    "surface tone uses the surface colour",
  );
  assert.match(sec, /\b(?:md|lg):grid-cols-12\b/, "split grid is 12 columns from md/lg up");
  assert.doesNotMatch(sec, /(?<![\w:-])grid-cols-12\b/, "no unprefixed grid-cols-12 (collapses on mobile)");
});

test("adjacent home sections never share a layout; splits are asymmetric and responsive", () => {
  const seq = ORDER.slice(1).map((name) => {
    const src = stripComments(read(FILES[name]));
    const tag = sectionTag(src);
    assert.ok(tag, `${name} renders <Section>`);
    const split = (tag.match(/\bsplit=\{?["'](7-5|8-4)["']/) || [])[1] || "none";
    const tone = (tag.match(/\btone=\{?["'](surface|white)["']/) || [])[1] || "white";
    if (split !== "none") {
      const [a, b] = split.split("-");
      for (const n of [a, b]) {
        assert.match(src, new RegExp(`\\b(?:md|lg):col-span-${n}\\b`), `${name} uses md/lg:col-span-${n}`);
      }
    }
    assert.doesNotMatch(src, /(?<![\w:-])col-span-(?:4|5|7|8)\b/, `${name} has no unprefixed col-span (collapses on mobile)`);
    return { name, split, tone };
  });
  const splits = seq.filter((s) => s.split !== "none");
  assert.ok(splits.length >= 3, `at least 3 sections use a 7-5 or 8-4 split, found ${splits.length}`);
  assert.ok(splits.some((s) => s.split === "7-5") && splits.some((s) => s.split === "8-4"), "both 7-5 and 8-4 are used");
  assert.ok(seq.some((s) => s.tone === "surface"), "some sections use the surface tone");
  assert.ok(seq.some((s) => s.tone === "white"), "some sections stay white");
  for (let i = 1; i < seq.length; i++) {
    const p = seq[i - 1];
    const c = seq[i];
    assert.ok(p.split !== c.split || p.tone !== c.tone, `${p.name} and ${c.name} share tone and layout`);
    if (c.split !== "none") assert.notEqual(p.split, c.split, `${p.name} and ${c.name} share the ${c.split} split`);
  }
  assert.equal(seq.at(-1).name, "FinalCta");
});
