// Email envelope copy: From name, subjects and preheaders. Eliam edits this file.
// The envelope (From, subject, preheader) shows before an email is opened, so it must
// never name a condition or medicine. Keep it neutral and never put user input in it.

export const EMAIL_FROM_NAME = "Synell";

// Trust footer on every confirmation email body. {site} becomes the plain host (never a link).
export const EMAIL_TRUST_FOOTER =
  "Synell will never ask for your password, sign-in code or payment details through a link, and never asks you to download anything. You can always go to Synell by typing {site} yourself.";

export const EMAIL_COPY = {
  waitlist: {
    subject: "You're on the Synell waitlist",
    preheader: "One email when Synell opens. Nothing else.",
  },
  interview: {
    subject: "Thanks for offering a 20-minute interview",
    preheader: "We'll reply to pick a time for the call.",
  },
} as const;
