import { config, detectLoginType, graphHost, log, type LoginType } from '../config.js';
import { sha256, type JsonStore, type StoredAccount } from '../store.js';
import { InstagramClient } from './client.js';
import { graphFetch } from './graph.js';

/** Refresh Instagram Login tokens once they are this old (they live 60 days). */
const REFRESH_EVERY_MS = 3 * 24 * 3600 * 1000;
/** After a failed refresh attempt, wait this long before trying again. */
const REFRESH_RETRY_MS = 6 * 3600 * 1000;

export const ENV_ACCOUNT_KEY = 'env';

/**
 * Which Instagram accounts an MCP connection may use.
 * - admin (stdio, or a password-verified claude.ai connection): every account on the server.
 * - otherwise: only `defaultKey` (someone who connected their own account through "Login with Instagram").
 */
export interface AccessScope {
  admin: boolean;
  /** Account used when a tool call does not name one. Undefined = IG_ACCESS_TOKEN account, else the newest connected one. */
  defaultKey?: string;
}

export function accountLabel(acc: Pick<StoredAccount, 'username' | 'igUserId'>): string {
  return acc.username ? `@${acc.username}` : acc.igUserId;
}

interface ResolvedIdentity {
  token: string;
  igUserId: string;
  username?: string;
  pageId?: string;
}

/**
 * Finds the Instagram professional account ID (and, for Facebook Login, the
 * linked Page and its Page access token) for a given access token.
 */
export async function resolveIdentity(token: string, loginType: LoginType, hints: { igUserId?: string; pageId?: string } = {}): Promise<ResolvedIdentity> {
  if (loginType === 'instagram') {
    const me = await graphFetch<{ id?: string; user_id?: string; username?: string }>('GET', 'me', token, {
      host: graphHost('instagram'),
      query: { fields: 'id,user_id,username' },
    });
    const igUserId = hints.igUserId ?? me.user_id ?? me.id;
    if (!igUserId) throw new Error('Could not determine the Instagram account ID from /me. Set IG_USER_ID.');
    return { token, igUserId, username: me.username };
  }

  // ---- Facebook Login ----
  const host = graphHost('facebook');
  // 1) The token may be a Page token: /me is then the Page itself.
  try {
    const me = await graphFetch<any>('GET', 'me', token, {
      host,
      query: { fields: 'id,name,instagram_business_account{id,username}' },
    });
    if (me?.instagram_business_account?.id && (!hints.igUserId || hints.igUserId === me.instagram_business_account.id)) {
      return {
        token,
        igUserId: me.instagram_business_account.id,
        username: me.instagram_business_account.username,
        pageId: me.id,
      };
    }
  } catch {
    // Not a Page token (or the field is unavailable): fall through to /me/accounts.
  }

  // 2) A User token: look through the Pages this user manages.
  const pages = await graphFetch<any>('GET', 'me/accounts', token, {
    host,
    query: { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: 100 },
  });
  const candidates: any[] = (pages?.data ?? []).filter((p: any) => p?.instagram_business_account?.id);
  const page =
    candidates.find((p) => hints.pageId && p.id === hints.pageId) ??
    candidates.find((p) => hints.igUserId && p.instagram_business_account.id === hints.igUserId) ??
    candidates[0];

  if (page) {
    return {
      // Page tokens work for every Instagram endpoint and are required for messaging.
      token: page.access_token ?? token,
      igUserId: page.instagram_business_account.id,
      username: page.instagram_business_account.username,
      pageId: page.id,
    };
  }

  if (hints.igUserId) return { token, igUserId: hints.igUserId, pageId: hints.pageId };
  throw new Error(
    'No Instagram professional account linked to this Facebook token. Link the Instagram account to a Facebook Page, or set IG_USER_ID (and FB_PAGE_ID).',
  );
}

export class AccountManager {
  private envInit?: Promise<StoredAccount>;
  private refreshing = new Map<string, Promise<StoredAccount>>();

  constructor(readonly store: JsonStore) {}

