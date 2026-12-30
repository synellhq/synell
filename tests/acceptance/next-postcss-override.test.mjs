import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const pkg = () => JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = () => JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));

// Minimum version implied by a simple range like ^8.5.34, ~8.5.34, >=8.5.34 or 8.5.34.
function minVersion(range) {
  const m = String(range).trim().match(/^(?:\^|~|>=)?\s*(\d+)\.(\d+)\.(\d+)$/);
  assert.ok(m, `override range should be a simple semver range, got ${range}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function gte(v, min) {
  for (let i = 0; i < 3; i++) {
    if (v[i] !== min[i]) return v[i] > min[i];
  }
  return true;
}

test("package.json scopes a patched postcss override under next", () => {
  const p = pkg();
  assert.ok(p.overrides && typeof p.overrides === "object", "package.json should have an overrides block");
  assert.ok(p.overrides.next && typeof p.overrides.next === "object", "overrides should scope an entry under next");
  const range = p.overrides.next.postcss;
  assert.ok(range, "overrides.next.postcss should be set");
  const v = minVersion(range);
  assert.equal(v[0], 8, "postcss override should stay on major 8");
  assert.ok(gte(v, [8, 5, 23]), `postcss override must be above the vulnerable <=8.5.22 range, got ${range}`);
});

test("no global postcss override, no upgrades, no new deps", () => {
  const p = pkg();
  assert.equal(p.overrides?.postcss, undefined, "postcss override must be scoped to next, not global");
  assert.equal(p.dependencies.next, "^15", "next must not be upgraded");
  assert.deepEqual(Object.keys(p.dependencies).sort(), ["next", "postgres", "react", "react-dom"]);
  assert.equal(p.devDependencies.postcss, undefined, "postcss should not be added to devDependencies");
});

test("lock no longer ships Next's nested vulnerable postcss", () => {
  const pk = lock().packages;
  assert.equal(
    pk["node_modules/next/node_modules/postcss"],
    undefined,
    "node_modules/next/node_modules/postcss should be gone from package-lock.json",
  );
  const rootPostcss = pk["node_modules/postcss"];
  assert.ok(rootPostcss, "hoisted node_modules/postcss should exist");
  const v = rootPostcss.version.split(".").map(Number);
  assert.ok(gte(v, [8, 5, 23]), `hoisted postcss must be patched, got ${rootPostcss.version}`);
  for (const key of Object.keys(pk)) {
    if (/(^|\/)node_modules\/postcss$/.test(key)) {
      const kv = pk[key].version.split(".").map(Number);
      assert.ok(gte(kv, [8, 5, 23]), `${key} is still vulnerable (${pk[key].version})`);
    }
  }
  assert.match(pk["node_modules/next"].version, /^15\./, "next must stay on 15.x in the lock");
});

test("CI audit step is not weakened", () => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /run:\s*npm audit --audit-level=high\s*$/m);
  assert.doesNotMatch(ci, /npm audit[^\n]*--force/);
});
