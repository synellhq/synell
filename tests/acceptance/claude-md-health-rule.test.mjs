import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const p = join(process.cwd(), "CLAUDE.md");

function lines() {
  assert.ok(existsSync(p), "CLAUDE.md should exist");
  return readFileSync(p, "utf8").split(/\r?\n/);
}

const UNCHANGED = [
  "# Rules for agents in this repo",
  "- Read DESIGN.md and BRAND.md before touching any UI. They override your defaults.",
  "- Use only the BRAND.md palette tokens. No new colours.",
  "- Business logic in src/lib/*.ts (no React) so tests can import it.",
  "- Never invent reviews, testimonials, figures, partners or clinical claims. Sample data is labelled sample.",
  "- Synell never gives diagnosis or dosing advice in copy or features.",
];

test("health-data rule allows only /t tester pages, after consent", () => {
  const ls = lines();
  const text = ls.join("\n");
  assert.doesNotMatch(text, /no health data collected by any form/i, "old blanket rule is replaced");
  const tLine = ls.find((l) => /(^|[\s`(])\/t\b/.test(l) && /health data/i.test(l));
  assert.ok(tLine, "a rule mentions /t pages and health data");
  assert.match(tLine, /tester/i, "names /t tester pages");
  assert.match(tLine, /consent/i, "health data only after consent");
  assert.ok(ls.some((l) => /public/i.test(l) && /no health data/i.test(l)), "public site forms still collect no health data");
  assert.ok(ls.some((l) => /public/i.test(l) && /name, email, role, age range/i.test(l)), "field list is scoped to public forms");
  assert.ok(ls.some((l) => /No API keys, no real user data/.test(l)), "API key and real-data rule is kept");
});

test("other rules are unchanged and no extra bullets are added", () => {
  const ls = lines();
  let prev = -1;
  for (const want of UNCHANGED) {
    const i = ls.indexOf(want);
    assert.ok(i > prev, `line kept verbatim and in order: ${want}`);
    prev = i;
  }
  const bullets = ls.filter((l) => /^- /.test(l));
  assert.ok(bullets.length <= 7, `at most one new bullet, got ${bullets.length}`);
});
