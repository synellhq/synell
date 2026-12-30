import { randomUUID } from "node:crypto";
import { generateToken, hashToken, verifyHash } from "./token";
import type { Answer, Check, EndReason, NewTester, Slot, Tap, Tester, TesterScope, TesterStore } from "./types";

/** Minimal driver surface; index.ts adapts postgres.js to it, tests pass a fake. */
export type QueryClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query(text: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>;
};

type Row = Record<string, unknown>;

const SLOTS: readonly string[] = ["morning", "afternoon"];
const END_REASONS: readonly string[] = ["completed", "quit", "timeout"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN_LEN = 256;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkStart(input: { day: string; slot: Slot; deviceInfo?: string }): void {
  if (!SLOTS.includes(input?.slot)) throw new Error("invalid slot");
  if (typeof input.day !== "string" || !DAY_RE.test(input.day)) throw new Error("invalid day");
  const device: unknown = input.deviceInfo;
  if (device !== undefined && typeof device !== "string") throw new Error("invalid device info");
}

function checkEnd(input: { endReason: EndReason }): void {
  if (!END_REASONS.includes(input?.endReason)) throw new Error("invalid end reason");
}

function checkTap(input: { tMs: number }): void {
  const t: unknown = input?.tMs;
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0) throw new Error("invalid tMs");
}

function checkAnswer(input: { question: string; value: string | number | boolean }): void {
  if (typeof input?.question !== "string" || input.question.length === 0) throw new Error("invalid question");
  const v: unknown = input.value;
  const ok = typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
  if (!ok) throw new Error("invalid answer value");
}

function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

// ---- SQL ----------------------------------------------------------------

const TESTER_COLS = `id, token_hash, timezone, start_date::text as start_date, safe_spot, have_to_thing,
  own_question, check_times, tone, has_adhd, takes_meds, person_link_hash, consent_version,
  consented_at, is_team, created_at, revoked_at`;

const CHECK_COLS = `id, tester_id, day::text as day, slot, started_at, ended_at, end_reason, device_info`;

const TAP_COLS = `id, tester_id, check_id, t_ms, created_at`;

const ANSWER_COLS = `id, tester_id, check_id, question, value, created_at`;

/** Id comes from testers_seq: 'T' + at least two digits (T01 .. T99, T100 ..). */
export const SQL_INSERT_TESTER = `insert into testers (id, token_hash, timezone, start_date, safe_spot, have_to_thing,
  own_question, check_times, tone, has_adhd, takes_meds, person_link_hash, consent_version, consented_at,
  is_team, created_at)
select 'T' || case when s.n < 10 then '0' || s.n::text else s.n::text end,
  $1::text, $2::text, $3::date, $4::text, $5::text, $6::text, $7::jsonb, $8::text, $9::boolean, $10::boolean,
  $11::text, $12::text, $13::timestamptz, $14::boolean, $15::timestamptz
from (select nextval('testers_seq') as n) s
returning ${TESTER_COLS}`;

export const SQL_SELECT_TESTER_BY_HASH = `select ${TESTER_COLS} from testers where token_hash = $1`;

export const SQL_REVOKE_TESTER = `update testers set revoked_at = coalesce(revoked_at, $2::timestamptz) where id = $1 returning id`;

export const SQL_INSERT_CHECK = `insert into checks (id, tester_id, day, slot, started_at, device_info)
select $1::uuid, $2::text, $3::date, $4::text, $5::timestamptz, $6::text
where exists (select 1 from testers where id = $2::text)
returning ${CHECK_COLS}`;

export const SQL_END_CHECK = `update checks set ended_at = $3::timestamptz, end_reason = $4
where id = $1::uuid and tester_id = $2
returning ${CHECK_COLS}`;

export const SQL_LIST_CHECKS = `select ${CHECK_COLS} from checks where tester_id = $1 order by started_at, id`;