  get hasEnvToken(): boolean {
    return Boolean(config.accessToken);
  }

  /** Returns the account configured through IG_ACCESS_TOKEN (resolving IDs on first use). */
  async getEnvAccount(): Promise<StoredAccount> {
    const envToken = config.accessToken;
    if (!envToken) {
      throw new Error('IG_ACCESS_TOKEN is not set. Add your Instagram access token to the server configuration (see README).');
    }
    const fingerprint = sha256(envToken).slice(0, 32);
    const existing = this.store.getAccount(ENV_ACCOUNT_KEY);
    if (existing && existing.envFingerprint === fingerprint && existing.igUserId) {
      if (config.igUserId && existing.igUserId !== config.igUserId) {
        // IG_USER_ID changed: rebuild below.
      } else {
        return existing;
      }
    }

    this.envInit ??= (async () => {
      const loginType = detectLoginType(envToken);
      const identity = await resolveIdentity(envToken, loginType, { igUserId: config.igUserId, pageId: config.fbPageId });
      log(`Connected Instagram account @${identity.username ?? identity.igUserId} (${loginType} login).`);
      return this.store.putAccount({
        key: ENV_ACCOUNT_KEY,
        token: identity.token,
        loginType,
        igUserId: identity.igUserId,
        username: identity.username,
        pageId: identity.pageId ?? config.fbPageId,
        source: 'env',
        envFingerprint: fingerprint,
        updatedAt: Date.now(),
      });
    })().finally(() => {
      this.envInit = undefined;
    });
    return this.envInit;
  }

  async resolveAccount(key: string): Promise<StoredAccount> {
    if (key === ENV_ACCOUNT_KEY) return this.getEnvAccount();
    const acc = this.store.getAccount(key);
    if (!acc) throw new Error('The Instagram account for this connection no longer exists. Reconnect the connector.');
    return acc;
  }

  /** Accounts connected through "Login with Instagram", newest first. */
  oauthAccounts(): StoredAccount[] {
    return this.store
      .listAccounts()
      .filter((a) => a.source === 'oauth')
      .sort((a, b) => (b.tokenObtainedAt ?? b.updatedAt) - (a.tokenObtainedAt ?? a.updatedAt));
  }

  /** Every account the scope may act on (the IG_ACCESS_TOKEN account first). */
  async listAccessible(scope: AccessScope): Promise<StoredAccount[]> {
    if (!scope.admin) {
      if (!scope.defaultKey) return [];
      const acc = await this.resolveAccount(scope.defaultKey).catch(() => undefined);
      return acc ? [acc] : [];
    }
    const out: StoredAccount[] = [];
    if (config.accessToken) {
      try {
        out.push(await this.getEnvAccount());
      } catch (err) {
        log(`IG_ACCESS_TOKEN account unavailable: ${(err as Error).message}`);
      }
    }
    for (const acc of this.oauthAccounts()) {
      if (!out.some((o) => o.igUserId === acc.igUserId)) out.push(acc);
    }
    return out;
  }

  /** The account used when a tool call does not name one. */
  defaultKey(scope: AccessScope): string {
    const d = scope.defaultKey;
    if (d && ((d === ENV_ACCOUNT_KEY && config.accessToken) || (d !== ENV_ACCOUNT_KEY && this.store.getAccount(d)))) return d;
    if (!scope.admin) {
      throw new Error('The Instagram account of this connection was removed from the server. Reconnect the connector.');
    }
    if (config.accessToken) return ENV_ACCOUNT_KEY;
    const newest = this.oauthAccounts()[0];
    if (newest) return newest.key;
    throw new Error('No Instagram account is connected yet. Set IG_ACCESS_TOKEN or add an account with "Login with Instagram".');
  }

