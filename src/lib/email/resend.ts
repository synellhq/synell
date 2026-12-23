// Resend HTTP sender. One request, 10s timeout, no retries. Errors never include the key.
// The From display name is always EMAIL_FROM_NAME, whatever name EMAIL_FROM carries.
import type { EmailMessage, EmailSender } from "./types";
import { EMAIL_FROM_NAME } from "../../content/email";

const RESEND_URL = "https://api.resend.com/emails";

const ADDRESS_RE = /^[^\s@<>]+@[^\s@<>.]+(\.[^\s@<>.]+)+$/;

// Returns the bare address from "addr" or "Name <addr>", or null when invalid.
// Uses the LAST <...> so quoted names may contain commas or '<'.
export function parseFromAddress(raw: string): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s === "") return null;
  let address = s;
  if (s.endsWith(">")) {
    const open = s.lastIndexOf("<");
    if (open === -1) return null;
    address = s.slice(open + 1, -1).trim();
  }
  return ADDRESS_RE.test(address) ? address : null;
}

export function createResendSender(opts: { apiKey: string; from: string; fetchImpl?: typeof fetch }): EmailSender {
  const { apiKey, from } = opts;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  return {
    async send(msg: EmailMessage): Promise<void> {
      const address = parseFromAddress(from);
      if (address === null) throw new Error("resend_error invalid_from");
      if (/adhd/i.test(address)) throw new Error("resend_error disallowed_from");
      const res = await fetchImpl(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: `${EMAIL_FROM_NAME} <${address}>`,
          to: msg.to,
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`resend_error status=${res.status}`);
    },
  };
}
