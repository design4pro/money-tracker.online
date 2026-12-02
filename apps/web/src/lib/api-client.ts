/** A failed API call, with the message the form should show. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable `error` of the response body, for example `share_over_capacity`. */
    readonly code?: string,
    /** The parsed response body, for errors that carry details such as a list of problems. */
    readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorBody {
  error?: string;
  message?: string;
  issues?: { path?: (string | number)[]; message?: string }[];
}

function describe(body: ErrorBody | null, status: number): string {
  if (body?.issues?.length) {
    return body.issues.map((i) => [i.path?.join('.'), i.message].filter(Boolean).join(': ')).join('; ');
  }
  return body?.message ?? `Request failed (${status})`;
}

/** Same-origin call to the API (the web Worker forwards `/api/*`), so the session cookie goes along. */
export async function apiSend<T = unknown>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => null)) as (T & ErrorBody) | null;
  if (!res.ok) throw new ApiError(describe(payload, res.status), res.status, payload?.error, payload);
  return payload as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const payload = (await res.json().catch(() => null)) as (T & ErrorBody) | null;
  if (!res.ok) throw new ApiError(describe(payload, res.status), res.status, payload?.error, payload);
  return payload as T;
}
