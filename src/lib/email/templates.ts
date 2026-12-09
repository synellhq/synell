// Plain-text and minimal inline-styled HTML for confirmation emails.
// Only BRAND.md colours. Every interpolated value goes through escapeHtml.
import { escapeHtml } from "../validation";

export type ConfirmationKind = "waitlist" | "interview";

export type ConfirmationData = { name?: string; email: string };

export type ConfirmationEmail = { subject: string; text: string; html: string };

const INK = "#16181D";
const MUTED = "#6B6F76";
const SURFACE = "#F7F7F5";
const CARD = "#FFFFFF";

const FOOTER_REMOVE = "Reply 'remove' and we delete your details.";

type Copy = { subject: string; paragraphs: string[]; reason: string };

function copyFor(kind: ConfirmationKind): Copy {
  if (kind === "interview") {
    return {
      subject: "Thanks for offering a 20-minute interview",
      paragraphs: [
        "Thanks for offering to talk with us. We'll reply to this email to pick a time that suits you.",
        "Please don't send health details by email.",
      ],
      reason: "You're getting this because you offered a 20-minute interview on the Synell site.",
    };
  }
  return {
    subject: "You're on the Synell waitlist",
    paragraphs: ["Thanks for joining. We'll email you once when Synell opens."],
    reason: "You're getting this because you joined the Synell waitlist.",
  };
}

function greetingName(data: ConfirmationData): string | null {
  const n = data.name;
  if (typeof n !== "string") return null;
  const t = n.trim();
  return t === "" ? null : t;
}

export function confirmationEmail(kind: ConfirmationKind, data: ConfirmationData): ConfirmationEmail {
  const c = copyFor(kind);
  const name = greetingName(data);
  const greeting = name ? `Hi ${name},` : "Hi,";

  const text = [greeting, "", ...c.paragraphs.flatMap((p) => [p, ""]), "Synell", "", "--", c.reason, FOOTER_REMOVE].join(
    "\n",
  );

  const p = (s: string, color: string, size: number): string =>
    `<p style="margin:0 0 16px;color:${color};font-size:${size}px;line-height:1.5">${escapeHtml(s)}</p>`;

  const html =
    `<!doctype html><html><body style="margin:0;padding:24px;background:${SURFACE};font-family:system-ui,-apple-system,'Segoe UI',sans-serif">` +
    `<div style="max-width:560px;margin:0 auto;padding:24px;background:${CARD};color:${INK}">` +
    p(greeting, INK, 16) +
    c.paragraphs.map((s) => p(s, INK, 16)).join("") +
    p("Synell", INK, 16) +
    `<hr style="border:0;border-top:1px solid ${SURFACE};margin:24px 0">` +
    p(c.reason, MUTED, 13) +
    p(FOOTER_REMOVE, MUTED, 13) +
    `</div></body></html>`;

  return { subject: c.subject, text, html };
}
