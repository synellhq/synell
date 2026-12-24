import { env, features } from "../env";
import { createMemoryStore } from "./memory";
import { createFileStore } from "./file";
import type { Store } from "./types";

type Driver = "memory" | "file" | "supabase" | "postgres";

let store: Promise<Store> | null = null;
let resolved: Driver | null = null;
let warned = false;

function resolveDriver(): Driver {
  if (resolved) return resolved;
  let driver: Driver;
  const wanted = env.STORAGE_DRIVER;
  if (wanted === "memory") {
    driver = "memory";
  } else if (wanted === "postgres") {
    driver = "postgres";
  } else if (wanted === "supabase" && features.supabase) {
    driver = "supabase";
  } else if (wanted === "file") {
    driver = "file";
  } else {
    if (env.NODE_ENV === "production") {
      throw new Error(
        `Storage driver ${wanted} is not usable in production: its credentials are missing. Set STORAGE_DRIVER=postgres with DATABASE_URL (or SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for supabase).`
      );
    }
    driver = "file";
  }
  if (driver === "file" && env.NODE_ENV === "production" && !warned) {
    warned = true;
    console.warn(
      "WARNING: using file storage in production. Data in .data/ is lost on redeploy and not shared across instances; set STORAGE_DRIVER=postgres with DATABASE_URL."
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
  if (driver === "postgres") {
    const mod = await import("./postgres");
    return mod.createPostgresStore();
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
