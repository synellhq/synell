import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ciPath = join(process.cwd(), ".github/workflows/ci.yml");

function lines() {
  assert.ok(existsSync(ciPath), "ci.yml should exist");
  return readFileSync(ciPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l));
}

// Collect every `permissions:` block as { scalar, entries: {key: value} }.
function permissionBlocks(ls) {
  const blocks = [];
  for (let i = 0; i < ls.length; i++) {
    const m = ls[i].match(/^(\s*)permissions:\s*(.*?)\s*$/);
    if (!m) continue;
    const indent = m[1].length;
    const block = { scalar: m[2], entries: {} };
    for (let k = i + 1; k < ls.length; k++) {
      const l = ls[k];
      if (/^\s*$/.test(l)) continue;
      const ind = l.match(/^(\s*)/)[1].length;
      if (ind <= indent) break;
      const e = l.match(/^\s*([A-Za-z0-9_-]+):\s*['"]?([A-Za-z-]+)['"]?\s*$/);
      if (e) block.entries[e[1]] = e[2];
    }
    blocks.push(block);
  }
  return blocks;
}

test("ci.yml grants pull-requests: read and contents: read so gitleaks can list PR commits", () => {
  const blocks = permissionBlocks(lines());
  assert.ok(blocks.length >= 1, "ci.yml should declare a permissions: block");
  const merged = Object.assign({}, ...blocks.map((b) => b.entries));
  assert.equal(merged["pull-requests"], "read", "pull-requests: read is granted");
  assert.equal(merged.contents, "read", "contents: read is granted");
});

test("ci.yml permissions are least-privilege: only contents and pull-requests, read only", () => {
  const ci = lines().join("\n");
  assert.doesNotMatch(ci, /permissions:\s*(read-all|write-all)/, "no blanket permissions");
  assert.doesNotMatch(ci, /:\s*write\b/, "no write scopes");
  const blocks = permissionBlocks(lines());
  assert.ok(blocks.length >= 1, "ci.yml should declare a permissions: block");
  for (const b of blocks) {
    assert.equal(b.scalar, "", `permissions must be a mapping, got '${b.scalar}'`);
    const keys = Object.keys(b.entries).sort();
    assert.deepEqual(keys, ["contents", "pull-requests"], `only contents and pull-requests, got ${keys.join(", ")}`);
    for (const v of Object.values(b.entries)) assert.equal(v, "read");
  }
});

test("gitleaks step is unchanged and still gates CI", () => {
  const ci = lines().join("\n");
  assert.match(ci, /uses:\s*gitleaks\/gitleaks-action@v2/);
  assert.match(ci, /GITHUB_TOKEN:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/);
  assert.match(ci, /GITLEAKS_CONFIG:\s*\.gitleaks\.toml/);
  assert.doesNotMatch(ci, /continue-on-error/);
  assert.match(ci, /fetch-depth:\s*0\b/);
});
