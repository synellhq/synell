import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FACTS, FACT_IDS, validateFacts } from "../../src/lib/facts.ts";

const root = process.cwd();
const FACTS_IMPORT = /from\s+["'](?:@\/src|(?:\.\.\/)+src)\/lib\/facts["']/;
const REL = /rel=["']noopener noreferrer["']/;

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

// ---------- minimal JSX text extractor ----------
function isJsxStart(s, i) {
  if (!/[A-Za-z>]/.test(s[i + 1] ?? "")) return false;
  let j = i - 1;
  while (j >= 0 && /\s/.test(s[j])) j--;
  if (j < 0) return true;
  if (/[A-Za-z0-9_$)\]]/.test(s[j])) return /(^|[^A-Za-z0-9_$])return$/.test(s.slice(Math.max(0, j - 6), j + 1));
  return true;
}

function skipString(s, i, texts) {
  const q = s[i++];
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") { i += 2; continue; }
    if (c === q) return i + 1;
    if (q === "`" && c === "$" && s[i + 1] === "{") { i = scanCode(s, i + 2, texts, true); continue; }
    i++;
  }
  return i;
}

function scanCode(s, i, texts, stopAtBrace) {
  let depth = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(s, i, texts); continue; }
    if (c === "{") { depth++; i++; continue; }
    if (c === "}") {
      if (stopAtBrace && depth === 0) return i + 1;
      depth--; i++; continue;
    }
    if (c === "<" && isJsxStart(s, i)) { i = parseElement(s, i, texts); continue; }
    i++;
  }
  return i;
}

