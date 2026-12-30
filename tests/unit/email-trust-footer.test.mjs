import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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

const { escapeHtml } = await loadTs("src/lib/validation.ts");
const { EMAIL_TRUST_FOOTER } = await loadTs("src/content/email.ts");
const { CONFIRMATION_KINDS, confirmationEmail } = await loadTs("src/lib/email/templates.ts");

const BAD_URL_PART = /(token|code|session|magic|login)/i;
const urlsIn = (s) => String(s).match(/https?:\/\/[^\s"'<>)]+/gi) ?? [];

test("every kind shows the trust footer with the plain host in html (escaped) and text", () => {
  const footer = EMAIL_TRUST_FOOTER.replace("{site}", "synell.example");
  for (const kind of CONFIRMATION_KINDS) {
    const m = confirmationEmail(kind, { name: "Sam", email: "sam@example.com" }, { siteUrl: "https://synell.example" });
    const line = m.text.split("\n").find((l) => l.includes("synell.example"));
    assert.equal(line, footer, `${kind}: text has the footer line`);
    assert.ok(m.html.includes(escapeHtml(footer)), `${kind}: html has the escaped footer`);
  }
});

test("no URL in any part carries token/code/session/magic/login in its path or query", () => {
  for (const kind of CONFIRMATION_KINDS) {
    for (const opts of [undefined, { siteUrl: "https://synell.example" }]) {
      const m = confirmationEmail(kind, { email: "a@example.com" }, opts);
      for (const part of [m.subject, m.preheader, m.text, m.html]) {
        for (const u of urlsIn(part)) {
          const parsed = new URL(u.replace(/&amp;/g, "&"));
          assert.doesNotMatch(parsed.pathname + parsed.search + parsed.hash, BAD_URL_PART, `${kind}: ${u}`);
        }
      }
    }
  }
});
