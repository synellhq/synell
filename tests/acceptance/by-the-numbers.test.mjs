import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const COMP = "src/components/sections/ByTheNumbers.tsx";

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

function textOf(html) {
  return html.replace(/<[^>]*>/g, " ").replace(/[{}"'`]/g, "").replace(/\s+/g, " ").trim();
}

const comp = () => stripComments(read(COMP));

function good(id, extra = {}) {
  return {
    id,
    text: "Fixture statement for testing only.",
    label: "Fixture",
    citation: "Fixture A. Test citation.",
    url: "https://example.org/" + id,
    year: 2020,
    use: "Used only in tests.",
    ...extra,
  };
}

test("facts.ts: Fact has an optional figure field that validateFacts checks", async () => {
  const src = read("src/lib/facts.ts");
  assert.match(src, /\bfigure\?\s*:\s*string\b/, "Fact has figure?: string");
  const mod = await import(pathToFileURL(join(root, "src/lib/facts.ts")).href);
  assert.deepEqual(mod.validateFacts([good("F1", { figure: "12%" })]), [], "valid figure accepted");
  assert.deepEqual(mod.validateFacts([good("F1")]), [], "figure stays optional");
  assert.ok(mod.validateFacts([good("F1", { figure: "  " })]).length > 0, "blank figure rejected");
  assert.ok(mod.validateFacts([good("F1", { figure: 42 })]).length > 0, "non-string figure rejected");
  assert.deepEqual(mod.validateFacts(mod.FACTS), [], "shipped FACTS still valid");
});

test("ByTheNumbers is a static server Section with one h2 'ADHD by the numbers'", () => {
  const src = comp();
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.doesNotMatch(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer|LayoutEffect)\s*\(/, "no hooks");
  assert.doesNotMatch(src, /requestAnimationFrame|setInterval|setTimeout|\banimate-/, "no animated counters");
  assert.match(src, /export\s+default\s+function\s+ByTheNumbers\b/, "default export ByTheNumbers");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/components\/Section|(?:\.\.\/)+components\/Section)["']/, "uses Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*by-the-numbers/, "Section id='by-the-numbers'");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const h2s = src.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  assert.equal(textOf(h2s[0].replace(/^<h2\b[^>]*>/, "").replace(/<\/h2>$/, "")), "ADHD by the numbers");
  assert.doesNotMatch(src, /<h[4-6]\b/, "headings step one level");
});

test("figures come from facts.ts via getFact in order F1, F6, F4, F11, never retyped", () => {
  const src = comp();
  assert.match(src, /import\s*\{[^}]*\bgetFact\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/facts|(?:\.\.\/)+lib\/facts|(?:\.\.\/)+src\/lib\/facts)["']/, "imports getFact");
  assert.match(src, /getFact\(/, "calls getFact");
  const pos = ["F1", "F6", "F4", "F11"].map((id) => src.search(new RegExp(`["'\`]${id}["'\`]`)));
  for (const [i, p] of pos.entries()) assert.ok(p >= 0, `${["F1", "F6", "F4", "F11"][i]} referenced`);
  assert.ok(pos[0] < pos[1] && pos[1] < pos[2] && pos[2] < pos[3], "order F1 (lead), F6, F4, F11");
  assert.match(src, /\.figure\b/, "renders fact.figure");
  assert.match(src, /\.text\b/, "renders fact.text as the sentence");
  const raw = read(COMP);
  assert.doesNotMatch(raw, /13\.8|15\.5|38\s*-\s*42|5 months|million/i, "no retyped figures");
  const noClasses = raw.replace(/className=("[^"]*"|\{`[^`]*`\})/g, "");
  assert.doesNotMatch(noClasses, /\d\s*%/, "no hard-coded percentages");
  assert.doesNotMatch(raw, /from\s+["'][^"']*\/Cite["']/, "source line written inline, not via Cite");
});

test("each figure has a muted source line with a safe external link", () => {
  const src = comp();
  assert.match(src, /\.label\b/, "shows the source label");
  assert.match(src, /\.year\b/, "shows the source year");
  assert.match(src, /href=\{\s*[\w.?]+\.url\s*\}/, "links to fact.url");
  assert.match(src, /target=["']_blank["']/, "opens in a new tab");
  assert.match(src, /rel=["']noopener noreferrer["']/, "rel=noopener noreferrer");
  assert.match(src, /\btext-muted\b/, "muted source line");
  assert.doesNotMatch(src, /Learn more/i, "no 'Learn more'");
});

test("closing line and 'See the sources' link to /sources", () => {
  const src = comp();
  assert.ok(textOf(src).includes("Getting the dose right matters. Synell measures it."), "closing line present");
  assert.match(src, /<(a|Link)\b[^>]*href=["'{`]*\/sources["'}`]*[^>]*>\s*See the sources\s*<\/(a|Link)>/, "'See the sources' links to /sources");
});

test("editorial 7/5 layout with tabular numerals, thin ink-12% rules, no cards or icons", () => {
  const src = comp();
  assert.match(src, /\bgrid\b/, "grid layout");
  assert.match(src, /(?:^|[\s"'`])(?:\w+:)?col-span-7\b/, "7-column lead");
  assert.match(src, /(?:^|[\s"'`])(?:\w+:)?col-span-5\b/, "5-column stack");
  assert.match(src, /\btabular-nums\b/, "tabular numerals");
  assert.match(src, /\bborder-(t|b|y)\b/, "thin rules between items");
  assert.match(src, /\b(border-border|border-ink\/12)\b/, "rules use ink at 12%");
  assert.match(src, /\btext-ink\b/, "figures set in ink");
  assert.doesNotMatch(src, /<svg\b|<img\b|next\/image|lucide|heroicons/i, "no icons or images");
  assert.doesNotMatch(src, /\brounded(-\S+)?\b|\bshadow(-\S+)?\b|\bbg-card\b/, "no cards");
  assert.doesNotMatch(src, /gradient/i, "no gradients");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex");
  assert.doesNotMatch(src, /\b(rgba?|hsla?|oklch)\(/i, "no raw colour functions");
  assert.doesNotMatch(src, /\b(text|bg|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "no default Tailwind colours");
});

test("app/page.tsx renders <ByTheNumbers /> between <ForParents /> and <Interviews />", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+ByTheNumbers\s+from\s+["'](?:@\/|(?:\.\.\/)+)src\/components\/sections\/ByTheNumbers["']/, "imports ByTheNumbers");
  const par = src.search(/<ForParents\b/);
  const btn = src.search(/<ByTheNumbers\b/);
  const iv = src.search(/<Interviews\b/);
  assert.ok(par >= 0 && iv >= 0, "ForParents and Interviews still rendered");
  assert.ok(btn > par && iv > btn, "order: ForParents, ByTheNumbers, Interviews");
  assert.equal(src.slice(par, btn).replace(/<ForParents\b[^>]*\/>/, "").trim(), "", "nothing between ForParents and ByTheNumbers");
  assert.equal(src.slice(btn, iv).replace(/<ByTheNumbers\b[^>]*\/>/, "").trim(), "", "nothing between ByTheNumbers and Interviews");
});