export const SQL_INSERT_TAP = `insert into taps (id, tester_id, check_id, t_ms, created_at)
select $1::uuid, $2::text, $3::uuid, $4::bigint, $5::timestamptz
where exists (select 1 from checks where id = $3::uuid and tester_id = $2::text)
returning ${TAP_COLS}`;

export const SQL_LIST_TAPS = `select ${TAP_COLS} from taps where tester_id = $1 order by created_at, id`;

export const SQL_LIST_TAPS_FOR_CHECK = `select ${TAP_COLS} from taps where tester_id = $1 and check_id = $2::uuid order by created_at, id`;

export const SQL_INSERT_ANSWER = `insert into answers (id, tester_id, check_id, question, value, created_at)
select $1::uuid, $2::text, $3::uuid, $4::text, $5::jsonb, $6::timestamptz
where exists (select 1 from checks where id = $3::uuid and tester_id = $2::text)
returning ${ANSWER_COLS}`;

export const SQL_LIST_ANSWERS = `select ${ANSWER_COLS} from answers where tester_id = $1 order by created_at, id`;

export const SQL_LIST_ANSWERS_FOR_CHECK = `select ${ANSWER_COLS} from answers where tester_id = $1 and check_id = $2::uuid order by created_at, id`;

// ---- row mapping --------------------------------------------------------

function ts(v: unknown): string {
  return new Date(v as string | number | Date).toISOString();
}

function tsOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : ts(v);
}

function day(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}

function strOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}

function mapTester(r: Row): Tester {
  const ct = (r.check_times ?? {}) as { morning?: unknown; afternoon?: unknown };
  return {
    timezone: r.timezone as string,
    startDate: day(r.start_date),
    safeSpot: r.safe_spot as string,
    haveToThing: r.have_to_thing as string,
    ownQuestion: r.own_question as string,
    checkTimes: { morning: ct.morning as string, afternoon: ct.afternoon as string },
    tone: r.tone as string,
    hasAdhd: r.has_adhd as boolean,
    takesMeds: r.takes_meds as boolean,
    personLinkHash: strOrNull(r.person_link_hash),
    consentVersion: r.consent_version as string,
    consentedAt: ts(r.consented_at),
    isTeam: r.is_team === true,
    id: String(r.id),
    tokenHash: String(r.token_hash),
    createdAt: ts(r.created_at),
    revokedAt: tsOrNull(r.revoked_at),
  };
}

function mapCheck(r: Row): Check {
  return {
    id: String(r.id),
    testerId: String(r.tester_id),
    day: day(r.day),
    slot: r.slot as Slot,
    startedAt: ts(r.started_at),
    endedAt: tsOrNull(r.ended_at),
    endReason: (r.end_reason ?? null) as EndReason | null,
    deviceInfo: strOrNull(r.device_info),
  };
}

function mapTap(r: Row): Tap {
  return {
    id: String(r.id),
    testerId: String(r.tester_id),
    checkId: String(r.check_id),
    tMs: Number(r.t_ms),
    createdAt: ts(r.created_at),
  };
}

function mapAnswer(r: Row): Answer {
  return {
    id: String(r.id),
    testerId: String(r.tester_id),
    checkId: String(r.check_id),
    question: String(r.question),
    value: r.value as string | number | boolean,
    createdAt: ts(r.created_at),
  };
}

function isFkError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23503";
}

// ---- store --------------------------------------------------------------

