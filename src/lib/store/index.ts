import { env } from "../env";
import { createMemoryStore } from "./memory";
import { createFileStore } from "./file";
import type { Store } from "./types";

type Driver = "memory" | "file";

let store: Store | null = null;
let resolved: Driver | null = null;
let warned = false;

function resolveDriver(): Driver {
  if (resolved) return resolved;
  let driver: Driver;
  if (env.STORAGE_DRIVER === "memory") {
    driver = "memory";
  } else {
    if (env.STORAGE_DRIVER === "supabase") {
      console.warn("STORAGE_DRIVER=supabase is not implemented yet; falling back to the local .data/ driver.");
    }
    driver = "file";
  }
  if (driver === "file" && env.NODE_ENV === "production" && !warned) {
    warned = true;
    console.warn(
      "WARNING: using file storage in production. Data in .data/ is lost on redeploy and not shared across instances; set STORAGE_DRIVER=supabase."
    );
  }
  resolved = driver;
  return driver;
}

export function getStore(): Store {
  if (!store) store = resolveDriver() === "memory" ? createMemoryStore() : createFileStore();
  return store;
}

export function storageStatus(): { driver: Driver; persistent: boolean } {
  const driver = resolveDriver();
  return { driver, persistent: driver === "file" };
}
