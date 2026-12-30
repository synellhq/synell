import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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

async function load(rel, exportName) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod[exportName], "function", `${rel} exports ${exportName}`);
  return mod;
}

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

const NOW = new Date("2026-12-01T08:00:00.000Z");

function fakeTester(over = {}) {
  return {
    timezone: "Europe/London",
    startDate: "2026-12-01",
    safeSpot: "kitchen table",
    haveToThing: "homework",
    ownQuestion: "Did music help today?",
    checkTimes: { morning: "08:00", afternoon: "16:00" },
    tone: "gentle",
    hasAdhd: true,
    takesMeds: false,
    personLinkHash: "a".repeat(64),
    consentVersion: "v1",
    consentedAt: "2026-11-30T10:00:00.000Z",
    isTeam: false,
    ...over,
  };
}

async function setup() {
  const { createTesterStore } = await load("src/lib/testers/memory.ts", "createTesterStore");
  const store = createTesterStore({ now: () => new Date(NOW) });
  const a = await store.createTester(fakeTester());
  const b = await store.createTester(fakeTester({ isTeam: true }));
  return { store, a, b };
}

// A refused cross-tester call either resolves null/undefined or rejects.
async function refused(fn) {
  try {
    const r = await fn();
    return r === null || r === undefined;
  } catch {
    return true;
  }
}

test("generateToken gives unique base64url tokens of at least 128 bits; hashToken is sha256 hex", async () => {
  const { generateToken, hashToken } = await load("src/lib/testers/token.ts", "generateToken");
  assert.equal(typeof hashToken, "function", "token.ts exports hashToken");
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const t = generateToken();
    assert.match(t, /^[A-Za-z0-9_-]+$/, "base64url");
    assert.ok(Buffer.from(t, "base64url").length >= 16, "at least 128 bits");
    seen.add(t);
  }
  assert.equal(seen.size, 50, "tokens are unique");
  const t = generateToken();
  assert.equal(hashToken(t), createHash("sha256").update(t).digest("hex"));
});

test("createTester gives sequential T ids, returns the token once and stores only its hash", async () => {
  const { a, b } = await setup();
  assert.equal(a.tester.id, "T01");
  assert.equal(b.tester.id, "T02");
  assert.equal(typeof a.token, "string");
  assert.equal(a.tester.tokenHash, createHash("sha256").update(a.token).digest("hex"));
  assert.ok(!JSON.stringify(a.tester).includes(a.token), "raw token is not in the tester record");
  assert.equal(a.tester.revokedAt, null);
});

test("resolveToken returns the matching tester for valid tokens", async () => {
  const { store, a, b } = await setup();
  assert.equal((await store.resolveToken(a.token))?.id, "T01");
  assert.equal((await store.resolveToken(b.token))?.id, "T02");
});

test("resolveToken returns null and never throws for bad, malformed and non-string input", async () => {
  const { store, a } = await setup();
  const { generateToken } = await load("src/lib/testers/token.ts", "generateToken");
  const bad = [generateToken(), "", null, undefined, 42, {}, [], "not a token!!", "x".repeat(5000), a.tester.tokenHash, a.token + "x", a.token.slice(1)];
  for (const input of bad) {
    const r = await store.resolveToken(input);
    assert.equal(r, null, `resolveToken(${JSON.stringify(input)?.slice(0, 40)}) should be null`);
  }
});

test("revoked tokens no longer resolve; other testers are unaffected", async () => {
  const { store, a, b } = await setup();
  await store.revokeTester(a.tester.id);
  assert.equal(await store.resolveToken(a.token), null);
  assert.equal((await store.resolveToken(b.token))?.id, "T02");
});

test("a tester scope only ever returns its own checks, taps and answers", async () => {
  const { store, a, b } = await setup();
  const A = store.forTester(a.tester.id);
  const B = store.forTester(b.tester.id);
  const ca = await A.startCheck({ day: "2026-12-01", slot: "morning", deviceInfo: "phone" });
  const cb = await B.startCheck({ day: "2026-12-01", slot: "afternoon" });
  assert.equal(ca.testerId, a.tester.id);
  assert.equal(ca.startedAt, NOW.toISOString());
  assert.equal(ca.endedAt, null);
  await A.addTap(ca.id, { tMs: 120 });
  await B.addTap(cb.id, { tMs: 50 });
  await B.addTap(cb.id, { tMs: 90 });
  await A.addAnswer(ca.id, { question: "q1", value: 3 });
  await B.addAnswer(cb.id, { question: "q1", value: 5 });

  const checks = await A.listChecks();
  assert.deepEqual(checks.map((c) => c.id), [ca.id]);
  const taps = await A.listTaps();
  assert.equal(taps.length, 1);
  assert.ok(taps.every((t) => t.testerId === a.tester.id && t.checkId === ca.id));
  const answers = await A.listAnswers();
  assert.equal(answers.length, 1);
  assert.ok(answers.every((x) => x.testerId === a.tester.id));
  assert.equal((await B.listTaps()).length, 2);
  assert.deepEqual(await A.listTaps(cb.id), [], "A cannot list taps for B's check id");
  assert.deepEqual(await A.listAnswers(cb.id), [], "A cannot list answers for B's check id");
});

test("a tester cannot write to or end another tester's check by id", async () => {
  const { store, a, b } = await setup();
  const A = store.forTester(a.tester.id);
  const B = store.forTester(b.tester.id);
  const cb = await B.startCheck({ day: "2026-12-01", slot: "morning" });
  assert.ok(await refused(() => A.addTap(cb.id, { tMs: 10 })), "addTap on B's check is refused");
  assert.ok(await refused(() => A.addAnswer(cb.id, { question: "q", value: 1 })), "addAnswer on B's check is refused");
  assert.ok(await refused(() => A.endCheck(cb.id, { endReason: "completed" })), "endCheck on B's check is refused");
  assert.equal((await B.listTaps()).length, 0);
  assert.equal((await B.listAnswers()).length, 0);
  const [bCheck] = await B.listChecks();
  assert.equal(bCheck.endedAt, null, "B's check was not ended");
  assert.equal((await A.listTaps()).length, 0);
  assert.equal((await A.listAnswers()).length, 0);
  assert.equal((await A.listChecks()).length, 0);
});

test("endCheck sets end time and reason; invalid slot is rejected; returned rows are copies", async () => {
  const { store, a } = await setup();
  const A = store.forTester(a.tester.id);
  const c = await A.startCheck({ day: "2026-12-01", slot: "morning" });
  const ended = await A.endCheck(c.id, { endReason: "completed" });
  assert.equal(ended.endReason, "completed");
  assert.equal(ended.endedAt, NOW.toISOString());
  await assert.rejects(() => A.startCheck({ day: "2026-12-01", slot: "evening" }));
  ended.testerId = "T02";
  const [stored] = await A.listChecks();
  assert.equal(stored.testerId, a.tester.id, "mutating a returned row does not change the store");
});

test("tester module stores no names, has no React and uses only node:crypto", () => {
  for (const rel of ["src/lib/testers/types.ts", "src/lib/testers/token.ts", "src/lib/testers/memory.ts"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /["']use client["']/, `${rel} has no use client`);
    assert.doesNotMatch(src, /from\s+["']react/, `${rel} imports no React`);
    for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
      assert.ok(m[1] === "node:crypto" || m[1].startsWith("./"), `${rel} imports only node:crypto or local files, got ${m[1]}`);
    }
  }
  const types = read("src/lib/testers/types.ts");
  assert.doesNotMatch(types, /\b(name|firstName|lastName|fullName|email|phone)\s*\??:/, "no name or contact fields");
});
