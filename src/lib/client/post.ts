export class PostJsonError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.name = 'PostJsonError';
    this.status = status;
    this.data = data;
  }
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const error = (data as { error?: unknown }).error;
    if (typeof error === 'string') return error;
  }
  return `Request failed with status ${status}`;
}

export async function postJson<T = unknown>(url: string, body: unknown): Promise<T> {
  const res = await globalThis.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Synell-Request': '1' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await readJson(res);
  if (!res.ok) throw new PostJsonError(errorMessage(data, res.status), res.status, data);
  return data as T;
}
