import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = process.cwd();

for (const k of [
  "STORAGE_DRIVER", "DATABASE_URL", "TESTERS_OPEN", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY", "EMAIL_FROM", "ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "EMAIL_DAILY_CAP",
  "SIGNUP_DAILY_CAP", "EVENTS_DAILY_CAP", "TRUST_PROXY", "CONTACT_EMAIL", "ANALYTICS_SALT",
]) {
  delete process.env[k];
}
process.env.NODE_ENV = "test";
process.env.SITE_URL = "https://synell.example";

const ROOT_URL = pathToFileURL(root + "/").href;
const HOOK_SRC = `
import { registerHooks } from "node:module";
const ROOT = ${JSON.stringify(ROOT_URL)};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    let spec = specifier;
    if (spec.startsWith("@/")) spec = new URL(spec.slice(2), ROOT).href;
    const rel = spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("file:");
    if (rel && !/\\.[a-z]+$/i.test(spec)) {
      for (const s of [spec + ".ts", spec + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(spec, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

async function load(rel, exportName) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod[exportName], "function", `${rel} exports ${exportName}`);
  return mod;
}

const NOW = new Date("2026-12-01T08:00:00.000Z");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const TOKEN = "tok_" + "Ab9-".repeat(8);

function fakeClient(rowsFor) {
  const calls = [];
  return {
    calls,
    client: {
      async query(text, params) {
        const p = Array.isArray(params) ? params : [];
        calls.push({ text: String(text), params: p });
        const rows = typeof rowsFor === "function" ? rowsFor(String(text), p) : rowsFor;
        return { rows, rowCount: rows.length };
      },
    },
  };
}

async function pgStore(rowsFor) {
  const { createPostgresTesterStore } = await load("src/lib/testers/postgres.ts", "createPostgresTesterStore");
  const f = fakeClient(rowsFor);
  const store = createPostgresTesterStore({ client: f.client, now: () => new Date(NOW) });
  return { store, calls: f.calls };
}

function newTester(over = {}) {
  return {
    timezone: "Europe/London",
    startDate: "2026-12-01",
    safeSpot: "kitchen table",
    haveToThing: "homework",
    ownQuestion: "Did music help?",
    checkTimes: { morning: "08:00", afternoon: "16:00" },
    tone: "gentle",
    hasAdhd: true,
    takesMeds: false,
    personLinkHash: null,
    consentVersion: "v1",
    consentedAt: "2026-11-30T10:00:00.000Z",
    isTeam: false,
    ...over,
  };
}

function testerRow(over = {}) {
  return {
    id: "T07",
    token_hash: sha(TOKEN),
    timezone: "Europe/London",
    start_date: "2026-12-01",
    safe_spot: "kitchen table",
    have_to_thing: "homework",
    own_question: "Did music help?",
    check_times: { morning: "08:00", afternoon: "16:00" },
    tone: "gentle",
    has_adhd: true,
    takes_meds: false,
    person_link_hash: null,
    consent_version: "v1",
    consented_at: new Date("2026-11-30T10:00:00.000Z"),
    is_team: false,
    created_at: new Date(NOW),
    revoked_at: null,
    ...over,
  };
}

async function refused(fn) {
  try {
    const r = await fn();
    return r === null || r === undefined;
  } catch {
    return true;
  }
}

function assertScoped(calls, testerId) {
  for (const c of calls) {
    assert.match(c.text, /tester_id/i, `query is scoped by tester_id: ${c.text}`);
    assert.ok(c.params.includes(testerId), `query params include ${testerId}: ${c.text}`);
  }
}

const C1 = "11111111-1111-4111-8111-111111111111";
const C9 = "99999999-9999-4999-8999-999999999999";
const FOREIGN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("TESTERS_OPEN parses strictly and defaults to false", async () => {
  const { parseEnv } = await load("src/lib/env-schema.ts", "parseEnv");
  assert.equal(parseEnv({ NODE_ENV: "development" }).env.TESTERS_OPEN, false, "unset gives false");
  for (const [v, want] of [["true", true], ["1", true], [" TRUE ", true], ["false", false], ["0", false], ["", false]]) {
    assert.equal(parseEnv({ NODE_ENV: "development", TESTERS_OPEN: v }).env.TESTERS_OPEN, want, `TESTERS_OPEN=${JSON.stringify(v)}`);
  }
  let err;
  try {
    parseEnv({ NODE_ENV: "development", TESTERS_OPEN: "yes-please-QZX" });
  } catch (e) {
    err = e;
  }
  assert.ok(err instanceof Error, "junk TESTERS_OPEN throws");
  assert.ok(err.message.includes("TESTERS_OPEN"), err.message);
  assert.ok(!err.message.includes("QZX"), "error does not echo the value");
});

test("env-schema KEYS and docs/ENV.md cover TESTERS_OPEN", () => {
  const src = read("src/lib/env-schema.ts");
  const keys = src.match(/const\s+KEYS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(keys && /["']TESTERS_OPEN["']/.test(keys[1]), "KEYS lists TESTERS_OPEN");
  const doc = read("docs/ENV.md");
  const rows = doc.split(/\r?\n/).filter((l) => l.trim().startsWith("|"));
  assert.ok(rows.some((r) => r.includes("TESTERS_OPEN") && /false/.test(r)), "table row for TESTERS_OPEN with default false");
  const m = doc.match(/```dotenv[^\n]*\n([\s\S]*?)```/);
  assert.ok(m, "dotenv template block");
  assert.match(m[1], /^#?\s*TESTERS_OPEN=/m, "template line for TESTERS_OPEN");
});

test("no new dependencies: the existing postgres client is reused", () => {
  const p = JSON.parse(read("package.json"));
  assert.deepEqual(Object.keys(p.dependencies || {}).sort(), ["next", "postgres", "react", "react-dom"]);
  assert.equal(p.devDependencies?.["@types/pg"], undefined, "no @types/pg");
});

test("migration creates the five tester tables, scoped by tester_id", () => {
  const sql = read("db/migrations/0003_testers.sql").toLowerCase();
  const chunks = sql.split(/create\s+table\s+/);
  const body = (name) => {
    const re = new RegExp(`^(if\\s+not\\s+exists\\s+)?(public\\.)?"?${name}"?(\\s|\\()`);
    const c = chunks.find((x) => re.test(x));
    assert.ok(c, `create table ${name}`);
    return c;
  };
  const testers = body("testers");
  assert.match(testers, /token_hash/, "testers.token_hash");
  assert.match(testers, /unique/, "token_hash is unique");
  assert.doesNotMatch(testers, /\btoken\s+(text|varchar|char)/, "no raw token column");
  assert.match(testers, /revoked_at/);
  for (const t of ["checks", "taps", "answers", "answer_access_log"]) {
    const b = body(t);
    assert.match(b, /tester_id/, `${t}.tester_id`);
    assert.match(b, /references\s+(public\.)?"?testers"?/, `${t} references testers`);
  }
  for (const t of ["taps", "answers"]) {
    const b = body(t);
    assert.match(b, /check_id/, `${t}.check_id`);
    assert.match(b, /references\s+(public\.)?"?checks"?/, `${t} references checks`);
  }
  assert.match(body("answers"), /value\s+jsonb/, "answers.value is jsonb");
  assert.match(sql, /timestamptz|timestamp with time zone/);
  assert.doesNotMatch(sql, /row\s+level\s+security|\banon\b|service_role/, "plain Postgres");
});

test("the postgres client is imported lazily and the tester modules never read process.env", () => {
  const pg = read("src/lib/testers/postgres.ts");
  const idx = read("src/lib/testers/index.ts");
  for (const [rel, src] of [["postgres.ts", pg], ["index.ts", idx]]) {
    assert.doesNotMatch(src, /^\s*import\s+(?!type\b)[^;]*?from\s*["'](pg|postgres)["']/m, `${rel} has no static driver import`);
    assert.doesNotMatch(src, /require\(\s*["'](pg|postgres)["']\s*\)/, `${rel} does not require a driver`);
    assert.doesNotMatch(src, /["']pg["']/, `${rel} does not use the pg package`);
    assert.doesNotMatch(src, /process\.env/, `${rel} reads config only via env.ts`);
  }
  assert.match(pg + idx, /import\(\s*["']postgres["']\s*\)/, "postgres is loaded with a dynamic import");
});

test("createTester sends only the token hash and maps the returned row", async () => {
  const { store, calls } = await pgStore((text, params) => {
    const h = params.find((p) => typeof p === "string" && /^[0-9a-f]{64}$/.test(p));
    return [testerRow({ token_hash: h ?? "0".repeat(64) })];
  });
  const { tester, token } = await store.createTester(newTester());
  assert.equal(typeof token, "string");
  assert.equal(tester.id, "T07", "id comes from the database row");
  assert.equal(tester.tokenHash, sha(token));
  assert.equal(tester.createdAt, NOW.toISOString(), "timestamptz Date becomes an ISO string");
  assert.equal(tester.consentedAt, "2026-11-30T10:00:00.000Z");
  assert.equal(tester.revokedAt, null);
  assert.equal(tester.startDate, "2026-12-01");
  assert.deepEqual(tester.checkTimes, { morning: "08:00", afternoon: "16:00" });
  assert.equal(tester.hasAdhd, true);
  assert.equal(tester.isTeam, false);
  assert.ok(calls.length >= 1, "the driver inserted the tester");
  for (const c of calls) {
    assert.ok(!c.text.includes(token), "raw token never in SQL text");
    assert.ok(!JSON.stringify(c.params).includes(token), "raw token never in params");
  }
  assert.ok(calls.some((c) => c.params.includes(sha(token))), "the hash is sent");
});

test("resolveToken rejects malformed input without querying", async () => {
  const { store, calls } = await pgStore([testerRow()]);
  for (const input of ["", null, undefined, 42, {}, [], "not a token!!", "x".repeat(5000)]) {
    assert.equal(await store.resolveToken(input), null, `resolveToken(${JSON.stringify(input)?.slice(0, 30)})`);
  }
  assert.equal(calls.length, 0, "malformed tokens never reach the database");
});

test("resolveToken verifies the hash in JS and skips revoked rows", async () => {
  const ok = await pgStore([testerRow()]);
  const t = await ok.store.resolveToken(TOKEN);
  assert.equal(t?.id, "T07");
  assert.equal(t.createdAt, NOW.toISOString());
  assert.ok(ok.calls.some((c) => c.params.includes(sha(TOKEN))), "looked up by sha256 hash");
  assert.ok(!ok.calls.some((c) => c.text.includes(TOKEN)), "token not interpolated into SQL");

  const mismatch = await pgStore([testerRow({ token_hash: sha("someone-else") })]);
  assert.equal(await mismatch.store.resolveToken(TOKEN), null, "row whose hash does not verify is ignored");

  const revoked = await pgStore([testerRow({ revoked_at: new Date("2026-12-01T09:00:00.000Z") })]);
  assert.equal(await revoked.store.resolveToken(TOKEN), null, "revoked tester does not resolve");

  const none = await pgStore([]);
  assert.equal(await none.store.resolveToken(TOKEN), null);
});

test("revokeTester returns whether a tester matched", async () => {
  const hit = await pgStore([{ id: "T07" }]);
  assert.equal(await hit.store.revokeTester("T07"), true);
  assert.ok(hit.calls.some((c) => c.params.includes("T07")));
  const miss = await pgStore([]);
  assert.equal(await miss.store.revokeTester("T99"), false);
});

test("scope reads map pg types and every query is scoped by tester_id", async () => {
  const checkRows = [
    { id: C1, tester_id: "T01", day: "2026-12-01", slot: "morning", started_at: new Date(NOW), ended_at: null, end_reason: null, device_info: "phone" },
    { id: C9, tester_id: "T01", day: "2026-12-02", slot: "afternoon", started_at: new Date(NOW), ended_at: new Date("2026-12-01T08:01:00.000Z"), end_reason: "completed", device_info: null },
  ];
  const c = await pgStore(checkRows);
  const checks = await c.store.forTester("T01").listChecks();
  assert.deepEqual(checks, [
    { id: C1, testerId: "T01", day: "2026-12-01", slot: "morning", startedAt: NOW.toISOString(), endedAt: null, endReason: null, deviceInfo: "phone" },
    { id: C9, testerId: "T01", day: "2026-12-02", slot: "afternoon", startedAt: NOW.toISOString(), endedAt: "2026-12-01T08:01:00.000Z", endReason: "completed", deviceInfo: null },
  ]);
  assert.ok(c.calls.length > 0);
  assertScoped(c.calls, "T01");

  const t = await pgStore([{ id: "p1", tester_id: "T01", check_id: C1, t_ms: "120", created_at: new Date(NOW) }]);
  const taps = await t.store.forTester("T01").listTaps(C1);
  assert.deepEqual(taps, [{ id: "p1", testerId: "T01", checkId: C1, tMs: 120, createdAt: NOW.toISOString() }]);
  assert.equal(typeof taps[0].tMs, "number", "bigint string becomes a number");
  assert.ok(t.calls.length > 0);
  assertScoped(t.calls, "T01");

  const mk = (id, value) => ({ id, tester_id: "T01", check_id: C1, question: "q", value, created_at: new Date(NOW) });
  const a = await pgStore([mk("a1", 3), mk("a2", "3"), mk("a3", false), mk("a4", "yes")]);
  const answers = await a.store.forTester("T01").listAnswers();
  assert.deepEqual(answers.map((x) => x.value), [3, "3", false, "yes"], "jsonb values keep their types");
  assert.equal(answers[0].createdAt, NOW.toISOString());
  assert.equal(answers[0].testerId, "T01");
  assert.ok(a.calls.length > 0);
  assertScoped(a.calls, "T01");
});

test("scope writes map the returned row and stay scoped", async () => {
  const s = await pgStore([{ id: C9, tester_id: "T01", day: "2026-12-01", slot: "morning", started_at: new Date(NOW), ended_at: null, end_reason: null, device_info: null }]);
  const check = await s.store.forTester("T01").startCheck({ day: "2026-12-01", slot: "morning" });
  assert.equal(check.id, C9);
  assert.equal(check.testerId, "T01");
  assert.equal(check.startedAt, NOW.toISOString());
  assert.ok(s.calls.length > 0);
  assertScoped(s.calls, "T01");

  const t = await pgStore([{ id: "p9", tester_id: "T01", check_id: C9, t_ms: "45", created_at: new Date(NOW) }]);
  const tap = await t.store.forTester("T01").addTap(C9, { tMs: 45 });
  assert.equal(tap?.tMs, 45);
  assert.equal(tap.createdAt, NOW.toISOString());
  assertScoped(t.calls, "T01");

  const a = await pgStore([{ id: "a9", tester_id: "T01", check_id: C9, question: "q", value: true, created_at: new Date(NOW) }]);
  const ans = await a.store.forTester("T01").addAnswer(C9, { question: "q", value: true });
  assert.equal(ans?.value, true);
  assertScoped(a.calls, "T01");
});

test("another tester's check id is refused and never interpolated into SQL", async () => {
  const { store, calls } = await pgStore([]);
  const A = store.forTester("T01");
  assert.ok(await refused(() => A.endCheck(FOREIGN, { endReason: "completed" })), "endCheck refused");
  assert.ok(await refused(() => A.addTap(FOREIGN, { tMs: 10 })), "addTap refused");
  assert.ok(await refused(() => A.addAnswer(FOREIGN, { question: "q", value: 1 })), "addAnswer refused");
  assert.deepEqual(await A.listTaps(FOREIGN), []);
  assert.deepEqual(await A.listAnswers(FOREIGN), []);
  assertScoped(calls, "T01");
  for (const c of calls) assert.ok(!c.text.includes(FOREIGN), `check id is a parameter, not SQL text: ${c.text}`);
});

test("invalid scope input is rejected before any query", async () => {
  const { store, calls } = await pgStore([]);
  const A = store.forTester("T01");
  await assert.rejects(() => A.startCheck({ day: "2026-12-01", slot: "evening" }));
  await assert.rejects(() => A.startCheck({ day: "12/01/2026", slot: "morning" }));
  await assert.rejects(() => A.endCheck(C1, { endReason: "bored" }));
  await assert.rejects(() => A.addTap(C1, { tMs: -1 }));
  await assert.rejects(() => A.addAnswer(C1, { question: "q", value: Number.NaN }));
  await assert.rejects(() => A.addAnswer(C1, { question: "", value: 1 }));
  assert.equal(calls.length, 0, "validation happens before the database");
});

test("getTesterStore caches one store and falls back to memory without postgres", async () => {
  const mod = await load("src/lib/testers/index.ts", "getTesterStore");
  const p1 = mod.getTesterStore();
  const p2 = mod.getTesterStore();
  assert.equal(p1, p2, "the same cached promise is returned");
  const s1 = await p1;
  assert.equal(s1, await p2);
  const { tester, token } = await s1.createTester(newTester());
  assert.equal((await s1.resolveToken(token))?.id, tester.id);
});

test("unit tests for the postgres driver exist and pass", () => {
  const rel = "tests/unit/testers-store-postgres.test.mjs";
  const src = read(rel);
  assert.match(src, /from\s+["']node:test["']/);
  assert.match(src, /createPostgresTesterStore/);
  assert.doesNotMatch(src, /from\s+["'](pg|postgres)["']/, "no real database client in unit tests");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", rel], { cwd: root, env, encoding: "utf8", timeout: 120_000 });
  assert.equal(r.status, 0, `unit tests should pass:\n${r.stdout}\n${r.stderr}`);
  const m = r.stdout.match(/(?:# |\u2139 )pass (\d+)/);
  assert.ok(m && Number(m[1]) >= 8, `at least 8 passing unit tests:\n${r.stdout}`);
  assert.match(r.stdout, /(?:# |\u2139 )fail 0/);
});
