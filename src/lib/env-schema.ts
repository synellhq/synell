// Pure, dependency-free environment parser. No imports, no global env access, no logging:
// callers pass the source object in. Error text is built only from var names and
// fixed wording so secret values never leak into logs.

export type NodeEnv = "development" | "production" | "test";
export type StorageDriver = "memory" | "file" | "supabase" | "postgres";

export type Env = {
  NODE_ENV: NodeEnv;
  SITE_URL: string;
  STORAGE_DRIVER: StorageDriver;
  EMAIL_DAILY_CAP: number;
  SIGNUP_DAILY_CAP: number;
  EVENTS_DAILY_CAP: number;
  ADMIN_PASSWORD_HASH: string | undefined;
  ADMIN_SESSION_SECRET: string | undefined;
  SUPABASE_URL: string | undefined;
  SUPABASE_SERVICE_ROLE_KEY: string | undefined;
  RESEND_API_KEY: string | undefined;
  EMAIL_FROM: string | undefined;
  TRUST_PROXY: boolean;
  ANALYTICS_SALT: string | undefined;
  CONTACT_EMAIL: string | undefined;
  DATABASE_URL: string | undefined;
  TESTERS_OPEN: boolean;
};

export type Features = { supabase: boolean; email: boolean; admin: boolean };

export type ParsedEnv = { env: Env; features: Features; warnings: string[] };

const KEYS = [
  "NODE_ENV",
  "SITE_URL",
  "STORAGE_DRIVER",
  "EMAIL_DAILY_CAP",
  "SIGNUP_DAILY_CAP",
  "EVENTS_DAILY_CAP",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "TRUST_PROXY",
  "ANALYTICS_SALT",
  "CONTACT_EMAIL",
  "DATABASE_URL",
  "TESTERS_OPEN",
] as const;

type Key = (typeof KEYS)[number];

const NODE_ENVS: readonly NodeEnv[] = ["development", "production", "test"];
const STORAGE_DRIVERS: readonly StorageDriver[] = ["memory", "file", "supabase", "postgres"];
const ADMIN_HASH_RE = /^scrypt\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+$/;
const CAP_RE = /^\d+$/;
const MIN_SESSION_SECRET = 32;
const DEFAULT_SITE_URL = "http://localhost:3000";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function isPostgresUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "postgres:" || u.protocol === "postgresql:";
  } catch {
    return false;
  }
}

