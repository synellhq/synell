import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();

const BANNED = /\bproven\b|\bvalidated\b|clinically accurate|detects the right dose/i;
const STRICT = /proven|validat|clinically accurate|detects the right dose/i;

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(tsx?|jsx?|mdx?)$/.test(name)) out.push(p);
  }
  return out;
}

// Allowed: FAQ-style questions ("Is the 60-second check validated?") and
// negative disclaimers ("not clinically validated yet"). Everything else is a claim.
function scrub(text) {
  return text
    .replace(/\bis the 60-second check validated\?/gi, "")
    .replace(/\bis synell clinically validated\?/gi, "")
    .replace(/\bnot (yet )?(clinically )?validated( yet)?/gi, "");
}

test("scrub keeps the allowed FAQ question and disclaimers but still catches claims", () => {
  assert.doesNotMatch(scrub("Is the 60-second check validated?"), BANNED);
  assert.doesNotMatch(scrub("Is Synell clinically validated? No. Synell is not clinically validated yet."), BANNED);
  assert.match(scrub("Synell is clinically validated."), BANNED);
  assert.match(scrub("A proven method"), BANNED);
  assert.match(scrub("Clinically accurate focus scores"), BANNED);
  assert.match(scrub("It detects the right dose"), BANNED);
});

test("Hero and How-it-works have no validation words at all", () => {
  for (const rel of ["components/Hero.tsx", "components/HowItWorks.tsx"]) {
    const src = read(rel);
    const m = src.match(STRICT);
    assert.equal(m, null, `${rel} contains banned wording: '${m && m[0]}'`);
  }
});

test("Hero and How-it-works use 'tracks' or 'shows patterns' wording", () => {
  const hero = read("components/Hero.tsx");
  assert.match(hero, /\btracks\b|shows patterns/i, "Hero says tracks or shows patterns");
  assert.match(hero, /prescriber decides/i, "Hero keeps the prescriber guardrail");
  const hiw = read("components/HowItWorks.tsx");
  assert.match(hiw, /\btracks\b|shows patterns/i, "How-it-works says tracks or shows patterns");
});

test("no overclaim phrases anywhere in app/ or components/ (FAQ question allowed)", () => {
  const files = [...walk(join(root, "app")), ...walk(join(root, "components"))];
  assert.ok(files.length > 0, "found source files");
  const hits = [];
  for (const f of files) {
    const m = scrub(readFileSync(f, "utf8")).match(BANNED);
    if (m) hits.push(`${relative(root, f)}: '${m[0]}'`);
  }
  assert.deepEqual(hits, [], `banned phrases found:\n${hits.join("\n")}`);
});
