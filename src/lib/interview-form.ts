export const ROLES = ["parent", "teen", "adult"] as const;
export const AGE_RANGES = ["Under 12", "12-14", "15-17", "18-25", "Over 25"] as const;

export type Role = (typeof ROLES)[number];
export type AgeRange = (typeof AGE_RANGES)[number];
export type InterviewErrors = Partial<Record<"name" | "email" | "role" | "ageRange", string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function ageLabel(role: unknown): string {
  return role === "teen" || role === "adult" ? "Your age" : "Your teen's age";
}

export function validateInterview(input: unknown): InterviewErrors {
  const obj: Record<string, unknown> =
    typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const { name, email, role, ageRange } = obj;
  const errors: InterviewErrors = {};
  if (typeof name !== "string" || name.trim() === "") errors.name = "Enter your name.";
  if (typeof email !== "string" || !EMAIL_RE.test(email)) errors.email = "Enter a valid email address.";
  if (typeof role !== "string" || !(ROLES as readonly string[]).includes(role)) {
    errors.role = "Choose who you are.";
  }
  if (typeof ageRange !== "string" || !(AGE_RANGES as readonly string[]).includes(ageRange)) {
    errors.ageRange = "Choose an age range.";
  }
  return errors;
}
