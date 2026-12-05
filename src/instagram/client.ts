import fs from 'node:fs/promises';
import path from 'node:path';
import { config, graphHost, type LoginType } from '../config.js';
import type { StoredAccount } from '../store.js';
import { graphFetch, GraphApiError, sleep, toPage, type Page, type Query, type RequestOptions } from './graph.js';

export interface ProgressReporter {
  (message: string, progress?: number, total?: number): Promise<void> | void;
}

export type ContainerStatus = 'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED' | string;

const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.m4v']);
const MAX_LOCAL_VIDEO_BYTES = 1024 * 1024 * 1024; // 1 GB

/** Checks a local video file before anything is created on Instagram. Returns its absolute path and size. */
export async function checkLocalVideo(filePath: string): Promise<{ path: string; size: number }> {
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(ext)) {
    throw new Error(`Only video files can be uploaded from disk (${[...VIDEO_EXTENSIONS].join(', ')}). Got "${ext || 'no extension'}". Images must be given as a public JPEG URL.`);
  }
  let stat;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new Error(`File not found: ${resolved}. Note: video_path refers to the machine where the MCP server runs.`);
  }
  if (!stat.isFile()) throw new Error(`Not a file: ${resolved}`);
  if (stat.size > MAX_LOCAL_VIDEO_BYTES) {
    throw new Error(`Video is ${(stat.size / 1024 / 1024).toFixed(0)} MB; the limit for local uploads is ${MAX_LOCAL_VIDEO_BYTES / 1024 / 1024} MB.`);
  }
  return { path: resolved, size: stat.size };
}

/**
 * Instagram Graph API client bound to one connected account.
 * Works with both "Instagram API with Instagram Login" (graph.instagram.com)
 * and "Instagram API with Facebook Login" (graph.facebook.com).
 */
export class InstagramClient {
  constructor(
    readonly account: StoredAccount,
    private readonly tokenProvider: () => Promise<string>,
  ) {}

  get loginType(): LoginType {
    return this.account.loginType;
  }

  get host(): string {
    return graphHost(this.account.loginType);
  }

  get igUserId(): string {
    return this.account.igUserId;
  }

  get isFacebookLogin(): boolean {
    return this.account.loginType === 'facebook';
  }

  /** Node used for Direct messaging endpoints (Page ID with Facebook Login, IG user ID otherwise). */
  get messagingNodeId(): string {
    return this.isFacebookLogin && this.account.pageId ? this.account.pageId : this.igUserId;
  }

  /** Substitutes {ig_user_id}, {me} and {page_id} placeholders in a Graph path. */
  resolvePath(p: string): string {
    return p
      .replaceAll('{ig_user_id}', this.igUserId)
      .replaceAll('{ig_id}', this.igUserId)
      .replaceAll('{page_id}', this.account.pageId ?? this.igUserId);
  }

  async request<T = any>(method: 'GET' | 'POST' | 'DELETE', p: string, opts: RequestOptions = {}): Promise<T> {
    const token = await this.tokenProvider();
    return graphFetch<T>(method, this.resolvePath(p), token, { host: this.host, ...opts });
  }

  get<T = any>(p: string, query?: Query, opts: RequestOptions = {}): Promise<T> {
    return this.request<T>('GET', p, { ...opts, query });
  }

  post<T = any>(p: string, body?: Record<string, unknown>, opts: RequestOptions = {}): Promise<T> {
    return this.request<T>('POST', p, { ...opts, body });
  }

  delete<T = any>(p: string, query?: Query, opts: RequestOptions = {}): Promise<T> {
    return this.request<T>('DELETE', p, { ...opts, query });
  }

  async getPage<T = unknown>(p: string, query?: Query, opts: RequestOptions = {}): Promise<Page<T>> {
    return toPage<T>(await this.get(p, query, opts));
  }

