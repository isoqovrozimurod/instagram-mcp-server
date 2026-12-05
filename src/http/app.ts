import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config, graphHost, log, SERVER_VERSION } from '../config.js';
import { accountLabel, ENV_ACCOUNT_KEY, type AccessScope, type AccountManager } from '../instagram/accounts.js';
import { graphFetch } from '../instagram/graph.js';
import { createInstagramServer } from '../server.js';
import type { JsonStore, StoredAccount } from '../store.js';
import { isLang, messages, pickLang, rememberLang, type Lang } from './i18n.js';
import { McpOAuthProvider, randomToken, safeEqual } from './oauth.js';
import { accountsLoginPage, accountsPage, homePage, messagePage, type AccountRow } from './pages.js';

const INSTAGRAM_CALLBACK_PATH = '/oauth/instagram/callback';
const ADMIN_COOKIE = 'igmcp_admin';
const ADMIN_SESSION_TTL_MS = 30 * 60 * 1000;
const PENDING_ADD_TTL_MS = 15 * 60 * 1000;

function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; frame-ancestors 'none'; base-uri 'none'");
  next();
}

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function validateHttpConfig(): string[] {
  const problems: string[] = [];
  const instagramLogin = Boolean(config.appId && config.appSecret);
  if (!config.accessToken && !instagramLogin) {
    problems.push('Set IG_ACCESS_TOKEN (one account) and/or IG_APP_ID + IG_APP_SECRET ("Login with Instagram").');
  }
  if (config.accessToken && !config.authPassword) {
    problems.push(
      'MCP_AUTH_PASSWORD is required in HTTP mode when IG_ACCESS_TOKEN is set; otherwise anyone who finds the URL could control your account.',
    );
  }
  if ((config.appId && !config.appSecret) || (!config.appId && config.appSecret)) {
    problems.push('IG_APP_ID and IG_APP_SECRET must be set together.');
  }
  let url: URL | undefined;
  try {
    url = new URL(config.publicUrl);
  } catch {
    problems.push(`PUBLIC_URL is not a valid URL: ${config.publicUrl}`);
  }
  if (url && url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    problems.push('PUBLIC_URL must use https:// (claude.ai only connects to HTTPS servers).');
  }
  return problems;
}

/** Error codes passed from the Instagram callback to /accounts. */
type AccountsError = 'cancelled' | 'nocode' | 'notallowed' | 'failed';

interface InstagramLoginResult {
  token: string;
  expiresInSeconds?: number;
  igUserId: string;
  username?: string;
  permissions?: string[];
}

