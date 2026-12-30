// Plain-text and minimal inline-styled HTML for confirmation emails.
// Only BRAND.md colours. Every interpolated value goes through escapeHtml.
// Subjects and preheaders live in src/content/email.ts and never include user input.
import { escapeHtml } from "../validation";
import { EMAIL_COPY, EMAIL_TRUST_FOOTER } from "../../content/email";

export const CONFIRMATION_KINDS = ["waitlist", "interview"] as const;

export type ConfirmationKind = (typeof CONFIRMATION_KINDS)[number];

export type ConfirmationData = { name?: string; email: string };

export type ConfirmationEmail = { subject: string; preheader: string; text: string; html: string };

const INK = "#16181D";
const MUTED = "#6B6F76";
const SURFACE = "#F7F7F5";
const CARD = "#FFFFFF";

// Invisible filler after the preheader so inbox previews don't pull in body text.
// Hex entity (&#x34F;) on purpose: a decimal "&#847;" reads like a hex colour to the brand-colour check.
const PREHEADER_PAD = "&#x34F;&zwnj;&nbsp;".repeat(40);

const FOOTER_REMOVE = "Reply 'remove' and we delete your details.";

const HOST_FALLBACK = "the Synell web address";

// Plain host for the trust footer: no scheme, path, query or trailing slash; keeps a non-default port.
function displayHost(siteUrl?: string): string {
  const v = typeof siteUrl === "string" ? siteUrl.trim() : "";
  if (v === "") return HOST_FALLBACK;
  try {
    const host = new URL(v).host;
    if (host !== "") return host.toLowerCase();
  } catch {
    // retry below with a scheme
  }
  try {
    const host = new URL("https://" + v).host;
    if (host.includes(".")) return host.toLowerCase();
  } catch {
    // fall through to the fallback
  }
  return HOST_FALLBACK;
}

type Copy = { subject: string; preheader: string; paragraphs: string[]; reason: string };

function copyFor(kind: ConfirmationKind): Copy {
  if (kind === "interview") {
    return {
      subject: EMAIL_COPY.interview.subject,
      preheader: EMAIL_COPY.interview.preheader,
      paragraphs: [
        "Thanks for offering to talk with us. We'll reply to this email to pick a time that suits you.",
        "Please don't send health details by email.",
      ],
      reason: "You're getting this because you offered a 20-minute interview on the Synell site.",
    };
  }
  return {
    subject: EMAIL_COPY.waitlist.subject,
    preheader: EMAIL_COPY.waitlist.preheader,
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

export function confirmationEmail(
  kind: ConfirmationKind,
  data: ConfirmationData,
  opts?: { siteUrl?: string },
): ConfirmationEmail {
  const c = copyFor(kind);
  const footer = EMAIL_TRUST_FOOTER.replace("{site}", displayHost(opts?.siteUrl));
  const name = greetingName(data);
  const greeting = name ? `Hi ${name},` : "Hi,";

  const text = [
    greeting,
    "",
    ...c.paragraphs.flatMap((p) => [p, ""]),
    "Synell",
    "",
    "--",
    c.reason,
    FOOTER_REMOVE,
    footer,
  ].join("\n");

  const p = (s: string, color: string, size: number): string =>
    `<p style="margin:0 0 16px;color:${color};font-size:${size}px;line-height:1.5">${escapeHtml(s)}</p>`;

  const html =
    `<!doctype html><html><body style="margin:0;padding:24px;background:${SURFACE};font-family:system-ui,-apple-system,'Segoe UI',sans-serif">` +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(c.preheader)}${PREHEADER_PAD}</div>` +
    `<div style="max-width:560px;margin:0 auto;padding:24px;background:${CARD};color:${INK}">` +
    p(greeting, INK, 16) +
    c.paragraphs.map((s) => p(s, INK, 16)).join("") +
    p("Synell", INK, 16) +
    `<hr style="border:0;border-top:1px solid ${SURFACE};margin:24px 0">` +
    p(c.reason, MUTED, 13) +
    p(FOOTER_REMOVE, MUTED, 13) +
    p(footer, MUTED, 13) +
    `</div></body></html>`;

  return { subject: c.subject, preheader: c.preheader, text, html };
}
