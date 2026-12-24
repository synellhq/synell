import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const ciPath = join(root, ".github/workflows/ci.yml");
const gitleaksPath = join(root, ".gitleaks.toml");
const lycheePath = join(root, "lychee.toml");

function stripComments(text) {
  return text
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
}

function readStripped(p) {
  assert.ok(existsSync(p), `${p} should exist`);
  return stripComments(readFileSync(p, "utf8"));
}

function pkg() {
  return JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
}

function idx(text, re, label) {
  const m = text.match(re);
  assert.ok(m, `ci.yml should contain ${label} (${re})`);
  return m.index;
}

test("ci.yml runs on push and pull_request with a single job", () => {
  const ci = readStripped(ciPath);
  assert.match(ci, /^on:/m, "has an on: trigger");
  assert.match(ci, /\bpush\b/, "triggers on push");
  assert.match(ci, /\bpull_request\b/, "triggers on pull_request");
  const lines = ci.split("\n");
  const j = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  assert.ok(j >= 0, "has a jobs: block");
  const jobs = [];
  for (let i = j + 1; i < lines.length; i++) {
    if (/^\S/.test(lines[i])) break;
    const m = lines[i].match(/^  ([A-Za-z0-9_-]+):\s*$/);
    if (m) jobs.push(m[1]);
  }
  assert.equal(jobs.length, 1, `exactly one job, got ${jobs.join(", ")}`);
});

test("ci.yml has checkout with full history and setup-node with npm cache", () => {
  const ci = readStripped(ciPath);
  assert.match(ci, /actions\/checkout@/);
  assert.match(ci, /fetch-depth:\s*0\b/);
  assert.match(ci, /actions\/setup-node@/);
  assert.match(ci, /cache:\s*['"]?npm['"]?/);
});

test("ci.yml runs every step in the ticket's order", () => {
  const ci = readStripped(ciPath);
  const order = [
    ["checkout", /actions\/checkout@/],
    ["setup-node", /actions\/setup-node@/],
    ["npm ci", /npm ci\b/],
    ["lint", /npm run lint\b/],
    ["typecheck", /npm run typecheck\b|npx tsc --noEmit/],
    ["test:unit", /npm run (--if-present )?test:unit\b/],
    ["acceptance tests", /tests\/acceptance\/\*\.test\.mjs/],
    ["build", /npm run build\b/],
    ["playwright install", /npx playwright install --with-deps chromium/],
    ["test:e2e", /test:e2e/],
    ["gitleaks", /uses:\s*gitleaks\/gitleaks-action@|gitleaks (detect|git)\b/],
    ["npm audit", /npm audit --audit-level=high/],
    ["start", /npm (run )?start\b|next start/],
    ["lychee", /lychee\.toml/],
  ];
  let prev = -1;
  let prevLabel = "(start of file)";
  for (const [label, re] of order) {
    const i = idx(ci, re, label);
    assert.ok(i > prev, `${label} must come after ${prevLabel}`);
    prev = i;
    prevLabel = label;
  }
});

test("ci.yml runs test:e2e safely and uploads the playwright report", () => {
  const ci = readStripped(ciPath);
  const line = ci.split("\n").find((l) => /test:e2e/.test(l));
  assert.ok(line, "has a test:e2e step");
  assert.match(line, /--if-present/, "test:e2e uses --if-present because the script doesn't exist yet");
  assert.match(ci, /actions\/upload-artifact@/);
  assert.match(ci, /playwright-report/);
});

test("ci.yml runs lychee against the local site and never ignores failures", () => {
  const ci = readStripped(ciPath);
  assert.match(ci, /lychee/);
  assert.match(ci, /--config lychee\.toml/);
  assert.match(ci, /http:\/\/localhost:3000/);
  assert.doesNotMatch(ci, /continue-on-error:\s*true/, "no step may ignore failures");
  assert.doesNotMatch(ci, /fail:\s*false/, "lychee must fail the job on broken links");
});

test(".gitleaks.toml extends the default rules and only allowlists documented placeholders", () => {
  const g = readStripped(gitleaksPath);
  assert.match(g, /\[extend\]/);
  assert.match(g, /useDefault\s*=\s*true/);
  const blocks = [...g.matchAll(/paths\s*=\s*\[([\s\S]*?)\]\s*(\n|$)/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 1, "has an allowlist paths array");
  const paths = [];
  for (const b of blocks) {
    for (const m of b.matchAll(/'''([\s\S]*?)'''|"((?:[^"\\]|\\.)*)"|'([^']*)'/g)) {
      paths.push(m[1] ?? m[2] ?? m[3]);
    }
  }
  assert.ok(paths.length >= 1, "allowlist has at least one path");
  assert.ok(paths.some((p) => /env\\*\.example/.test(p)), `.env.example is allowlisted: ${paths.join(" | ")}`);
  for (const p of paths) {
    assert.match(p, /env\\*\.example|docs\/ENV\\*\.md/, `only documented placeholders may be allowlisted, got ${p}`);
  }
  assert.doesNotMatch(g, /^\s*commits\s*=/m, "no commit allowlist");
});

test("lychee.toml retries, accepts 429 and keeps internal links checked", () => {
  const l = readStripped(lycheePath);
  const retries = l.match(/^\s*max_retries\s*=\s*(\d+)/m);
  assert.ok(retries && Number(retries[1]) >= 1, "max_retries >= 1");
  assert.match(l, /^\s*retry_wait_time\s*=\s*\d+/m);
  const accept = l.match(/^\s*accept\s*=\s*(\[[\s\S]*?\]|"[^"]*")/m);
  assert.ok(accept, "has an accept setting");
  assert.match(accept[1], /429/, "429 is accepted");
  assert.match(accept[1], /200/, "200 is accepted");
  assert.doesNotMatch(accept[1], /404/, "404 must not be accepted");
  assert.doesNotMatch(l, /localhost|127\.0\.0\.1/, "internal links are never excluded");
  assert.doesNotMatch(l, /exclude_(loopback|private|all_private)\s*=\s*true/, "loopback/private must stay checked");
});

test("package.json adds start and check:links without other changes", () => {
  const p = pkg();
  const s = p.scripts || {};
  assert.match(String(s.start || ""), /^next start\b/, "start runs next start");
  const c = String(s["check:links"] || "");
  assert.match(c, /\blychee\b/, "check:links runs lychee");
  assert.match(c, /--config lychee\.toml/);
  assert.match(c, /http:\/\/localhost:3000/);
  assert.equal(s["test:unit"], "node --test 'tests/unit/*.test.mjs'");
  assert.equal(s.build, "next build");
  assert.equal(s.lint, "eslint .");
  assert.equal(s.typecheck, "tsc --noEmit");
  assert.deepEqual(Object.keys(p.dependencies || {}).sort(), ["next", "postgres", "react", "react-dom"]);
  assert.ok(!Object.keys(p.devDependencies || {}).some((d) => /playwright|lychee|gitleaks/.test(d)), "no new tool dependencies");
});
