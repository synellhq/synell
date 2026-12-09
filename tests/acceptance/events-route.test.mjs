import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const FILE = join(process.cwd(), "app/api/events/route.ts");

function source() {
  assert.ok(existsSync(FILE), "app/api/events/route.ts must exist");
  const raw = readFileSync(FILE, "utf8");
  // strip block and line comments so commented-out code doesn't count
  return raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function staticImports(src) {
  return [...src.matchAll(/^\s*import\s+[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
}

test("route file exists", () => {
  assert.ok(existsSync(FILE), "app/api/events/route.ts must exist");
});

test("exports runtime nodejs and dynamic force-dynamic", () => {
  const src = source();
  assert.match(src, /export\s+const\s+runtime\s*=\s*["']nodejs["']/);
  assert.match(src, /export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/);
});

test("exports only a POST handler (no GET/OPTIONS/PUT/DELETE/PATCH)", () => {
  const src = source();
  assert.match(src, /export\s+(async\s+)?function\s+POST\s*\(|export\s+const\s+POST\s*=/);
  for (const m of ["GET", "OPTIONS", "PUT", "DELETE", "PATCH", "HEAD"]) {
    assert.doesNotMatch(src, new RegExp(`export\\s+(async\\s+)?function\\s+${m}\\b|export\\s+const\\s+${m}\\b`), `must not export ${m}`);
  }
});

test("static imports are only request-guard and analytics; env and store are not imported at top level", () => {
  const src = source();
  const imports = staticImports(src);
  assert.ok(imports.some((s) => /src\/lib\/request-guard$/.test(s)), "imports guardRequest from request-guard");
  assert.ok(imports.some((s) => /src\/lib\/analytics$/.test(s)), "imports handleEvent from analytics");
  for (const s of imports) {
    assert.doesNotMatch(s, /src\/lib\/env(-schema)?$/, `no static import of env: ${s}`);
    assert.doesNotMatch(s, /src\/lib\/store(\/|$)/, `no static import of store: ${s}`);
  }
  assert.match(src, /import\s*\{[^}]*\bguardRequest\b[^}]*\}\s*from/);
  assert.match(src, /import\s*\{[^}]*\bhandleEvent\b[^}]*\}\s*from/);
});

test("env and store are loaded lazily with dynamic import()", () => {
  const src = source();
  assert.match(src, /await\s+import\(\s*["']@\/src\/lib\/env["']\s*\)/);
  assert.match(src, /await\s+import\(\s*["']@\/src\/lib\/store["']\s*\)/);
});

test("guardRequest runs first and its Response is returned before store/handleEvent", () => {
  const src = source();
  const guardCall = src.search(/guardRequest\s*\(/);
  const responseCheck = src.search(/instanceof\s+Response/);
  const storeImport = src.search(/import\(\s*["']@\/src\/lib\/store["']/);
  const handleCall = src.search(/handleEvent\s*\(/);
  assert.ok(guardCall >= 0, "guardRequest is called");
  assert.match(src, /methods\s*:\s*\[\s*["']POST["']\s*\]/, "guard allows only POST");
  assert.ok(responseCheck > guardCall, "guard result is checked with instanceof Response after the call");
  assert.ok(storeImport > responseCheck, "store is loaded only after the guard passes");
  assert.ok(handleCall > responseCheck, "handleEvent is called only after the guard passes");
});

test("handleEvent gets guarded body, store, EVENTS_DAILY_CAP, TRUST_PROXY and ANALYTICS_SALT", () => {
  const src = source();
  const idx = src.search(/handleEvent\s*\(/);
  assert.ok(idx >= 0);
  const call = src.slice(idx);
  assert.match(call, /handleEvent\s*\(\s*req\s*,\s*\w+\.body\s*,/, "passes req and the guarded body");
  assert.match(call, /store\s*:\s*await\s+getStore\s*\(\s*\)/);
  assert.match(call, /eventsCap\s*:\s*env\.EVENTS_DAILY_CAP/);
  assert.match(call, /trustProxy\s*:\s*env\.TRUST_PROXY/);
  assert.match(call, /salt\s*:\s*env\.ANALYTICS_SALT/);
});

test("route does not read the request body itself", () => {
  const src = source();
  assert.doesNotMatch(src, /req\.(json|text|formData|arrayBuffer|blob)\s*\(/);
});
