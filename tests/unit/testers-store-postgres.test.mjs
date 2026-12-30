import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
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

const pg = await import(pathToFileURL(join(root, "src/lib/testers/postgres.ts")).href);
const { createPostgresTesterStore } = pg;
const { generateToken } = await import(pathToFileURL(join(root, "src/lib/testers/token.ts")).href);

const NOW = new Date("2026-12-02T09:00:00.000Z");
const sha = (s) => createHash("sha256").update(s).digest("hex");

/**
 * In-process emulation of the driver's SQL: matches the exported constants,
 * keeps rows in arrays and returns pg-shaped rows (Date timestamps, bigint as
 * string, jsonb as JS values, ::text dates as strings).
 */
function fakeDb(startSeq = 0) {
  const db = { seq: startSeq, testers: [], checks: [], taps: [], answers: [] };
  const calls = [];
  const d = (v) => (v === null || v === undefined ? null : new Date(v));
  const testerOut = (t) => ({ ...t, check_times: t.check_times === null ? null : { ...t.check_times } });
  const own = (checkId, testerId) => db.checks.some((c) => c.id === checkId && c.tester_id === testerId);
  const handlers = new Map([
    [pg.SQL_INSERT_TESTER, (p) => {
      db.seq++;
      const n = db.seq;
      const row = {
        id: "T" + (n < 10 ? "0" + n : String(n)),
        token_hash: p[0], timezone: p[1], start_date: p[2], safe_spot: p[3], have_to_thing: p[4],
        own_question: p[5], check_times: JSON.parse(p[6]), tone: p[7], has_adhd: p[8], takes_meds: p[9],
        person_link_hash: p[10], consent_version: p[11], consented_at: d(p[12]), is_team: p[13],
        created_at: d(p[14]), revoked_at: null,
      };
      db.testers.push(row);
      return [testerOut(row)];
    }],
    [pg.SQL_SELECT_TESTER_BY_HASH, (p) => db.testers.filter((t) => t.token_hash === p[0]).map(testerOut)],
    [pg.SQL_REVOKE_TESTER, (p) => {
      const t = db.testers.find((x) => x.id === p[0]);
      if (!t) return [];
      t.revoked_at = t.revoked_at ?? d(p[1]);
      return [{ id: t.id }];
    }],
    [pg.SQL_INSERT_CHECK, (p) => {
      if (!db.testers.some((t) => t.id === p[1])) return [];
      const row = { id: p[0], tester_id: p[1], day: p[2], slot: p[3], started_at: d(p[4]), ended_at: null, end_reason: null, device_info: p[5] };
      db.checks.push(row);
      return [{ ...row }];
    }],
    [pg.SQL_END_CHECK, (p) => {
      const c = db.checks.find((x) => x.id === p[0] && x.tester_id === p[1]);
      if (!c) return [];
      c.ended_at = d(p[2]);
      c.end_reason = p[3];
      return [{ ...c }];
    }],
    [pg.SQL_LIST_CHECKS, (p) => db.checks.filter((c) => c.tester_id === p[0]).map((c) => ({ ...c }))],
    [pg.SQL_INSERT_TAP, (p) => {
      if (!own(p[2], p[1])) return [];
      const row = { id: p[0], tester_id: p[1], check_id: p[2], t_ms: String(p[3]), created_at: d(p[4]) };
      db.taps.push(row);
      return [{ ...row }];
    }],
    [pg.SQL_LIST_TAPS, (p) => db.taps.filter((t) => t.tester_id === p[0]).map((t) => ({ ...t }))],
    [pg.SQL_LIST_TAPS_FOR_CHECK, (p) => db.taps.filter((t) => t.tester_id === p[0] && t.check_id === p[1]).map((t) => ({ ...t }))],
    [pg.SQL_INSERT_ANSWER, (p) => {
      if (!own(p[2], p[1])) return [];
      const row = { id: p[0], tester_id: p[1], check_id: p[2], question: p[3], value: JSON.parse(p[4]), created_at: d(p[5]) };
      db.answers.push(row);
      return [{ ...row }];
    }],
    [pg.SQL_LIST_ANSWERS, (p) => db.answers.filter((a) => a.tester_id === p[0]).map((a) => ({ ...a }))],
    [pg.SQL_LIST_ANSWERS_FOR_CHECK, (p) => db.answers.filter((a) => a.tester_id === p[0] && a.check_id === p[1]).map((a) => ({ ...a }))],
  ]);
  for (const k of handlers.keys()) assert.equal(typeof k, "string", "every SQL constant is exported");
  const client = {
    async query(text, params = []) {
      calls.push({ text, params });
      const h = handlers.get(text);
      if (!h) throw new Error("unexpected SQL: " + text);
      const rows = h(params);
      return { rows, rowCount: rows.length };
    },
  };
  return { db, calls, client };
}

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

async function setup(startSeq = 0) {
  const f = fakeDb(startSeq);
  const store = createPostgresTesterStore({ client: f.client, now: () => new Date(NOW) });
  const a = await store.createTester(fake());
  const b = await store.createTester(fake());
  return { ...f, store, a, b, A: store.forTester(a.tester.id), B: store.forTester(b.tester.id) };
}

