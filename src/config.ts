import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SERVER_NAME = 'instagram-mcp-server';
export const SERVER_VERSION = '1.0.0';

export type LoginType = 'instagram' | 'facebook';

/**
 * Loads a .env file without overriding variables that are already set
 * (for example the "env" block of claude_desktop_config.json).
 */
function loadDotEnv(): string | undefined {
  const candidates = [
    process.env.INSTAGRAM_MCP_ENV_FILE,
    path.join(process.cwd(), '.env'),
    path.join(PROJECT_ROOT, '.env'),
  ].filter((p): p is string => Boolean(p));

  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = parseEnv(fs.readFileSync(file, 'utf8'));
      for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined && value !== undefined) process.env[key] = value;
      }
      return file;
    } catch {
      // ignore malformed or unreadable files and try the next one
    }
  }
  return undefined;
}

const loadedEnvFile = loadDotEnv();

function str(...names: string[]): string | undefined {
  for (const name of names) {
    const v = process.env[name]?.trim();
    if (v) return v;
  }
  return undefined;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name]?.trim().toLowerCase();
  if (!v) return fallback;
  return ['1', 'true', 'yes', 'on', 'ha'].includes(v);
}

function int(name: string, fallback: number): number {
  const v = process.env[name]?.trim();
  if (!v) return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function list(name: string): string[] {
  return (process.env[name] ?? '')
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function expandHome(p: string): string {
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

const port = int('PORT', 3000);
const rawPublicUrl = str('PUBLIC_URL', 'MCP_PUBLIC_URL') ?? `http://localhost:${port}`;

const loginTypeRaw = (str('IG_LOGIN_TYPE') ?? 'auto').toLowerCase();

export const config = {
  loadedEnvFile,

  // ---- Instagram Graph API ----
  /** Static long-lived access token (Instagram Login "IG..." or Facebook Login "EAA..."). */
  accessToken: str('IG_ACCESS_TOKEN', 'INSTAGRAM_ACCESS_TOKEN'),
  /** Instagram professional account ID. Discovered automatically when omitted. */
  igUserId: str('IG_USER_ID', 'INSTAGRAM_USER_ID'),
  /** Facebook Page ID linked to the Instagram account (Facebook Login only). */
  fbPageId: str('FB_PAGE_ID'),
  loginType: (loginTypeRaw === 'instagram' || loginTypeRaw === 'facebook' ? loginTypeRaw : 'auto') as
    | LoginType
    | 'auto',
  apiVersion: (str('IG_API_VERSION') ?? 'v27.0').replace(/^(?!v)/, 'v'),
  autoRefresh: bool('IG_AUTO_REFRESH', true),
  requestTimeoutMs: int('IG_REQUEST_TIMEOUT_MS', 60_000),
  publishMaxWaitSeconds: int('IG_PUBLISH_MAX_WAIT', 240),
  readOnly: bool('IG_READ_ONLY', false),
  disabledTools: new Set(list('IG_DISABLED_TOOLS')),

  // ---- Instagram app (only needed for "Login with Instagram" in HTTP mode) ----
  appId: str('IG_APP_ID', 'INSTAGRAM_APP_ID'),
  appSecret: str('IG_APP_SECRET', 'INSTAGRAM_APP_SECRET'),
  oauthScopes:
    list('IG_OAUTH_SCOPES').length > 0
      ? list('IG_OAUTH_SCOPES')
      : [
          'instagram_business_basic',
          'instagram_business_content_publish',
          'instagram_business_manage_comments',
          'instagram_business_manage_messages',
          'instagram_business_manage_insights',
        ],
  allowedUsernames: new Set(list('ALLOWED_INSTAGRAM_USERNAMES').map((u) => u.replace(/^@/, '').toLowerCase())),

  // ---- Storage ----
  dataDir: path.resolve(expandHome(str('DATA_DIR', 'INSTAGRAM_MCP_DATA_DIR') ?? path.join(os.homedir(), '.instagram-mcp'))),

  // ---- HTTP (remote MCP for claude.ai / Claude Desktop connectors) ----
  port,
  host: str('HOST') ?? '127.0.0.1',
  publicUrl: rawPublicUrl.replace(/\/+$/, ''),
  authPassword: str('MCP_AUTH_PASSWORD'),
  accessTokenTtlSeconds: int('MCP_ACCESS_TOKEN_TTL', 24 * 3600),
  refreshTokenTtlSeconds: int('MCP_REFRESH_TOKEN_TTL', 180 * 24 * 3600),
  trustProxy: str('TRUST_PROXY') ?? '1',
  allowedHosts: list('ALLOWED_HOSTS'),
};

export type Config = typeof config;

export function detectLoginType(token: string): LoginType {
  if (config.loginType !== 'auto') return config.loginType;
  if (token.startsWith('EAA')) return 'facebook';
  return 'instagram';
}

export function graphHost(loginType: LoginType): string {
  return loginType === 'instagram' ? 'graph.instagram.com' : 'graph.facebook.com';
}

export function log(...args: unknown[]): void {
  // stdout is reserved for the MCP protocol in stdio mode: always log to stderr.
  console.error(`[instagram-mcp ${new Date().toISOString()}]`, ...args);
}
