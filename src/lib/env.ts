import "server-only";
import { parseEnv } from "./env-schema";

const parsed = parseEnv(process.env);
for (const w of parsed.warnings) console.warn(w);

export const env = parsed.env;
export const features = parsed.features;
