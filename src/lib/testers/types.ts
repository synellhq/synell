export type Slot = "morning" | "afternoon";

export type EndReason = "completed" | "quit" | "timeout";

export type NewTester = {
  timezone: string;
  startDate: string;
  safeSpot: string;
  haveToThing: string;
  ownQuestion: string;
  checkTimes: { morning: string; afternoon: string };
  tone: string;
  hasAdhd: boolean;
  takesMeds: boolean;
  personLinkHash: string | null;
  consentVersion: string;
  consentedAt: string;
  isTeam: boolean;
};

export type Tester = NewTester & {
  id: string;
  tokenHash: string;
  createdAt: string;
  revokedAt: string | null;
};

export type Check = {
  id: string;
  testerId: string;
  /** YYYY-MM-DD */
  day: string;
  slot: Slot;
  startedAt: string;
  endedAt: string | null;
  endReason: EndReason | null;
  deviceInfo: string | null;
};

export type Tap = {
  id: string;
  testerId: string;
  checkId: string;
  tMs: number;
  createdAt: string;
};

export type Answer = {
  id: string;
  testerId: string;
  checkId: string;
  question: string;
  value: string | number | boolean;
  createdAt: string;
};

/** Data access bound to one tester; every method only sees that tester's rows. */
export type TesterScope = {
  testerId: string;
  startCheck(input: { day: string; slot: Slot; deviceInfo?: string }): Promise<Check>;
  endCheck(checkId: string, input: { endReason: EndReason }): Promise<Check | null>;
  listChecks(): Promise<Check[]>;
  addTap(checkId: string, input: { tMs: number }): Promise<Tap | null>;
  listTaps(checkId?: string): Promise<Tap[]>;
  addAnswer(checkId: string, input: { question: string; value: string | number | boolean }): Promise<Answer | null>;
  listAnswers(checkId?: string): Promise<Answer[]>;
};

export type TesterStore = {
  createTester(input: NewTester): Promise<{ tester: Tester; token: string }>;
  revokeTester(testerId: string): Promise<boolean>;
  resolveToken(token: unknown): Promise<Tester | null>;
  forTester(testerId: string): TesterScope;
};
