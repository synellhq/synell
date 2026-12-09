import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as nodeModule from "node:module";

const root = process.cwd();
const ORIGIN = "https://synell.example";

for (const k of [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "EMAIL_DAILY_CAP",
  "SIGNUP_DAILY_CAP",
  "EVENTS_DAILY_CAP",
  "TRUST_PROXY",
]) {
  delete process.env[k];
}
process.env.NODE_ENV = "test";
process.env.SITE_URL = ORIGIN;
process.env.STORAGE_DRIVER = "memory";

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
    const bareSubpath = /^(?:@[^/]+\\/)?[^./@][^/]*\\/.+/.test(specifier) && noExt && !specifier.startsWith("node:");
    if (bareSubpath) {
      const r = tryExt(specifier, context, nextResolve, ["", ".js", "/index.js"]);
      if (r) return r;
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
assert.equal(typeof nodeModule.registerHooks, "function");

async function loadTs(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

const caps = await loadTs("src/lib/caps.ts");
const rl = await loadTs("src/lib/rate-limit.ts");
const validation = await loadTs("src/lib/validation.ts");
const { createMemoryStore } = await loadTs("src/lib/store/memory.ts");

async function loadEmail() {
  const mod = await loadTs("src/lib/email/index.ts");
  for (const fn of ["createEmailSender", "sendConfirmation", "maskEmail"]) {
    assert.equal(typeof mod[fn], "function", `email/index.ts exports ${fn}`);
  }
  return mod;
}

async function loadTemplates() {
  const mod = await loadTs("src/lib/email/templates.ts");
  assert.equal(typeof mod.confirmationEmail, "function", "templates.ts exports confirmationEmail");
  return mod;
}

const FROM = "Synell <hello@synell.example>";
const NOW = new Date("2026-12-09T10:00:00Z");
const WL_SUBJECT = "You're on the Synell waitlist";
const IV_SUBJECT = "Thanks for offering a 20-minute interview";
const FOOTER = "Reply 'remove' and we delete your details.";
const BRAND_HEX = new Set(["F7F7F5", "16181D", "1F7A5C", "D6EADF", "6B6F76", "FFFFFF"]);

function mockFetch(status = 200, body = { id: "email_1" }) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  fn.calls = calls;
  return fn;
}

function mockSender(impl) {
  const sent = [];
  return {
    sent,
    send(msg) {
      sent.push(msg);
      if (impl) return impl(msg);
      return Promise.resolve();
    },
  };
}

function decode(s) {
  return String(s)
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ");
}

function plain(s) {
  return String(s).replace(/[‘’]/g, "'").replace(/\s+/g, " ");
}

const flush = () => new Promise((r) => setImmediate(r));

let ipSeq = 0;
function nextIp() {
  ipSeq += 1;
  return `198.18.0.${ipSeq}`;
}
function req(path) {
  return new Request(ORIGIN + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      "x-synell-request": "1",
      "x-forwarded-for": nextIp(),
    },
  });
}
function formDeps(store, email) {
  return {
    store,
    signupCap: 1000,
    trustProxy: true,
    ipSalt: "email-acceptance-salt",
    requestId: "req-email-1",
    log: () => {},
    email,
  };
}

beforeEach(() => {
  caps.__resetCaps();
  rl.__resetRateLimits();
});

