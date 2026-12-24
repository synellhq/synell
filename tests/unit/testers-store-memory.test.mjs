import { test } from "node:test";
import assert from "node:assert/strict";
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

const { createTesterStore } = await import(pathToFileURL(join(root, "src/lib/testers/memory.ts")).href);
const { generateToken } = await import(pathToFileURL(join(root, "src/lib/testers/token.ts")).href);

const NOW = new Date("2026-12-02T09:00:00.000Z");

function fake(over = {}) {
  return {
    timezone: "UTC",
    startDate: "2026-12-02",
    safeSpot: "desk",
    haveToThing: "reading",
    ownQuestion: "Slept well?",
    checkTimes: { morning: "09:00", afternoon: "15:00" },
    tone: "plain",
    hasAdhd: false,
    takesMeds: false,
    personLinkHash: null,
    consentVersion: "v1",
    consentedAt: "2026-12-01T00:00:00.000Z",
    isTeam: false,
    ...over,
  };
}

async function setup() {
  const store = createTesterStore({ now: () => new Date(NOW) });
  const a = await store.createTester(fake());
  const b = await store.createTester(fake());
  return { store, a, b, A: store.forTester(a.tester.id), B: store.forTester(b.tester.id) };
}

test("ids are T01, T02 and the raw token is never stored", async () => {
  const { store, a, b } = await setup();
  assert.equal(a.tester.id, "T01");
  assert.equal(b.tester.id, "T02");
  assert.equal(a.tester.createdAt, NOW.toISOString());
  const resolved = await store.resolveToken(a.token);
  assert.ok(!JSON.stringify(resolved).includes(a.token));
  assert.ok(!JSON.stringify(a.tester).includes(a.token));
});

test("valid tokens resolve; bad, malformed and revoked tokens give null", async () => {
  const { store, a, b } = await setup();
  assert.equal((await store.resolveToken(a.token)).id, "T01");
  for (const bad of [generateToken(), "", "  ", "bad token!", "x".repeat(257), null, 1, {}, a.tester.tokenHash]) {
    assert.equal(await store.resolveToken(bad), null);
  }
  assert.equal(await store.revokeTester(a.tester.id), true);
  assert.equal(await store.revokeTester("T99"), false);
  assert.equal(await store.resolveToken(a.token), null);
  assert.equal((await store.resolveToken(b.token)).id, "T02");
});

test("returned testers are copies", async () => {
  const { store, a } = await setup();
  a.tester.checkTimes.morning = "00:00";
  a.tester.isTeam = true;
  const t = await store.resolveToken(a.token);
  assert.equal(t.checkTimes.morning, "09:00");
  assert.equal(t.isTeam, false);
});

test("tester A never sees B's checks, taps or answers", async () => {
  const { A, B } = await setup();
  const ca = await A.startCheck({ day: "2026-12-02", slot: "morning" });
  const cb = await B.startCheck({ day: "2026-12-02", slot: "afternoon", deviceInfo: "tablet" });
  assert.equal(ca.deviceInfo, null);
  assert.equal(cb.deviceInfo, "tablet");
  await A.addTap(ca.id, { tMs: 0 });
  await B.addTap(cb.id, { tMs: 100 });
  await B.addAnswer(cb.id, { question: "mood", value: "ok" });
  assert.deepEqual((await A.listChecks()).map((c) => c.id), [ca.id]);
  assert.deepEqual((await A.listTaps()).map((t) => t.checkId), [ca.id]);
  assert.deepEqual(await A.listAnswers(), []);
  assert.deepEqual(await A.listTaps(cb.id), []);
  assert.deepEqual(await A.listAnswers(cb.id), []);
  assert.equal((await A.listTaps(ca.id)).length, 1);
});

test("A passing B's check id writes nothing and gets null", async () => {
  const { A, B } = await setup();
  const cb = await B.startCheck({ day: "2026-12-02", slot: "morning" });
  assert.equal(await A.addTap(cb.id, { tMs: 5 }), null);
  assert.equal(await A.addAnswer(cb.id, { question: "q", value: true }), null);
  assert.equal(await A.endCheck(cb.id, { endReason: "quit" }), null);
  assert.equal(await A.addTap("nope", { tMs: 5 }), null);
  assert.deepEqual(await B.listTaps(), []);
  assert.deepEqual(await B.listAnswers(), []);
  assert.equal((await B.listChecks())[0].endedAt, null);
  assert.deepEqual(await A.listTaps(), []);
});

test("validation rejects bad slot, day and tMs", async () => {
  const { A } = await setup();
  await assert.rejects(() => A.startCheck({ day: "2026-12-02", slot: "night" }));
  await assert.rejects(() => A.startCheck({ day: "12/02/2026", slot: "morning" }));
  await assert.rejects(() => A.startCheck({ day: "2026-12-2", slot: "morning" }));
  const c = await A.startCheck({ day: "2026-12-02", slot: "morning" });
  for (const tMs of [-1, Number.NaN, Infinity, "5"]) {
    await assert.rejects(() => A.addTap(c.id, { tMs }));
  }
  assert.deepEqual(await A.listTaps(), []);
});

test("endCheck records reason and time; rows are copies", async () => {
  const { A } = await setup();
  const c = await A.startCheck({ day: "2026-12-02", slot: "afternoon" });
  const ended = await A.endCheck(c.id, { endReason: "timeout" });
  assert.equal(ended.endReason, "timeout");
  assert.equal(ended.endedAt, NOW.toISOString());
  ended.endReason = "quit";
  assert.equal((await A.listChecks())[0].endReason, "timeout");
});