  /** Collects up to `max` items following cursors. */
  async collect<T = unknown>(p: string, query: Query, max: number, opts: RequestOptions = {}): Promise<Page<T>> {
    const items: T[] = [];
    let after = query.after as string | undefined;
    let last: Page<T> = { data: [], has_more: false };
    while (items.length < max) {
      last = await this.getPage<T>(p, { ...query, after, limit: Math.min(100, max - items.length) }, opts);
      items.push(...last.data);
      if (!last.has_more || !last.next_cursor || last.data.length === 0) break;
      after = last.next_cursor;
    }
    return { ...last, data: items.slice(0, max) };
  }

  // ------------------------------------------------------------------
  // Content publishing helpers
  // ------------------------------------------------------------------

  async createContainer(params: Record<string, unknown>, signal?: AbortSignal): Promise<{ id: string; uri?: string }> {
    return this.post(`${this.igUserId}/media`, params, { signal });
  }

  async getContainerStatus(containerId: string, signal?: AbortSignal): Promise<{ id: string; status_code: ContainerStatus; status?: string }> {
    return this.get(containerId, { fields: 'id,status_code,status' }, { signal });
  }

  /**
   * Uploads a local video file through the resumable upload (rupload) protocol.
   * The container must have been created with upload_type=resumable.
   */
  async uploadLocalVideo(containerId: string, filePath: string, uploadUri?: string, signal?: AbortSignal): Promise<unknown> {
    const { path: resolved, size } = await checkLocalVideo(filePath);
    const bytes = await fs.readFile(resolved);
    const token = await this.tokenProvider();
    const url = uploadUri ?? `https://rupload.facebook.com/ig-api-upload/${config.apiVersion}/${containerId}`;
    const timeout = AbortSignal.timeout(15 * 60_000);
    // rupload takes the raw bytes plus "Authorization: OAuth <token>", offset and file_size headers.
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${token}`,
        offset: '0',
        file_size: String(size),
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    if (!res.ok || json?.success === false || json?.error) {
      throw new GraphApiError(
        res.status,
        typeof json?.error === 'object' ? json.error : { message: json?.debug_info?.message ?? (text.slice(0, 500) || `Upload failed (HTTP ${res.status})`) },
      );
    }
    return json;
  }

  /**
   * Polls a container until it is FINISHED (or fails / times out).
   * Images are usually ready instantly; videos can take a few minutes.
   */
  async waitForContainer(
    containerId: string,
    maxWaitSeconds: number,
    progress?: ProgressReporter,
    signal?: AbortSignal,
  ): Promise<{ status_code: ContainerStatus; status?: string; waited_seconds: number }> {
    const started = Date.now();
    let delay = 2000;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const st = await this.getContainerStatus(containerId, signal);
      const waited = Math.round((Date.now() - started) / 1000);
      if (st.status_code === 'FINISHED' || st.status_code === 'PUBLISHED') {
        return { status_code: st.status_code, status: st.status, waited_seconds: waited };
      }
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') {
        throw new Error(`Media container ${containerId} failed with status ${st.status_code}${st.status ? `: ${st.status}` : ''}. Check that the media meets Instagram's format requirements (aspect ratio, duration, codec, size).`);
      }
      if (waited >= maxWaitSeconds) {
        return { status_code: st.status_code, status: st.status, waited_seconds: waited };
      }
      await progress?.(`Instagram is processing the media (status: ${st.status_code}, ${waited}s)…`, waited, maxWaitSeconds);
      await sleep(delay, signal);
      delay = Math.min(delay * 1.5, 10_000);
    }
  }

  async publishContainer(containerId: string, signal?: AbortSignal): Promise<{ id: string }> {
    return this.post(`${this.igUserId}/media_publish`, { creation_id: containerId }, { signal });
  }

  async getPublishedMedia(mediaId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    try {
      return await this.get(mediaId, { fields: 'id,permalink,media_type,media_product_type,timestamp,shortcode' }, { signal });
    } catch {
      return { id: mediaId };
    }
  }
}
