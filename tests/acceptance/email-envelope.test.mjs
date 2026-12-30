import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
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

async function loadTs(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}

const BANNED = /adhd|attention|medication|medicine|dose|stimulant|behavior|diagnosis|focus meds/i;
const ADDR = "hello@synell.example";
const MSG = { to: "sam.parent@example.com", subject: "S", text: "T", html: "<p>H</p>" };

function mockFetch() {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response("{}", { status: 200 });
  };
  fn.calls = calls;
  return fn;
}

function splitFrom(header) {
  const m = /^(.*) <([^<>]+)>$/.exec(header);
  assert.ok(m, `From header is 'Name <addr>': ${header}`);
  return { name: m[1], address: m[2] };
}

async function kinds() {
  const t = await loadTs("src/lib/email/templates.ts");
  assert.ok(Array.isArray(t.CONFIRMATION_KINDS), "templates.ts exports CONFIRMATION_KINDS");
  assert.ok(t.CONFIRMATION_KINDS.includes("waitlist") && t.CONFIRMATION_KINDS.includes("interview"));
  return { t, list: t.CONFIRMATION_KINDS };
}

test("copy file holds From name, subjects and preheaders for every kind", async () => {
  const c = await loadTs("src/content/email.ts");
  assert.equal(c.EMAIL_FROM_NAME, "Synell");
  const { t, list } = await kinds();
  const tsrc = readFileSync(join(root, "src/lib/email/templates.ts"), "utf8");
  for (const kind of list) {
    const copy = c.EMAIL_COPY && c.EMAIL_COPY[kind];
    assert.ok(copy, `EMAIL_COPY.${kind} exists`);
    const m = t.confirmationEmail(kind, { email: "a@example.com" });
    assert.equal(m.subject, copy.subject, `${kind} subject comes from the copy file`);
    assert.equal(m.preheader, copy.preheader, `${kind} preheader comes from the copy file`);
    assert.ok(!tsrc.includes(copy.subject), `${kind} subject literal is not hardcoded in templates.ts`);
  }
});

test("every template has a non-empty neutral subject and preheader, unaffected by user input", async () => {
  const { t, list } = await kinds();
  const { escapeHtml } = await loadTs("src/lib/validation.ts");
  for (const kind of list) {
    for (const data of [{ email: "a@example.com" }, { name: "ADHD dose", email: "adhd.dose@example.com" }]) {
      const m = t.confirmationEmail(kind, data);
      assert.equal(typeof m.preheader, "string", `${kind} preheader is a string`);
      assert.ok(m.preheader.trim().length > 0, `${kind} preheader is non-empty`);
      assert.ok(m.subject.trim().length > 0, `${kind} subject is non-empty`);
      assert.doesNotMatch(m.subject, BANNED, `${kind} subject is neutral`);
      assert.doesNotMatch(m.preheader, BANNED, `${kind} preheader is neutral`);
      const hidden = /<(div|span)\b[^>]*display:\s*none[^>]*>([^<]*)/i.exec(m.html);
      assert.ok(hidden, `${kind} html has a hidden preheader element`);
      assert.ok(hidden[2].startsWith(escapeHtml(m.preheader)), `${kind} hidden element starts with the escaped preheader`);
      const greet = m.html.indexOf("Hi");
      assert.ok(greet === -1 || hidden.index < greet, `${kind} preheader comes before the first body line`);
    }
  }
});

test("Resend sender always sends From 'Synell <address>' whatever display name EMAIL_FROM has", async () => {
  const { createEmailSender } = await loadTs("src/lib/email/index.ts");
  const inputs = [
    ADDR,
    `  ${ADDR}  `,
    `Synell <${ADDR}>`,
    `ADHD Help <${ADDR}>`,
    `"Focus, <meds> team" <${ADDR}>`,
    `Someone<${ADDR}>`,
  ];
  for (const from of inputs) {
    const f = mockFetch();
    await createEmailSender({ apiKey: "re_test_placeholder", from, fetchImpl: f }).send(MSG);
    assert.equal(f.calls.length, 1, `one request for ${JSON.stringify(from)}`);
    const body = JSON.parse(f.calls[0].init.body);
    assert.equal(body.from, `Synell <${ADDR}>`, `from for ${JSON.stringify(from)}`);
    const { name, address } = splitFrom(body.from);
    assert.equal(name, "Synell");
    assert.doesNotMatch(name, BANNED);
    assert.doesNotMatch(address, BANNED);
  }
});

test("Resend sender refuses 'adhd' addresses and invalid EMAIL_FROM without any request", async () => {
  const { createEmailSender } = await loadTs("src/lib/email/index.ts");
  const bad = [
    "adhd@synell.example",
    "hello@adhd.synell.example",
    "Synell <team-ADHD@synell.example>",
    "hello@synelladhd.example",
    "",
    "   ",
    "not-an-address",
    "Synell <>",
  ];
  for (const from of bad) {
    const f = mockFetch();
    await assert.rejects(
      async () => {
        await createEmailSender({ apiKey: "re_test_placeholder", from, fetchImpl: f }).send(MSG);
      },
      (err) => !String(err && err.message).includes("re_test_placeholder"),
      `rejects ${JSON.stringify(from)}`,
    );
    assert.equal(f.calls.length, 0, `no request for ${JSON.stringify(from)}`);
  }
});

test("full send path: rendered templates go out with a neutral envelope", async () => {
  const { createEmailSender } = await loadTs("src/lib/email/index.ts");
  const { t, list } = await kinds();
  for (const kind of list) {
    const m = t.confirmationEmail(kind, { name: "Sam", email: "sam@example.com" });
    const f = mockFetch();
    await createEmailSender({ apiKey: "re_test_placeholder", from: `Synell <${ADDR}>`, fetchImpl: f }).send({
      to: "sam@example.com",
      subject: m.subject,
      text: m.text,
      html: m.html,
    });
    const body = JSON.parse(f.calls[0].init.body);
    const { name, address } = splitFrom(body.from);
    assert.equal(name, "Synell");
    for (const part of [name, address, body.subject, m.preheader]) {
      assert.doesNotMatch(part, BANNED, `${kind} envelope part ${JSON.stringify(part)}`);
    }
    assert.ok(body.html.includes("display:none"), `${kind} html carries the hidden preheader`);
  }
});