test("ids are T01, T02 and only the token hash is stored or sent", async () => {
  const { store, a, b, db, calls } = await setup();
  assert.equal(a.tester.id, "T01");
  assert.equal(b.tester.id, "T02");
  assert.equal(a.tester.createdAt, NOW.toISOString());
  assert.equal(a.tester.tokenHash, sha(a.token));
  assert.ok(!JSON.stringify(db).includes(a.token), "raw token not stored");
  for (const c of calls) {
    assert.ok(!c.text.includes(a.token));
    assert.ok(!JSON.stringify(c.params).includes(a.token));
  }
  const resolved = await store.resolveToken(a.token);
  assert.ok(!JSON.stringify(resolved).includes(a.token));
});

test("the id after T99 is T100", async () => {
  const f = fakeDb(98);
  const store = createPostgresTesterStore({ client: f.client, now: () => new Date(NOW) });
  assert.equal((await store.createTester(fake())).tester.id, "T99");
  assert.equal((await store.createTester(fake())).tester.id, "T100");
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

test("malformed tokens never reach the database", async () => {
  const { store, calls } = await setup();
  const before = calls.length;
  for (const bad of ["", "bad token!", "x".repeat(257), null, 1, {}]) await store.resolveToken(bad);
  assert.equal(calls.length, before);
});

test("revoking twice keeps the first revokedAt", async () => {
  const { store, a, db } = await setup();
  await store.revokeTester(a.tester.id);
  const first = db.testers[0].revoked_at.toISOString();
  assert.equal(await store.revokeTester(a.tester.id), true);
  assert.equal(db.testers[0].revoked_at.toISOString(), first);
});

test("returned testers are copies", async () => {
  const { store, a } = await setup();
  a.tester.checkTimes.morning = "00:00";
  a.tester.isTeam = true;
  const again = await store.resolveToken(a.token);
  assert.equal(again.checkTimes.morning, "09:00");
  assert.equal(again.isTeam, false);
});

test("each tester sees only its own checks, taps and answers", async () => {
  const { A, B } = await setup();
  const ca = await A.startCheck({ day: "2026-12-02", slot: "morning", deviceInfo: "phone" });
  const cb = await B.startCheck({ day: "2026-12-02", slot: "afternoon" });
  await A.addTap(ca.id, { tMs: 100 });
  await B.addTap(cb.id, { tMs: 200 });
  await A.addAnswer(ca.id, { question: "q", value: 1 });
  await B.addAnswer(cb.id, { question: "q", value: 2 });
  assert.deepEqual((await A.listChecks()).map((c) => c.id), [ca.id]);
  assert.deepEqual((await B.listChecks()).map((c) => c.id), [cb.id]);
  assert.deepEqual((await A.listTaps()).map((t) => t.tMs), [100]);
  assert.deepEqual((await B.listTaps()).map((t) => t.tMs), [200]);
  assert.deepEqual((await A.listAnswers()).map((x) => x.value), [1]);
  assert.deepEqual((await B.listAnswers(cb.id)).map((x) => x.value), [2]);
  assert.equal(ca.deviceInfo, "phone");
  assert.equal(cb.deviceInfo, null);
});

test("endCheck on another tester's check returns null and changes nothing", async () => {
  const { A, B } = await setup();
  const cb = await B.startCheck({ day: "2026-12-02", slot: "morning" });
  assert.equal(await A.endCheck(cb.id, { endReason: "quit" }), null);
  const [mine] = await B.listChecks();
  assert.equal(mine.endedAt, null);
  assert.equal(mine.endReason, null);
});

test("addTap on another tester's check returns null and stores nothing", async () => {
  const { A, B } = await setup();
  const cb = await B.startCheck({ day: "2026-12-02", slot: "morning" });
  assert.equal(await A.addTap(cb.id, { tMs: 5 }), null);
  assert.deepEqual(await B.listTaps(cb.id), []);
  assert.deepEqual(await A.listTaps(), []);
});

test("addAnswer on another tester's check returns null and stores nothing", async () => {
  const { A, B } = await setup();
  const cb = await B.startCheck({ day: "2026-12-02", slot: "morning" });
  assert.equal(await A.addAnswer(cb.id, { question: "q", value: "x" }), null);
  assert.deepEqual(await B.listAnswers(cb.id), []);
  assert.deepEqual(await A.listAnswers(), []);
});

test("listTaps(foreignCheckId) never leaks another tester's taps", async () => {
  const { A, B } = await setup();
  const cb = await B.startCheck({ day: "2026-12-02", slot: "morning" });
  await B.addTap(cb.id, { tMs: 9 });
  assert.deepEqual(await A.listTaps(cb.id), []);
  assert.equal((await B.listTaps(cb.id)).length, 1);
});

test("listAnswers(foreignCheckId) never leaks another tester's answers", async () => {
  const { A, B } = await setup();
  const cb = await B.startCheck({ day: "2026-12-02", slot: "morning" });
  await B.addAnswer(cb.id, { question: "q", value: true });
  assert.deepEqual(await A.listAnswers(cb.id), []);
  assert.equal((await B.listAnswers(cb.id)).length, 1);
});

test("junk check ids return null/[] without querying", async () => {
  const { A, calls } = await setup();
  const before = calls.length;
  assert.equal(await A.endCheck("not-a-uuid", { endReason: "quit" }), null);
  assert.equal(await A.addTap("nope", { tMs: 1 }), null);
  assert.equal(await A.addAnswer("nope", { question: "q", value: 1 }), null);
  assert.deepEqual(await A.listTaps("nope"), []);
  assert.deepEqual(await A.listAnswers("nope"), []);
  assert.equal(calls.length, before);
});

test("endCheck sets endedAt and endReason", async () => {
  const { A } = await setup();
  const c = await A.startCheck({ day: "2026-12-02", slot: "morning" });
  const ended = await A.endCheck(c.id, { endReason: "completed" });
  assert.equal(ended.endedAt, NOW.toISOString());
  assert.equal(ended.endReason, "completed");
  assert.equal((await A.listChecks())[0].endReason, "completed");
});

test("startCheck for an unknown tester throws", async () => {
  const { store } = await setup();
  await assert.rejects(() => store.forTester("T42").startCheck({ day: "2026-12-02", slot: "morning" }), /unknown tester/);
});

test("invalid input rejects before any query", async () => {
  const { A, calls } = await setup();
  const c = await A.startCheck({ day: "2026-12-02", slot: "morning" });
  const before = calls.length;
  await assert.rejects(() => A.startCheck({ day: "2026-12-02", slot: "evening" }));
  await assert.rejects(() => A.startCheck({ day: "2/12/2026", slot: "morning" }));
  await assert.rejects(() => A.startCheck({ day: "2026-12-02", slot: "morning", deviceInfo: 5 }));
  await assert.rejects(() => A.endCheck(c.id, { endReason: "bored" }));
  await assert.rejects(() => A.addTap(c.id, { tMs: -1 }));
  await assert.rejects(() => A.addTap(c.id, { tMs: Number.POSITIVE_INFINITY }));
  await assert.rejects(() => A.addAnswer(c.id, { question: "", value: 1 }));
  await assert.rejects(() => A.addAnswer(c.id, { question: "q", value: Number.NaN }));
  await assert.rejects(() => A.addAnswer(c.id, { question: "q", value: { x: 1 } }));
  assert.equal(calls.length, before);
});

test("returned checks, taps and answers are copies", async () => {
  const { A } = await setup();
  const c = await A.startCheck({ day: "2026-12-02", slot: "morning" });
  c.slot = "afternoon";
  const t = await A.addTap(c.id, { tMs: 3 });
  t.tMs = 999;
  const x = await A.addAnswer(c.id, { question: "q", value: 1 });
  x.value = 2;
  assert.equal((await A.listChecks())[0].slot, "morning");
  assert.equal((await A.listTaps())[0].tMs, 3);
  assert.equal((await A.listAnswers())[0].value, 1);
  const l1 = await A.listChecks();
  const l2 = await A.listChecks();
  assert.notEqual(l1[0], l2[0]);
});

test("pg types map: Date to ISO, string bigint to number, jsonb values keep their type", async () => {
  const { A } = await setup();
  const c = await A.startCheck({ day: "2026-12-02", slot: "morning" });
  assert.equal(c.startedAt, NOW.toISOString());
  assert.equal(c.day, "2026-12-02");
  const tap = await A.addTap(c.id, { tMs: 1234 });
  assert.equal(tap.tMs, 1234);
  assert.equal(typeof (await A.listTaps())[0].tMs, "number");
  for (const v of [3, "3", false, true, "yes", 0]) await A.addAnswer(c.id, { question: "q", value: v });
  assert.deepEqual((await A.listAnswers(c.id)).map((x) => x.value), [3, "3", false, true, "yes", 0]);
  const keys = Object.keys((await A.listAnswers())[0]).sort();
  assert.deepEqual(keys, ["checkId", "createdAt", "id", "question", "testerId", "value"]);
  assert.deepEqual(Object.keys(tap).sort(), ["checkId", "createdAt", "id", "tMs", "testerId"]);
  assert.deepEqual(Object.keys(c).sort(), ["day", "deviceInfo", "endReason", "endedAt", "id", "slot", "startedAt", "testerId"]);
});

test("string timestamps and Date days from the driver are mapped too", async () => {
  const id = randomUUID();
  const client = {
    async query() {
      return { rows: [{ id, tester_id: "T01", day: new Date("2026-12-03T00:00:00.000Z"), slot: "morning", started_at: "2026-12-03T08:00:00+00:00", ended_at: null, end_reason: null, device_info: null }] };
    },
  };
  const store = createPostgresTesterStore({ client, now: () => new Date(NOW) });
  const [c] = await store.forTester("T01").listChecks();
  assert.equal(c.day, "2026-12-03");
  assert.equal(c.startedAt, "2026-12-03T08:00:00.000Z");
});
