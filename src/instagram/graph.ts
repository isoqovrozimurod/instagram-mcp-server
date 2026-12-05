import { config, log } from '../config.js';

export type QueryValue = string | number | boolean | null | undefined | unknown[] | Record<string, unknown>;
export type Query = Record<string, QueryValue>;

export interface GraphErrorBody {
  message?: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  error_user_title?: string;
  error_user_msg?: string;
  fbtrace_id?: string;
  is_transient?: boolean;
}

export class GraphApiError extends Error {
  readonly status: number;
  readonly code?: number;
  readonly subcode?: number;
  readonly type?: string;
  readonly userTitle?: string;
  readonly userMessage?: string;
  readonly fbtraceId?: string;
  readonly transient: boolean;

  constructor(status: number, body: GraphErrorBody | undefined, fallbackText?: string) {
    super(body?.message ?? fallbackText ?? `HTTP ${status}`);
    this.name = 'GraphApiError';
    this.status = status;
    this.code = body?.code;
    this.subcode = body?.error_subcode;
    this.type = body?.type;
    this.userTitle = body?.error_user_title;
    this.userMessage = body?.error_user_msg;
    this.fbtraceId = body?.fbtrace_id;
    this.transient = Boolean(body?.is_transient) || status >= 500 || body?.code === 1 || body?.code === 2;
  }

  /** A plain-language hint for the most common Graph API failures. */
  get hint(): string | undefined {
    switch (this.code) {
      case 190:
        return 'The access token is invalid or expired. Generate a new token (or reconnect the account) and update IG_ACCESS_TOKEN.';
      case 10:
      case 200:
      case 3:
        return 'Permission missing. Make sure the token was generated with the scope this feature needs (for example instagram_business_content_publish, instagram_business_manage_comments, instagram_business_manage_messages or instagram_business_manage_insights) and that the app has access to it.';
      case 4:
      case 17:
      case 32:
      case 613:
        return 'Rate limit reached. Wait a while before retrying.';
      case 9:
        return 'Publishing limit reached (content_publishing_limit). Wait before publishing again.';
      case 9004:
        return 'Instagram could not download the media. The URL must be public (no login, no redirects to HTML pages) and point straight to the file. Images must be JPEG.';
      case 9007:
        return 'The media container is not ready yet. Check it with ig_get_container_status and publish when status_code is FINISHED.';
      case 24:
        return 'The media was deleted or the ID does not belong to this account.';
      case 100:
        if (this.subcode === 33) {
          return 'Object does not exist, or this token cannot access it. Check the ID, and that the feature is available for this login type (some features require Facebook Login: hashtag search, business discovery, mentions, likes).';
        }
        return 'Invalid parameter. Check field/metric names and IDs. Some fields and metrics exist only for certain media types or only with Facebook Login.';
      case 10903:
        return 'This message is outside the allowed messaging window (the user must have messaged you within the last 24 hours).';
      case 551:
        return 'This person is not available to receive messages right now.';
      default:
        return undefined;
    }
  }

  toJSON(): Record<string, unknown> {
    return {
      error: this.message,
      status: this.status,
      code: this.code,
      error_subcode: this.subcode,
      type: this.type,
      user_title: this.userTitle,
      user_message: this.userMessage,
      fbtrace_id: this.fbtraceId,
      hint: this.hint,
    };
  }
}

export interface RequestOptions {
  query?: Query;
  /** JSON body for POST requests. */
  body?: Record<string, unknown>;
  /** Override the Graph host (e.g. graph.facebook.com). */
  host?: string;
  /** Use an absolute URL instead of host/version/path. */
  absoluteUrl?: string;
  /** Put the token into the query string instead of the Authorization header. */
  tokenInQuery?: boolean;
  /** Skip the API version prefix. */
  noVersion?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Retry attempts for transient errors (GET only by default). */
  retries?: number;
}

export function serializeQueryValue(value: QueryValue): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });

export { sleep };

/**
 * Low-level Graph API call. Authenticates with "Authorization: Bearer" so the
 * token never ends up in URLs or proxy logs.
 */
export async function graphFetch<T = any>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  token: string,
  opts: RequestOptions = {},
): Promise<T> {
  const cleanPath = path.replace(/^\/+/, '');
  const base = opts.absoluteUrl
    ? new URL(opts.absoluteUrl)
    : new URL(`https://${opts.host ?? 'graph.instagram.com'}/${opts.noVersion ? '' : `${config.apiVersion}/`}${cleanPath}`);

  for (const [k, v] of Object.entries(opts.query ?? {})) {
    const s = serializeQueryValue(v);
    if (s !== undefined) base.searchParams.set(k, s);
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.tokenInQuery) base.searchParams.set('access_token', token);
  else headers.Authorization = `Bearer ${token}`;

  let body: string | undefined;
  if (opts.body && method !== 'GET') {
    body = JSON.stringify(stripUndefined(opts.body));
    headers['Content-Type'] = 'application/json';
  }

  const retries = opts.retries ?? (method === 'GET' ? 2 : 0);
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? config.requestTimeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    try {
      const res = await fetch(base, { method, headers, body, signal });
      const text = await res.text();
      let json: any;
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = undefined;
      }
      if (!res.ok || (json && typeof json === 'object' && json.error)) {
        const errBody: GraphErrorBody | undefined =
          json?.error && typeof json.error === 'object'
            ? json.error
            : json?.error_message
              ? { message: json.error_message, type: json.error_type, code: json.code }
              : undefined;
        throw new GraphApiError(res.status, errBody, text.slice(0, 500) || res.statusText);
      }
      if (json === undefined) return { raw: text } as T;
      return json as T;
    } catch (err) {
      const transient =
        (err instanceof GraphApiError && err.transient) ||
        (err instanceof TypeError && /fetch failed/i.test(err.message));
      if (opts.signal?.aborted) throw err;
      if (transient && attempt < retries) {
        attempt++;
        const delay = 500 * 2 ** attempt;
        log(`Graph ${method} ${cleanPath} failed (${(err as Error).message}); retry ${attempt}/${retries} in ${delay}ms`);
        await sleep(delay, opts.signal);
        continue;
      }
      if ((err as Error)?.name === 'TimeoutError') {
        throw new Error(`Instagram API request timed out after ${opts.timeoutMs ?? config.requestTimeoutMs} ms (${method} ${cleanPath}).`);
      }
      throw err;
    }
  }
}

export interface Page<T = unknown> {
  data: T[];
  next_cursor?: string;
  previous_cursor?: string;
  has_more: boolean;
}

/** Normalizes Graph API cursor pagination into a compact shape. */
export function toPage<T = unknown>(json: any): Page<T> {
  const data: T[] = Array.isArray(json?.data) ? json.data : [];
  const paging = json?.paging ?? {};
  return {
    data,
    next_cursor: paging.next ? paging.cursors?.after : undefined,
    previous_cursor: paging.previous ? paging.cursors?.before : undefined,
    has_more: Boolean(paging.next),
  };
}
