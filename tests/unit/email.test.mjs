import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    const rel = specifier.startsWith("./") || specifier.startsWith("../");
    if (rel && !/\\.[a-z]+$/i.test(specifier)) {
      for (const e of [".ts", "/index.ts"]) {
        try { return nextResolve(specifier + e, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const lib = (p) => import(pathToFileURL(join(process.cwd(), "src/lib", p)).href);
const { createEmailSender, sendConfirmation, maskEmail } = await lib("email/index.ts");
const { confirmationEmail } = await lib("email/templates.ts");
const { escapeHtml } = await lib("validation.ts");
const { __resetCaps } = await lib("caps.ts");

const NOW = new Date("2026-12-09T10:00:00Z");
const MSG = { to: "sam.parent@example.com", subject: "Subject", text: "Text", html: "<p>Html</p>" };

function mockFetch(status = 200) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status });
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
      return impl ? impl(msg) : Promise.resolve();
    },
  };
}

beforeEach(() => __resetCaps());

test("resend sender posts JSON with Bearer auth once", async () => {
  const f = mockFetch(200);
  await createEmailSender({ apiKey: "re_test_key", from: "Synell <hi@synell.example>", fetchImpl: f }).send(MSG);
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(init.method, "POST");
  const h = new Headers(init.headers);
  assert.equal(h.get("authorization"), "Bearer re_test_key");
  assert.equal(h.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(init.body), { from: "Synell <hi@synell.example>", ...MSG });
  assert.ok(init.signal instanceof AbortSignal);
});

test("resend sender throws on non-2xx without the key and does not retry", async () => {
  const f = mockFetch(500);
  const sender = createEmailSender({ apiKey: "re_test_key", from: "x@synell.example", fetchImpl: f });
  await assert.rejects(sender.send(MSG), (err) => !String(err.message).includes("re_test_key"));
  assert.equal(f.calls.length, 1);
});

test("no key -> console sender, masked address, no fetch", async () => {
  for (const apiKey of [undefined, "", "  "]) {
    const f = mockFetch();
    const logs = [];
    await createEmailSender({ apiKey, from: "x", fetchImpl: f, log: (...a) => logs.push(a.join(" ")) }).send(MSG);
    assert.equal(f.calls.length, 0);
    assert.deepEqual(logs, ["email skipped (RESEND_API_KEY not set): Subject → s***@example.com"]);
  }
});

test("maskEmail", () => {
  assert.equal(maskEmail("sam.parent@example.com"), "s***@example.com");
  assert.equal(maskEmail("nope"), "***");
});

test("sendConfirmation stops at the daily cap", async () => {
  const s = mockSender();
  assert.equal(await sendConfirmation("waitlist", { email: "a@example.com" }, { sender: s, cap: 1, now: NOW }), true);
  assert.equal(await sendConfirmation("waitlist", { email: "b@example.com" }, { sender: s, cap: 1, now: NOW }), false);
  assert.equal(s.sent.length, 1);
});

test("sendConfirmation skips a duplicate address within 24h", async () => {
  const s = mockSender();
  await sendConfirmation("waitlist", { email: "dup@example.com" }, { sender: s, cap: 10, now: NOW });
  assert.equal(await sendConfirmation("waitlist", { email: " DUP@example.com" }, { sender: s, cap: 10, now: NOW }), false);
  assert.equal(s.sent.length, 1);
});

test("sendConfirmation resolves false when the sender throws or rejects, without logging the address", async () => {
  const logs = [];
  const log = (...a) => logs.push(a.map(String).join(" "));
  const rej = mockSender(() => Promise.reject(new Error("down")));
  assert.equal(await sendConfirmation("waitlist", { email: "r@example.com" }, { sender: rej, cap: 10, now: NOW, log }), false);
  const sync = mockSender(() => {
    throw new Error("boom");
  });
  assert.equal(await sendConfirmation("interview", { email: "s@example.com" }, { sender: sync, cap: 10, now: NOW, log }), false);
  assert.equal(logs.length, 2);
  for (const l of logs) assert.doesNotMatch(l, /@example\.com/);
});

test("templates escape a <script> name and handle a missing name", () => {
  const name = `<script>alert("x")</script>`;
  const m = confirmationEmail("interview", { name, email: "a@example.com" });
  assert.doesNotMatch(m.html, /<script/i);
  assert.ok(m.html.includes(escapeHtml(name)));
  for (const part of Object.values(confirmationEmail("interview", { email: "a@example.com" }))) {
    assert.doesNotMatch(part, /undefined|null/);
  }
});

test("subjects are exact and have no '!'", () => {
  const wl = confirmationEmail("waitlist", { email: "a@example.com" });
  const iv = confirmationEmail("interview", { email: "a@example.com" });
  assert.equal(wl.subject, "You're on the Synell waitlist");
  assert.equal(iv.subject, "Thanks for offering a 20-minute interview");
  for (const m of [wl, iv]) {
    assert.ok(!m.subject.includes("!"));
    assert.ok(m.text.includes("Reply 'remove' and we delete your details."));
  }
});
