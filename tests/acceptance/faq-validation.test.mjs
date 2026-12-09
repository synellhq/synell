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

function norm(src) {
  return src
    .replace(/&apos;|&#39;|&rsquo;|’/g, "'")
    .replace(/\\'/g, "'")
    .replace(/\s+/g, " ");
}

const QUESTION = "Is the 60-second check validated?";
const ANSWER =
  "Not yet. It's built on reaction-time measures that research shows change with ADHD medication in longer tests. We're testing the short version now and will publish what we find. Your prescriber decides; Synell shows patterns.";

const src = () => norm(stripComments(read("components/FAQ.tsx")));

test("FAQ has the 'Is the 60-second check validated?' question", () => {
  assert.ok(src().includes(QUESTION), `FAQ.tsx contains the question: ${QUESTION}`);
});

test("FAQ has the exact answer for the 60-second check question", () => {
  assert.ok(src().includes(ANSWER), "FAQ.tsx contains the exact answer text");
});

test("the answer belongs to the 60-second check question", () => {
  const s = src();
  const qi = s.indexOf(QUESTION);
  const ai = s.indexOf(ANSWER);
  assert.ok(qi >= 0, "question present");
  assert.ok(ai > qi, "answer comes after the question");
  const between = s.slice(qi + QUESTION.length, ai);
  assert.doesNotMatch(between, /\?/, "no other question between this question and its answer");
  assert.ok(between.length < 80, "answer sits in the same entry as the question");
});

test("the existing clinical-validation entry is kept", () => {
  const s = src();
  assert.ok(s.includes("Is Synell clinically validated?"), "existing question kept");
  assert.match(s, /not clinically validated yet/i, "existing answer kept");
});
