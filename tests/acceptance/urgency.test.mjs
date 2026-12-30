import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FACT_IDS } from "../../src/lib/facts.ts";

const root = process.cwd();
const REL = "src/lib/urgency.ts";

async function load() {
  const p = join(root, REL);
  assert.ok(existsSync(p), `${REL} should exist`);
  const mod = await import(pathToFileURL(p).href);
  for (const name of ["buildUrgency", "isValidInput", "withWho"]) {
    assert.equal(typeof mod[name], "function", `exports ${name}`);
  }
  return mod;
}

const BANDS = { child: ["6-9", "10-12", "13-17"], me: ["18-25", "26+"] };
const STAGES = ["starting", "adjusting", "unsure"];
const CADENCES = ["monthly", "quarterly", "unsure"];
const WEEKS = { monthly: [4, 8, 13, 17, 21, 26], quarterly: [4, 13, 26], unsure: [4, 15, 26] };
const WEEKDAYS = { monthly: 22, quarterly: 43, unsure: 43 };

function expectedFacts({ who, age, stage, cadence }) {
  const out = ["F6"];
  if (who === "child" && stage === "starting") out.push("F7");
  if (who === "child" && age === "6-9") out.push("F7");
  if (who === "child" && age === "13-17") out.push("F10", "F11");
  if (who === "me") out.push("F4", "F5");
  if (stage === "unsure" || stage === "adjusting") out.push("F8");
  if (who === "child" && cadence === "unsure") out.push("F9");
  return [...new Set(out)].slice(0, 3);
}

function combos() {
  const out = [];
  for (const who of ["child", "me"])
    for (const age of BANDS[who])
      for (const stage of STAGES)
        for (const cadence of CADENCES) out.push({ who, age, stage, cadence });
  return out;
}

test("constants: horizon, bands, cadence labels and disclaimer", async () => {
  const m = await load();
  assert.equal(m.HORIZON_WEEKS, 26);
  assert.equal(m.HORIZON_DAYS, 182);
  assert.equal(m.HORIZON_WEEKDAYS, 130);
  assert.deepEqual({ child: [...m.AGE_BANDS.child], me: [...m.AGE_BANDS.me] }, BANDS);
  assert.deepEqual({ ...m.CADENCE_LABELS }, { monthly: "Monthly", quarterly: "Every 2-3 months", unsure: "Not sure" });
  assert.equal(
    m.DISCLAIMER,
    "Illustration built from published averages. Not a prediction for your family, not medical advice. Nothing you choose here is stored or sent.",
  );
});

test("every input combination (45) gives the right lanes and context facts", async () => {
  const { buildUrgency, DISCLAIMER } = await load();
  const all = combos();
  assert.equal(all.length, 45);
  for (const input of all) {
    const tag = JSON.stringify(input);
    const r = buildUrgency(input);
    const g = r.guesswork;
    assert.deepEqual(g.visitWeeks, WEEKS[input.cadence], `visitWeeks ${tag}`);
    assert.equal(g.visits, WEEKS[input.cadence].length, `visits ${tag}`);
    assert.equal(g.weekdaysBetweenVisits, WEEKDAYS[input.cadence], `weekdays ${tag}`);
    assert.equal(g.weekdaysBetweenVisits, Math.round(130 / g.visits), `weekdays formula ${tag}`);
    assert.equal(g.gaps.length, g.visits, `one gap per visit ${tag}`);
    assert.deepEqual(g.gaps.map((x) => x.toWeek), WEEKS[input.cadence], `gap ends ${tag}`);
    assert.deepEqual(g.gaps.map((x) => x.fromWeek), [0, ...WEEKS[input.cadence].slice(0, -1)], `gap starts ${tag}`);
    for (const gap of g.gaps) assert.equal(gap.label, "decided from memory");

    const d = r.daily;
    assert.equal(d.checksPerWeek, 5, `checksPerWeek ${tag}`);
    assert.equal(d.checkins, 130, `checkins ${tag}`);
    assert.equal(d.checkinsLabel, "check-ins your prescriber can see (about 5 a week)");
    assert.equal(d.weeklySummaryFromWeek, 2);
    assert.equal(d.firstReportWeek, 4);
    assert.deepEqual(
      d.visits,
      WEEKS[input.cadence].map((week) => ({ week, bringsReport: week >= 4 })),
      `daily visits ${tag}`,
    );

    assert.deepEqual(r.contextFactIds, expectedFacts(input), `facts ${tag}`);
    assert.ok(r.contextFactIds.length <= 3);
    assert.equal(new Set(r.contextFactIds).size, r.contextFactIds.length, "no duplicate facts");
    for (const id of r.contextFactIds) assert.ok(FACT_IDS.includes(id), `${id} exists in facts.ts`);
    assert.equal(r.disclaimer, DISCLAIMER);
  }
});

