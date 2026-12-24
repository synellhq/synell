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

// Quoted string literals that look like class lists (contain a variant prefix like hover:).
function classStrings(src) {
  const out = [];
  const re = /"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g;
  let m;
  while ((m = re.exec(stripComments(src)))) {
    const s = m[1] ?? m[2] ?? m[3] ?? "";
    if (/\bfocus-visible:/.test(s)) out.push(s);
  }
  return out;
}

const FILES = [
  "components/Button.tsx",
  "components/Card.tsx",
  "components/Nav.tsx",
  "components/Footer.tsx",
];

for (const f of FILES) {
  test(`${f} has hover, press (active) and focus-visible states`, () => {
    const toks = tokens(read(f));
    assert.ok(toks.some((t) => t.includes("hover:")), `${f} has a hover: class`);
    assert.ok(toks.some((t) => t.includes("active:")), `${f} has an active: (press) class`);
    assert.ok(toks.some((t) => t.includes("focus-visible:")), `${f} has a focus-visible: class`);
    assert.ok(
      toks.some((t) => /^focus-visible:(outline|ring)-(brand|ink)$/.test(t)),
      `${f} has a visible focus ring in a brand/ink token`
    );
  });

  test(`${f} times its transitions with the motion tokens`, () => {
    const src = stripComments(read(f));
    assert.match(src, /--dur-[12]\b/, `${f} uses --dur-1 or --dur-2 for transition duration`);
    assert.match(src, /--ease-out\b/, `${f} uses the --ease-out easing token`);
    assert.ok(
      tokens(src).some((t) => /(^|:)transition(-[\w[\],-]+)?$/.test(t)),
      `${f} declares a transition`
    );
  });

  test(`${f} has no glow, shadow, blur or gradient effects`, () => {
    const bad = tokens(read(f)).filter((t) =>
      /^(shadow|drop-shadow|blur|backdrop-blur|bg-gradient|bg-linear|bg-radial|bg-conic|from-|via-|to-)/.test(utilOf(t))
    );
    assert.deepEqual(bad, [], `${f} uses glow/gradient utilities`);
    assert.doesNotMatch(read(f), /gradient\(|glow/i, `${f} has a gradient or glow`);
  });
}

for (const f of ["components/Nav.tsx", "components/Footer.tsx"]) {
  test(`every focusable class list in ${f} also has hover and press steps`, () => {
    const lists = classStrings(read(f));
    assert.ok(lists.length >= 1, `${f} has at least one class list with focus-visible:`);
    for (const s of lists) {
      assert.match(s, /\bhover:/, `class list "${s}" in ${f} lacks a hover: step`);
      assert.match(s, /\bactive:/, `class list "${s}" in ${f} lacks an active: step`);
    }
  });
}

test("Nav links, menu toggle and close button all carry focus/hover/press", () => {
  const lists = classStrings(read("components/Nav.tsx"));
  assert.ok(lists.length >= 3, `Nav has >=3 focusable class lists (links, toggle, close), got ${lists.length}`);
});

test("press states use the brand-pressed palette token", () => {
  for (const f of ["components/Button.tsx", "components/Nav.tsx", "components/Footer.tsx"]) {
    const toks = tokens(read(f));
    assert.ok(
      toks.some((t) => t.includes("active:") && /-brand-pressed$/.test(t)),
      `${f} presses to a brand-pressed token`
    );
  }
});
