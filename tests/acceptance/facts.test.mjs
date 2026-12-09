import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

async function load() {
  const p = join(root, "src/lib/facts.ts");
  assert.ok(existsSync(p), "src/lib/facts.ts should exist");
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod.validateFacts, "function", "exports validateFacts");
  assert.equal(typeof mod.getFact, "function", "exports getFact");
  assert.ok(Array.isArray(mod.FACTS), "exports FACTS array");
  assert.ok(Array.isArray(mod.FACT_IDS), "exports FACT_IDS array");
  return mod;
}

function good(id, extra = {}) {
  return {
    id,
    text: "Fixture statement for testing only.",
    label: "Fixture",
    citation: "Fixture A. Test citation. Journal of Fixtures.",
    url: "https://example.org/" + id,
    year: 2020,
    use: "Used only in tests.",
    ...extra,
  };
}

test("FACT_IDS is exactly F1..F14", async () => {
  const { FACT_IDS } = await load();
  assert.deepEqual([...FACT_IDS], Array.from({ length: 14 }, (_, i) => `F${i + 1}`));
});

test("validateFacts accepts a valid set", async () => {
  const { validateFacts } = await load();
  assert.deepEqual(validateFacts([good("F1"), good("F2"), good("F14")]), []);
});

test("validateFacts rejects missing text, label, citation and use", async () => {
  const { validateFacts } = await load();
  for (const field of ["text", "label", "citation", "use"]) {
    assert.ok(validateFacts([good("F1", { [field]: "  " })]).length > 0, `blank ${field} rejected`);
    const f = good("F1");
    delete f[field];
    assert.ok(validateFacts([f]).length > 0, `missing ${field} rejected`);
  }
});

test("validateFacts requires an https url", async () => {
  const { validateFacts } = await load();
  assert.ok(validateFacts([good("F1", { url: "http://example.org/a" })]).length > 0);
  assert.ok(validateFacts([good("F1", { url: "not a url" })]).length > 0);
  assert.ok(validateFacts([good("F1", { url: "" })]).length > 0);
});

test("validateFacts requires an integer year", async () => {
  const { validateFacts } = await load();
  const f = good("F1");
  delete f.year;
  assert.ok(validateFacts([f]).length > 0, "missing year");
  assert.ok(validateFacts([good("F1", { year: "2020" })]).length > 0, "string year");
  assert.ok(validateFacts([good("F1", { year: 2020.5 })]).length > 0, "fractional year");
});

test("validateFacts rejects duplicate and unknown ids", async () => {
  const { validateFacts } = await load();
  const dup = validateFacts([good("F3"), good("F3")]);
  assert.ok(dup.length > 0, "duplicate rejected");
  assert.ok(dup.some((m) => /duplicate/i.test(m)), "problem mentions duplicate");
  assert.ok(validateFacts([good("F15")]).length > 0, "F15 rejected");
  assert.ok(validateFacts([good("F0")]).length > 0, "F0 rejected");
});

test("shipped FACTS pass validation and getFact works", async () => {
  const { FACTS, validateFacts, getFact } = await load();
  assert.deepEqual(validateFacts(FACTS), []);
  assert.ok(FACTS.length <= 14);
  for (const f of FACTS) assert.equal(getFact(f.id), f);
  assert.equal(getFact("F99"), undefined);
});
