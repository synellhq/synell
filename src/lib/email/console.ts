// Fallback sender used when RESEND_API_KEY is not set: logs a masked line, never sends.
import type { EmailMessage, EmailSender } from "./types";

export function maskEmail(address: string): string {
  const s = String(address ?? "").trim();
  const at = s.lastIndexOf("@");
  if (at < 1 || at === s.length - 1) return "***";
  return `${s[0]}***@${s.slice(at + 1)}`;
}

export function createConsoleSender(opts: { log?: (...a: unknown[]) => void } = {}): EmailSender {
  const log = opts.log ?? console.info;
  return {
    async send(msg: EmailMessage): Promise<void> {
      log(`email skipped (RESEND_API_KEY not set): ${msg.subject} → ${maskEmail(msg.to)}`);
    },
  };
}
