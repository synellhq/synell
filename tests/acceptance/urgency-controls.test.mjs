import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as urgency from "../../src/lib/urgency.ts";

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

const SEG = "src/components/urgency/SegmentedControl.tsx";
const CTRL = "src/components/urgency/Controls.tsx";

test("urgency.ts exports STAGE_LABELS, AGE_LABELS and DEFAULT_INPUT", () => {
  assert.deepEqual(urgency.DEFAULT_INPUT, { who: "child", age: "6-9", stage: "starting", cadence: "monthly" });
  assert.equal(urgency.isValidInput(urgency.DEFAULT_INPUT), true);
  assert.ok(urgency.STAGE_LABELS, "STAGE_LABELS exported");
  assert.deepEqual(Object.keys(urgency.STAGE_LABELS).sort(), [...urgency.STAGES].sort());
  const stageVals = Object.values(urgency.STAGE_LABELS);
  for (const v of stageVals) assert.ok(typeof v === "string" && v.trim().length > 0);
  assert.equal(new Set(stageVals).size, 3, "stage labels are unique");
  assert.ok(urgency.AGE_LABELS, "AGE_LABELS exported");
  for (const age of [...urgency.AGE_BANDS.child, ...urgency.AGE_BANDS.me]) {
    const l = urgency.AGE_LABELS[age];
    assert.ok(typeof l === "string" && l.trim().length > 0, `label for ${age}`);
  }
  assert.equal(urgency.withWho(urgency.DEFAULT_INPUT, "me").age, "18-25");
});

test("SegmentedControl is a client radiogroup with radios, aria-checked and a visible label", () => {
  const raw = read(SEG);
  const src = stripComments(raw);
  assert.match(raw, /^\s*["']use client["']/, "'use client' first");
  assert.match(src, /export\s+default\b/, "default export");
  assert.match(src, /role=["{']*radiogroup/, "role=radiogroup");
  assert.match(src, /role=["{']*radio["'}]/, "role=radio");
  assert.match(src, /aria-checked=/, "aria-checked");
  assert.match(src, /aria-labelledby=/, "group labelled by visible label");
  assert.match(src, /\buseId\s*\(/, "uses useId for the label id");
  assert.match(src, /text-sm font-medium text-ink|text-ink[^"']*font-medium|font-medium[^"']*text-ink/, "visible label styled like other form labels");
});

test("SegmentedControl handles all four arrow keys with roving tabindex and focus", () => {
  const src = stripComments(read(SEG));
  assert.match(src, /onKeyDown/, "has a keydown handler");
  for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
    assert.ok(src.includes(k), `handles ${k}`);
  }
  assert.match(src, /tabIndex=\{[^}]*-1[^}]*\}/, "roving tabindex uses -1 for unselected");
  assert.match(src, /tabIndex=\{[^}]*\b0\b[^}]*\}/, "roving tabindex uses 0 for selected");
  assert.match(src, /\.focus\(/, "moves focus on arrow keys");
  assert.match(src, /onChange\(/, "calls onChange");
});

test("SegmentedControl uses 44px targets and brand tokens only", () => {
  const src = stripComments(read(SEG));
  assert.match(src, /min-h-11|min-h-\[44px\]/, "min height 44px");
  assert.match(src, /min-w-11|min-w-\[44px\]/, "min width 44px");
  assert.match(src, /\bbg-brand-soft\b/, "selected fill brand-soft");
  assert.match(src, /\btext-brand\b/, "selected text brand");
  assert.match(src, /\bborder-ink\b/, "selected ink border");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch|oklab)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(text|bg|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default palette colours");
});

test("Controls renders four labelled SegmentedControls wired to urgency.ts", () => {
  const raw = read(CTRL);
  const src = stripComments(raw);
  assert.match(raw, /^\s*["']use client["']/, "'use client' first");
  assert.match(src, /export\s+default\b/, "default export");
  assert.match(src, /import\s+SegmentedControl\s+from\s+["'][^"']*SegmentedControl["']/, "imports SegmentedControl");
  const uses = src.match(/<SegmentedControl\b/g) || [];
  assert.equal(uses.length, 4, "four SegmentedControls");
  assert.match(src, /Who it(?:'|\\'|&apos;|’)s for/, "Who it's for label");
  assert.match(src, /["'`>]Age["'`<]/, "Age label");
  assert.ok(src.includes("Where things are"), "Where things are label");
  assert.ok(src.includes("How often they see the prescriber"), "cadence label");
  assert.ok(src.includes("My child"), "My child option");
  assert.match(src, /["'`>]Me["'`<]/, "Me option");
  for (const name of ["withWho", "AGE_BANDS", "AGE_LABELS", "STAGE_LABELS", "CADENCE_LABELS"]) {
    assert.match(src, new RegExp(`\\b${name}\\b`), `uses ${name}`);
  }
  assert.match(src, /from\s+["'](?:@\/src\/lib\/urgency|(?:\.\.\/)+lib\/urgency|(?:\.\.\/)+src\/lib\/urgency)["']/, "imports from urgency.ts");
  assert.match(src, /withWho\(\s*value\b/, "Who changes go through withWho(value, ...)");
  assert.match(src, /AGE_BANDS\[\s*value\.who\s*\]/, "age options follow chosen who");
  assert.match(src, /\bvalue\b[\s\S]*\bonChange\b/, "controlled via value/onChange");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex");
});
