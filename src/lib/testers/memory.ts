import { randomUUID } from "node:crypto";
import { generateToken, hashToken, verifyHash } from "./token";
import type { Answer, Check, EndReason, NewTester, Slot, Tap, Tester, TesterScope, TesterStore } from "./types";

const SLOTS: readonly string[] = ["morning", "afternoon"];
const END_REASONS: readonly string[] = ["completed", "quit", "timeout"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN_LEN = 256;

function copyTester(t: Tester): Tester {
  return { ...t, checkTimes: { ...t.checkTimes } };
}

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

export function createTesterStore(opts?: { now?: () => Date }): TesterStore {
  const now = opts?.now ?? (() => new Date());
  const testers = new Map<string, Tester>();
  const checks = new Map<string, Check>();
  const taps = new Map<string, Tap>();
  const answers = new Map<string, Answer>();
  let seq = 0;

  function scope(testerId: string): TesterScope {
    /** The check with this id, only when owned by this tester. */
    const ownCheck = (checkId: string): Check | null => {
      const c = typeof checkId === "string" ? checks.get(checkId) : undefined;
      return c && c.testerId === testerId ? c : null;
    };

    return {
      testerId,
      async startCheck(input) {
        checkStart(input);
        if (!testers.has(testerId)) throw new Error("unknown tester");
        const rec: Check = {
          id: randomUUID(),
          testerId,
          day: input.day,
          slot: input.slot,
          startedAt: now().toISOString(),
          endedAt: null,
          endReason: null,
          deviceInfo: input.deviceInfo ?? null,
        };
        checks.set(rec.id, rec);
        return { ...rec };
      },
      async endCheck(checkId, input) {
        checkEnd(input);
        const c = ownCheck(checkId);
        if (!c) return null;
        c.endedAt = now().toISOString();
        c.endReason = input.endReason;
        return { ...c };
      },
      async listChecks() {
        return [...checks.values()].filter((c) => c.testerId === testerId).map((c) => ({ ...c }));
      },
      async addTap(checkId, input) {
        checkTap(input);
        if (!ownCheck(checkId)) return null;
        const rec: Tap = { id: randomUUID(), testerId, checkId, tMs: input.tMs, createdAt: now().toISOString() };
        taps.set(rec.id, rec);
        return { ...rec };
      },
      async listTaps(checkId?: string) {
        return [...taps.values()]
          .filter((t) => t.testerId === testerId && (checkId === undefined || t.checkId === checkId))
          .map((t) => ({ ...t }));
      },
      async addAnswer(checkId, input) {
        checkAnswer(input);
        if (!ownCheck(checkId)) return null;
        const rec: Answer = {
          id: randomUUID(),
          testerId,
          checkId,
          question: input.question,
          value: input.value,
          createdAt: now().toISOString(),
        };
        answers.set(rec.id, rec);
        return { ...rec };
      },
      async listAnswers(checkId?: string) {
        return [...answers.values()]
          .filter((a) => a.testerId === testerId && (checkId === undefined || a.checkId === checkId))
          .map((a) => ({ ...a }));
      },
    };
  }

  return {
    async createTester(input: NewTester) {
      const token = generateToken();
      seq++;
      const tester: Tester = {
        timezone: input.timezone,
        startDate: input.startDate,
        safeSpot: input.safeSpot,
        haveToThing: input.haveToThing,
        ownQuestion: input.ownQuestion,
        checkTimes: { morning: input.checkTimes.morning, afternoon: input.checkTimes.afternoon },
        tone: input.tone,
        hasAdhd: input.hasAdhd,
        takesMeds: input.takesMeds,
        personLinkHash: input.personLinkHash,
        consentVersion: input.consentVersion,
        consentedAt: input.consentedAt,
        isTeam: input.isTeam,
        id: `T${String(seq).padStart(2, "0")}`,
        tokenHash: hashToken(token),
        createdAt: now().toISOString(),
        revokedAt: null,
      };
      testers.set(tester.id, tester);
      return { tester: copyTester(tester), token };
    },
    async revokeTester(testerId: string) {
      const t = testers.get(testerId);
      if (!t) return false;
      if (t.revokedAt === null) t.revokedAt = now().toISOString();
      return true;
    },
    async resolveToken(token: unknown) {
      if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LEN) return null;
      if (!TOKEN_RE.test(token)) return null;
      let found: Tester | null = null;
      // Check every tester so timing doesn't depend on which one matches.
      for (const t of testers.values()) {
        if (verifyHash(token, t.tokenHash) && !found) found = t;
      }
      if (!found || found.revokedAt !== null) return null;
      return copyTester(found);
    },
    forTester(testerId: string) {
      return scope(testerId);
    },
  };
}