export function createPostgresTesterStore(opts: { client: QueryClient; now?: () => Date }): TesterStore {
  const { client } = opts;
  const now = opts.now ?? (() => new Date());

  async function rows(text: string, params: unknown[]): Promise<Row[]> {
    const res = await client.query(text, params);
    return Array.isArray(res?.rows) ? (res.rows as Row[]) : [];
  }

  function scope(testerId: string): TesterScope {
    return {
      testerId,
      async startCheck(input) {
        checkStart(input);
        let got: Row[];
        try {
          got = await rows(SQL_INSERT_CHECK, [
            randomUUID(),
            testerId,
            input.day,
            input.slot,
            now().toISOString(),
            input.deviceInfo ?? null,
          ]);
        } catch (err) {
          if (isFkError(err)) throw new Error("unknown tester");
          throw err;
        }
        if (got.length === 0) throw new Error("unknown tester");
        return mapCheck(got[0]);
      },
      async endCheck(checkId, input) {
        checkEnd(input);
        if (!isUuid(checkId)) return null;
        const got = await rows(SQL_END_CHECK, [checkId, testerId, now().toISOString(), input.endReason]);
        return got.length > 0 ? mapCheck(got[0]) : null;
      },
      async listChecks() {
        return (await rows(SQL_LIST_CHECKS, [testerId])).map(mapCheck);
      },
      async addTap(checkId, input) {
        checkTap(input);
        if (!isUuid(checkId)) return null;
        const got = await rows(SQL_INSERT_TAP, [
          randomUUID(),
          testerId,
          checkId,
          Math.round(input.tMs),
          now().toISOString(),
        ]);
        return got.length > 0 ? mapTap(got[0]) : null;
      },
      async listTaps(checkId?: string) {
        if (checkId === undefined) return (await rows(SQL_LIST_TAPS, [testerId])).map(mapTap);
        if (!isUuid(checkId)) return [];
        return (await rows(SQL_LIST_TAPS_FOR_CHECK, [testerId, checkId])).map(mapTap);
      },
      async addAnswer(checkId, input) {
        checkAnswer(input);
        if (!isUuid(checkId)) return null;
        const got = await rows(SQL_INSERT_ANSWER, [
          randomUUID(),
          testerId,
          checkId,
          input.question,
          JSON.stringify(input.value),
          now().toISOString(),
        ]);
        return got.length > 0 ? mapAnswer(got[0]) : null;
      },
      async listAnswers(checkId?: string) {
        if (checkId === undefined) return (await rows(SQL_LIST_ANSWERS, [testerId])).map(mapAnswer);
        if (!isUuid(checkId)) return [];
        return (await rows(SQL_LIST_ANSWERS_FOR_CHECK, [testerId, checkId])).map(mapAnswer);
      },
    };
  }

  return {
    async createTester(input: NewTester) {
      const token = generateToken();
      const got = await rows(SQL_INSERT_TESTER, [
        hashToken(token),
        input.timezone,
        input.startDate,
        input.safeSpot,
        input.haveToThing,
        input.ownQuestion,
        JSON.stringify({ morning: input.checkTimes.morning, afternoon: input.checkTimes.afternoon }),
        input.tone,
        input.hasAdhd,
        input.takesMeds,
        input.personLinkHash,
        input.consentVersion,
        input.consentedAt,
        input.isTeam,
        now().toISOString(),
      ]);
      if (got.length === 0) throw new Error("tester insert returned no row");
      return { tester: mapTester(got[0]), token };
    },
    async revokeTester(testerId: string) {
      if (typeof testerId !== "string" || testerId.length === 0) return false;
      const res = await client.query(SQL_REVOKE_TESTER, [testerId, now().toISOString()]);
      const n = Array.isArray(res?.rows) ? res.rows.length : 0;
      return n > 0 || (res?.rowCount ?? 0) > 0;
    },
    async resolveToken(token: unknown) {
      if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LEN) return null;
      if (!TOKEN_RE.test(token)) return null;
      const got = await rows(SQL_SELECT_TESTER_BY_HASH, [hashToken(token)]);
      let found: Row | null = null;
      for (const r of got) {
        if (verifyHash(token, String(r.token_hash)) && !found) found = r;
      }
      if (!found || (found.revoked_at !== null && found.revoked_at !== undefined)) return null;
      return mapTester(found);
    },
    forTester(testerId: string) {
      return scope(testerId);
    },
  };
}
