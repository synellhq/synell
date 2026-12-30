import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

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
  "DATABASE_URL",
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

async function loadTs(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return import(pathToFileURL(p).href);
}
function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

const caps = await loadTs("src/lib/caps.ts");
const rl = await loadTs("src/lib/rate-limit.ts");
const { escapeHtml } = await loadTs("src/lib/validation.ts");
const content = await loadTs("src/content/email.ts");
const t = await loadTs("src/lib/email/templates.ts");

const FOOTER_TEMPLATE =
  "Synell will never ask for your password, sign-in code or payment details through a link, and never asks you to download anything. You can always go to Synell by typing {site} yourself.";
const footerFor = (host) => FOOTER_TEMPLATE.replace("{site}", host);
const MUTED = "#6B6F76";
const BAD_URL_PART = /(token|code|session|magic|login)/i;

beforeEach(() => {
  caps.__resetCaps();
  rl.__resetRateLimits();
});

function textFooterAfterSeparator(text, footer, label) {
  const lines = text.split("\n");
  const sep = lines.indexOf("--");
  assert.ok(sep >= 0, `${label}: text part has a '--' separator line`);
  const at = lines.findIndex((l) => l.includes(footer));
  assert.ok(at >= 0, `${label}: text part contains the trust footer: ${JSON.stringify(footer)}\n---\n${text}`);
  assert.ok(at > sep, `${label}: trust footer comes after the '--' separator`);
}

function htmlFooterParagraph(html, footer, label) {
  const escaped = escapeHtml(footer);
  const idx = html.indexOf(escaped);
  assert.ok(idx >= 0, `${label}: html contains the escaped trust footer`);
  const tagStart = html.lastIndexOf("<p", idx);
  assert.ok(tagStart >= 0, `${label}: footer sits inside a <p>`);
  const tag = html.slice(tagStart, idx);
  assert.match(tag, /font-size:\s*13px/, `${label}: footer paragraph is 13px`);
  assert.ok(tag.toUpperCase().includes(MUTED), `${label}: footer paragraph uses the muted colour`);
  const after = html.slice(idx + escaped.length, idx + escaped.length + 4);
  assert.equal(after, "</p>", `${label}: footer paragraph holds only the footer text`);
}