  /**
   * Picks the account for a tool call. `selector` may be a username (with or
   * without @), an Instagram user ID, or a storage key.
   */
  async select(scope: AccessScope, selector?: string): Promise<string> {
    if (!selector?.trim()) return this.defaultKey(scope);
    const wanted = selector.trim().replace(/^@/, '').toLowerCase();
    const available = await this.listAccessible(scope);
    const match = available.find(
      (a) => a.username?.toLowerCase() === wanted || a.igUserId === wanted || a.key.toLowerCase() === wanted,
    );
    if (!match) {
      throw new Error(
        `Account "${selector}" is not available on this connection. Available: ${available.map(accountLabel).join(', ') || 'none'}.`,
      );
    }
    return match.key;
  }

  /** Saves an account connected through "Login with Instagram". */
  saveOAuthAccount(input: { token: string; igUserId: string; username?: string; expiresInSeconds?: number; permissions?: string[] }): StoredAccount {
    const now = Date.now();
    return this.store.putAccount({
      key: `ig:${input.igUserId}`,
      token: input.token,
      loginType: 'instagram',
      igUserId: input.igUserId,
      username: input.username,
      source: 'oauth',
      permissions: input.permissions,
      tokenObtainedAt: now,
      lastRefreshedAt: now,
      expiresAt: input.expiresInSeconds ? now + input.expiresInSeconds * 1000 : undefined,
      updatedAt: now,
    });
  }

  /** Refreshes an Instagram Login long-lived token (extends it to 60 days). */
  async refreshToken(key: string): Promise<StoredAccount> {
    const inFlight = this.refreshing.get(key);
    if (inFlight) return inFlight;

    const run = (async () => {
      const acc = await this.resolveAccount(key);
      if (acc.loginType !== 'instagram') {
        throw new Error(
          'Token refresh via refresh_access_token is only available for Instagram Login tokens. Facebook Page tokens obtained from a long-lived user token do not expire.',
        );
      }
      const now = Date.now();
      try {
        const res = await graphFetch<{ access_token: string; expires_in?: number }>('GET', 'refresh_access_token', acc.token, {
          host: graphHost('instagram'),
          noVersion: true,
          tokenInQuery: true,
          query: { grant_type: 'ig_refresh_token' },
        });
        log(`Refreshed Instagram token for @${acc.username ?? acc.igUserId}.`);
        return this.store.patchAccount(key, {
          token: res.access_token,
          lastRefreshedAt: now,
          lastRefreshAttemptAt: now,
          lastRefreshError: undefined,
          expiresAt: res.expires_in ? now + res.expires_in * 1000 : acc.expiresAt,
        })!;
      } catch (err) {
        this.store.patchAccount(key, { lastRefreshAttemptAt: now, lastRefreshError: (err as Error).message });
        throw err;
      }
    })().finally(() => this.refreshing.delete(key));

    this.refreshing.set(key, run);
    return run;
  }

  /** Refreshes the token in the background-ish path of a tool call when it is due. */
  async ensureFresh(acc: StoredAccount): Promise<StoredAccount> {
    if (!config.autoRefresh || acc.loginType !== 'instagram') return acc;
    const now = Date.now();
    const last = acc.lastRefreshedAt ?? acc.tokenObtainedAt ?? 0;
    if (now - last < REFRESH_EVERY_MS) return acc;
    if (acc.lastRefreshAttemptAt && now - acc.lastRefreshAttemptAt < REFRESH_RETRY_MS) return acc;
    try {
      return await this.refreshToken(acc.key);
    } catch (err) {
      log(`Automatic token refresh failed for @${acc.username ?? acc.igUserId}: ${(err as Error).message}`);
      return this.store.getAccount(acc.key) ?? acc;
    }
  }

  /** Builds an API client whose token is kept fresh automatically. */
  async clientFor(key: string): Promise<InstagramClient> {
    const acc = await this.ensureFresh(await this.resolveAccount(key));
    return new InstagramClient(acc, async () => (this.store.getAccount(key) ?? acc).token);
  }

  /** Refreshes every stored Instagram Login token that is due (used by the HTTP server's daily timer). */
  async refreshAllDue(): Promise<void> {
    for (const acc of this.store.listAccounts()) {
      await this.ensureFresh(acc).catch(() => undefined);
    }
  }
}
