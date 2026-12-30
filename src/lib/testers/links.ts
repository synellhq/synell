import type { NewTester, Tester, TesterStore } from "./types";

/** Thrown when a non-team tester link is requested while tester links are closed. */
export class LinkGateError extends Error {
  constructor() {
    super("Non-team tester links are blocked. Set TESTERS_OPEN=true to allow them.");
    this.name = "LinkGateError";
  }
}

/** Fails closed: passes only for strict `isTeam === true` or `open === true`. */
export function assertLinkAllowed({ isTeam, open }: { isTeam: unknown; open: unknown }): void {
  if (isTeam === true || open === true) return;
  throw new LinkGateError();
}

/** Creates a tester link after the gate passes; a blocked request never touches the store. */
export async function createLink(
  store: TesterStore,
  input: NewTester,
  { open }: { open: boolean }
): Promise<{ tester: Tester; token: string }> {
  assertLinkAllowed({ isTeam: input?.isTeam, open });
  return store.createTester({ ...input, isTeam: input.isTeam === true });
}

/** Revokes a tester link; non-string or empty ids return false without calling the store. */
export async function revokeLink(store: TesterStore, id: unknown): Promise<boolean> {
  if (typeof id !== "string" || id === "") return false;
  return store.revokeTester(id);
}
