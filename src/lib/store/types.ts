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

export interface AnalyticsEvent {
  id: string;
  name: string;
  path: string;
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
  name: string;
  path: string;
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
}
