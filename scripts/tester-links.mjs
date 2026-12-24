#!/usr/bin/env node
// Creates or revokes tester links against DATABASE_URL.
//   node scripts/tester-links.mjs create          non-team link (needs TESTERS_OPEN=true)
//   node scripts/tester-links.mjs create --team   team link
//   node scripts/tester-links.mjs revoke <id>
// The link is printed once on stdout. Nothing is written to disk.
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));

const USAGE = `usage:
  node scripts/tester-links.mjs create          create a non-team link (requires TESTERS_OPEN=true)
  node scripts/tester-links.mjs create --team   create a team link
  node scripts/tester-links.mjs revoke <id>     revoke a link by tester id`;

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;

/** Returns { command: "create", isTeam } | { command: "revoke", id } | null for bad input. */
export function parseArgs(args) {
  const [command, ...rest] = args;
  if (command === "create") {
    if (rest.length === 0) return { command, isTeam: false };
    if (rest.length === 1 && rest[0] === "--team") return { command, isTeam: true };
    return null;
  }
  if (command === "revoke") {
    if (rest.length === 1 && rest[0] !== "" && !rest[0].startsWith("-")) return { command, id: rest[0] };
    return null;
  }
  return null;
}

function placeholderProfile(isTeam) {
  const nowIso = new Date().toISOString();
  return {
    timezone: "UTC",
    startDate: nowIso.slice(0, 10),
    safeSpot: "",
    haveToThing: "",
    ownQuestion: "",
    checkTimes: { morning: "09:00", afternoon: "15:00" },
    tone: "plain",
    hasAdhd: false,
    takesMeds: false,
    personLinkHash: null,
    consentVersion: "pending",
    consentedAt: nowIso,
    isTeam,
  };
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }

  await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
  const links = await import(pathToFileURL(join(repoRoot, "src/lib/testers/links.ts")).href);

  const open = process.env.TESTERS_OPEN === "true";
  if (parsed.command === "create") {
    try {
      links.assertLinkAllowed({ isTeam: parsed.isTeam, open });
    } catch (err) {
      console.error(err instanceof links.LinkGateError ? err.message : "link gate check failed");
      process.exitCode = 1;
      return;
    }
  }

  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error("DATABASE_URL is not set: set it to the Postgres connection string.");
    process.exitCode = 1;
    return;
  }

  let sql;
  try {
    const { createPostgresTesterStore } = await import(
      pathToFileURL(join(repoRoot, "src/lib/testers/postgres.ts")).href
    );
    const { default: postgres } = await import("postgres");
    sql = postgres(url, { prepare: false, onnotice: () => {} });
    const client = {
      async query(text, params = []) {
        const rows = await sql.unsafe(text, params);
        return { rows: [...rows], rowCount: rows.count };
      },
    };
    const store = createPostgresTesterStore({ client });

    if (parsed.command === "create") {
      const { tester, token } = await links.createLink(store, placeholderProfile(parsed.isTeam), { open });
      const base = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
      console.log(`${base}/t/${token}`);
      console.error(`tester id: ${tester.id}`);
    } else {
      const ok = await links.revokeLink(store, parsed.id);
      if (ok) {
        console.log(`revoked ${parsed.id}`);
      } else {
        console.error(`no such link: ${parsed.id}`);
        process.exitCode = 1;
      }
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : "tester-links failed");
    process.exitCode = 1;
  } finally {
    if (sql) await sql.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
