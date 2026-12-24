import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const ignorePath = join(root, ".gitleaksignore");
const FP = "3e0eca2ef9483f6d1d96a5c218076ca8f14045f5:tests/acceptance/env.test.mjs:generic-api-key:136";

function ignoreText() {
  assert.ok(existsSync(ignorePath), ".gitleaksignore should exist at the repo root");
  return readFileSync(ignorePath, "utf8");
}

test(".gitleaksignore suppresses exactly the fake Resend fixture fingerprint", () => {
  const lines = ignoreText().split(/\r?\n/).map((l) => l.trim());
  const entries = lines.filter((l) => l && !l.startsWith("#"));
  assert.deepEqual(entries, [FP], `only the one fixture fingerprint may be ignored, got: ${entries.join(" | ")}`);
});

test(".gitleaksignore explains the entry is the fake LEAKME test fixture", () => {
  const comments = ignoreText()
    .split(/\r?\n/)
    .filter((l) => l.trim().startsWith("#"))
    .join("\n");
  assert.match(comments, /re_LEAKME_abcdef123|LEAKME/, "a comment names the fake LEAKME fixture");
});

test("fingerprinted line still holds the fake fixture and gitleaks config is not widened", () => {
  const envTest = readFileSync(join(root, "tests/acceptance/env.test.mjs"), "utf8").split(/\r?\n/);
  assert.match(envTest[135] ?? "", /RESEND_API_KEY:\s*"re_LEAKME_abcdef123"/, "line 136 is the fake fixture");
  const toml = readFileSync(join(root, ".gitleaks.toml"), "utf8");
  assert.match(toml, /useDefault\s*=\s*true/, "default rules still extended");
  assert.doesNotMatch(toml, /LEAKME|tests\/acceptance|regexes\s*=|commits\s*=/, ".gitleaks.toml must not gain fixture allowlists");
  ignoreText();
});

test(".gitleaksignore warns that a history rewrite invalidates the fingerprint", () => {
  const comments = ignoreText()
    .split(/\r?\n/)
    .filter((l) => l.trim().startsWith("#"))
    .join("\n");
  assert.match(
    comments,
    /rewrit|rebas|squash/i,
    "a # comment must say the entry stops matching if history is rewritten, rebased or squashed"
  );
});

test(".gitleaksignore has no CRLF or trailing whitespace", () => {
  const text = ignoreText();
  assert.doesNotMatch(text, /\r/, "no CRLF line endings");
  for (const line of text.split("\n")) {
    assert.doesNotMatch(line, /[ \t]+$/, `no trailing whitespace: ${JSON.stringify(line)}`);
  }
});

test(".gitleaksignore entries have no wildcards and are full commit:file:rule:line fingerprints", () => {
  const entries = ignoreText()
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.trim().startsWith("#"));
  for (const e of entries) {
    assert.doesNotMatch(e, /[*?\[\]]/, "no wildcard or glob characters");
    assert.match(e, /^[0-9a-f]{40}:[^:\s]+:[a-z0-9-]+:\d+$/, "full commit:file:rule:line fingerprint, not path-only");
  }
});
