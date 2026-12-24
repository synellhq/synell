import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function flat(src) {
  return src.replace(/\s+/g, " ");
}

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(tsx?|jsx?|mdx?|json)$/.test(name)) out.push(p);
  }
  return out;
}

function stepsBlock(src) {
  const m = src.match(/const\s+STEPS\b[^=]*=\s*\[([\s\S]*?)\n\];?/) || src.match(/const\s+STEPS\b[^=]*=\s*\[([\s\S]*?)\];/);
  assert.ok(m, "module-level const STEPS = [...]");
  return m[1];
}

test("Hero states the 4-week cadence fact line", () => {
  const hero = flat(read("components/Hero.tsx"));
  assert.ok(
    hero.includes("About a minute a day, most days, for 4 weeks."),
    "Hero has the fact line 'About a minute a day, most days, for 4 weeks.'",
  );
  assert.doesNotMatch(hero, /60 seconds a day/i, "old '60 seconds a day' fact line is gone");
});

test("Hero presents the first Dose Report after 4 weeks", () => {
  const hero = flat(read("components/Hero.tsx"));
  assert.ok(hero.includes("Your first Dose Report after 4 weeks"), "Hero says 'Your first Dose Report after 4 weeks'");
});

test("How it works keeps the 60-second check but drops the twice-daily cadence and 2-3 weeks", () => {
  const src = read("components/HowItWorks.tsx");
  const block = stepsBlock(src);
  assert.match(block, /60-second check/i, "keeps the '60-second check' wording");
  assert.doesNotMatch(block, /morning and afternoon/i, "check step no longer runs morning and afternoon");
  assert.doesNotMatch(src, /2\s*[-–]\s*3 weeks/i, "no '2-3 weeks'");
  const report = block.slice(block.search(/Dose Report/));
  assert.match(report, /\b4 weeks\b/, "Dose Report step says 4 weeks");
});

test("no 'twice a day' or 'twice-daily' anywhere in app/, components/ or src/", () => {
  const files = [...walk(join(root, "app")), ...walk(join(root, "components")), ...walk(join(root, "src"))];
  assert.ok(files.length > 0, "found source files");
  const hits = [];
  for (const f of files) {
    const m = readFileSync(f, "utf8").match(/twice[\s-]+a[\s-]+day|twice[\s-]*daily/i);
    if (m) hits.push(`${relative(root, f)}: '${m[0]}'`);
  }
  assert.deepEqual(hits, [], `twice-daily wording found:\n${hits.join("\n")}`);
});

test("no streaks, badges or engagement-rate claims in Hero or How it works", () => {
  for (const rel of ["components/Hero.tsx", "components/HowItWorks.tsx"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /streak|badge|engagement|retention|completion rate/i, `${rel} has no gamification or engagement claims`);
  }
});
