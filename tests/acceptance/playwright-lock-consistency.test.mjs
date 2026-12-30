import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const pkg = () => JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = () => JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));

function parse(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  assert.ok(m, `exact x.y.z version expected, got ${JSON.stringify(v)}`);
  return m.slice(1).map(Number);
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

const pin = () => String((pkg().devDependencies || {})["@playwright/test"] || "");

test("@playwright/test is an exact pin inside next's peerOptional ^1.51.1 and below 1.65", () => {
  const v = parse(pin());
  assert.equal(v[0], 1);
  assert.ok(cmp(v, [1, 51, 1]) >= 0, `${pin()} must be >= 1.51.1`);
  assert.ok(v[1] < 65, `${pin()} must stay below 1.65`);
});

test("lockfile root devDependency matches the package.json pin", () => {
  const rootPkg = (lock().packages || {})[""] || {};
  assert.equal((rootPkg.devDependencies || {})["@playwright/test"], pin());
});

test("playwright-core is a single hoisted entry at the pinned version", () => {
  const packages = lock().packages || {};
  const core = packages["node_modules/playwright-core"];
  assert.ok(core, "expected a top-level node_modules/playwright-core entry");
  assert.equal(core.version, pin(), "hoisted playwright-core (axe's peer) must match the pin");
  assert.equal(
    packages["node_modules/playwright/node_modules/playwright-core"],
    undefined,
    "no nested playwright-core copy under playwright",
  );
});

test("every playwright package in the lockfile resolves to the single pinned version", () => {
  const packages = lock().packages || {};
  const names = ["@playwright/test", "playwright", "playwright-core"];
  const found = [];
  for (const [key, entry] of Object.entries(packages)) {
    const name = key.split("node_modules/").pop();
    if (names.includes(name)) found.push([key, entry.version]);
  }
  for (const name of names) {
    assert.ok(
      found.some(([k]) => k === `node_modules/${name}`),
      `expected a top-level node_modules/${name} entry`,
    );
  }
  const stale = found.filter(([, v]) => v !== pin());
  assert.deepEqual(stale, [], `stale playwright entries (pin ${pin()}): ${JSON.stringify(stale)}`);
});

test("other pins are unchanged and the peer check is not bypassed", () => {
  const p = pkg();
  assert.equal((p.devDependencies || {})["@axe-core/playwright"], "4.10.1");
  assert.equal((p.dependencies || {}).next, "^15");
  const overrides = p.overrides || {};
  for (const name of ["@playwright/test", "playwright", "playwright-core"]) {
    assert.ok(!(name in overrides), `no top-level override for ${name}`);
  }
  const npmrc = join(root, ".npmrc");
  if (existsSync(npmrc)) {
    assert.doesNotMatch(
      readFileSync(npmrc, "utf8"),
      /legacy-peer-deps|^\s*force\s*=|strict-peer-deps\s*=\s*false/im,
    );
  }
});
