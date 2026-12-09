import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function readPkg() {
  return JSON.parse(read("package.json"));
}

test("package.json declares Next 15, React 19, Tailwind v4 and the required scripts", () => {
  const pkg = readPkg();
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  assert.match(String(deps.next || ""), /15/, "next@15");
  assert.match(String(deps.react || ""), /19/, "react@19");
  assert.match(String(deps["react-dom"] || ""), /19/, "react-dom@19");
  assert.match(String(deps.tailwindcss || ""), /4/, "tailwindcss@4");
  assert.ok(deps["@tailwindcss/postcss"], "@tailwindcss/postcss");
  assert.ok(deps.typescript, "typescript");
  assert.ok(deps.eslint, "eslint");
  assert.ok(deps["eslint-config-next"], "eslint-config-next");
  const s = pkg.scripts || {};
  for (const name of ["dev", "build", "lint", "typecheck", "test"]) {
    assert.ok(s[name], `script ${name}`);
  }
  assert.match(s.build, /next build/);
  assert.match(s.typecheck, /tsc --noEmit/);
  assert.match(s["test:acceptance"] || "", /node --test/);
});

test("no component libraries or testing-library", () => {
  const pkg = readPkg();
  const names = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
  const banned = /^(@testing-library\/|@mui\/|@chakra-ui\/|@radix-ui\/|@headlessui\/|antd$|shadcn)/;
  const hits = names.filter((n) => banned.test(n));
  assert.deepEqual(hits, []);
});

test("next.config.ts is a server build with hardened options", () => {
  const src = read("next.config.ts")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.doesNotMatch(src, /output\s*:\s*["']export["']/);
  assert.doesNotMatch(src, /unoptimized/);
  assert.match(src, /poweredByHeader\s*:\s*false/);
  assert.match(src, /reactStrictMode\s*:\s*true/);
  assert.match(src, /productionBrowserSourceMaps\s*:\s*false/);
});

test("tsconfig.json is strict", () => {
  const src = read("tsconfig.json");
  assert.match(src, /"strict"\s*:\s*true/);
});

test("Tailwind v4 is wired through PostCSS and globals.css", () => {
  assert.match(read("postcss.config.mjs"), /@tailwindcss\/postcss/);
  assert.match(read("app/globals.css"), /@import\s+["']tailwindcss["']/);
  assert.match(read("app/layout.tsx"), /globals\.css/);
});

test("ESLint flat config extends next/core-web-vitals", () => {
  assert.match(read("eslint.config.mjs"), /next\/core-web-vitals/);
});

test("home page renders the Hero", () => {
  const src = read("app/page.tsx");
  assert.match(src, /import\s+Hero\s+from\s+["'][^"']*components\/Hero["']/);
  assert.match(src, /<Hero/);
});

test(".gitignore covers build output and deps", () => {
  const src = read(".gitignore");
  for (const entry of ["node_modules", ".next", "out"]) {
    assert.ok(src.split(/\r?\n/).some((l) => l.replace(/^\/|\/$/g, "").trim() === entry), `.gitignore has ${entry}`);
  }
});

test("README documents the commands and missing design docs", () => {
  const src = read("README.md");
  for (const cmd of ["npm run dev", "npm run build", "npm run lint", "npm run typecheck"]) {
    assert.ok(src.includes(cmd), `README mentions ${cmd}`);
  }
  assert.match(src, /npm (run )?test/);
  assert.match(src, /DESIGN\.md/);
});
