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
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function tokens(src) {
  return stripComments(src)
    .split(/[\s"'`{}(),;<>=]+/)
    .filter(Boolean);
}

function has(toks, cls) {
  return toks.some((t) => t === cls || t.endsWith(":" + cls));
}

const COMPONENTS = ["components/Button.tsx", "components/Card.tsx", "components/Section.tsx"];
const PALETTE = /^(bg|text|border|outline|ring|fill|stroke|shadow|decoration|divide|from|via|to)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;
const ARBITRARY_COLOUR = /\b(bg|text|border|outline|ring|fill|stroke|shadow|decoration|divide)-\[/;
const MOTION = /^-?(transition|translate-|scale-|animate-)/;

function utilOf(t) {
  return t.split(":").pop();
}

test("styleguide page exists with noindex metadata", () => {
  const src = read("app/styleguide/page.tsx");
  assert.match(src, /export\s+const\s+metadata/);
  const noindex =
    /robots\s*:\s*\{[^}]*\bindex\s*:\s*false/.test(src) || /robots\s*:\s*["'][^"']*noindex/.test(src);
  assert.ok(noindex, "metadata.robots sets noindex");
});

test("styleguide page shows swatches, type scale, both buttons, a card and a section", () => {
  const src = read("app/styleguide/page.tsx");
  for (const name of ["Button", "Card", "Section"]) {
    assert.match(
      src,
      new RegExp(`from\\s+["'](?:@\\/|(?:\\.\\.\\/)+)components\\/${name}["']`),
      `imports ${name} from components/`
    );
  }
  assert.match(src, /<Button\b[^>]*variant=\{?["']primary["']/, "primary button shown");
  assert.match(src, /<Button\b[^>]*variant=\{?["']secondary["']/, "secondary button shown");
  assert.match(src, /<Card\b/, "a card is shown");
  assert.match(src, /<Section\b/, "a section is used");
  const toks = tokens(src);
  for (const sw of ["bg-surface", "bg-ink", "bg-brand", "bg-brand-soft", "bg-muted", "bg-card"]) {
    assert.ok(toks.includes(sw), `swatch class ${sw} present`);
  }
  const sizes = new Set(
    toks.map(utilOf).filter((u) => /^text-(xs|sm|base|lg|xl|[2-9]xl)$/.test(u))
  );
  assert.ok(sizes.size >= 4, `type scale shows at least 4 text sizes, got ${[...sizes].join(", ")}`);
  assert.doesNotMatch(src, ARBITRARY_COLOUR, "no arbitrary colour classes on the styleguide");
  assert.deepEqual(toks.filter((t) => PALETTE.test(utilOf(t))), [], "no default Tailwind palette colours");
});

test("components use token classes, never raw colour literals", () => {
  for (const f of COMPONENTS) {
    const src = stripComments(read(f));
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${f} has a raw hex colour`);
    assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab)\(/i, `${f} has a raw colour function`);
    assert.doesNotMatch(src, ARBITRARY_COLOUR, `${f} has an arbitrary colour class`);
    const bad = tokens(src).filter((t) => PALETTE.test(utilOf(t)));
    assert.deepEqual(bad, [], `${f} uses default Tailwind palette colours`);
  }
});

test("Button has primary and secondary variants, a/button rendering, 44px, phone width and focus ring", () => {
  const src = read("components/Button.tsx");
  assert.match(src, /["']primary["']/);
  assert.match(src, /["']secondary["']/);
  assert.match(src, /from\s+["']next\/link["']/, "uses next/link for internal hrefs");
  assert.match(src, /<button\b/, "renders <button> without href");
  assert.match(src, /type[^\n]{0,40}["']button["']/, "button defaults to type=button");
  const toks = tokens(src);
  for (const cls of ["bg-brand", "hover:bg-brand-hover", "active:bg-brand-pressed"]) {
    assert.ok(has(toks, cls), `Button uses ${cls}`);
  }
  assert.ok(
    ["min-h-11", "min-h-12", "min-h-[44px]", "min-h-[2.75rem]"].some((c) => has(toks, c)),
    "Button is at least 44px tall"
  );
  assert.ok(has(toks, "w-full"), "full width on phones");
  assert.ok(toks.some((t) => /^(sm|md):w-auto$/.test(t)), "auto width from sm/md up");
  assert.ok(
    toks.some((t) => /focus-visible:(outline|ring)-(brand|ink)$/.test(t)),
    "visible focus ring in a brand/ink token"
  );
  const hovers = new Set(toks.filter((t) => t.includes("hover:")));
  const actives = new Set(toks.filter((t) => t.includes("active:")));
  assert.ok(hovers.size >= 2, "both variants have a hover step");
  assert.ok(actives.size >= 2, "both variants have a press step");
});

test("Card is a white bordered card with radius and a 2px motion-safe lift when linked", () => {
  const src = read("components/Card.tsx");
  const toks = tokens(src);
  assert.ok(has(toks, "bg-card"), "bg-card");
  assert.ok(has(toks, "border-border"), "border-border");
  assert.ok(toks.some((t) => /^rounded-(sm|md|lg)$/.test(t)), "radius from the scale");
  assert.match(src, /href/, "Card supports an href");
  const lift = toks.some(
    (t) =>
      t.includes("motion-safe:") &&
      t.includes("hover:") &&
      /-translate-y-(0\.5|\[2px\])$/.test(t)
  );
  assert.ok(lift, "linked card lifts 2px on hover, gated by motion-safe");
});

test("Section renders a <section> with exactly one .wrap", () => {
  const src = read("components/Section.tsx");
  assert.match(src, /<section\b/);
  const wraps = src.match(/(?<![\w-])wrap(?![\w-])/g) || [];
  assert.equal(wraps.length, 1, `exactly one wrap, found ${wraps.length}`);
});

test("every motion utility in the components is gated by motion-safe", () => {
  for (const f of COMPONENTS) {
    const unguarded = tokens(read(f)).filter(
      (t) => MOTION.test(utilOf(t)) && !/(^|:)motion-(safe|reduce):/.test(t)
    );
    assert.deepEqual(unguarded, [], `${f} has motion not gated by motion-safe:`);
  }
});