export function parseEnv(source: Record<string, string | undefined>): ParsedEnv {
  const raw = {} as Record<Key, string | undefined>;
  for (const key of KEYS) {
    const v = source[key];
    const t = typeof v === "string" ? v.trim() : undefined;
    raw[key] = t ? t : undefined;
  }

  const problems: string[] = [];
  const warnings: string[] = [];
  const problem = (name: Key, what: string, fix: string) => {
    problems.push(`${name}: ${what}. Fix: ${fix}.`);
  };

  // core
  let nodeEnv: NodeEnv = "development";
  if (raw.NODE_ENV !== undefined) {
    if ((NODE_ENVS as readonly string[]).includes(raw.NODE_ENV)) {
      nodeEnv = raw.NODE_ENV as NodeEnv;
    } else {
      problem("NODE_ENV", "not a recognised value", "set it to development, production or test");
    }
  }
  const isProd = nodeEnv === "production";

  let siteUrl = DEFAULT_SITE_URL;
  if (raw.SITE_URL === undefined) {
    if (isProd) {
      problem("SITE_URL", "required in production", "set it to the public http(s) URL of the site");
    }
  } else if (!isHttpUrl(raw.SITE_URL)) {
    problem("SITE_URL", "not a valid http(s) URL", "set it to a full URL such as https://example.com");
  } else {
    siteUrl = raw.SITE_URL;
  }

  // admin
  const hash = raw.ADMIN_PASSWORD_HASH;
  const secret = raw.ADMIN_SESSION_SECRET;
  let adminValid = true;
  if (hash !== undefined && !ADMIN_HASH_RE.test(hash)) {
    adminValid = false;
    problem("ADMIN_PASSWORD_HASH", "not in the expected format", "set it to an scrypt$salt$hash string");
  }
  if (secret !== undefined && secret.length < MIN_SESSION_SECRET) {
    adminValid = false;
    problem(
      "ADMIN_SESSION_SECRET",
      `shorter than ${MIN_SESSION_SECRET} characters`,
      `set it to a random string of at least ${MIN_SESSION_SECRET} characters`
    );
  }
  if (hash !== undefined && secret === undefined) {
    problem(
      "ADMIN_SESSION_SECRET",
      "missing while ADMIN_PASSWORD_HASH is set",
      "set both ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET, or neither"
    );
  }
  if (secret !== undefined && hash === undefined) {
    problem(
      "ADMIN_PASSWORD_HASH",
      "missing while ADMIN_SESSION_SECRET is set",
      "set both ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET, or neither"
    );
  }
  const adminOn = hash !== undefined && secret !== undefined && adminValid;
  if (hash === undefined && secret === undefined) {
    warnings.push(
      "ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET are unset: the admin area is disabled."
    );
  }

  // supabase
  const supaUrl = raw.SUPABASE_URL;
  const supaKey = raw.SUPABASE_SERVICE_ROLE_KEY;
  let supaValid = true;
  if (supaUrl !== undefined && !isHttpUrl(supaUrl)) {
    supaValid = false;
    problem("SUPABASE_URL", "not a valid http(s) URL", "set it to your Supabase project URL");
  }
  if (supaUrl !== undefined && supaKey === undefined) {
    problem(
      "SUPABASE_SERVICE_ROLE_KEY",
      "missing while SUPABASE_URL is set",
      "set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither"
    );
  }
  if (supaKey !== undefined && supaUrl === undefined) {
    problem(
      "SUPABASE_URL",
      "missing while SUPABASE_SERVICE_ROLE_KEY is set",
      "set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither"
    );
  }
  const supaSet = supaUrl !== undefined && supaKey !== undefined;
  const supabaseOn = supaSet && supaValid;
  if (supaUrl === undefined && supaKey === undefined) {
    warnings.push(
      "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are unset: Supabase storage is disabled."
    );
  }

  // email
  const resendKey = raw.RESEND_API_KEY;
  const emailFrom = raw.EMAIL_FROM;
  if (resendKey !== undefined && emailFrom === undefined) {
    problem(
      "EMAIL_FROM",
      "missing while RESEND_API_KEY is set",
      "set both RESEND_API_KEY and EMAIL_FROM, or neither"
    );
  }
  if (emailFrom !== undefined && resendKey === undefined) {
    problem(
      "RESEND_API_KEY",
      "missing while EMAIL_FROM is set",
      "set both RESEND_API_KEY and EMAIL_FROM, or neither"
    );
  }
  const emailOn = resendKey !== undefined && emailFrom !== undefined;
  if (resendKey === undefined && emailFrom === undefined) {
    warnings.push("RESEND_API_KEY and EMAIL_FROM are unset: outgoing email is disabled.");
  }

  // caps
  const cap = (name: Key, fallback: number): number => {
    const v = raw[name];
    if (v === undefined) return fallback;
    if (!CAP_RE.test(v) || Number(v) <= 0) {
      problem(name, "not a positive whole number", `set it to an integer above 0 or unset it to use ${fallback}`);
      return fallback;
    }
    return Number(v);
  };
  const emailCap = cap("EMAIL_DAILY_CAP", 80);
  const signupCap = cap("SIGNUP_DAILY_CAP", 2000);
  const eventsCap = cap("EVENTS_DAILY_CAP", 20000);

  // proxy
  let trustProxy = true;
  if (raw.TRUST_PROXY !== undefined) {
    const v = raw.TRUST_PROXY.toLowerCase();
    if (v === "true" || v === "1") {
      trustProxy = true;
    } else if (v === "false" || v === "0") {
      trustProxy = false;
    } else {
      problem("TRUST_PROXY", "not a boolean", "set it to true or false, or unset it to use true");
    }
  }

  // tester pages / sign-up
  let testersOpen = false;
  if (raw.TESTERS_OPEN !== undefined) {
    const v = raw.TESTERS_OPEN.toLowerCase();
    if (v === "true" || v === "1") {
      testersOpen = true;
    } else if (v === "false" || v === "0") {
      testersOpen = false;
    } else {
      problem("TESTERS_OPEN", "not a boolean", "set it to true or false, or unset it to use false");
    }
  }

  // database
  const dbUrl = raw.DATABASE_URL;
  const dbValid = dbUrl !== undefined && isPostgresUrl(dbUrl);
  if (dbUrl !== undefined && !dbValid) {
    problem(
      "DATABASE_URL",
      "not a valid postgres:// or postgresql:// connection string",
      "set it to your pooled Postgres connection string"
    );
  }

  // storage
  let storage: StorageDriver = "file";
  if (raw.STORAGE_DRIVER !== undefined) {
    const driver = raw.STORAGE_DRIVER.toLowerCase();
    if ((STORAGE_DRIVERS as readonly string[]).includes(driver)) {
      storage = driver as StorageDriver;
      if (storage === "supabase" && !supaSet) {
        problem(
          "STORAGE_DRIVER",
          "set to supabase but the Supabase settings are incomplete",
          "set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or choose memory or file"
        );
      }
      if (storage === "postgres" && !dbValid) {
        problem(
          "STORAGE_DRIVER",
          "set to postgres but DATABASE_URL is missing or invalid",
          "set DATABASE_URL to a postgres:// connection string, or choose another driver"
        );
      }
    } else {
      problem("STORAGE_DRIVER", "not a recognised value", "set it to memory, file, supabase or postgres");
    }
  } else if (isProd) {
    if (dbValid) {
      storage = "postgres";
    } else if (supaSet) {
      storage = "supabase";
    } else {
      problem(
        "STORAGE_DRIVER",
        "no storage configured in production",
        "set DATABASE_URL (or SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY), or set STORAGE_DRIVER explicitly"
      );
    }
  }

  // contact email: optional, never fatal
  let contactEmail = raw.CONTACT_EMAIL;
  if (contactEmail !== undefined && !EMAIL_RE.test(contactEmail)) {
    contactEmail = undefined;
    warnings.push("CONTACT_EMAIL is not a valid email address: falling back to the default contact address.");
  }

  if (problems.length > 0) {
    throw new Error(["Invalid environment configuration:", ...problems].join("\n"));
  }

  return {
    env: {
      NODE_ENV: nodeEnv,
      SITE_URL: siteUrl,
      STORAGE_DRIVER: storage,
      EMAIL_DAILY_CAP: emailCap,
      SIGNUP_DAILY_CAP: signupCap,
      EVENTS_DAILY_CAP: eventsCap,
      ADMIN_PASSWORD_HASH: hash,
      ADMIN_SESSION_SECRET: secret,
      SUPABASE_URL: supaUrl,
      SUPABASE_SERVICE_ROLE_KEY: supaKey,
      RESEND_API_KEY: resendKey,
      EMAIL_FROM: emailFrom,
      TRUST_PROXY: trustProxy,
      ANALYTICS_SALT: raw.ANALYTICS_SALT,
      CONTACT_EMAIL: contactEmail,
      DATABASE_URL: dbValid ? dbUrl : undefined,
      TESTERS_OPEN: testersOpen,
    },
    features: { supabase: supabaseOn, email: emailOn, admin: adminOn },
    warnings,
  };
}
