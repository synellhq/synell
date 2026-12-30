import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

const H1 = "Brain data your doctor can use.";
const SUB =
  "Starting with ADHD medication. A 60-second daily check turns into a one-page Dose Report you bring to your prescriber.";
const HOME_TITLE = "Synell — Brain data your doctor can use";
const OLD = /ADHD medication, measured|guesswork\. Synell gives it data/i;

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const norm = (s) => s.replace(/\s+/g, " ");

async function guard() {
  const p = join(root, "scripts/copy-guard.mjs");
  assert.ok(existsSync(p), "scripts/copy-guard.mjs should exist");
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod.findCopyIssues, "function", "findCopyIssues is exported");
  assert.equal(typeof mod.listCopyFiles, "function", "listCopyFiles is exported");
  return mod;
}

function mentions(issues, needle) {
  return JSON.stringify(issues).toLowerCase().includes(needle.toLowerCase());
}

test("Hero h1 and subline are the exact brain-data copy and keep the guardrails", () => {
  const hero = stripComments(read("components/Hero.tsx"));
  const m = hero.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(m, "h1 is in Hero.tsx");
  const text = m[1].replace(/<[^>]*>/g, " ").replace(/[{}"'`]/g, "").replace(/\s+/g, " ").trim();
  assert.equal(text, H1, "exact h1");
  assert.ok(norm(hero).includes(SUB), "exact subline in Hero.tsx");
  assert.doesNotMatch(hero, OLD, "old slogan and old subline are gone");
  assert.doesNotMatch(hero, /neuro/i, "uses 'brain', never 'neuro'");
  assert.match(hero, /prescriber decides/i, "prescriber guardrail kept");
  assert.match(hero, /\btracks\b|shows patterns/i, "tracks / shows patterns wording kept");
});

test("home title and description match the new hero in layout, page and SITE_ROUTES", () => {
  const site = norm(stripComments(read("src/lib/site.ts")));
  assert.ok(site.includes(`${H1} ${SUB}`), "'/' description is the h1 followed by the subline");
  assert.doesNotMatch(site, OLD, "old one-liner removed from site.ts");

  const layout = norm(stripComments(read("app/layout.tsx")));
  assert.ok(layout.includes(`default: "${HOME_TITLE}"`), "layout default title");
  assert.ok(layout.includes(`"${HOME_TITLE}"`), "layout social title");
  assert.doesNotMatch(layout, OLD, "layout has no old slogan");
  assert.doesNotMatch(layout, /^\s*import\s[^;]*["']@\/src\/lib\/env["']/m, "no top-level env import");

  const page = norm(stripComments(read("app/page.tsx")));
  assert.ok(page.includes(`"${HOME_TITLE}"`), "home page title");
  assert.doesNotMatch(page, OLD, "page has no old slogan");
});

test("home OG image text and alt use the new h1", () => {
  const src = norm(stripComments(read("app/opengraph-image.tsx")));
  const alt = src.match(/export\s+const\s+alt\s*=\s*["'`]([^"'`]*)["'`]/);
  assert.ok(alt, "alt is a string literal");
  assert.ok(alt[1].includes(H1), `alt includes the h1: ${alt[1]}`);
  assert.doesNotMatch(src, OLD, "no old slogan in OG route");
  const i = src.search(/\brenderOg\s*\(/);
  assert.ok(i >= 0, "calls renderOg");
  assert.ok(src.slice(i).includes(H1), "renderOg is called with the h1 as the image text");
  assert.match(src.slice(i), /variant\s*:\s*["']home["']/, "keeps the home variant");
});

test("copy guard flags 'neuro' words case-insensitively but not unrelated words", async () => {
  const { findCopyIssues } = await guard();
  const flagged = [
    ['const t = "Neurological insight for families";', "neurological"],
    ["export const A = () => <p>For neurodivergent teens</p>;", "neurodivergent"],
    ["export const A = () => <p>NEURO data for parents</p>;", "neuro"],
    ["const s = `neuro ${x} check`;", "neuro"],
    ["export const A = () => <span aria-label=\"Neuro-friendly report\">x</span>;", "neuro"],
  ];
  for (const [src, needle] of flagged) {
    const issues = findCopyIssues(src);
    assert.ok(issues.length > 0, `expected an issue for: ${src}`);
    assert.ok(mentions(issues, needle), `issue should mention '${needle}': ${JSON.stringify(issues)}`);
  }
  for (const src of [
    "export const A = () => <p>An aneurysm is a different thing.</p>;",
    "export const A = () => <p>Brain data for families</p>;",
    'import x from "neuro-lib";',
  ]) {
    assert.deepEqual(findCopyIssues(src), [], `no issue expected for: ${src}`);
  }
});

test("copy guard flags '<Noun phrase>, <past-participle>.' headings in h1-h6", async () => {
  const { findCopyIssues } = await guard();
  const flagged = [
    ["export const A = () => <h1>ADHD medication, measured</h1>;", "measured"],
    ["export const A = () => <h2>Focus, tracked.</h2>;", "tracked"],
    ['export const A = () => <h3 className="x">Dosing, simplified.</h3>;', "simplified"],
    ["export const A = () => <h4>Homework, done.</h4>;", "done"],
    ['export const A = () => (\n  <h2 className="text-3xl">\n    Doses,\n    compared.\n  </h2>\n);', "compared"],
    ['export const A = () => <h2>{"Focus"}, measured.</h2>;', "measured"],
    ["export const A = () => <h2>Focus, <em>charted</em>.</h2>;", "charted"],
    ["export const A = () => <h2>Every dose&apos;s data, logged.</h2>;", "logged"],
  ];
  for (const [src, needle] of flagged) {
    const issues = findCopyIssues(src);
    assert.ok(issues.length > 0, `expected a slogan-heading issue for: ${src}`);
    assert.ok(mentions(issues, needle), `issue should mention '${needle}': ${JSON.stringify(issues)}`);
  }
});

test("copy guard does not flag plain headings, non-headings or the new hero copy", async () => {
  const { findCopyIssues } = await guard();
  for (const src of [
    "export const A = () => <h2>Dose changes today</h2>;",
    "export const A = () => <h3>Mood, appetite and sleep</h3>;",
    "export const A = () => <h2>Before, during and after</h2>;",
    "export const A = () => <h2>What we&apos;re building</h2>;",
    `export const A = () => <h1>${H1}</h1>;`,
    `export const A = () => <p>${SUB}</p>;`,
    "export const A = () => <p>Your focus, measured.</p>;",
    "export const A = ({ name }) => <h3>{name}</h3>;",
  ]) {
    assert.deepEqual(findCopyIssues(src), [], `no issue expected for: ${src}`);
  }
  assert.deepEqual(findCopyIssues(read("components/Hero.tsx"), "components/Hero.tsx"), [], "Hero passes the guard");
});

test("repo copy passes the extended guard and BRAND.md guardrails still hold", async () => {
  const { listCopyFiles, findCopyIssues } = await guard();
  const hits = [];
  for (const rel of listCopyFiles(root)) {
    const issues = findCopyIssues(read(rel), rel);
    if (issues.length) hits.push(`${rel}: ${JSON.stringify(issues)}`);
  }
  assert.deepEqual(hits, [], `copy issues found:\n${hits.join("\n")}`);
  const footer = read("components/Footer.tsx");
  assert.match(footer, /prescriber decides/i, "footer keeps 'prescriber decides'");
  assert.match(footer, /Not a diagnosis or dosing tool/, "footer keeps no diagnosis / no dosing");
  assert.match(footer, /Not clinically validated yet\./, "'Not clinically validated yet.' stays on one line");
  assert.ok(read("components/FocusChart.tsx").includes("Sample data"), "sample data stays labelled");
});
