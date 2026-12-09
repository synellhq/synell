import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildConsentCookie,
  hasPrivacySignal,
  parseConsentChoice,
  parseConsentCookie,
  resolveConsent,
} from "../../src/lib/consent.ts";

test("parseConsentCookie matches the exact name", () => {
  assert.equal(parseConsentCookie("a=1; synell_consent=granted"), "granted");
  assert.equal(parseConsentCookie("xsynell_consent=granted"), null);
  assert.equal(parseConsentCookie("synell_consent=bogus"), null);
  assert.equal(parseConsentCookie(null), null);
});

test("GPC and DNT count as denied", () => {
  assert.equal(hasPrivacySignal(new Headers({ dnt: "1" })), true);
  assert.equal(resolveConsent(new Headers({ "sec-gpc": "1", cookie: "synell_consent=granted" })), "denied");
  assert.equal(resolveConsent(new Headers()), "unset");
});

test("parseConsentChoice rejects bad input", () => {
  assert.equal(parseConsentChoice({ consent: "granted" }).ok, true);
  assert.equal(parseConsentChoice({ consent: "granted", x: 1 }).ok, false);
  assert.equal(parseConsentChoice([]).ok, false);
  assert.equal(parseConsentChoice(null).ok, false);
});

test("buildConsentCookie attributes", () => {
  const c = buildConsentCookie("granted", { secure: false });
  assert.equal(c, "synell_consent=granted; Path=/; Max-Age=15552000; HttpOnly; SameSite=Lax");
  assert.ok(buildConsentCookie("denied", { secure: true }).endsWith("; Secure"));
});

test("COOKIE_INVENTORY is pinned to its sources and formatDuration formats", async () => {
  const { COOKIE_INVENTORY, CONSENT_COOKIE, CONSENT_MAX_AGE, formatDuration } = await import("../../src/lib/consent.ts");
  const { SESSION_TTL_SECONDS, adminCookie } = await import("../../src/lib/auth.ts");
  assert.equal(COOKIE_INVENTORY.length, 2);
  assert.equal(COOKIE_INVENTORY[0].name, CONSENT_COOKIE);
  assert.equal(COOKIE_INVENTORY[0].durationSeconds, CONSENT_MAX_AGE);
  assert.equal(COOKIE_INVENTORY[1].name, adminCookie("production").name);
  assert.equal(COOKIE_INVENTORY[1].durationSeconds, SESSION_TTL_SECONDS);
  assert.equal(formatDuration(15552000), "180 days");
  assert.equal(formatDuration(28800), "8 hours");
  assert.equal(formatDuration(3600), "1 hour");
  assert.equal(formatDuration(86400), "1 day");
  assert.equal(formatDuration(120), "2 minutes");
});
