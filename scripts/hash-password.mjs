#!/usr/bin/env node
// Prints an ADMIN_PASSWORD_HASH for src/lib/env-schema.ts: scrypt$<salt>$<key> (base64url).
// Usage: npm run hash-password -- 'your password'
//    or: echo 'your password' | npm run hash-password
import { randomBytes, scryptSync } from "node:crypto";

const USAGE =
  "Usage: npm run hash-password -- 'your password'\n" +
  "   or: echo 'your password' | npm run hash-password\n";

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let password;
  if (process.argv[2] !== undefined) {
    password = process.argv[2];
  } else if (process.stdin.isTTY) {
    process.stderr.write(USAGE);
    process.exit(1);
  } else {
    password = (await readStdin()).replace(/[\r\n]+$/, "");
  }

  if (!password) {
    process.stderr.write("Error: password is empty.\n" + USAGE);
    process.exit(1);
  }

  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64);
  process.stdout.write(`scrypt$${salt.toString("base64url")}$${key.toString("base64url")}\n`);
}

await main();
