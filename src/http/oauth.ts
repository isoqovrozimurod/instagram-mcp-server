import crypto from 'node:crypto';
import type { Response } from 'express';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import { InvalidGrantError, InvalidTargetError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { config } from '../config.js';
import { ENV_ACCOUNT_KEY } from '../instagram/accounts.js';
import type { JsonStore } from '../store.js';
import { pickLang, type Lang } from './i18n.js';
import { consentPage } from './pages.js';

const PENDING_TTL_MS = 15 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_PASSWORD_ATTEMPTS = 5;

export interface PendingAuthorization {
  id: string;
  client: OAuthClientInformationFull;
  params: AuthorizationParams;
  createdAt: number;
  failedAttempts: number;
  /** Random `state` sent to Instagram; set only after the consent form was accepted. */
  igState?: string;
  /** Language picked on the consent page (otherwise taken from the request). */
  lang?: Lang;
}

interface AuthorizationCode {
  clientId: string;
  accountKey: string;
  admin: boolean;
  codeChallenge: string;
  redirectUri: string;
  scopes: string[];
  expiresAt: number;
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sameResource(a: URL | string, b: URL | string): boolean {
  const norm = (u: URL | string) => {
    const url = new URL(String(u));
    url.hash = '';
    return url.href.replace(/\/$/, '');
  };
  return norm(a) === norm(b);
}

export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * OAuth 2.1 authorization server for the remote MCP endpoint, as expected by
 * claude.ai custom connectors (dynamic client registration + PKCE).
 * - Private mode (MCP_AUTH_PASSWORD set): the consent form asks for the password
 *   and the connection may use every Instagram account on the server.
 * - Public mode (no password, "Login with Instagram" only): each person logs in
 *   with Instagram and the connection is bound to that one account.
 */
export class McpOAuthProvider implements OAuthServerProvider {
  private readonly pending = new Map<string, PendingAuthorization>();
  private readonly codes = new Map<string, AuthorizationCode>();
  /** Instagram `state` -> pending authorization id. */
  private readonly igStates = new Map<string, string>();

  constructor(
    private readonly store: JsonStore,
    private readonly mcpUrl: URL,
  ) {}

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: (clientId) => this.store.getClient(clientId),
      registerClient: (client) => {
        const full = client as OAuthClientInformationFull;
        this.store.putClient(full);
        return full;
      },
    };
  }

  private gc(): void {
    const now = Date.now();
    for (const [id, p] of this.pending) if (now - p.createdAt > PENDING_TTL_MS) this.pending.delete(id);
    for (const [code, c] of this.codes) if (c.expiresAt < now) this.codes.delete(code);
    for (const [state, id] of this.igStates) if (!this.pending.has(id)) this.igStates.delete(state);
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    this.gc();
    if (params.resource && !sameResource(params.resource, this.mcpUrl)) {
      throw new InvalidTargetError(`This server only issues tokens for ${this.mcpUrl.href}`);
    }
    const id = randomToken(24);
    this.pending.set(id, { id, client, params, createdAt: Date.now(), failedAttempts: 0 });
    this.renderConsent(res, this.pending.get(id)!);
  }

  renderConsent(res: Response, p: PendingAuthorization, error?: string, status = 200): void {
    let redirectHost = '';
    try {
      redirectHost = new URL(p.params.redirectUri).host;
    } catch {
      redirectHost = p.params.redirectUri;
    }
    res
      .status(status)
      .type('html')
      .send(
        consentPage({
          lang: p.lang ?? pickLang(res.req),
          requestId: p.id,
          clientName: p.client.client_name ?? 'MCP client',
          redirectHost,
          privateMode: Boolean(config.authPassword),
          hasAccounts: Boolean(config.accessToken) || this.store.listAccounts().some((a) => a.source === 'oauth'),
          instagramLogin: Boolean(config.appId && config.appSecret),
          error,
        }),
      );
  }

  getPending(id: string | undefined): PendingAuthorization | undefined {
    if (!id) return undefined;
    this.gc();
    return this.pending.get(id);
  }

  /** Records a wrong password; drops the request after too many attempts. Returns true if it was dropped. */
  registerFailedAttempt(p: PendingAuthorization): boolean {
    p.failedAttempts++;
    if (p.failedAttempts >= MAX_PASSWORD_ATTEMPTS) {
      this.pending.delete(p.id);
      return true;
    }
    return false;
  }

  /**
   * Called once the consent form was accepted (and the password checked):
   * returns a fresh, unguessable `state` for the Instagram login redirect.
   * The pending request id is never sent to Instagram, so the callback
   * cannot be used to skip the consent form.
   */
  startInstagram(p: PendingAuthorization): string {
    if (p.igState) this.igStates.delete(p.igState);
    p.igState = randomToken(32);
    this.igStates.set(p.igState, p.id);
    return p.igState;
  }

  /** Looks up (and consumes) the pending authorization of an Instagram callback `state`. */
  takeByInstagramState(state: string | undefined): PendingAuthorization | undefined {
    if (!state) return undefined;
    this.gc();
    const id = this.igStates.get(state);
    if (!id) return undefined;
    this.igStates.delete(state);
    const p = this.pending.get(id);
    if (!p || p.igState !== state) return undefined;
    p.igState = undefined;
    return p;
  }

  /**
   * Finishes the authorization: issues a code and returns the client redirect URL.
   * `accountKey` is the connection's default account; `admin` connections may use every account on the server.
   */
  complete(p: PendingAuthorization, accountKey: string, admin: boolean): string {
    this.pending.delete(p.id);
    if (p.igState) this.igStates.delete(p.igState);
    const code = randomToken(32);
    this.codes.set(code, {
      clientId: p.client.client_id,
      accountKey,
      admin,
      codeChallenge: p.params.codeChallenge,
      redirectUri: p.params.redirectUri,
      scopes: p.params.scopes?.length ? p.params.scopes : ['instagram'],
      expiresAt: Date.now() + CODE_TTL_MS,
    });
    const url = new URL(p.params.redirectUri);
    url.searchParams.set('code', code);
    if (p.params.state !== undefined) url.searchParams.set('state', p.params.state);
    return url.href;
  }

  deny(p: PendingAuthorization, description = 'The user denied access'): string {
    this.pending.delete(p.id);
    if (p.igState) this.igStates.delete(p.igState);
    const url = new URL(p.params.redirectUri);
    url.searchParams.set('error', 'access_denied');
    url.searchParams.set('error_description', description);
    if (p.params.state !== undefined) url.searchParams.set('state', p.params.state);
    return url.href;
  }

  private getCode(client: OAuthClientInformationFull, code: string): AuthorizationCode {
    this.gc();
    const rec = this.codes.get(code);
    if (!rec || rec.clientId !== client.client_id) throw new InvalidGrantError('Invalid or expired authorization code');
    return rec;
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
    return this.getCode(client, authorizationCode).codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ): Promise<OAuthTokens> {
    const rec = this.getCode(client, authorizationCode);
    this.codes.delete(authorizationCode); // single use
    if (redirectUri && redirectUri !== rec.redirectUri) throw new InvalidGrantError('redirect_uri does not match the authorization request');
    if (resource && !sameResource(resource, this.mcpUrl)) throw new InvalidTargetError(`Invalid resource: ${resource.href}`);
    return this.issueTokens(client.client_id, rec.accountKey, rec.admin, rec.scopes);
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, scopes?: string[], resource?: URL): Promise<OAuthTokens> {
    const rec = this.store.getToken('refresh', refreshToken);
    if (!rec || rec.clientId !== client.client_id) throw new InvalidGrantError('Invalid or expired refresh token');
    if (resource && !sameResource(resource, this.mcpUrl)) throw new InvalidTargetError(`Invalid resource: ${resource.href}`);
    this.store.deleteToken('refresh', refreshToken); // rotate
    const granted = scopes?.length ? scopes.filter((s) => rec.scopes.includes(s)) : rec.scopes;
    return this.issueTokens(client.client_id, rec.accountKey, Boolean(rec.admin), granted.length ? granted : rec.scopes);
  }

  private issueTokens(clientId: string, accountKey: string, admin: boolean, scopes: string[]): OAuthTokens {
    const now = Math.floor(Date.now() / 1000);
    const accessToken = randomToken(32);
    const refreshToken = randomToken(32);
    const resource = this.mcpUrl.href;
    this.store.putToken('access', accessToken, {
      clientId,
      accountKey,
      admin,
      scopes,
      expiresAt: now + config.accessTokenTtlSeconds,
      resource,
    });
    this.store.putToken('refresh', refreshToken, {
      clientId,
      accountKey,
      admin,
      scopes,
      expiresAt: now + config.refreshTokenTtlSeconds,
      resource,
    });
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: config.accessTokenTtlSeconds,
      refresh_token: refreshToken,
      scope: scopes.join(' '),
    };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const rec = this.store.getToken('access', token);
    if (!rec) throw new InvalidTokenError('Invalid or expired access token');
    return {
      token,
      clientId: rec.clientId,
      scopes: rec.scopes,
      expiresAt: rec.expiresAt,
      resource: new URL(rec.resource ?? this.mcpUrl.href),
      extra: { accountKey: rec.accountKey ?? ENV_ACCOUNT_KEY, admin: Boolean(rec.admin) },
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    for (const kind of ['access', 'refresh'] as const) {
      const rec = this.store.getToken(kind, request.token);
      if (rec && rec.clientId === client.client_id) this.store.deleteToken(kind, request.token);
    }
  }
}
