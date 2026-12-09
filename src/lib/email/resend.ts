// Resend HTTP sender. One request, 10s timeout, no retries. Errors never include the key.
import type { EmailMessage, EmailSender } from "./types";

const RESEND_URL = "https://api.resend.com/emails";

export function createResendSender(opts: { apiKey: string; from: string; fetchImpl?: typeof fetch }): EmailSender {
  const { apiKey, from } = opts;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  return {
    async send(msg: EmailMessage): Promise<void> {
      const res = await fetchImpl(RESEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`resend_error status=${res.status}`);
    },
  };
}
