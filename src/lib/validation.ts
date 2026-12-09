// Pure, dependency-free input validation. No imports, no env access, no logging.
// Every value a visitor can send goes through one of the parse* functions below.
// Non-string values are never cleaned: they produce the field's error. Nothing throws.

export type Result<T> = { ok: true; data: T } | { ok: false; fieldErrors: Record<string, string> };

export type WaitlistRole = "parent" | "teen" | "adult" | "clinician";
export type InterviewRole = "parent" | "teen" | "adult";
export type AgeRange = "under-12" | "12-14" | "15-17" | "18-25" | "over-25";
export type EventType = "page_view" | "cta_click";

export type WaitlistInput = { email: string; role?: WaitlistRole; company?: "" };

export type InterviewInput = {
  name: string;
  email: string;
  role: InterviewRole;
  ageRange: AgeRange;
  consentToContact: true;
  company?: "";
};

export type EventInput = { type: EventType; path: string };

const WAITLIST_ROLES: readonly WaitlistRole[] = ["parent", "teen", "adult", "clinician"];
const INTERVIEW_ROLES: readonly InterviewRole[] = ["parent", "teen", "adult"];
const AGE_RANGES: readonly AgeRange[] = ["under-12", "12-14", "15-17", "18-25", "over-25"];
const EVENT_TYPES: readonly EventType[] = ["page_view", "cta_click"];

const WAITLIST_KEYS: readonly string[] = ["email", "role", "company"];
const INTERVIEW_KEYS: readonly string[] = ["name", "email", "role", "ageRange", "consentToContact", "company"];
const EVENT_KEYS: readonly string[] = ["type", "path"];

const EMAIL_MSG = "Enter an email like name@example.com";
const EMAIL_MAX = 254;
const EMAIL_RE = /^[^\s<>()\[\]\\,;:"@]+@[^\s<>()\[\]\\,;:"@]+\.[^\s<>()\[\]\\,;:"@]+$/;

const NAME_MAX = 80;
const URL_SCHEME_RE = /[a-z][a-z0-9+.-]*:/i;
const BARE_DOMAIN_RE = /\b[a-z0-9-]+\.[a-z]{2,}\b/i;

const PATH_MAX = 512;
const PATH_RE = /^\/(?!\/)[A-Za-z0-9\/_.~%-]*$/;

const WHITESPACE_CONTROLS_RE = /[\t\n\r\v\f]/g;
const OTHER_CONTROLS_RE = /[\u0000-\u001F\u007F-\u009F]/g;
const WHITESPACE_RUN_RE = /\s+/g;

// Zero-width and bidi characters, listed as code points so no invisible chars live in source.
const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x2069],
  [0x061c, 0x061c],
  [0xfeff, 0xfeff],
];

function isInvisible(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return INVISIBLE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
}

function stripInvisible(s: string): string {
  return Array.from(s)
    .filter((ch) => !isInvisible(ch))
    .join("");
}

function cleanText(s: string): string {
  const noControls = s.normalize("NFC").replace(WHITESPACE_CONTROLS_RE, " ").replace(OTHER_CONTROLS_RE, "");
  return stripInvisible(noControls).replace(WHITESPACE_RUN_RE, " ").trim();
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function has(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

function checkShape(
  input: unknown,
  allowed: readonly string[],
  errors: Record<string, string>,
): Record<string, unknown> | null {
  if (!isPlainObject(input)) {
    errors._form = "Something went wrong with the form. Please try again.";
    return null;
  }
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length > 0) errors._form = `Unexpected field: ${unknown.join(", ")}`;
  return input;
}

function readEmail(v: unknown, errors: Record<string, string>): string {
  if (typeof v !== "string") {
    errors.email = EMAIL_MSG;
    return "";
  }
  const email = cleanText(v).toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX || !EMAIL_RE.test(email)) {
    errors.email = EMAIL_MSG;
  }
  return email;
}