function urlsIn(s) {
  return String(s).match(/https?:\/\/[^\s"'<>)]+/gi) ?? [];
}

test("content/email.ts exports EMAIL_TRUST_FOOTER with the exact copy and a {site} placeholder", () => {
  assert.equal(content.EMAIL_TRUST_FOOTER, FOOTER_TEMPLATE);
});

test("every kind renders the trust footer with the plain host in text (after '--') and html (muted 13px, escaped)", () => {
  assert.ok(Array.isArray(t.CONFIRMATION_KINDS) && t.CONFIRMATION_KINDS.length >= 2);
  for (const kind of t.CONFIRMATION_KINDS) {
    for (const data of [{ email: "a@example.com" }, { name: "Sam", email: "sam@example.com" }]) {
      const m = t.confirmationEmail(kind, data, { siteUrl: "https://synell.example" });
      const footer = footerFor("synell.example");
      textFooterAfterSeparator(m.text, footer, kind);
      htmlFooterParagraph(m.html, footer, kind);
      assert.ok(!m.html.includes("https://synell.example"), `${kind}: html shows the plain host, not the full URL`);
      assert.ok(!m.text.includes("https://synell.example"), `${kind}: text shows the plain host, not the full URL`);
      assert.doesNotMatch(m.html, /<a\b/i, `${kind}: html has no links`);
    }
  }
});

test("envelope (subject and preheader) is unchanged when siteUrl is passed", () => {
  for (const kind of t.CONFIRMATION_KINDS) {
    const m = t.confirmationEmail(kind, { email: "a@example.com" }, { siteUrl: "https://synell.example" });
    assert.equal(m.subject, content.EMAIL_COPY[kind].subject);
    assert.equal(m.preheader, content.EMAIL_COPY[kind].preheader);
    assert.ok(!m.subject.includes("synell.example") && !m.preheader.includes("never ask"));
  }
});

test("no part carries a URL with token/code/session/magic/login in its path or query", () => {
  for (const kind of t.CONFIRMATION_KINDS) {
    for (const opts of [undefined, { siteUrl: "https://synell.example" }]) {
      const m = t.confirmationEmail(kind, { name: "Sam", email: "sam@example.com" }, opts);
      for (const part of [m.subject, m.preheader, m.text, m.html]) {
        for (const u of urlsIn(part)) {
          const parsed = new URL(u.replace(/&amp;/g, "&"));
          assert.doesNotMatch(parsed.pathname + parsed.search + parsed.hash, BAD_URL_PART, `${kind}: suspicious URL ${u}`);
        }
      }
    }
  }
});

test("siteUrl edge cases render a clean host", () => {
  const cases = [
    ["https://synell.example/", "synell.example"],
    ["https://synell.example/some/path?x=1", "synell.example"],
    ["https://SYNELL.Example", "synell.example"],
    ["  https://synell.example  ", "synell.example"],
    ["https://synell.example:8443/", "synell.example:8443"],
    ["synell.example", "synell.example"],
  ];
  for (const [siteUrl, host] of cases) {
    for (const kind of t.CONFIRMATION_KINDS) {
      const m = t.confirmationEmail(kind, { email: "a@example.com" }, { siteUrl });
      const footer = footerFor(host);
      assert.ok(m.text.includes(footer), `${JSON.stringify(siteUrl)} -> text shows ${host}`);
      assert.ok(m.html.includes(escapeHtml(footer)), `${JSON.stringify(siteUrl)} -> html shows ${host}`);
    }
  }
});

test("missing, empty or invalid siteUrl falls back without throwing and never leaks a placeholder", () => {
  const inputs = [undefined, {}, { siteUrl: undefined }, { siteUrl: "" }, { siteUrl: "   " }, { siteUrl: "not a url" }, { siteUrl: "http://" }];
  for (const opts of inputs) {
    for (const kind of t.CONFIRMATION_KINDS) {
      const m = opts === undefined ? t.confirmationEmail(kind, { email: "a@example.com" }) : t.confirmationEmail(kind, { email: "a@example.com" }, opts);
      for (const part of [m.text, m.html]) {
        assert.ok(part.includes("Synell will never ask for your password"), `${kind} ${JSON.stringify(opts)}: footer still present`);
        assert.ok(!part.includes("{site}"), `${kind} ${JSON.stringify(opts)}: no literal {site}`);
        assert.doesNotMatch(part, /typing\s+(undefined|null)?\s*yourself/i, `${kind} ${JSON.stringify(opts)}: no empty/undefined host`);
        assert.ok(!/\bundefined\b/.test(part), `${kind} ${JSON.stringify(opts)}: no 'undefined'`);
      }
      assert.equal(m.subject, content.EMAIL_COPY[kind].subject);
    }
  }
});

test("templates.ts does not import env", () => {
  const src = read("src/lib/email/templates.ts");
  assert.doesNotMatch(src, /from\s+["'][^"']*\/env["']/);
  assert.doesNotMatch(src, /process\.env/);
});

test("sendConfirmation passes deps.siteUrl into the rendered email", async () => {
  const { sendConfirmation } = await loadTs("src/lib/email/index.ts");
  const sent = [];
  const sender = { send: async (msg) => void sent.push(msg) };
  const ok = await sendConfirmation("interview", { name: "Sam", email: "trust.send@example.com" }, {
    sender,
    cap: 10,
    now: new Date("2026-12-09T10:00:00Z"),
    siteUrl: "https://synell.example",
  });
  assert.equal(ok, true);
  assert.equal(sent.length, 1);
  const footer = footerFor("synell.example");
  assert.ok(sent[0].text.includes(footer), "sent text has the footer with the host");
  assert.ok(sent[0].html.includes(escapeHtml(footer)), "sent html has the footer with the host");
});

test("handleWaitlist threads FormDeps.email.siteUrl through to the sent email", async () => {
  const { handleWaitlist } = await loadTs("src/lib/forms.ts");
  const { createMemoryStore } = await loadTs("src/lib/store/memory.ts");
  const sent = [];
  const sender = { send: async (msg) => void sent.push(msg) };
  const req = new Request(ORIGIN + "/api/waitlist", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      "x-synell-request": "1",
      "x-forwarded-for": "198.18.9.1",
    },
  });
  const res = await handleWaitlist(req, { email: "trust.form@example.com" }, {
    store: createMemoryStore(),
    signupCap: 1000,
    trustProxy: true,
    ipSalt: "trust-footer-salt",
    requestId: "req-trust-1",
    log: () => {},
    email: { sender, cap: 10, siteUrl: "https://synell.example" },
  });
  assert.ok(res.status < 300, `waitlist accepted, got ${res.status}`);
  for (let i = 0; i < 20 && sent.length === 0; i++) await new Promise((r) => setImmediate(r));
  assert.equal(sent.length, 1, "one confirmation sent");
  assert.ok(sent[0].text.includes(footerFor("synell.example")), "form path email has the footer with the host");
});

test("waitlist and interview routes pass env.SITE_URL as email.siteUrl", () => {
  for (const rel of ["app/api/waitlist/route.ts", "app/api/interview/route.ts"]) {
    const src = read(rel);
    assert.match(src, /siteUrl\s*:\s*env\.SITE_URL/, `${rel} passes siteUrl: env.SITE_URL`);
    assert.doesNotMatch(src, /^import[^\n]*["']@\/src\/lib\/env["']/m, `${rel} keeps env lazily imported inside POST`);
  }
});
