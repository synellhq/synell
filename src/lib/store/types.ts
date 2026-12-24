import type { Role, AgeRange } from "../interview-form";

export interface WaitlistSignup {
  id: string;
  email: string;
  createdAt: string;
}

export type InterviewStatus = "new" | "contacted" | "scheduled" | "done" | "declined";

export interface InterviewRequest {
  id: string;
  name: string;
  email: string;
  role: Role;
  ageRange: AgeRange;
  status: InterviewStatus;
  createdAt: string;
}

export type EventName =
  | "pageview"
  | "cta_click"
  | "waitlist_submitted"
  | "interview_submitted"
  | "interactive_completed"
  | "sources_opened";

export interface AnalyticsEvent {
  id: string;
  type: EventName;
  path: string;
  label?: string;
  visitorHash: string | null;
  createdAt: string;
}

export interface NewSignup {
  email: string;
}

export interface NewInterview {
  name: string;
  email: string;
  role: Role;
  ageRange: AgeRange;
}

export interface NewEvent {
  type: EventName;
  path: string;
  label?: string;
  visitorHash: string;
}

export interface ListOptions {
  limit?: number;
  cursor?: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface EventSummary {
  days: number;
  total: number;
  byDay: { day: string; count: number }[];
  byPath: { path: string; count: number }[];
  ctaClicks: { label: string; count: number }[];
  uniqueVisitors: number;
  waitlistSubmitted: number;
  interactiveCompleted: number;
}

/** Hash-free daily total of pruned raw events for one type+path. */
export interface EventRollup {
  day: string;
  type: EventName;
  path: string;
  count: number;
}

export interface Store {
  addSignup(input: NewSignup): Promise<{ created: boolean; signup: WaitlistSignup }>;
  addInterview(input: NewInterview): Promise<InterviewRequest>;
  addEvent(input: NewEvent): Promise<AnalyticsEvent>;
  listSignups(opts?: ListOptions): Promise<Page<WaitlistSignup>>;
  listInterviews(opts?: ListOptions): Promise<Page<InterviewRequest>>;
  listEvents(opts?: ListOptions): Promise<Page<AnalyticsEvent>>;
  countSignups(): Promise<number>;
  countInterviews(): Promise<number>;
  countEvents(): Promise<number>;
  eventSummary(opts: { days: number }): Promise<EventSummary>;
  updateInterviewStatus(id: string, status: InterviewStatus): Promise<InterviewRequest | null>;
  /** Rolls raw events older than cutoff into daily totals, then deletes them. */
  pruneEvents(cutoff: Date): Promise<{ pruned: number }>;
}
