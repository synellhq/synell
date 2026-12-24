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

// The Gitleaks step: from `- name: Gitleaks` up to the next step.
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

test("workflow no longer uses the licensed gitleaks action or its env", () => {
  const text = ci();
  assert.doesNotMatch(text, /gitleaks-action/, "gitleaks-action must be gone");
  assert.doesNotMatch(text, /GITLEAKS_CONFIG/, "GITLEAKS_CONFIG env must be gone");
  assert.doesNotMatch(text, /GITHUB_TOKEN/, "GITHUB_TOKEN env must be gone");
  const step = gitleaksStep();
  assert.doesNotMatch(step, /^\s*uses:/m, "Gitleaks step is a run step, not an action");
});

test("Gitleaks step runs the CLI over full history with the repo config, redacted, failing on findings", () => {
  const step = gitleaksStep();
  assert.match(step, /(^|\s)gitleaks\s+(detect|git)\b/m, "runs `gitleaks detect`");
  assert.match(step, /--config[= ]\.gitleaks\.toml\b/, "uses --config .gitleaks.toml");
  assert.match(step, /--redact\b/, "redacts secrets in output");
  assert.match(step, /--exit-code[= ]1\b/, "exits 1 on findings");
  assert.doesNotMatch(step, /--no-git\b/, "must scan git history");
  assert.doesNotMatch(step, /--log-opts\b/, "must not narrow the scanned history");
  assert.match(ci(), /fetch-depth:\s*0\b/, "checkout keeps full history");
});

test("gitleaks binary is an exact pinned linux_x64 release, sha256-verified, in a fresh temp dir", () => {
  const step = gitleaksStep();
  assert.match(step, /github\.com\/gitleaks\/gitleaks\/releases\/download\//, "downloads from gitleaks GitHub releases");
  assert.doesNotMatch(step, /releases\/latest|\blatest\b/, "no floating latest version");
  assert.match(step, /\b8\.\d+\.\d+\b/, "pins an exact 8.x.y version");
  assert.match(step, /linux_x64\.tar\.gz/, "uses the linux_x64 tarball");
  assert.match(step, /sha256sum\s+(-c\b|--check\b)|shasum\s+-a\s*256\s+(-c\b|--check\b)/, "verifies the sha256");
  assert.match(step, /mktemp\s+-d\b/, "extracts into a fresh temp dir");
});

test("Gitleaks failures are never ignored", () => {
  const text = ci();
  const step = gitleaksStep();
  assert.doesNotMatch(text, /continue-on-error/, "no continue-on-error anywhere");
  assert.doesNotMatch(step, /\|\|\s*(true|:|exit 0)\b/, "no `|| true` in the gitleaks step");
  assert.doesNotMatch(step, /^\s*if:/m, "gitleaks step is not conditional");
});
