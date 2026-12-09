// Typed, validated home for Synell's cited facts (F1-F14).
// Pure data module: no React or DOM imports.

export type FactId =
  | "F1"
  | "F2"
  | "F3"
  | "F4"
  | "F5"
  | "F6"
  | "F7"
  | "F8"
  | "F9"
  | "F10"
  | "F11"
  | "F12"
  | "F13"
  | "F14";

export interface Fact {
  id: FactId;
  text: string;
  /** Short label. */
  label: string;
  /** Full citation. */
  citation: string;
  url: string;
  year: number;
  /** What we use it for. */
  use: string;
  /** Display number, e.g. as printed big. */
  figure?: string;
}

export const FACT_IDS: readonly FactId[] = [
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
  "F13",
  "F14",
];

// TODO: this must hold exactly F1-F14 from the source text, with no other
// numbers. The cited facts come in a follow-up ticket with the source text;
// nothing is invented here (see BRAND.md).
export const FACTS: readonly Fact[] = [];

const TEXT_FIELDS = ["text", "label", "citation", "use"] as const;

export function validateFacts(facts: readonly unknown[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();

  facts.forEach((entry, index) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      problems.push(`entry ${index}: not an object`);
      return;
    }
    const f = entry as Record<string, unknown>;
    const id = typeof f.id === "string" ? f.id : undefined;
    const name = id ? id : `entry ${index}`;

    if (!id || !(FACT_IDS as readonly string[]).includes(id)) {
      problems.push(`${name}: id is not one of F1-F14`);
    } else if (seen.has(id)) {
      problems.push(`${name}: duplicate id`);
    } else {
      seen.add(id);
    }

    for (const field of TEXT_FIELDS) {
      const v = f[field];
      if (typeof v !== "string" || v.trim() === "") {
        problems.push(`${name}: ${field} must be a non-empty string`);
      }
    }

    if (f.figure !== undefined) {
      if (typeof f.figure !== "string" || f.figure.trim() === "") {
        problems.push(`${name}: figure must be a non-empty string`);
      }
    }

    if (typeof f.url !== "string") {
      problems.push(`${name}: url must be a string`);
    } else {
      let ok = false;
      try {
        ok = new URL(f.url).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) problems.push(`${name}: url must be a valid https URL`);
    }

    const y = f.year;
    if (typeof y !== "number" || !Number.isInteger(y) || y < 1900 || y > 2100) {
      problems.push(`${name}: year must be an integer from 1900 to 2100`);
    }
  });

  return problems;
}

export function getFact(id: string): Fact | undefined {
  return FACTS.find((f) => f.id === id);
}
