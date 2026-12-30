import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const SPEC = "tests/e2e/responsive.spec.ts";
const ROUTES = ["/", "/about", "/sources", "/privacy", "/terms", "/cookies", "/admin/login"];
const WIDTHS = [320, 360, 390, 768, 1024, 1280, 1440];

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function arrayBodies(src) {
  return [...src.matchAll(/\[([^\[\]]*)\]/g)].map((m) => m[1]);
}

function strings(body) {
  return [...body.matchAll(/(["'`])((?:(?!\1)[^\\\n])*)\1/g)].map((m) => m[2]);
}

function numbers(body) {
  const noStrings = body.replace(/(["'`])(?:(?!\1)[^\\\n])*\1/g, "");
  return [...noStrings.matchAll(/(?<![\w.$])(\d+)(?![\w.])/g)].map((m) => Number(m[1]));
}

test("responsive spec declares one route array with all 7 routes plus an unknown 404 path", () => {
  const src = stripComments(read(SPEC));
  const ok = arrayBodies(src).some((body) => {
    const s = strings(body);
    const hasAll = ROUTES.every((r) => s.includes(r));
    const hasUnknown = s.some((x) => x.startsWith("/") && !x.includes("#") && !ROUTES.includes(x));
    return hasAll && hasUnknown;
  });
  assert.ok(ok, `an array literal lists ${ROUTES.join(", ")} and an unknown path`);
});

test("responsive spec declares one width array with all 7 widths", () => {
  const src = stripComments(read(SPEC));
  const ok = arrayBodies(src).some((body) => {
    const n = numbers(body);
    return WIDTHS.every((w) => n.includes(w));
  });
  assert.ok(ok, `an array literal lists widths ${WIDTHS.join(", ")}`);
});

test("responsive spec checks overflow, wide boxes and 44px targets", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /from\s+["']@playwright\/test["']/, "uses @playwright/test");
  assert.match(src, /setViewportSize/, "sets the viewport per width");
  assert.match(src, /scrollWidth/, "checks scrollWidth");
  assert.match(src, /innerWidth/, "compares against innerWidth");
  assert.match(src, /getBoundingClientRect|boundingBox/, "measures element boxes");
  assert.match(src, /(?<![\w.])44(?![\w.])/, "checks a 44px tap target");
});

test("responsive spec checks the phone menu keyboard flow below md", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /mobile-menu/, "targets the mobile menu");
  assert.match(src, /["']Enter["']/, "opens with Enter");
  assert.match(src, /["']Space["']|["'] ["']/, "opens with Space");
  assert.match(src, /["']Escape["']/, "closes with Escape");
  assert.match(src, /["']Shift\+Tab["']/, "checks Shift+Tab");
  assert.match(src, /["']Tab["']/, "checks Tab");
  assert.match(src, /toBeFocused|activeElement/, "checks where focus is");
  assert.match(src, /(?<![\w.])768(?![\w.])/, "gates the menu checks on the md breakpoint");
});

test("Nav traps Tab and Shift+Tab inside the open menu without dialog/inert machinery", () => {
  const src = stripComments(read("components/Nav.tsx"));
  assert.match(src, /["']Tab["']/, "keydown handler handles the Tab key");
  assert.match(src, /shiftKey/, "handles Shift+Tab");
  assert.match(src, /preventDefault\(\)/, "prevents default to wrap focus");
  assert.match(src, /["']Escape["']/, "Escape still closes the menu");
  assert.match(src, /id="mobile-menu"/, "menu keeps id mobile-menu");
  assert.match(src, /aria-controls="mobile-menu"/, "toggle still controls the menu");
  assert.doesNotMatch(src, /role="dialog"|aria-modal|\binert\b/, "no dialog role, aria-modal or inert");
});
