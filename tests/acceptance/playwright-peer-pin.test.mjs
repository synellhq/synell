import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const pkg = () => JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = () => JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));

const OLD_HASHES = [
  "sha512-Ky+BVzPz8pL6PQxHqNRW1k3mIyv933LML7HktS8uik0bUXNCdPhoS/kLihiO1tMf/egaJb4IutXd7UywvXEW+g==",
  "sha512-VYL8zLoNTBxVOrJBbDuRgDWa3i+mfQgDTrL8Ah9QXZ7ax4Dsj0MSq5bYgytRnDVVe+njoKnfsYkH3HzqVj5UZA==",
  "sha512-BzmpVcs4kE2CH15rWfzpjzVGhWERJfmnXmniSyKeRZUs9Ws65m+RGIi7mjJK/euCegfn3i7jvqWeWyHe9y3Vgg==",
];

test("package.json pins @playwright/test to exactly 1.51.1 (satisfies next's peerOptional ^1.51.1)", () => {
  assert.equal((pkg().devDependencies || {})["@playwright/test"], "1.51.1");
});

test("package-lock root entry is in sync with package.json", () => {
  const rootPkg = lock().packages[""];
  assert.equal(rootPkg.devDependencies["@playwright/test"], pkg().devDependencies["@playwright/test"]);
  assert.equal(rootPkg.devDependencies["@playwright/test"], "1.51.1");
});

test("package-lock resolves @playwright/test, playwright and its playwright-core to 1.51.1", () => {
  const p = lock().packages;
  const t = p["node_modules/@playwright/test"];
  assert.ok(t, "node_modules/@playwright/test entry exists");
  assert.equal(t.version, "1.51.1");
  assert.equal(t.dependencies.playwright, "1.51.1");
  const pw = p["node_modules/playwright"];
  assert.ok(pw, "node_modules/playwright entry exists");
  assert.equal(pw.version, "1.51.1");
  assert.equal(pw.dependencies["playwright-core"], "1.51.1");
  const nested = p["node_modules/playwright/node_modules/playwright-core"];
  const core = nested || p["node_modules/playwright-core"];
  assert.equal(core.version, "1.51.1", "playwright's playwright-core resolves to 1.51.1");
});

test("changed lock entries have matching resolved URLs and no stale or invented 1.49.1 hashes", () => {
  const p = lock().packages;
  const entries = {
    "node_modules/@playwright/test": "https://registry.npmjs.org/@playwright/test/-/test-1.51.1.tgz",
    "node_modules/playwright": "https://registry.npmjs.org/playwright/-/playwright-1.51.1.tgz",
    "node_modules/playwright/node_modules/playwright-core": "https://registry.npmjs.org/playwright-core/-/playwright-core-1.51.1.tgz",
  };
  for (const [key, url] of Object.entries(entries)) {
    const e = p[key];
    if (!e) continue;
    if (e.resolved) assert.equal(e.resolved, url, `${key} resolved URL`);
    if (e.integrity) assert.ok(!OLD_HASHES.includes(e.integrity), `${key} must not keep the 1.49.1 integrity`);
  }
  assert.doesNotMatch(JSON.stringify(p), /1\.49\.1/, "no 1.49.1 left in the lockfile");
});

test("next's peer range is satisfied and other pins are unchanged", () => {
  const p = lock().packages;
  assert.equal(p["node_modules/next"].peerDependencies["@playwright/test"], "^1.51.1");
  assert.equal(p["node_modules/playwright-core"].version, "1.66.1");
  const j = pkg();
  assert.equal(j.devDependencies["@axe-core/playwright"], "4.10.1");
  assert.equal(j.dependencies.next, "^15");
});

test("no peer-dependency workarounds were added", () => {
  assert.doesNotMatch(JSON.stringify(pkg().overrides || {}), /playwright/, "no playwright overrides");
  const npmrc = join(root, ".npmrc");
  if (existsSync(npmrc)) {
    assert.doesNotMatch(readFileSync(npmrc, "utf8"), /legacy-peer-deps|force/i);
  }
  const ci = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
  assert.doesNotMatch(ci, /--legacy-peer-deps|npm ci --force|npm install --force/);
});