function readName(v: unknown, errors: Record<string, string>): string {
  if (typeof v !== "string") {
    errors.name = "Enter your name";
    return "";
  }
  const name = cleanText(v);
  if (name.length === 0) errors.name = "Enter your name";
  else if (name.length > NAME_MAX) errors.name = "Keep your name under 80 characters";
  else if (
    name.includes("<") ||
    name.includes(">") ||
    URL_SCHEME_RE.test(name) ||
    /www\./i.test(name) ||
    BARE_DOMAIN_RE.test(name)
  ) {
    errors.name = "Use letters only, no links or symbols like < >";
  }
  return name;
}

function readChoice<T extends string>(
  v: unknown,
  allowed: readonly T[],
  field: string,
  message: string,
  errors: Record<string, string>,
): T | undefined {
  if (typeof v === "string" && (allowed as readonly string[]).includes(v)) return v as T;
  errors[field] = message;
  return undefined;
}

function checkHoneypot(obj: Record<string, unknown>, errors: Record<string, string>): boolean {
  if (!has(obj, "company")) return false;
  const v = obj.company;
  if (typeof v !== "string" || cleanText(v) !== "") {
    errors.company = "Leave this field empty";
  }
  return true;
}

function fail<T>(errors: Record<string, string>): Result<T> {
  return { ok: false, fieldErrors: errors };
}

export function parseWaitlist(input: unknown): Result<WaitlistInput> {
  const errors: Record<string, string> = {};
  const obj = checkShape(input, WAITLIST_KEYS, errors);
  if (!obj) return fail(errors);

  const email = readEmail(obj.email, errors);
  const role = has(obj, "role")
    ? readChoice(obj.role, WAITLIST_ROLES, "role", "Choose parent, teen, adult or clinician", errors)
    : undefined;
  const hasCompany = checkHoneypot(obj, errors);

  if (Object.keys(errors).length > 0) return fail(errors);
  const data: WaitlistInput = { email };
  if (role) data.role = role;
  if (hasCompany) data.company = "";
  return { ok: true, data };
}

export function parseInterview(input: unknown): Result<InterviewInput> {
  const errors: Record<string, string> = {};
  const obj = checkShape(input, INTERVIEW_KEYS, errors);
  if (!obj) return fail(errors);

  const name = readName(obj.name, errors);
  const email = readEmail(obj.email, errors);
  const role = readChoice(obj.role, INTERVIEW_ROLES, "role", "Choose parent, teen or adult", errors);
  const ageRange = readChoice(obj.ageRange, AGE_RANGES, "ageRange", "Choose an age range", errors);
  if (obj.consentToContact !== true) {
    errors.consentToContact = "Tick the box so we can contact you";
  }
  const hasCompany = checkHoneypot(obj, errors);

  if (Object.keys(errors).length > 0 || !role || !ageRange) return fail(errors);
  const data: InterviewInput = { name, email, role, ageRange, consentToContact: true };
  if (hasCompany) data.company = "";
  return { ok: true, data };
}

export function parseEvent(input: unknown): Result<EventInput> {
  const errors: Record<string, string> = {};
  const obj = checkShape(input, EVENT_KEYS, errors);
  if (!obj) return fail(errors);

  const type = readChoice(obj.type, EVENT_TYPES, "type", "Unknown event type", errors);
  let path = "";
  if (typeof obj.path !== "string") {
    errors.path = "Path must be a site path like /about";
  } else {
    path = cleanText(obj.path);
    if (path.length > PATH_MAX || !PATH_RE.test(path)) {
      errors.path = "Path must be a site path like /about";
    }
  }

  if (Object.keys(errors).length > 0 || !type) return fail(errors);
  return { ok: true, data: { type, path } };
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const FORMULA_START = ["=", "+", "-", "@", "\t", "\r"];

export function toCsvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (FORMULA_START.some((c) => s.startsWith(c))) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
