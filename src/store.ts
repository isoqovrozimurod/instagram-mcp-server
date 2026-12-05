import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { config, log, type LoginType } from './config.js';

export interface StoredAccount {
  /** "env" for the account from IG_ACCESS_TOKEN, "ig:<id>" for accounts connected through OAuth. */
  key: string;
  token: string;
  loginType: LoginType;
  igUserId: string;
  username?: string;
  pageId?: string;
  source: 'env' | 'oauth';
  /** Hash of the env token this record was built from, to notice when the env token changes. */
  envFingerprint?: string;
  permissions?: string[];
  tokenObtainedAt?: number;
  lastRefreshedAt?: number;
  lastRefreshAttemptAt?: number;
  lastRefreshError?: string;
  /** Token expiry, epoch milliseconds (when known). */
  expiresAt?: number;
  updatedAt: number;
}

export interface TokenRecord {
  clientId: string;
  /** Default Instagram account of this connection. */
  accountKey: string;
  /** Admin connections (password-verified) may use every account stored on the server. */
  admin?: boolean;
  scopes: string[];
  /** epoch seconds */
  expiresAt: number;
  resource?: string;
}

interface StoreData {
  version: 1;
  accounts: Record<string, StoredAccount>;
  clients: Record<string, OAuthClientInformationFull>;
  accessTokens: Record<string, TokenRecord>;
  refreshTokens: Record<string, TokenRecord>;
}

function emptyData(): StoreData {
  return { version: 1, accounts: {}, clients: {}, accessTokens: {}, refreshTokens: {} };
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Tiny JSON-file store. The file holds Instagram tokens, so it is written
 * atomically and with owner-only permissions. OAuth tokens issued to MCP
 * clients are stored only as SHA-256 hashes.
 */
export class JsonStore {
  private data: StoreData;
  private readonly file: string;

  constructor(dir: string = config.dataDir) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = path.join(dir, 'store.json');
    this.data = this.load();
    this.purgeExpired();
  }

  get path(): string {
    return this.file;
  }

  private load(): StoreData {
    try {
      if (!fs.existsSync(this.file)) return emptyData();
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<StoreData>;
      return { ...emptyData(), ...parsed, version: 1 };
    } catch (err) {
      log(`Could not read ${this.file}, starting with an empty store:`, err);
      return emptyData();
    }
  }

  private save(): void {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  purgeExpired(): void {
    const now = Math.floor(Date.now() / 1000);
    let changed = false;
    for (const bucket of [this.data.accessTokens, this.data.refreshTokens]) {
      for (const [hash, rec] of Object.entries(bucket)) {
        if (rec.expiresAt <= now) {
          delete bucket[hash];
          changed = true;
        }
      }
    }
    if (changed) this.save();
  }

  // ---- accounts ----
  getAccount(key: string): StoredAccount | undefined {
    return this.data.accounts[key];
  }

  listAccounts(): StoredAccount[] {
    return Object.values(this.data.accounts);
  }

  putAccount(account: StoredAccount): StoredAccount {
    this.data.accounts[account.key] = { ...account, updatedAt: Date.now() };
    this.save();
    return this.data.accounts[account.key]!;
  }

  /** Removes an account and the single-account connections bound to it. */
  deleteAccount(key: string): boolean {
    if (!this.data.accounts[key]) return false;
    delete this.data.accounts[key];
    for (const bucket of [this.data.accessTokens, this.data.refreshTokens]) {
      for (const [hash, rec] of Object.entries(bucket)) {
        if (rec.accountKey === key && !rec.admin) delete bucket[hash];
      }
    }
    this.save();
    return true;
  }

  patchAccount(key: string, patch: Partial<StoredAccount>): StoredAccount | undefined {
    const current = this.data.accounts[key];
    if (!current) return undefined;
    this.data.accounts[key] = { ...current, ...patch, updatedAt: Date.now() };
    this.save();
    return this.data.accounts[key];
  }

  // ---- OAuth clients ----
  getClient(clientId: string): OAuthClientInformationFull | undefined {
    return this.data.clients[clientId];
  }

  putClient(client: OAuthClientInformationFull): void {
    this.data.clients[client.client_id] = client;
    this.save();
  }

  // ---- OAuth tokens (stored hashed) ----
  putToken(kind: 'access' | 'refresh', token: string, rec: TokenRecord): void {
    (kind === 'access' ? this.data.accessTokens : this.data.refreshTokens)[sha256(token)] = rec;
    this.save();
  }

  getToken(kind: 'access' | 'refresh', token: string): TokenRecord | undefined {
    const rec = (kind === 'access' ? this.data.accessTokens : this.data.refreshTokens)[sha256(token)];
    if (!rec) return undefined;
    if (rec.expiresAt <= Math.floor(Date.now() / 1000)) return undefined;
    return rec;
  }

  deleteToken(kind: 'access' | 'refresh', token: string): boolean {
    const bucket = kind === 'access' ? this.data.accessTokens : this.data.refreshTokens;
    const hash = sha256(token);
    if (!(hash in bucket)) return false;
    delete bucket[hash];
    this.save();
    return true;
  }
}
