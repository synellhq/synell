import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ciPath = join(process.cwd(), ".github/workflows/ci.yml");

function ci() {
  assert.ok(existsSync(ciPath), "ci.yml should exist");
  return readFileSync(ciPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
}

function gitleaksStep() {
  const ls = ci().split("\n");
  const start = ls.findIndex((l) => /^\s*-\s*name:\s*['"]?Gitleaks['"]?\s*$/.test(l));
  assert.ok(start >= 0, "ci.yml should have a step named Gitleaks");
  const out = [ls[start]];
  for (let i = start + 1; i < ls.length; i++) {
    if (/^\s*-\s*(name|uses):/.test(ls[i])) break;
    out.push(ls[i]);
  }
  return out.join("\n");
}

test("Gitleaks uses the `git` subcommand, not deprecated `detect --source`", () => {
  const step = gitleaksStep();
  assert.doesNotMatch(step, /\bgitleaks\s+detect\b/, "no deprecated `gitleaks detect`");
  assert.doesNotMatch(step, /--source\b/, "no detect-style --source flag");
  const cmd = step.split("\n").find((l) => /(^|\s)gitleaks\s+git\b/.test(l));
  assert.ok(cmd, "runs `gitleaks git`");
  assert.match(cmd, /--config[= ]\.gitleaks\.toml\b/, "uses the repo .gitleaks.toml");
  assert.match(cmd, /--redact\b/, "redacts secrets");
  assert.match(cmd, /--exit-code[= ]1\b/, "fails on findings");
  assert.doesNotMatch(step, /--log-opts\b|--no-git\b/, "scan is not narrowed");
});

test("every release download fails loudly and retries on network errors", () => {
  const step = gitleaksStep();
  const curls = step.split("\n").filter((l) => /\bcurl\b/.test(l));
  assert.ok(curls.length >= 2, "downloads tarball and checksums with curl");
  for (const c of curls) {
    assert.match(c, /\s-[a-zA-Z]*f[a-zA-Z]*\b|--fail\b/, `curl fails on HTTP errors: ${c.trim()}`);
    const m = c.match(/--retry[= ](\d+)/);
    assert.ok(m && Number(m[1]) >= 1, `curl retries: ${c.trim()}`);
  }
});

test("step stays strict, pinned to 8.19+ and checksum-verified", () => {
  const step = gitleaksStep();
  assert.match(step, /set -euo pipefail/);
  assert.match(step, /mktemp\s+-d\b/);
  assert.match(step, /sha256sum\s+(-c\b|--check\b)/);
  const versions = [...step.matchAll(/\b8\.(\d+)\.(\d+)\b/g)];
  assert.ok(versions.length >= 1, "pins an 8.x.y version");
  for (const v of versions) assert.ok(Number(v[1]) >= 19, `8.${v[1]}.${v[2]} must be >= 8.19 for the git subcommand`);
  assert.doesNotMatch(ci(), /continue-on-error/);
  assert.match(ci(), /fetch-depth:\s*0\b/);
});
