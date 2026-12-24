import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const MOD = join(root, "scripts/copy-guard.mjs");

async function load() {
  assert.ok(existsSync(MOD), "scripts/copy-guard.mjs should exist");
  const mod = await import(pathToFileURL(MOD).href);
  assert.equal(typeof mod.findCopyIssues, "function", "findCopyIssues is exported");
  assert.equal(typeof mod.listCopyFiles, "function", "listCopyFiles is exported");
  return mod;
}

function mentions(issues, needle) {
  return JSON.stringify(issues).toLowerCase().includes(needle.toLowerCase());
}

test("flags banned words, 'Learn more' and '!' in JSX text and string literals", async () => {
  const { findCopyIssues } = await load();
  const cases = [
    ["export default function A() { return <h2>Get started!</h2>; }", "!"],
    ["export default function A() { return <Button href=\"/x\">Learn more</Button>; }", "learn more"],
    ["const t = \"Join the waitlist now!\";", "!"],
    ["const copy = { title: 'A seamless way to track doses' };", "seamless"],
    ["const s = `Unlock ${name} today`;", "unlock"],
    ["export const B = () => <p>We elevate care.</p>;", "elevate"],
    ["export const C = () => <p>Tools that empower parents</p>;", "empower"],
    ["const h = 'Revolutionize ADHD care';", "revolutionize"],
    ["const h = \"Cutting-edge tracking\";", "cutting-edge"],
    ["export const D = () => <span aria-label=\"A game-changer\">x</span>;", "game-changer"],
  ];
  for (const [src, needle] of cases) {
    const issues = findCopyIssues(src);
    assert.ok(Array.isArray(issues), "findCopyIssues returns an array");
    assert.ok(issues.length > 0, `expected an issue for: ${src}`);
    assert.ok(mentions(issues, needle), `issue for ${src} should mention '${needle}': ${JSON.stringify(issues)}`);
  }
});

test("ignores code: !=, !==, logical not, non-null assertions, comments, Tailwind important", async () => {
  const { findCopyIssues } = await load();
  const src = [
    '"use client";',
    'import { SITE_ROUTES } from "@/src/lib/site";',
    'const route = SITE_ROUTES.find((r) => r.path === "/about")!;',
    'const unlockState = 1;',
    '// Learn more later! seamless',
    '/* wow! empower */',
    'export function X({ a, b, c }) {',
    '  if (a != b && a !== c && !c) return null;',
    '  const [open, setOpen] = [false, (f) => f];',
    '  return (',
    '    <div className="!mt-0 p-4">',
    '      {/* Click here! */}',
    '      <button onClick={() => setOpen((o) => !o)}>Join the waitlist</button>',
    '      {a > b ? <p>Track a dose change.</p> : null}',
    '    </div>',
    '  );',
    '}',
  ].join("\n");
  const issues = findCopyIssues(src);
  assert.deepEqual(issues, [], `no copy issues expected, got ${JSON.stringify(issues)}`);
});

test("listCopyFiles covers components, src/components, src/content and app pages", async () => {
  const { listCopyFiles } = await load();
  const files = listCopyFiles(root).map((f) => f.split("\\").join("/"));
  for (const want of [
    "components/Hero.tsx",
    "components/Footer.tsx",
    "src/components/urgency/Lanes.tsx",
    "src/components/sections/ByTheNumbers.tsx",
    "src/content/privacy.tsx",
    "app/page.tsx",
    "app/about/page.tsx",
    "app/admin/waitlist/page.tsx",
  ]) {
    assert.ok(files.includes(want), `listCopyFiles should include ${want}`);
  }
  assert.ok(!files.includes("app/layout.tsx"), "layout.tsx is not a page");
  assert.ok(!files.some((f) => f.endsWith(".ts")), "only .tsx files");
});

test("repo copy has no banned words, 'Learn more' or '!'", async () => {
  const { listCopyFiles, findCopyIssues } = await load();
  const { readFileSync } = await import("node:fs");
  const hits = [];
  for (const rel of listCopyFiles(root)) {
    const issues = findCopyIssues(readFileSync(join(root, rel), "utf8"), rel);
    if (issues.length) hits.push(`${rel}: ${JSON.stringify(issues)}`);
  }
  assert.deepEqual(hits, [], `copy issues found:\n${hits.join("\n")}`);
});

test("a node:test copy guard lives in tests/unit and uses the scanner", async () => {
  const p = join(root, "tests/unit/copy-guard.test.mjs");
  assert.ok(existsSync(p), "tests/unit/copy-guard.test.mjs should exist");
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(p, "utf8");
  assert.match(src, /copy-guard\.mjs/, "unit test imports scripts/copy-guard.mjs");
  assert.match(src, /listCopyFiles/, "unit test scans the repo files");
});