function parseElement(s, i, texts) {
  i++;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i, texts); continue; }
    if (c === "{") { i = scanCode(s, i + 1, texts, true); continue; }
    if (c === "/" && s[i + 1] === ">") return i + 2;
    if (c === ">") { i++; break; }
    i++;
  }
  let buf = "";
  const flush = () => { if (buf.trim()) texts.push(buf); buf = ""; };
  while (i < s.length) {
    const c = s[i];
    if (c === "<" && s[i + 1] === "/") {
      flush();
      const end = s.indexOf(">", i);
      return end < 0 ? s.length : end + 1;
    }
    if (c === "<") { flush(); i = parseElement(s, i, texts); continue; }
    if (c === "{") {
      const end = scanCode(s, i + 1, texts, true);
      const inner = s.slice(i + 1, end - 1).trim();
      const lit = inner.match(/^(["'])([^"'\\]*)\1$/);
      if (lit) buf += lit[2];
      else if (inner !== "") flush();
      i = end;
      continue;
    }
    buf += c;
    i++;
  }
  flush();
  return i;
}

function decode(t) {
  return t
    .replace(/&#0*37;|&#x0*25;|&percnt;/gi, "%")
    .replace(/&#0*36;|&#x0*24;|&dollar;/gi, "$")
    .replace(/&nbsp;|&#160;/gi, " ");
}

const SAMPLE_MARKER = /\/\/\s*SAMPLE\b|\/\*+\s*SAMPLE\b/;

function findNumbers(src, allowed = new Set()) {
  if (SAMPLE_MARKER.test(src)) return [];
  const texts = [];
  scanCode(stripComments(src), 0, texts, false);
  const out = [];
  for (const raw of texts) {
    const t = decode(raw).replace(/\s+/g, " ");
    for (const m of t.matchAll(/(\d[\d,.]*)\s*%|\$\s*(\d[\d,.]*)/g)) {
      const num = (m[1] ?? m[2]).replace(/[.,]+$/, "");
      if (!allowed.has(num)) out.push(m[0].trim());
    }
  }
  return out;
}

const wrap = (jsx) => `export default function X({ xs, n, price }) {\n  return (\n${jsx}\n  );\n}\n`;

function factNumbers() {
  const set = new Set();
  for (const f of FACTS) {
    for (const m of `${f.text} ${f.label}`.matchAll(/\d[\d,.]*/g)) set.add(m[0].replace(/[.,]+$/, ""));
  }
  return set;
}

function tsxFiles(dir) {
  const out = [];
  const abs = join(root, dir);
  if (!existsSync(abs)) return out;
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) out.push(...tsxFiles(rel));
    else if (e.name.endsWith(".tsx")) out.push(rel);
  }
  return out;
}

// ---------- sources page ----------

test("sources page has the h1, intro and exactly one ordered list", () => {
  const src = stripComments(read("app/sources/page.tsx"));
  assert.match(src, FACTS_IMPORT, "imports from src/lib/facts");
  assert.equal((src.match(/<h1\b/g) || []).length, 1, "exactly one h1");
  assert.match(src, /<h1\b[^>]*>\s*Sources\s*<\/h1>/, "h1 is 'Sources'");
  assert.ok(
    src.replace(/\s+/g, " ").includes("Every number on this site comes from one of these sources."),
    "intro text present",
  );
  assert.equal((src.match(/<ol\b/g) || []).length, 1, "exactly one <ol>");
});

test("sources page maps FACTS to anchored items with citation, safe link and use", () => {
  const src = stripComments(read("app/sources/page.tsx"));
  assert.match(src, /FACTS\.map\(/, "list is generated from FACTS");
  const li = src.match(/<li\b[^>]*\bid=\{\s*(\w+)\.id\s*\}/);
  assert.ok(li, "<li id={f.id}> anchors");
  const v = li[1];
  assert.match(src, new RegExp(`\\b${v}\\.citation\\b`), "full citation");
  assert.match(src, new RegExp(`href=\\{\\s*${v}\\.url\\s*\\}`), "external link to the source");
  assert.match(src, REL, "rel=noopener noreferrer");
  assert.match(src, /What we use it for/, "'What we use it for' label");
  assert.match(src, new RegExp(`\\b${v}\\.use\\b`), "renders the use text");
  assert.doesNotMatch(src, /["'`]F\d{1,2}["'`]/, "no hard-coded fact ids");
});

test("FACTS data that drives the list is valid, unique and in F1..F14 order", () => {
  assert.deepEqual(validateFacts(FACTS), []);
  const ids = FACTS.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicate anchors");
  assert.deepEqual(ids, FACT_IDS.filter((id) => ids.includes(id)), "anchors follow FACT_IDS order");
});

// ---------- Cite ----------

test("Cite renders a superscript link to /sources#id numbered by FACTS position", () => {
  const src = stripComments(read("components/Cite.tsx"));
  assert.match(src, /export\s+default\s+function\s+Cite\b/, "default export Cite");
  assert.match(src, FACTS_IMPORT, "imports from src/lib/facts");
  assert.match(src, /<sup\b/, "superscript");
  assert.match(src, /\/sources#/, "links to /sources#id");
  assert.match(src, /FACTS\.(findIndex|indexOf)\(/, "number comes from the position in FACTS");
  assert.match(src, /\breturn\s+null\b/, "unknown id renders nothing");
});

test("Cite block mode renders 'Source: label, year' with a safe external link", () => {
  const src = stripComments(read("components/Cite.tsx"));
  assert.match(src, /\bblock\b/, "block prop");
  assert.match(src, /Source:/, "'Source:' line");
  assert.match(src, /\.label\b/, "shows the label");
  assert.match(src, /\.year\b/, "shows the year");
  assert.match(src, /href=\{\s*[\w.]+\.url\s*\}/, "external link to the source url");
  assert.match(src, /target=["']_blank["']/, "opens in a new tab");
  assert.match(src, REL, "rel=noopener noreferrer");
  assert.match(src, /text-muted/, "muted styling");
});

// ---------- number scan ----------

test("number scanner flags %/$ figures in JSX text", () => {
  const cases = [
    ["<p>About 42% of kids</p>", 1],
    ["<p>\n  It costs\n  $30 a month\n</p>", 1],
    ["<p>Up to 15&#37; better</p>", 1],
    ["<ul>{xs.map((x) => <li key={x}>Up to 30% more</li>)}</ul>", 1],
    ['<p>42{" "}%</p>', 1],
    ['<Card title="x"><span>Save $1,200</span> and 7 %</Card>', 2],
  ];
  for (const [jsx, want] of cases) {
    assert.equal(findNumbers(wrap(jsx)).length, want, `flags: ${jsx}`);
  }
});

test("number scanner ignores code, attributes, comments and expressions", () => {
  const clean = [
    'import { useState } from "react";',
    "// 40% of people",
    "/* costs $5 */",
    'const price = "$5";',
    "const tpl = `$${price} or 20%`;",
    "export default function X({ n }) {",
    "  const [v] = useState<number>(5);",
    "  return (",
    '    <div className="w-[50%] p-[2%]" style={{ width: "100%" }} data-x={`${n}%`}>',
    "      {/* 40% note */}",
    "      <p>{n}% done</p>",
    "      <p>Costs {price}</p>",
    "    </div>",
    "  );",
    "}",
    'const after = "$9 and 12%";',
  ].join("\n");
  assert.deepEqual(findNumbers(clean), []);
});

test("number scanner allows FACTS numbers and SAMPLE-marked files", () => {
  assert.deepEqual(findNumbers(wrap("<p>42% of kids</p>"), new Set(["42"])), []);
  assert.deepEqual(findNumbers(wrap("<p>Save $1,200</p>"), new Set(["1,200"])), []);
  assert.equal(findNumbers(wrap("<p>43% of kids</p>"), new Set(["42"])).length, 1);
  assert.deepEqual(findNumbers("// SAMPLE: illustrative numbers only\n" + wrap("<p>42%</p>")), []);
});

test("no %/$ figures in app/ or components/ JSX text that don't come from facts.ts", () => {
  const allowed = factNumbers();
  const files = [...tsxFiles("app"), ...tsxFiles("components")];
  assert.ok(files.length > 0, "found .tsx files");
  const problems = [];
  for (const f of files) {
    for (const hit of findNumbers(readFileSync(join(root, f), "utf8"), allowed)) problems.push(`${f}: ${hit}`);
  }
  assert.deepEqual(problems, [], `uncited figures:\n${problems.join("\n")}`);
});
