import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const { generateToken, hashToken, verifyHash } = await import(
  pathToFileURL(join(root, "src/lib/testers/token.ts")).href
);

test("generateToken returns 24 random bytes as base64url", () => {
  const t = generateToken();
  assert.match(t, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(Buffer.from(t, "base64url").length, 24);
  assert.notEqual(generateToken(), t);
});

test("hashToken is sha256 hex", () => {
  assert.equal(hashToken("abc"), createHash("sha256").update("abc").digest("hex"));
  assert.match(hashToken(generateToken()), /^[0-9a-f]{64}$/);
});

test("verifyHash accepts the matching token only", () => {
  const t = generateToken();
  const h = hashToken(t);
  assert.equal(verifyHash(t, h), true);
  assert.equal(verifyHash(t + "x", h), false);
  assert.equal(verifyHash(generateToken(), h), false);
  assert.equal(verifyHash(h, h), false);
});

test("verifyHash never throws on bad input", () => {
  const h = hashToken("x");
  for (const tok of [null, undefined, 42, {}, [], "", "x".repeat(5000)]) {
    assert.equal(verifyHash(tok, h), tok === "x");
  }
  for (const bad of ["", "zz", "a".repeat(63), "A".repeat(64), null, 5]) {
    assert.equal(verifyHash("x", bad), false);
  }
});