test("no key (missing, empty or blank): console sender logs subject and masked address, fetch is never called", async () => {
  const { createEmailSender } = await loadEmail();
  const realFetch = globalThis.fetch;
  let globalCalls = 0;
  globalThis.fetch = async () => {
    globalCalls += 1;
    return new Response("{}");
  };
  try {
    for (const apiKey of [undefined, "", "   "]) {
      const f = mockFetch();
      const logs = [];
      const sender = createEmailSender({ apiKey, from: FROM, fetchImpl: f, log: (...a) => logs.push(a.map(String).join(" ")) });
      await sender.send({ to: "sam.parent@example.com", subject: WL_SUBJECT, text: "t", html: "<p>t</p>" });
      assert.equal(f.calls.length, 0, `fetchImpl not called for apiKey ${JSON.stringify(apiKey)}`);
      const out = logs.join("\n");
      assert.ok(
        out.includes(`email skipped (RESEND_API_KEY not set): ${WL_SUBJECT} → s***@example.com`),
        `console log line, got: ${out}`,
      );
      assert.ok(!out.includes("sam.parent@"), "full address is never logged");
    }
    assert.equal(globalCalls, 0, "global fetch never called without a key");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("maskEmail keeps the first character and the domain only", async () => {
  const { maskEmail } = await loadEmail();
  assert.equal(maskEmail("sam.parent@example.com"), "s***@example.com");
  assert.equal(maskEmail("not-an-address"), "***");
});

test("key set: one POST to the Resend API with Bearer auth, the right JSON and a timeout signal", async () => {
  const { createEmailSender } = await loadEmail();
  const f = mockFetch(200);
  const sender = createEmailSender({ apiKey: "re_test_placeholder", from: FROM, fetchImpl: f });
  const msg = { to: "sam@example.com", subject: "Subject line", text: "Plain body", html: "<p>Html body</p>" };
  await sender.send(msg);
  assert.equal(f.calls.length, 1, "fetch called once");
  const { url, init } = f.calls[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(String(init.method).toUpperCase(), "POST");
  const h = new Headers(init.headers);
  assert.equal(h.get("authorization"), "Bearer re_test_placeholder");
  assert.match(h.get("content-type") ?? "", /application\/json/);
  const body = JSON.parse(init.body);
  assert.equal(body.from, FROM);
  assert.deepEqual([].concat(body.to), ["sam@example.com"]);
  assert.equal(body.subject, msg.subject);
  assert.equal(body.text, msg.text);
  assert.equal(body.html, msg.html);
  assert.ok(init.signal instanceof AbortSignal, "request carries an abort signal for the 10s timeout");
});

test("key set: a 4xx from Resend is not retried and the key never leaks in an error", async () => {
  const { createEmailSender } = await loadEmail();
  const f = mockFetch(422, { message: "invalid" });
  const sender = createEmailSender({ apiKey: "re_test_placeholder", from: FROM, fetchImpl: f });
  try {
    await sender.send({ to: "sam@example.com", subject: "S", text: "T", html: "<p>H</p>" });
  } catch (err) {
    assert.ok(!String(err && err.message).includes("re_test_placeholder"), "error message has no key");
  }
  assert.equal(f.calls.length, 1, "no retry on 4xx");
});

test("sendConfirmation: sends once, then the daily cap blocks further sends", async () => {
  const { sendConfirmation } = await loadEmail();
  const s = mockSender();
  const first = await sendConfirmation("waitlist", { email: "a@example.com" }, { sender: s, cap: 1, now: NOW });
  assert.equal(first, true);
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].to, "a@example.com");
  assert.equal(s.sent[0].subject, WL_SUBJECT);
  assert.equal(typeof s.sent[0].text, "string");
  assert.equal(typeof s.sent[0].html, "string");
  const second = await sendConfirmation("waitlist", { email: "b@example.com" }, { sender: s, cap: 1, now: NOW });
  assert.equal(second, false);
  assert.equal(s.sent.length, 1, "cap reached: sender not called");

  caps.__resetCaps();
  const z = mockSender();
  await sendConfirmation("interview", { name: "Sam", email: "z@example.com" }, { sender: z, cap: 0, now: NOW });
  assert.equal(z.sent.length, 0, "cap 0 sends nothing");
});

test("sendConfirmation: the same address within 24h is skipped (normalised); after 24h it sends again", async () => {
  const { sendConfirmation } = await loadEmail();
  const s = mockSender();
  await sendConfirmation("waitlist", { email: "dup@example.com" }, { sender: s, cap: 100, now: NOW });
  await sendConfirmation("waitlist", { email: " DUP@Example.com " }, { sender: s, cap: 100, now: new Date(NOW.getTime() + 60_000) });
  assert.equal(s.sent.length, 1, "duplicate within 24h skipped");
  await sendConfirmation("waitlist", { email: "dup@example.com" }, { sender: s, cap: 100, now: new Date(NOW.getTime() + 25 * 3600_000) });
  assert.equal(s.sent.length, 2, "sends again after 24h");
});

test("sendConfirmation never throws or rejects, even when the sender throws or rejects", async () => {
  const { sendConfirmation } = await loadEmail();
  const rejecting = mockSender(() => Promise.reject(new Error("network down")));
  await assert.doesNotReject(sendConfirmation("waitlist", { email: "r@example.com" }, { sender: rejecting, cap: 10, now: NOW, log: () => {} }));
  const throwing = mockSender(() => {
    throw new Error("sync boom");
  });
  await assert.doesNotReject(sendConfirmation("interview", { name: "Sam", email: "t@example.com" }, { sender: throwing, cap: 10, now: NOW, log: () => {} }));
});

test("templates: exact subjects without '!', body lines, footer, and only BRAND.md colours", async () => {
  const { confirmationEmail } = await loadTemplates();
  const wl = confirmationEmail("waitlist", { email: "a@example.com" });
  const iv = confirmationEmail("interview", { name: "Sam", email: "a@example.com" });
  assert.equal(wl.subject, WL_SUBJECT);
  assert.equal(iv.subject, IV_SUBJECT);
  for (const [label, m] of [["waitlist", wl], ["interview", iv]]) {
    assert.ok(!m.subject.includes("!"), `${label} subject has no exclamation mark`);
    assert.ok(m.text.trim().length > 0 && m.html.trim().length > 0, `${label} has text and html`);
    assert.ok(plain(m.text).includes(FOOTER), `${label} text footer`);
    assert.ok(decode(m.html).includes(FOOTER), `${label} html footer`);
    assert.match(plain(m.text), /because you/i, `${label} says why you got this`);
    assert.match(decode(m.html), /because you/i, `${label} html says why you got this`);
    for (const hex of m.html.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []) {
      assert.ok(BRAND_HEX.has(hex.slice(1).toUpperCase()), `${label} html colour ${hex} is a BRAND.md colour`);
    }
    assert.doesNotMatch(m.html, /gradient/i, `${label} has no gradients`);
  }
  assert.ok(plain(wl.text).includes("We'll email you once when Synell opens."), "waitlist line");
  assert.match(plain(iv.text), /pick a time/i, "interview: we'll reply to pick a time");
  assert.match(plain(iv.text), /(don't|do not) send health details/i, "interview: no health details by email");
});

test("templates escape every interpolated value (a <script> name, quotes, &) and handle a missing name", async () => {
  const { confirmationEmail } = await loadTemplates();
  const name = `<script>alert("x")</script> & 'q'`;
  const iv = confirmationEmail("interview", { name, email: "a@example.com" });
  assert.doesNotMatch(iv.html, /<script/i, "no raw script tag in html");
  assert.ok(iv.html.includes(validation.escapeHtml(name)), "name is rendered through escapeHtml");
  for (const data of [{ name: "", email: "a@example.com" }, { email: "a@example.com" }]) {
    const m = confirmationEmail("interview", data);
    for (const part of [m.subject, m.text, m.html]) {
      assert.doesNotMatch(part, /undefined|null/, `no undefined/null for ${JSON.stringify(data)}`);
    }
  }
});

test("src/lib/email/* reads no env and imports no React", () => {
  for (const f of ["index.ts", "resend.ts", "console.ts", "templates.ts"]) {
    const src = read(`src/lib/email/${f}`);
    assert.doesNotMatch(src, /process\.env/, `${f} does not read process.env`);
    assert.doesNotMatch(src, /from\s+["'][^"']*\/env["']/, `${f} does not import env`);
    assert.doesNotMatch(src, /from\s+["']react["']/, `${f} does not import React`);
  }
});

test("forms: confirmation is sent after a save, never for honeypots, and never blocks or fails the response", async () => {
  const { handleWaitlist, handleInterview } = await loadTs("src/lib/forms.ts");
  const store = createMemoryStore();

  const s = mockSender();
  const res = await handleWaitlist(req("/api/waitlist"), { email: "wl.mail@example.com" }, formDeps(store, { sender: s, cap: 10 }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  await flush();
  await flush();
  assert.equal(s.sent.length, 1, "waitlist confirmation sent");
  assert.equal(s.sent[0].to, "wl.mail@example.com");
  assert.equal(s.sent[0].subject, WL_SUBJECT);

  const bot = mockSender();
  await handleWaitlist(req("/api/waitlist"), { email: "bot.mail@example.com", company: "Acme" }, formDeps(store, { sender: bot, cap: 10 }));
  await flush();
  await flush();
  assert.equal(bot.sent.length, 0, "honeypot sends no email");

  const ivs = mockSender();
  const iv = await handleInterview(
    req("/api/interview"),
    { name: "Sam Parent", email: "iv.mail@example.com", role: "parent", ageRange: "under-12", consentToContact: true },
    formDeps(store, { sender: ivs, cap: 10 }),
  );
  assert.equal(iv.status, 200);
  await flush();
  await flush();
  assert.equal(ivs.sent.length, 1, "interview confirmation sent");
  assert.equal(ivs.sent[0].subject, IV_SUBJECT);

  for (const impl of [() => Promise.reject(new Error("down")), () => { throw new Error("sync"); }]) {
    const bad = mockSender(impl);
    const r = await handleWaitlist(req("/api/waitlist"), { email: `fail${Math.random().toString(36).slice(2)}@example.com` }, formDeps(store, { sender: bad, cap: 10 }));
    assert.equal(r.status, 200, "a failing sender still returns 200");
    assert.deepEqual(await r.json(), { ok: true });
    await flush();
  }

  const hanging = mockSender(() => new Promise(() => {}));
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), 2000);
  });
  const outcome = await Promise.race([
    handleWaitlist(req("/api/waitlist"), { email: "hang@example.com" }, formDeps(store, { sender: hanging, cap: 10 })),
    timeout,
  ]);
  clearTimeout(timer);
  assert.notEqual(outcome, "timeout", "response does not wait for the email");
  assert.equal(outcome.status, 200);
});

test("routes build the sender from env lazily (no top-level env import)", () => {
  for (const rel of ["app/api/waitlist/route.ts", "app/api/interview/route.ts"]) {
    const src = read(rel);
    for (const name of ["RESEND_API_KEY", "EMAIL_FROM", "EMAIL_DAILY_CAP", "createEmailSender"]) {
      assert.ok(src.includes(name), `${rel} uses ${name}`);
    }
    assert.doesNotMatch(src, /^\s*import\b[^;]*["'](?:@\/src\/lib\/env|(?:\.\.\/)+src\/lib\/env)["']/m, `${rel} has no top-level env import`);
  }
});
