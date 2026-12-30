import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

export const BANNED =
  /\b(?:seamless(?:ly)?|elevate[sd]?|unlock(?:s|ed)?|empower(?:s|ed|ing)?|revolutioni[sz]e[sd]?|cutting-edge|game-changers?|learn\s+more)\b/gi;

// Say 'brain', never 'neuro'. \b keeps 'aneurysm' out.
const NEURO = /\bneuro\w*/gi;

// '<Noun phrase>, <past-participle>.' slogan headings, e.g. "Focus, measured."
const SLOGAN_HEADING =
  /^[^,.!?]+,\s*([A-Za-z]+ed|done|made|built|kept|set|shown|known|seen|taken|given|written|proven|driven|chosen|broken)\s*\.?$/i;
const HEADING_TAG = /^h[1-6]$/;

function bangMatches(text) {
  // '!' is copy unless part of '!=' or a Tailwind important modifier (token start + letter).
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "!") continue;
    if (text[i + 1] === "=") continue;
    const startsToken = i === 0 || /\s/.test(text[i - 1]);
    if (startsToken && /[A-Za-z]/.test(text[i + 1] ?? "")) continue;
    out.push("!");
  }
  return out;
}

export function findCopyIssues(source, file = "input.tsx") {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const issues = [];

  function check(node, text) {
    const pos = node.getStart(sf);
    const line = sf.getLineAndCharacterOfPosition(pos).line + 1;
    const matches = [...(text.match(BANNED) ?? []), ...(text.match(NEURO) ?? []), ...bangMatches(text)];
    for (const match of matches) {
      issues.push({ file, line, text: text.trim(), match });
    }
  }

  function headingText(node) {
    let out = "";
    function collect(n) {
      if (n.kind === ts.SyntaxKind.JsxText) {
        out += n.text;
      } else if (ts.isJsxExpression(n)) {
        const e = n.expression;
        if (e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))) out += e.text;
        return;
      } else if (ts.isJsxAttributes(n)) {
        return;
      }
      ts.forEachChild(n, collect);
    }
    for (const child of node.children) collect(child);
    return out.replace(/\s+/g, " ").trim();
  }

  function checkHeading(node) {
    const tag = node.openingElement.tagName.getText(sf);
    if (!HEADING_TAG.test(tag)) return;
    const text = headingText(node);
    const m = text.match(SLOGAN_HEADING);
    if (!m) return;
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    issues.push({ file, line, text, match: m[1] });
  }

  function visit(node) {
    const k = node.kind;
    if (k === ts.SyntaxKind.JsxElement) checkHeading(node);
    if (k === ts.SyntaxKind.StringLiteral) {
      const p = node.parent;
      const isSpecifier =
        p &&
        (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) &&
        p.moduleSpecifier === node;
      const isDirective =
        p && ts.isExpressionStatement(p) && (node.text === "use client" || node.text === "use server");
      if (!isSpecifier && !isDirective) check(node, node.text);
    } else if (
      k === ts.SyntaxKind.JsxText ||
      k === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
      k === ts.SyntaxKind.TemplateHead ||
      k === ts.SyntaxKind.TemplateMiddle ||
      k === ts.SyntaxKind.TemplateTail
    ) {
      check(node, node.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return issues;
}

function walk(root, rel, recursive, accept) {
  const out = [];
  let names;
  try {
    names = readdirSync(join(root, rel));
  } catch {
    return out;
  }
  for (const name of names) {
    const r = `${rel}/${name}`;
    let st;
    try {
      st = statSync(join(root, r));
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (recursive) out.push(...walk(root, r, recursive, accept));
    } else if (accept(name)) out.push(r);
  }
  return out;
}

export function listCopyFiles(root) {
  const tsx = (n) => n.endsWith(".tsx");
  return [
    ...walk(root, "components", false, tsx),
    ...walk(root, "src/components", true, tsx),
    ...walk(root, "src/content", false, tsx),
    ...walk(root, "app", true, (n) => n === "page.tsx"),
  ].sort();
}
