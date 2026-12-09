import { env, features } from "../env";
import { createMemoryStore } from "./memory";
import { createFileStore } from "./file";
import type { Store } from "./types";

type Driver = "memory" | "file" | "supabase";

let store: Promise<Store> | null = null;
let resolved: Driver | null = null;
let warned = false;

function resolveDriver(): Driver {
  if (resolved) return resolved;
  let driver: Driver;
  if (env.STORAGE_DRIVER === "memory") {
    driver = "memory";
  } else if (env.STORAGE_DRIVER === "supabase" && features.supabase) {
    driver = "supabase";
  } else {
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

async function createStore(driver: Driver): Promise<Store> {
  if (driver === "memory") return createMemoryStore();
  if (driver === "supabase") {
    const mod = await import("./supabase");
    return mod.createSupabaseStore();
  }
  return createFileStore();
}

export function getStore(): Promise<Store> {
  if (!store) {
    store = createStore(resolveDriver()).catch((err) => {
      store = null;
      throw err;
    });
  }
  return store;
}

export function storageStatus(): { driver: Driver; persistent: boolean } {
  const driver = resolveDriver();
  return { driver, persistent: driver !== "memory" };
}
