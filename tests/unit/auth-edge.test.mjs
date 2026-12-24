import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as nodeModule from "node:module";

const root = process.cwd();

const ROOT_URL = pathToFileURL(root + "/").href;
const HOOK_SRC = `
import { registerHooks } from "node:module";
const ROOT = ${JSON.stringify(ROOT_URL)};
function tryExt(spec, context, nextResolve, exts) {
  for (const e of exts) {
    try { return nextResolve(spec + e, context); } catch {}
  }
  return null;
}
const TS_EXTS = ["", ".ts", ".tsx", "/index.ts"];
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const r = tryExt(new URL(specifier.slice(2), ROOT).href, context, nextResolve, TS_EXTS);
      if (r) return r;
    }
    const noExt = !/\\.[a-z]+$/i.test(specifier);
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && noExt) {
      const r = tryExt(specifier, context, nextResolve, TS_EXTS);
      if (r) return r;
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
assert.equal(typeof nodeModule.registerHooks, "function");

const auth = await import(pathToFileURL(join(root, "src/lib/auth.ts")).href);
const edge = await import(pathToFileURL(join(root, "src/lib/auth-edge.ts")).href);

const SECRET = "unit-session-secret-placeholder-0123456789abcdef";
const NOW = Date.parse("2026-12-09T12:00:00.000Z");

test("adminCookieName matches adminCookie", () => {
  for (const nodeEnv of ["production", "development", "test"]) {
    assert.equal(edge.adminCookieName(nodeEnv), auth.adminCookie(nodeEnv).name);
  }
});

test("a valid token verifies with the same claims as verifySession", async () => {
  const token = auth.signSession(SECRET, NOW);
  const claims = await edge.verifySessionEdge(token, SECRET, NOW);
  assert.ok(claims);
  assert.equal(claims.role, "admin");
  assert.deepEqual(claims, auth.verifySession(token, SECRET, NOW));
});

test("tampered tokens are rejected", async () => {
  const token = auth.signSession(SECRET, NOW);
  const [p, s] = token.split(".");
  for (const c of ["A", "B", "Q", "w"]) {
    const sig = s.slice(0, -1) + c;
    if (sig === s) continue;
    assert.equal(await edge.verifySessionEdge(`${p}.${sig}`, SECRET, NOW), null, `last char ${c}`);
  }
  const forged = Buffer.from(JSON.stringify({ iat: 1, exp: 2, role: "admin", id: "x" })).toString("base64url");
  assert.equal(await edge.verifySessionEdge(`${forged}.${s}`, SECRET, NOW), null, "swapped payload");
  assert.equal(await edge.verifySessionEdge(token + "x", SECRET, NOW), null, "extra char");
});

test("wrong secret, expired and future tokens are rejected", async () => {
  const token = auth.signSession(SECRET, NOW);
  assert.equal(await edge.verifySessionEdge(token, SECRET + "x", NOW), null);
  assert.equal(await edge.verifySessionEdge(token, "", NOW), null);
  assert.equal(await edge.verifySessionEdge(token, SECRET, NOW + 8 * 3600 * 1000), null);
  assert.equal(await edge.verifySessionEdge(token, SECRET, NOW - 61 * 1000), null);
});

test("non-string and malformed tokens return null without throwing", async () => {
  for (const bad of [undefined, null, 42, {}, "", "a.b.c", "nodot", ".", "a.", ".b", "!!.??"]) {
    assert.equal(await edge.verifySessionEdge(bad, SECRET, NOW), null, `rejects ${JSON.stringify(bad)}`);
  }
});