test("context line priority examples", async () => {
  const { buildUrgency } = await load();
  const f = (who, age, stage, cadence) => buildUrgency({ who, age, stage, cadence }).contextFactIds;
  assert.deepEqual(f("child", "6-9", "starting", "monthly"), ["F6", "F7"]);
  assert.deepEqual(f("child", "13-17", "adjusting", "unsure"), ["F6", "F10", "F11"]);
  assert.deepEqual(f("me", "26+", "unsure", "monthly"), ["F6", "F4", "F5"]);
  assert.deepEqual(f("child", "10-12", "adjusting", "unsure"), ["F6", "F8", "F9"]);
  assert.deepEqual(f("child", "10-12", "starting", "quarterly"), ["F6", "F7"]);
});

test("validation: age must match who, and switching who resets the age", async () => {
  const { isValidInput, withWho, buildUrgency } = await load();
  assert.equal(isValidInput({ who: "child", age: "10-12", stage: "starting", cadence: "monthly" }), true);
  assert.equal(isValidInput({ who: "me", age: "6-9", stage: "starting", cadence: "monthly" }), false);
  assert.equal(isValidInput({ who: "child", age: "26+", stage: "starting", cadence: "monthly" }), false);
  assert.equal(isValidInput({ who: "child", age: "6-9", stage: "later", cadence: "monthly" }), false);
  assert.equal(isValidInput({ who: "child", age: "6-9", stage: "starting", cadence: "weekly" }), false);
  assert.throws(() => buildUrgency({ who: "me", age: "13-17", stage: "unsure", cadence: "unsure" }));

  const start = { who: "child", age: "13-17", stage: "adjusting", cadence: "quarterly" };
  const me = withWho(start, "me");
  assert.deepEqual(me, { who: "me", age: "18-25", stage: "adjusting", cadence: "quarterly" });
  assert.equal(start.who, "child", "input not mutated");
  assert.equal(start.age, "13-17", "input not mutated");
  assert.equal(withWho(me, "child").age, "6-9");
  assert.equal(withWho(start, "child").age, "13-17", "same who keeps age");
});

test("module is pure: only a type import from ./facts, no React, DOM or side effects", () => {
  const p = join(root, REL);
  assert.ok(existsSync(p), `${REL} should exist`);
  const src = readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const imports = src.match(/^\s*import\b[^;]*;?/gm) || [];
  for (const line of imports) {
    assert.match(line.trim(), /^import\s+type\s+\{[^}]*\}\s+from\s+["']\.\/facts(\.ts)?["'];?$/, `only a type import from ./facts allowed: ${line.trim()}`);
  }
  assert.doesNotMatch(src, /\bexport\s+(\*|\{[^}]*\})\s+from\b/, "no re-exports");
  assert.doesNotMatch(src, /\brequire\(|\bimport\(/, "no dynamic imports");
  assert.doesNotMatch(src, /\b(React|useState|useEffect|window|document|localStorage|sessionStorage|fetch|console)\b/, "no React, DOM, IO");
  assert.doesNotMatch(src, /\bnew Date\b|Date\.now|Math\.random/, "deterministic");
});
