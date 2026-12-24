// Email envelope copy: From name, subjects and preheaders. Eliam edits this file.
// The envelope (From, subject, preheader) shows before an email is opened, so it must
// never name a condition or medicine. Keep it neutral and never put user input in it.

export const EMAIL_FROM_NAME = "Synell";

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
