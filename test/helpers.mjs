// Shared helpers for the offline end-to-end tests. Nothing here talks to Instagram:
// accounts are seeded into a temporary store with fake tokens.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTRY = path.join(ROOT, 'dist', 'index.js');

export const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

export const ENV_TOKEN = 'IGAAfake-env-token-123';
export const ACCOUNTS = {
  main: { igUserId: '17841400000000001', username: 'brand_main' },
  second: { igUserId: '17841400000000002', username: 'second_shop' },
  third: { igUserId: '17841400000000003', username: 'third_store' },
};

export function envAccount() {
  const now = Date.now();
  return {
    key: 'env',
    token: ENV_TOKEN,
    loginType: 'instagram',
    igUserId: ACCOUNTS.main.igUserId,
    username: ACCOUNTS.main.username,
    source: 'env',
    envFingerprint: sha256(ENV_TOKEN).slice(0, 32),
    tokenObtainedAt: now,
    lastRefreshedAt: now,
    updatedAt: now,
  };
}

export function oauthAccount(which, ageMs = 0) {
  const now = Date.now() - ageMs;
  const a = ACCOUNTS[which];
  return {
    key: `ig:${a.igUserId}`,
    token: `IGAAfake-${which}-token`,
    loginType: 'instagram',
    igUserId: a.igUserId,
    username: a.username,
    source: 'oauth',
    tokenObtainedAt: now,
    lastRefreshedAt: now,
    expiresAt: now + 60 * 86400_000,
    updatedAt: now,
  };
}

const tempDirs = [];
process.on('exit', () => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // a server process may still hold a file on Windows: leave it to the OS
    }
  }
});

/** Creates a temporary DATA_DIR with a seeded store.json and an empty .env file. */
export function makeDataDir({ accounts = [], accessTokens = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'igmcp-test-'));
  tempDirs.push(dir);
  const store = {
    version: 1,
    accounts: Object.fromEntries(accounts.map((a) => [a.key, a])),
    clients: {},
    accessTokens: Object.fromEntries(Object.entries(accessTokens).map(([token, rec]) => [sha256(token), rec])),
    refreshTokens: {},
  };
  fs.writeFileSync(path.join(dir, 'store.json'), JSON.stringify(store, null, 2));
  fs.writeFileSync(path.join(dir, 'empty.env'), '');
  return dir;
}

export function readStore(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'store.json'), 'utf8'));
}

/** Environment for the server process: inherited config variables removed, no .env file read. */
export function serverEnv(dataDir, vars = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(IG_|INSTAGRAM_|MCP_|FB_|PUBLIC_URL$|DATA_DIR$|ALLOWED_|HOST$|PORT$|TRUST_PROXY$)/.test(k)) continue;
    env[k] = v;
  }
  return {
    ...env,
    INSTAGRAM_MCP_ENV_FILE: path.join(dataDir, 'empty.env'),
    DATA_DIR: dataDir,
    IG_AUTO_REFRESH: 'false',
    ...vars,
  };
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Starts the server in HTTP mode and resolves once it is listening. */
export async function startHttp(dataDir, vars = {}, fixedPort) {
  const port = fixedPort ?? (await freePort());
  const base = `http://localhost:${port}`;
  const proc = spawn(process.execPath, [ENTRY, '--http'], {
    cwd: dataDir,
    env: serverEnv(dataDir, { HOST: '127.0.0.1', PORT: String(port), PUBLIC_URL: base, ...vars }),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${stderr}`)), 15_000);
    proc.stderr.on('data', (d) => {
      stderr += d;
      if (stderr.includes('listening on')) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited with ${code}:\n${stderr}`));
    });
  });
  proc.removeAllListeners('exit');
  return {
    base,
    proc,
    stderr: () => stderr,
    stop: () =>
      new Promise((resolve) => {
        if (proc.exitCode !== null) return resolve();
        proc.once('exit', () => resolve());
        proc.kill();
      }),
  };
}

/** Runs the server once and returns its exit code and stderr (for configuration errors). */
export function runOnce(dataDir, args, vars = {}) {
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, [ENTRY, ...args], {
      cwd: dataDir,
      env: serverEnv(dataDir, vars),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    proc.stderr.on('data', (d) => (stderr += d));
    proc.on('exit', (code) => resolve({ code, stderr }));
  });
}

export const form = (base, pathname, body, headers = {}) =>
  fetch(`${base}${pathname}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(body),
  });

/** Registers an OAuth client and opens the consent page. */
export async function startAuthorization(base, { redirectUri = 'http://localhost:5555/callback', state = 'client-state' } = {}) {
  let r = await fetch(`${base}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Test Client',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }),
  });
  const client = await r.json();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const url = new URL(`${base}/authorize`);
  for (const [k, v] of Object.entries({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    resource: `${base}/mcp`,
  })) {
    url.searchParams.set(k, v);
  }
  r = await fetch(url, { redirect: 'manual' });
  const html = await r.text();
  const requestId = html.match(/name="request_id" value="([^"]+)"/)?.[1];
  return { client, verifier, redirectUri, state, html, status: r.status, headers: r.headers, requestId };
}

export async function exchangeCode(base, auth, code) {
  const r = await fetch(`${base}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: auth.verifier,
      client_id: auth.client.client_id,
      redirect_uri: auth.redirectUri,
      resource: `${base}/mcp`,
    }),
  });
  return { status: r.status, body: await r.json() };
}

export function toolText(result) {
  return result.content?.map((c) => c.text ?? '').join('\n') ?? '';
}
