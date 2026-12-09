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

function utilOf(t) {
  return t.split(":").pop();
}

const PALETTE = /^(bg|text|border|outline|ring|fill|stroke|shadow|decoration|divide|from|via|to)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d/;
const ARBITRARY_COLOUR = /\b(bg|text|border|outline|ring|fill|stroke|shadow|decoration|divide)-\[/;

const LINKS = [
  ["How it works", "#how-it-works"],
  ["Dose Report", "#dose-report"],
  ["For parents", "#parents"],
  ["FAQ", "#faq"],
];

test("Nav shows the lowercase wordmark and the four section links", () => {
  const src = stripComments(read("components/Nav.tsx"));
  assert.match(src, /^\s*["']use client["']/, "Nav is a client component");
  assert.match(src, /["'>]\s*synell\s*["'<]/, "lowercase 'synell' wordmark");
  for (const [label, href] of LINKS) {
    assert.ok(src.includes(label), `link label '${label}' present`);
    assert.ok(src.includes(href), `link href '${href}' present`);
  }
});

test("Nav has exactly one 'Join the waitlist' action, rendered with Button to #waitlist", () => {
  const src = stripComments(read("components/Nav.tsx"));
  assert.match(src, /from\s+["'](?:@\/|(?:\.\.?\/)+)(?:components\/)?Button["']/, "imports Button");
  const count = (src.match(/Join the waitlist/g) || []).length;
  assert.equal(count, 1, `exactly one 'Join the waitlist', found ${count}`);
  assert.match(src, /<Button\b[^>]*href=\{?["']#waitlist["']/, "Button links to #waitlist");
});

test("phone menu toggle is accessible and the panel is full-screen with 44px targets", () => {
  const src = stripComments(read("components/Nav.tsx"));
  const toks = tokens(src);
  assert.match(src, /aria-expanded=\{/, "aria-expanded bound to state");
  assert.match(src, /aria-label=|className=["'][^"']*\bsr-only\b/, "toggle has an accessible name");
  const ctl = src.match(/aria-controls=\{?["']([\w-]+)["']/);
  assert.ok(ctl, "aria-controls with a literal id");
  assert.match(src, new RegExp(`\\bid=\\{?["']${ctl[1]}["']`), `element with id '${ctl[1]}' exists`);
  assert.ok(toks.includes("fixed") && toks.includes("inset-0"), "full-screen panel (fixed inset-0)");
  assert.ok(toks.some((t) => /^md:hidden$/.test(t)), "toggle is phone-only (md:hidden)");
  const mins = toks.filter((t) => /^min-h-(11|12|\[44px\]|\[2\.75rem\])$/.test(utilOf(t)));
  assert.ok(mins.length >= 2, `toggle and links are at least 44px tall, found ${mins.length} min-h classes`);
});

test("Escape closes the menu, focus returns and listeners and scroll lock are cleaned up", () => {
  const src = stripComments(read("components/Nav.tsx"));
  assert.match(src, /["']Escape["']/, "handles the Escape key");
  assert.match(src, /addEventListener\(\s*["']keydown["']/, "keydown listener");
  assert.match(src, /removeEventListener\(\s*["']keydown["']/, "keydown listener removed on cleanup");
  assert.match(src, /\.focus\(\)/, "focus returns to the toggle");
  assert.match(src, /overflow/, "body scroll lock while open");
  assert.match(src, /matchMedia|["']resize["']/, "closes when the viewport grows past md");
});

test("Footer reads '(c) 2026 Synell'", () => {
  const src = stripComments(read("components/Footer.tsx"));
  assert.match(src, /<footer\b/);
  assert.match(src, /(?:©|&copy;) 2026 Synell/, "footer text");
});

test("layout renders a skip link first, then Nav, content target and Footer", () => {
  const src = stripComments(read("app/layout.tsx"));
  assert.match(src, /import\s+Nav\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/Nav["']/);
  assert.match(src, /import\s+Footer\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/Footer["']/);
  const skip = src.match(/<body\b[^>]*>\s*<a\b([^>]*)>/);
  assert.ok(skip, "skip link is the first element inside <body>");
  const target = skip[1].match(/href=\{?["']#([\w-]+)["']/);
  assert.ok(target, "skip link points at an in-page id");
  assert.match(src, new RegExp(`\\bid=\\{?["']${target[1]}["']`), `target id '${target[1]}' exists in layout`);
  assert.match(skip[1], /\bsr-only\b/, "skip link is visually hidden");
  assert.match(skip[1], /focus(-visible)?:not-sr-only\b/, "skip link shows on focus");
  const iNav = src.indexOf("<Nav");
  const iChildren = src.indexOf("{children}");
  const iFooter = src.indexOf("<Footer");
  assert.ok(iNav > 0 && iChildren > iNav && iFooter > iChildren, "order: Nav, children, Footer");
});

test("Nav and Footer use token classes only", () => {
  for (const f of ["components/Nav.tsx", "components/Footer.tsx"]) {
    const src = stripComments(read(f));
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b(?![\w-])/.source.includes("x") ? /$^/ : /className=["'][^"']*#[0-9a-fA-F]{3,8}\b/, `${f} has a raw hex colour in a class`);
    assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab)\(/i, `${f} has a raw colour function`);
    assert.doesNotMatch(src, ARBITRARY_COLOUR, `${f} has an arbitrary colour class`);
    const bad = tokens(src).filter((t) => PALETTE.test(utilOf(t)));
    assert.deepEqual(bad, [], `${f} uses default Tailwind palette colours`);
  }
});
