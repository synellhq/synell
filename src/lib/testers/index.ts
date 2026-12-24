import { createTesterStore } from "./memory";
import { createPostgresTesterStore } from "./postgres";
import type { QueryClient } from "./postgres";
import type { TesterStore } from "./types";

let store: Promise<TesterStore> | null = null;
let warned = false;

async function createStore(): Promise<TesterStore> {
  const { env } = await import("../env");
  if (env.STORAGE_DRIVER === "postgres" && env.DATABASE_URL) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(env.DATABASE_URL, { prepare: false, onnotice: () => {} });
    const client: QueryClient = {
      async query(text, params = []) {
        const rows = await sql.unsafe(text, params as never[]);
        return { rows: [...rows], rowCount: rows.count };
      },
    };
    return createPostgresTesterStore({ client });
  }
  if (env.NODE_ENV === "production" && !warned) {
    warned = true;
    console.warn(
      "WARNING: tester data is kept in memory in production. It is lost on restart and not shared across instances; set STORAGE_DRIVER=postgres and DATABASE_URL."
    );
  }
  return createTesterStore();
}

/** The tester store for this process; the promise is cached, and reset if init fails. */
export function getTesterStore(): Promise<TesterStore> {
  if (!store) {
    store = createStore().catch((err) => {
      store = null;
      throw err;
    });
  }
  return store;
}