export function createHttpApp(store: JsonStore, accounts: AccountManager) {
  const publicUrl = new URL(config.publicUrl);
  const mcpUrl = new URL('/mcp', publicUrl);
  const instagramLogin = Boolean(config.appId && config.appSecret);
  const privateMode = Boolean(config.authPassword);
  const instagramRedirectUri = new URL(INSTAGRAM_CALLBACK_PATH, publicUrl).href;
  const secureCookies = publicUrl.protocol === 'https:';

  const provider = new McpOAuthProvider(store, mcpUrl);

  const allowedHosts = [...new Set([publicUrl.hostname, 'localhost', '127.0.0.1', '[::1]', ...config.allowedHosts])];
  const app = createMcpExpressApp({ host: config.host, allowedHosts });
  app.set('trust proxy', parseTrustProxy(config.trustProxy));
  app.disable('x-powered-by');

  app.use(
    cors({
      origin: true,
      exposedHeaders: ['Mcp-Session-Id', 'WWW-Authenticate', 'Mcp-Protocol-Version'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Last-Event-ID'],
    }),
  );

  // ?lang=en|ru|uz on any page: remember the choice for the following pages.
  app.use((req, res, next) => {
    const lang = req.query?.lang;
    if (isLang(lang)) rememberLang(res, lang);
    next();
  });

  // OAuth 2.1 endpoints: /.well-known/*, /authorize, /token, /register, /revoke
  app.use('/authorize', securityHeaders);
  app.use(
    mcpAuthRouter({
      provider,
      issuerUrl: publicUrl,
      resourceServerUrl: mcpUrl,
      scopesSupported: ['instagram'],
      resourceName: 'Instagram MCP',
    }),
  );

  const consentLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });
  const form = express.urlencoded({ extended: false, limit: '10kb' });
  /** Language and texts for a page answering this request. */
  const tr = (req: Request, lang: Lang = pickLang(req)) => ({ lang, m: messages(lang) });
  const expired = (req: Request, res: Response) => {
    const { lang, m } = tr(req);
    res.status(400).type('html').send(messagePage(lang, m.expiredTitle, m.expiredText));
  };

  // ---- "Login with Instagram" helpers ----
  function instagramAuthorizeUrl(state: string): string {
    const url = new URL('https://www.instagram.com/oauth/authorize');
    url.searchParams.set('client_id', config.appId!);
    url.searchParams.set('redirect_uri', instagramRedirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', config.oauthScopes.join(','));
    url.searchParams.set('state', state);
    return url.href;
  }

  async function exchangeInstagramCode(code: string): Promise<InstagramLoginResult> {
    // 1) code -> short-lived token
    const body = new URLSearchParams({
      client_id: config.appId!,
      client_secret: config.appSecret!,
      grant_type: 'authorization_code',
      redirect_uri: instagramRedirectUri,
      code,
    });
    const shortRes = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    const shortJson: any = await shortRes.json().catch(() => ({}));
    const short = Array.isArray(shortJson?.data) ? shortJson.data[0] : shortJson;
    if (!shortRes.ok || !short?.access_token) {
      throw new Error(shortJson?.error_message ?? shortJson?.error?.message ?? `HTTP ${shortRes.status}`);
    }

    // 2) short-lived -> long-lived (60 days)
    const long = await graphFetch<{ access_token: string; expires_in?: number }>('GET', 'access_token', short.access_token, {
      host: graphHost('instagram'),
      noVersion: true,
      tokenInQuery: true,
      query: { grant_type: 'ig_exchange_token', client_secret: config.appSecret },
    });

    // 3) who is this?
    const me = await graphFetch<{ id?: string; user_id?: string; username?: string }>('GET', 'me', long.access_token, {
      host: graphHost('instagram'),
      query: { fields: 'id,user_id,username' },
    });
    const permissions =
      typeof short.permissions === 'string' ? short.permissions.split(',') : Array.isArray(short.permissions) ? short.permissions : undefined;
    return {
      token: long.access_token,
      expiresInSeconds: long.expires_in,
      igUserId: String(me.user_id ?? me.id ?? short.user_id),
      username: me.username,
      permissions,
    };
  }

  function usernameAllowed(username: string | undefined): boolean {
    return config.allowedUsernames.size === 0 || config.allowedUsernames.has((username ?? '').toLowerCase());
  }

  // ---- admin sessions for the /accounts page (private mode) ----
  const adminSessions = new Map<string, { expiresAt: number; csrf: string }>();
  /** Instagram `state` values of "add account" logins started from /accounts. */
  const pendingAdds = new Map<string, number>();

  function gcAdmin(): void {
    const now = Date.now();
    for (const [id, s] of adminSessions) if (s.expiresAt < now) adminSessions.delete(id);
    for (const [state, createdAt] of pendingAdds) if (now - createdAt > PENDING_ADD_TTL_MS) pendingAdds.delete(state);
  }

  function adminSession(req: Request): { id: string; csrf: string } | undefined {
    if (!privateMode) return undefined;
    gcAdmin();
    const id = readCookie(req, ADMIN_COOKIE);
    const s = id ? adminSessions.get(id) : undefined;
    return id && s ? { id, csrf: s.csrf } : undefined;
  }

  function setAdminCookie(res: Response, value: string, maxAgeSeconds: number): void {
    res.append(
      'Set-Cookie',
      `${ADMIN_COOKIE}=${encodeURIComponent(value)}; Path=/accounts; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secureCookies ? '; Secure' : ''}`,
    );
  }

  /** Session + CSRF check for the POST forms of /accounts. Sends the response itself when it fails. */
  function requireAdmin(req: Request, res: Response): { id: string; csrf: string } | undefined {
    const s = adminSession(req);
    const { lang, m } = tr(req);
    if (!s) {
      res.status(401).type('html').send(accountsLoginPage(lang, m.sessionExpired));
      return undefined;
    }
    if (!safeEqual(String(req.body?.csrf ?? ''), s.csrf)) {
      res.status(403).type('html').send(messagePage(lang, m.forbiddenTitle, m.forbiddenText));
      return undefined;
    }
    return s;
  }

  async function renderAccounts(req: Request, res: Response, csrf: string, notice?: string, error?: string, status = 200): Promise<void> {
    const { lang, m } = tr(req);
    const list = await accounts.listAccessible({ admin: true });
    const rows: AccountRow[] = list.map((a: StoredAccount) => ({
      key: a.key,
      label: accountLabel(a),
      source: a.source,
      loginType: a.loginType,
      expiresAt: a.expiresAt ? new Date(a.expiresAt).toISOString() : undefined,
      problem: a.lastRefreshError ? m.refreshError(a.lastRefreshError) : undefined,
    }));
    if (config.accessToken && !list.some((a) => a.source === 'env')) {
      rows.unshift({ key: ENV_ACCOUNT_KEY, label: 'IG_ACCESS_TOKEN', source: 'env', loginType: '-', problem: m.envTokenBroken });
    }
    res
      .status(status)
      .type('html')
      .send(accountsPage(lang, { csrf, accounts: rows, instagramLogin, mcpUrl: mcpUrl.href, notice, error }));
  }

  // ---- consent form ----
  app.post('/oauth/consent', securityHeaders, consentLimiter, form, async (req, res) => {
    const p = provider.getPending(req.body?.request_id);
    if (!p) {
      expired(req, res);
      return;
    }
    const action = String(req.body?.action ?? '');

    // Language switch on the consent page (no password needed: it only re-renders the page).
    if (action === 'lang') {
      const lang = req.body?.lang;
      if (isLang(lang)) {
        p.lang = lang;
        rememberLang(res, lang);
      }
      provider.renderConsent(res, p);
      return;
    }
    const { lang, m } = tr(req, p.lang ?? pickLang(req));

    if (action === 'deny') {
      res.redirect(303, provider.deny(p));
      return;
    }

    if (privateMode && !safeEqual(String(req.body?.password ?? ''), config.authPassword!)) {
      log(`Wrong MCP_AUTH_PASSWORD on consent page (ip ${req.ip}).`);
      if (provider.registerFailedAttempt(p)) {
        res.status(403).type('html').send(messagePage(lang, m.tooManyTitle, m.tooManyText));
      } else {
        provider.renderConsent(res, p, m.wrongPassword, 401);
      }
      return;
    }

    // Private mode: one admin connection for every account on the server.
    if (action === 'connect' && privateMode) {
      const scope: AccessScope = { admin: true };
      let key: string;
      try {
        key = accounts.defaultKey(scope);
      } catch {
        provider.renderConsent(res, p, m.noAccountsYet, 400);
        return;
      }
      if (key === ENV_ACCOUNT_KEY) {
        try {
          await accounts.getEnvAccount();
        } catch (err) {
          const other = accounts.oauthAccounts()[0];
          if (!other) {
            provider.renderConsent(res, p, m.envTokenFailed((err as Error).message), 502);
            return;
          }
          log(`IG_ACCESS_TOKEN account unavailable, defaulting to ${accountLabel(other)}: ${(err as Error).message}`);
          key = other.key;
        }
      }
      res.redirect(303, provider.complete(p, key, true));
      return;
    }

    // Private mode: add a new account (password already checked). Public mode: log in with your own account.
    if (action === 'instagram' && instagramLogin) {
      res.redirect(303, instagramAuthorizeUrl(provider.startInstagram(p)));
      return;
    }

    provider.renderConsent(res, p, m.unknownAction, 400);
  });

  // ---- "Login with Instagram" callback (from the consent form or from /accounts) ----
  app.get(INSTAGRAM_CALLBACK_PATH, securityHeaders, consentLimiter, async (req, res) => {
    const state = String(req.query.state ?? '');
    const p = provider.takeByInstagramState(state);
    gcAdmin();
    const fromAccountsPage = !p && pendingAdds.delete(state);
    if (!p && !fromAccountsPage) {
      expired(req, res);
      return;
    }
    const { m } = tr(req, p?.lang ?? pickLang(req));
    /**
     * Shows an error: on the consent page, or on /accounts. /accounts gets only an
     * error code (never free text in the URL) and translates it itself.
     */
    const fail = (code: AccountsError, message: string, status = 502, username?: string) => {
      if (p) {
        provider.renderConsent(res, p, message, status);
        return;
      }
      const q = new URLSearchParams({ error: code });
      if (username) q.set('u', username);
      res.redirect(303, `/accounts?${q}`);
    };

    if (req.query.error) {
      if (p) res.redirect(303, provider.deny(p, String(req.query.error_description ?? 'Instagram login was cancelled')));
      else fail('cancelled', m.igCancelled);
      return;
    }
    const code = String(req.query.code ?? '').replace(/#_$/, '');
    if (!code) {
      fail('nocode', m.igNoCode, 400);
      return;
    }
    try {
      const login = await exchangeInstagramCode(code);
      if (!usernameAllowed(login.username)) {
        log(`Rejected Instagram login for @${login.username}: not in ALLOWED_INSTAGRAM_USERNAMES.`);
        if (p) res.redirect(303, provider.deny(p, 'This Instagram account is not allowed on this server'));
        else fail('notallowed', m.igNotAllowed(`@${login.username}`), 403, login.username);
        return;
      }
      const account = accounts.saveOAuthAccount(login);
      log(`Instagram account ${accountLabel(account)} connected through OAuth.`);
      if (p) {
        // Private mode: admin connection, defaulting to the account just added. Public mode: only this account.
        res.redirect(303, provider.complete(p, account.key, privateMode));
      } else {
        res.redirect(303, `/accounts?added=${encodeURIComponent(account.key)}`);
      }
    } catch (err) {
      log('Instagram login failed:', (err as Error).message);
      fail('failed', m.igFailed((err as Error).message));
    }
  });

  // ---- /accounts: manage connected accounts (private mode only) ----
  const accountsLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false });
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true });

  app.use('/accounts', securityHeaders, accountsLimiter, (req, res, next) => {
    if (!privateMode) {
      const { lang, m } = tr(req);
      res.status(404).type('html').send(messagePage(lang, m.pageDisabledTitle, m.pageDisabledText));
      return;
    }
    next();
  });

  app.get('/accounts', async (req, res) => {
    const s = adminSession(req);
    const { lang, m } = tr(req);
    if (!s) {
      res.type('html').send(accountsLoginPage(lang));
      return;
    }
    const addedAccount = typeof req.query.added === 'string' ? store.getAccount(req.query.added) : undefined;
    const added = addedAccount ? m.accountAdded(accountLabel(addedAccount)) : undefined;
    const u = typeof req.query.u === 'string' ? req.query.u.replace(/[^\w.]/g, '').slice(0, 30) : '';
    const errors: Record<AccountsError, string> = {
      cancelled: m.igCancelled,
      nocode: m.igNoCode,
      notallowed: m.igNotAllowed(`@${u}`),
      failed: m.igFailedGeneric,
    };
    const errorCode = String(req.query.error ?? '');
    const error = Object.hasOwn(errors, errorCode) ? errors[errorCode as AccountsError] : undefined;
    await renderAccounts(req, res, s.csrf, added, error);
  });

  app.post('/accounts/login', loginLimiter, form, (req, res) => {
    if (!safeEqual(String(req.body?.password ?? ''), config.authPassword!)) {
      log(`Wrong MCP_AUTH_PASSWORD on /accounts (ip ${req.ip}).`);
      const { lang, m } = tr(req);
      res.status(401).type('html').send(accountsLoginPage(lang, m.wrongPassword));
      return;
    }
    gcAdmin();
    const id = randomToken(32);
    adminSessions.set(id, { expiresAt: Date.now() + ADMIN_SESSION_TTL_MS, csrf: randomToken(24) });
    setAdminCookie(res, id, ADMIN_SESSION_TTL_MS / 1000);
    res.redirect(303, '/accounts');
  });

  app.post('/accounts/logout', form, (req, res) => {
    const s = requireAdmin(req, res);
    if (!s) return;
    adminSessions.delete(s.id);
    setAdminCookie(res, '', 0);
    res.redirect(303, '/accounts');
  });

  app.post('/accounts/add', form, (req, res) => {
    const s = requireAdmin(req, res);
    if (!s) return;
    if (!instagramLogin) {
      void renderAccounts(req, res, s.csrf, undefined, tr(req).m.instagramLoginOff, 400);
      return;
    }
    const state = randomToken(32);
    pendingAdds.set(state, Date.now());
    res.redirect(303, instagramAuthorizeUrl(state));
  });

  app.post('/accounts/remove', form, async (req, res) => {
    const s = requireAdmin(req, res);
    if (!s) return;
    const key = String(req.body?.key ?? '');
    const acc = store.getAccount(key);
    if (!acc || acc.source !== 'oauth') {
      await renderAccounts(req, res, s.csrf, undefined, tr(req).m.cannotRemoveEnv, 400);
      return;
    }
    store.deleteAccount(key);
    log(`Instagram account ${accountLabel(acc)} removed from the server.`);
    await renderAccounts(req, res, s.csrf, tr(req).m.accountRemoved(accountLabel(acc)));
  });

  // ---- MCP endpoint (Streamable HTTP, stateless) ----
  const bearer = requireBearerAuth({
    verifier: provider,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
    expectedResource: mcpUrl,
  });

  app.post('/mcp', bearer, async (req, res) => {
    const extra = req.auth?.extra ?? {};
    const scope: AccessScope = {
      admin: extra.admin === true,
      defaultKey: typeof extra.accountKey === 'string' ? extra.accountKey : undefined,
    };
    const server = createInstagramServer(accounts, scope);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      log('MCP request failed:', err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server: use POST).' }, id: null });
  };
  app.get('/mcp', bearer, methodNotAllowed);
  app.delete('/mcp', bearer, methodNotAllowed);

  // ---- misc ----
  app.get('/health', (_req, res) => {
    res.json({ ok: true, version: SERVER_VERSION });
  });

  app.get('/', securityHeaders, (req, res) => {
    res.type('html').send(homePage(pickLang(req), { mcpUrl: mcpUrl.href, instagramLogin, envAccount: Boolean(config.accessToken), privateMode }));
  });

  return { app, mcpUrl, instagramRedirectUri };
}
