// Confirmation email entry point. No env, no React: callers pass the key, sender and cap in.
import { allowConfirmationEmail, consumeDaily } from "../caps";
import { createConsoleSender, maskEmail } from "./console";
import { createResendSender } from "./resend";
import { confirmationEmail } from "./templates";
import type { ConfirmationKind } from "./templates";
import type { EmailSender } from "./types";

export type { EmailMessage, EmailSender } from "./types";
export { maskEmail };

export function createEmailSender(opts: {
  apiKey?: string;
  from?: string;
  fetchImpl?: typeof fetch;
  log?: (...a: unknown[]) => void;
}): EmailSender {
  const key = typeof opts.apiKey === "string" ? opts.apiKey.trim() : "";
  if (key !== "") {
    return createResendSender({ apiKey: key, from: opts.from ?? "", fetchImpl: opts.fetchImpl ?? globalThis.fetch });
  }
  return createConsoleSender({ log: opts.log ?? console.info });
}

export async function sendConfirmation(
  kind: ConfirmationKind,
  data: { name?: string; email: string },
  deps: { sender: EmailSender; cap: number; siteUrl?: string; now?: Date; log?: (...a: unknown[]) => void },
): Promise<boolean> {
  try {
    if (!(await consumeDaily("email", deps.cap, deps.now))) return false;
    if (!(await allowConfirmationEmail(data.email, deps.now))) return false;
    const msg = confirmationEmail(kind, data, { siteUrl: deps.siteUrl });
    await deps.sender.send({ to: data.email, subject: msg.subject, text: msg.text, html: msg.html });
    return true;
  } catch (err) {
    try {
      const reason = err instanceof Error ? err.name : "unknown";
      (deps.log ?? console.error)(`email_error kind=${kind} reason=${reason}`);
    } catch {
      // logging must never throw out of here
    }
    return false;
  }
}
