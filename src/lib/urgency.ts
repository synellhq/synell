// Pure urgency model for "Your next six months". No side effects, no runtime imports.
import type { FactId } from "./facts";

export type Who = "child" | "me";
export type ChildAge = "6-9" | "10-12" | "13-17";
export type MeAge = "18-25" | "26+";
export type Age = ChildAge | MeAge;
export type Stage = "starting" | "adjusting" | "unsure";
export type Cadence = "monthly" | "quarterly" | "unsure";

export interface UrgencyInput {
  who: Who;
  age: Age;
  stage: Stage;
  cadence: Cadence;
}

export const AGE_BANDS = {
  child: ["6-9", "10-12", "13-17"],
  me: ["18-25", "26+"],
} as const;

export const STAGES: readonly Stage[] = ["starting", "adjusting", "unsure"];
export const CADENCES: readonly Cadence[] = ["monthly", "quarterly", "unsure"];

export const CADENCE_LABELS: Record<Cadence, string> = {
  monthly: "Monthly",
  quarterly: "Every 2-3 months",
  unsure: "Not sure",
};

export const STAGE_LABELS: Record<Stage, string> = {
  starting: "Just starting",
  adjusting: "Adjusting the dose",
  unsure: "Not sure yet",
};

export const AGE_LABELS: Record<Age, string> = {
  "6-9": "6-9 years",
  "10-12": "10-12 years",
  "13-17": "13-17 years",
  "18-25": "18-25 years",
  "26+": "26 and over",
};

export const DEFAULT_INPUT: UrgencyInput = {
  who: "child",
  age: "6-9",
  stage: "starting",
  cadence: "monthly",
};

export const HORIZON_WEEKS = 26;
export const HORIZON_DAYS = 182;
export const HORIZON_WEEKDAYS = 130;
export const CHECKINS_PER_WEEK = 5;
export const FIRST_REPORT_WEEK = 4;

export const DISCLAIMER =
  "Illustration built from published averages. Not a prediction for your family, not medical advice. Nothing you choose here is stored or sent.";

export interface UrgencyResult {
  input: UrgencyInput;
  guesswork: {
    visitWeeks: number[];
    visits: number;
    weekdaysBetweenVisits: number;
    gaps: { fromWeek: number; toWeek: number; label: "decided from memory" }[];
  };
  daily: {
    checksPerWeek: number;
    checkins: number;
    checkinsLabel: string;
    weeklySummaryFromWeek: number;
    firstReportWeek: number;
    visits: { week: number; bringsReport: boolean }[];
  };
  contextFactIds: FactId[];
  disclaimer: string;
}

const VISIT_WEEKS: Record<Cadence, readonly number[]> = {
  monthly: [4, 8, 13, 17, 21, 26],
  quarterly: [4, 13, 26],
  unsure: [4, 15, 26],
};

export function isValidInput(input: unknown): input is UrgencyInput {
  if (typeof input !== "object" || input === null) return false;
  const i = input as Record<string, unknown>;
  if (i.who !== "child" && i.who !== "me") return false;
  if (!STAGES.includes(i.stage as Stage)) return false;
  if (!CADENCES.includes(i.cadence as Cadence)) return false;
  return (AGE_BANDS[i.who] as readonly unknown[]).includes(i.age);
}

export function withWho(input: UrgencyInput, who: Who): UrgencyInput {
  if (input.who === who) return { ...input };
  return { ...input, who, age: AGE_BANDS[who][0] };
}

function contextFacts(input: UrgencyInput): FactId[] {
  const { who, age, stage, cadence } = input;
  const out: FactId[] = ["F6"];
  if (who === "child" && stage === "starting") out.push("F7");
  if (who === "child" && age === "6-9") out.push("F7");
  if (who === "child" && age === "13-17") out.push("F10", "F11");
  if (who === "me") out.push("F4", "F5");
  if (stage === "unsure" || stage === "adjusting") out.push("F8");
  if (who === "child" && cadence === "unsure") out.push("F9");
  return [...new Set(out)].slice(0, 3);
}

export function buildUrgency(input: UrgencyInput): UrgencyResult {
  if (!isValidInput(input)) throw new Error("Invalid urgency input");
  const weeks = [...VISIT_WEEKS[input.cadence]];
  const visits = weeks.length;
  return {
    input: { ...input },
    guesswork: {
      visitWeeks: [...weeks],
      visits,
      weekdaysBetweenVisits: Math.round(HORIZON_WEEKDAYS / visits),
      gaps: weeks.map((toWeek, idx) => ({
        fromWeek: idx === 0 ? 0 : weeks[idx - 1],
        toWeek,
        label: "decided from memory" as const,
      })),
    },
    daily: {
      checksPerWeek: CHECKINS_PER_WEEK,
      checkins: CHECKINS_PER_WEEK * HORIZON_WEEKS,
      checkinsLabel: "check-ins your prescriber can see (about 5 a week)",
      weeklySummaryFromWeek: 2,
      firstReportWeek: FIRST_REPORT_WEEK,
      visits: weeks.map((week) => ({ week, bringsReport: week >= FIRST_REPORT_WEEK })),
    },
    contextFactIds: contextFacts(input),
    disclaimer: DISCLAIMER,
  };
}
