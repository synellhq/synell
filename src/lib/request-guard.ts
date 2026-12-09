export const MAX_BODY_BYTES = 8192;

export type GuardEnv = { SITE_URL: string; NODE_ENV: string };
export type GuardOptions = { methods: string[] };
export type GuardResult = { ok: true; body: unknown } | Response;

function reject(status: number, error: string, headers?: Record<string, string>): Response {
  return Response.json({ error }, { status, headers });
}

function originOf(value: string | null): string | null {
  if (!value) return null;
  try {
    const origin = new URL(value).origin;
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

/** Reads the body with a running byte count. Returns null once the cap is passed. */
async function readCapped(req: Request): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function guardRequest(
  req: Request,
  opts: GuardOptions,
  env: GuardEnv,
): Promise<GuardResult> {
  const methods = opts.methods.map((m) => m.toUpperCase());
  if (!methods.includes(req.method.toUpperCase())) {
    return reject(405, 'Method not allowed', { Allow: methods.join(', ') });
  }

  const mediaType = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return reject(415, 'Unsupported media type');
  }

  const origin = originOf(req.headers.get('origin'));
  const allowed = [originOf(env.SITE_URL)];
  if (env.NODE_ENV === 'development') allowed.push(originOf(req.url));
  if (!origin || !allowed.includes(origin)) {
    return reject(403, 'Forbidden');
  }

  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') {
    return reject(403, 'Forbidden');
  }

  if (req.headers.get('x-synell-request') !== '1') {
    return reject(403, 'Forbidden');
  }

  const lengthHeader = req.headers.get('content-length');
  if (lengthHeader !== null && Number(lengthHeader) > MAX_BODY_BYTES) {
    return reject(413, 'Payload too large');
  }

  const bytes = await readCapped(req);
  if (bytes === null) return reject(413, 'Payload too large');
  if (bytes.byteLength === 0) return reject(400, 'Invalid JSON');

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return reject(400, 'Invalid JSON');
  }
}
