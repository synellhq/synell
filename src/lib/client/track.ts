import { postJson } from "./post";
import type { ConsentState } from "../consent";
import type { CtaLabel } from "../analytics";
import type { EventName } from "../store/types";

let state: ConsentState = "unset";

export function setConsent(v: ConsentState): void {
  state = v;
}

export function track(type: EventName, opts: { label?: CtaLabel } = {}): void {
  if (state !== "granted") return;
  try {
    const path = (globalThis.location ?? window.location).pathname;
    const payload: { type: EventName; path: string; label?: CtaLabel } = { type, path };
    if (type === "cta_click" && opts.label) payload.label = opts.label;

    let queued = false;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const json = JSON.stringify(payload);
        queued = navigator.sendBeacon("/api/events", new Blob([json], { type: "application/json" }));
      }
    } catch {
      queued = false;
    }
    if (!queued) postJson("/api/events", payload).catch(() => {});
  } catch {
    // never throw from tracking
  }
}
