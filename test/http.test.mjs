// Offline end-to-end tests of HTTP mode (OAuth for claude.ai, several accounts, /accounts page).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  ACCOUNTS,
  ENV_TOKEN,
  envAccount,
  exchangeCode,
  form,
  freePort,
  makeDataDir,
  oauthAccount,
  readStore,
  runOnce,
  startAuthorization,
  startHttp,
  toolText,
} from './helpers.mjs';

const PASSWORD = 'test-password-123';
const APP_ID = '1234567890';

async function mcpClient(base, accessToken) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${accessToken}` } } }),
  );
  return client;
}

describe('HTTP mode, private (password, several accounts)', () => {
  let srv;
  let dataDir;

  before(async () => {
    dataDir = makeDataDir({ accounts: [envAccount(), oauthAccount('second')] });
    srv = await startHttp(dataDir, {
      IG_ACCESS_TOKEN: ENV_TOKEN,
      MCP_AUTH_PASSWORD: PASSWORD,
      IG_APP_ID: APP_ID,
      IG_APP_SECRET: 'test-app-secret',
    });
  });
  after(async () => srv?.stop());

  it('publishes OAuth metadata and rejects calls without a token', async () => {
    let r = await fetch(`${srv.base}/.well-known/oauth-protected-resource/mcp`);
    const prm = await r.json();
    assert.equal(prm.resource, `${srv.base}/mcp`);
    r = await fetch(`${srv.base}/.well-known/oauth-authorization-server`);
    const asm = await r.json();
    assert.ok(asm.registration_endpoint);
    assert.ok(asm.code_challenge_methods_supported.includes('S256'));
    r = await fetch(`${srv.base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate') ?? '', /resource_metadata/);
  });

  it('consent page asks for the password and does not reveal account names', async () => {
    const auth = await startAuthorization(srv.base);
    assert.equal(auth.status, 200);
    assert.ok(auth.requestId);
    assert.equal(auth.headers.get('x-frame-options'), 'DENY');
    assert.match(auth.html, /name="password"/);
    assert.match(auth.html, /value="connect"/);
    assert.match(auth.html, /value="instagram"/);
    assert.ok(!auth.html.includes(ACCOUNTS.main.username));
    assert.ok(!auth.html.includes(ACCOUNTS.second.username));
  });

  it('"Login with Instagram" needs the password and uses a fresh state (not the request id)', async () => {
    const auth = await startAuthorization(srv.base);

    // The request id alone must not complete anything through the Instagram callback.
    let r = await fetch(`${srv.base}/oauth/instagram/callback?state=${auth.requestId}&error=access_denied`, { redirect: 'manual' });
    assert.equal(r.status, 400);

    r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'instagram', password: 'wrong' });
    assert.equal(r.status, 401);

    r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'instagram', password: PASSWORD });
    assert.equal(r.status, 303);
    const ig = new URL(r.headers.get('location'));
    assert.equal(ig.origin + ig.pathname, 'https://www.instagram.com/oauth/authorize');
    assert.equal(ig.searchParams.get('client_id'), APP_ID);
    assert.equal(ig.searchParams.get('redirect_uri'), `${srv.base}/oauth/instagram/callback`);
    assert.match(ig.searchParams.get('scope'), /instagram_business_basic/);
    const state = ig.searchParams.get('state');
    assert.ok(state && state !== auth.requestId && state.length >= 40);

    // User cancels on Instagram: the client gets access_denied with its own state.
    r = await fetch(`${srv.base}/oauth/instagram/callback?state=${state}&error=access_denied&error_description=cancelled`, { redirect: 'manual' });
    assert.equal(r.status, 303);
    const back = new URL(r.headers.get('location'));
    assert.equal(back.searchParams.get('error'), 'access_denied');
    assert.equal(back.searchParams.get('state'), auth.state);

    // The state is single use.
    r = await fetch(`${srv.base}/oauth/instagram/callback?state=${state}&code=abc`, { redirect: 'manual' });
    assert.equal(r.status, 400);
  });

  describe('password connection', () => {
    let tokens;
    let client;
    let clientId;

    before(async () => {
      const auth = await startAuthorization(srv.base);
      clientId = auth.client.client_id;
      let r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'connect', password: 'nope' });
      assert.equal(r.status, 401);
      r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'connect', password: PASSWORD });
      assert.equal(r.status, 303);
      const loc = new URL(r.headers.get('location'));
      assert.equal(loc.searchParams.get('state'), auth.state);
      const res = await exchangeCode(srv.base, auth, loc.searchParams.get('code'));
      assert.equal(res.status, 200);
      tokens = res.body;
      client = await mcpClient(srv.base, tokens.access_token);
    });
    after(async () => client?.close());

    it('every tool accepts an "account" argument', async () => {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      assert.ok(names.includes('ig_list_accounts'));
      assert.ok(names.includes('ig_publish_photo'));
      const publish = tools.find((t) => t.name === 'ig_publish_photo');
      assert.ok(publish.inputSchema.properties.account);
      assert.equal(publish.annotations.readOnlyHint, false);
    });

    it('ig_list_accounts shows every account on the server', async () => {
      const res = await client.callTool({ name: 'ig_list_accounts', arguments: {} });
      assert.ok(!res.isError, toolText(res));
      const data = JSON.parse(toolText(res));
      assert.equal(data.multi_account, true);
      assert.deepEqual(data.accounts.map((a) => a.username).sort(), [ACCOUNTS.main.username, ACCOUNTS.second.username].sort());
      assert.equal(data.accounts.find((a) => a.default).username, ACCOUNTS.main.username);
    });

    it('actions that change something require "account" when several are connected', async () => {
      const res = await client.callTool({ name: 'ig_publish_photo', arguments: { image_url: 'https://example.com/a.jpg' } });
      assert.equal(res.isError, true);
      assert.match(toolText(res), /Several Instagram accounts are connected/);
      assert.match(toolText(res), /@second_shop/);
    });

    it('rejects an unknown account', async () => {
      const res = await client.callTool({ name: 'ig_get_account', arguments: { account: '@somebody_else' } });
      assert.equal(res.isError, true);
      assert.match(toolText(res), /not available on this connection/);
    });

    it('routes the call to the chosen account (local file checked before any API call)', async () => {
      const res = await client.callTool({
        name: 'ig_publish_reel',
        arguments: { account: '@Second_Shop', video_path: 'Z:/definitely/missing.mp4' },
      });
      assert.equal(res.isError, true);
      assert.match(toolText(res), /File not found/);
    });

    it('refresh tokens rotate and keep the multi-account access', async () => {
      const refresh = (rt) =>
        fetch(`${srv.base}/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: clientId }),
        });
      let r = await refresh(tokens.refresh_token);
      const t2 = await r.json();
      assert.equal(r.status, 200);
      assert.notEqual(t2.access_token, tokens.access_token);
      r = await refresh(tokens.refresh_token);
      assert.equal(r.status, 400);

      const c2 = await mcpClient(srv.base, t2.access_token);
      const res = await c2.callTool({ name: 'ig_list_accounts', arguments: {} });
      assert.equal(JSON.parse(toolText(res)).accounts.length, 2);
      await c2.close();
    });
  });

  describe('page languages', () => {
    const get = async (path, headers = {}) => {
      const r = await fetch(`${srv.base}${path}`, { headers, redirect: 'manual' });
      return { status: r.status, html: await r.text(), setCookie: r.headers.get('set-cookie') ?? '' };
    };

    it('uses English by default', async () => {
      const auth = await startAuthorization(srv.base);
      assert.match(auth.html, /<html lang="en">/);
      assert.match(auth.html, /Approve the connection/);
      assert.match(auth.html, />Connect</);
    });

    it('follows the browser language', async () => {
      const ru = await get('/', { 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8' });
      assert.match(ru.html, /<html lang="ru">/);
      assert.match(ru.html, /Instagram MCP server работает/);
      const uz = await get('/', { 'Accept-Language': 'de-DE, uz;q=0.7, en;q=0.5' });
      assert.match(uz.html, /Instagram MCP server ishlayapti/);
      const other = await get('/', { 'Accept-Language': 'de-DE,fr;q=0.9' });
      assert.match(other.html, /Instagram MCP server is running/);
    });

    it('?lang= switches the language and is remembered', async () => {
      const r = await get('/?lang=uz', { 'Accept-Language': 'ru' });
      assert.match(r.html, /<html lang="uz">/);
      assert.match(r.setCookie, /igmcp_lang=uz/);
      assert.match(r.setCookie, /SameSite=Lax/);
      const again = await get('/', { Cookie: 'igmcp_lang=uz', 'Accept-Language': 'ru' });
      assert.match(again.html, /<html lang="uz">/);
      const bad = await get('/?lang=xx');
      assert.match(bad.html, /<html lang="en">/);
      assert.equal(bad.setCookie, '');
    });

    it('the consent page can switch language without losing the request', async () => {
      const auth = await startAuthorization(srv.base);
      let r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'lang', lang: 'ru' });
      assert.equal(r.status, 200);
      assert.match(r.headers.get('set-cookie') ?? '', /igmcp_lang=ru/);
      let html = await r.text();
      assert.match(html, /Подтвердите подключение/);
      assert.match(html, />Подключить</);

      r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'connect', password: 'wrong' });
      assert.equal(r.status, 401);
      html = await r.text();
      assert.match(html, /Неверный пароль/);

      r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'connect', password: PASSWORD });
      assert.equal(r.status, 303);
      assert.ok(new URL(r.headers.get('location')).searchParams.get('code'));
    });

    it('error pages are translated too', async () => {
      const r = await form(srv.base, '/oauth/consent', { request_id: 'expired-request', action: 'deny' }, { 'Accept-Language': 'uz' });
      assert.equal(r.status, 400);
      assert.match(await r.text(), /So‘rov muddati tugagan/);
    });
  });

  describe('/accounts page', () => {
    let cookie;
    let csrf;

    const page = async (headers = {}) => {
      const r = await fetch(`${srv.base}/accounts`, { headers: { Cookie: cookie ?? '', ...headers }, redirect: 'manual' });
      return { status: r.status, html: await r.text() };
    };

    it('asks for the password first', async () => {
      const { status, html } = await page();
      assert.equal(status, 200);
      assert.match(html, /action="\/accounts\/login"/);
      assert.ok(!html.includes(ACCOUNTS.second.username));
      const r = await form(srv.base, '/accounts/login', { password: 'wrong' });
      assert.equal(r.status, 401);
    });

    it('logs in with a secure session cookie', async () => {
      const r = await form(srv.base, '/accounts/login', { password: PASSWORD });
      assert.equal(r.status, 303);
      const setCookie = r.headers.get('set-cookie') ?? '';
      assert.match(setCookie, /igmcp_admin=/);
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /SameSite=Lax/);
      assert.match(setCookie, /Path=\/accounts/);
      cookie = setCookie.split(';')[0];
      const { html } = await page();
      assert.match(html, /@brand_main/);
      assert.match(html, /@second_shop/);
      csrf = html.match(/name="csrf" value="([^"]+)"/)?.[1];
      assert.ok(csrf);
    });

    it('rejects forms without the CSRF token', async () => {
      const r = await form(srv.base, '/accounts/remove', { key: `ig:${ACCOUNTS.second.igUserId}` }, { Cookie: cookie });
      assert.equal(r.status, 403);
      assert.ok(readStore(dataDir).accounts[`ig:${ACCOUNTS.second.igUserId}`]);
    });

    it('does not remove the IG_ACCESS_TOKEN account', async () => {
      const r = await form(srv.base, '/accounts/remove', { key: 'env', csrf }, { Cookie: cookie });
      assert.equal(r.status, 400);
      assert.ok(readStore(dataDir).accounts.env);
    });

    it('"add account" sends the user to Instagram with a one-time state', async () => {
      let r = await form(srv.base, '/accounts/add', { csrf }, { Cookie: cookie });
      assert.equal(r.status, 303);
      const ig = new URL(r.headers.get('location'));
      assert.equal(ig.hostname, 'www.instagram.com');
      const state = ig.searchParams.get('state');
      r = await fetch(`${srv.base}/oauth/instagram/callback?state=${state}&error=access_denied`, { redirect: 'manual' });
      assert.equal(r.status, 303);
      assert.equal(r.headers.get('location'), '/accounts?error=cancelled');
      r = await fetch(`${srv.base}/oauth/instagram/callback?state=${state}&error=access_denied`, { redirect: 'manual' });
      assert.equal(r.status, 400);
    });

    it('translates error codes and never shows free text from the URL', async () => {
      let r = await fetch(`${srv.base}/accounts?error=cancelled`, { headers: { Cookie: `${cookie}; igmcp_lang=ru` } });
      assert.match(await r.text(), /Вход через Instagram отменён/);
      r = await fetch(`${srv.base}/accounts?error=${encodeURIComponent('Call +1 555 0100 now')}&added=${encodeURIComponent('<b>x</b>')}`, {
        headers: { Cookie: cookie },
      });
      const html = await r.text();
      assert.ok(!html.includes('555 0100'));
      assert.ok(!html.includes('<b>x</b>'));
      assert.ok(!html.includes('class="error"'));
      r = await fetch(`${srv.base}/accounts?added=${encodeURIComponent(`ig:${ACCOUNTS.second.igUserId}`)}`, { headers: { Cookie: cookie } });
      assert.match(await r.text(), /@second_shop was added/);
    });

    it('removes an account connected through Instagram', async () => {
      const r = await form(srv.base, '/accounts/remove', { key: `ig:${ACCOUNTS.second.igUserId}`, csrf }, { Cookie: `${cookie}; igmcp_lang=uz` });
      assert.equal(r.status, 200);
      assert.match(await r.text(), /@second_shop serverdan o‘chirildi/);
      assert.equal(readStore(dataDir).accounts[`ig:${ACCOUNTS.second.igUserId}`], undefined);
    });

    it('logs out', async () => {
      const r = await form(srv.base, '/accounts/logout', { csrf }, { Cookie: cookie });
      assert.equal(r.status, 303);
      assert.match(r.headers.get('set-cookie') ?? '', /Max-Age=0/);
      const { html } = await page();
      assert.match(html, /action="\/accounts\/login"/);
    });
  });
});

describe('HTTP mode, public ("Login with Instagram" only)', () => {
  let srv;
  const PUBLIC_TOKEN = 'public-mcp-access-token-for-tests';

  before(async () => {
    const port = await freePort();
    const base = `http://localhost:${port}`;
    const dataDir = makeDataDir({
      accounts: [oauthAccount('second'), oauthAccount('third')],
      accessTokens: {
        [PUBLIC_TOKEN]: {
          clientId: 'test-client',
          accountKey: `ig:${ACCOUNTS.second.igUserId}`,
          admin: false,
          scopes: ['instagram'],
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
          resource: `${base}/mcp`,
        },
      },
    });
    srv = await startHttp(dataDir, { IG_APP_ID: APP_ID, IG_APP_SECRET: 'test-app-secret' }, port);
  });
  after(async () => srv?.stop());

  it('consent page offers only "Login with Instagram", without a password', async () => {
    const auth = await startAuthorization(srv.base);
    assert.ok(!/name="password"/.test(auth.html));
    assert.ok(!/value="connect"/.test(auth.html));
    assert.match(auth.html, /value="instagram"/);
    const r = await form(srv.base, '/oauth/consent', { request_id: auth.requestId, action: 'connect' });
    assert.equal(r.status, 400);
  });

  it('a connection only sees its own account', async () => {
    const client = await mcpClient(srv.base, PUBLIC_TOKEN);
    const { tools } = await client.listTools();
    assert.ok(!tools.find((t) => t.name === 'ig_get_account').inputSchema.properties?.account);
    const res = await client.callTool({ name: 'ig_list_accounts', arguments: {} });
    const data = JSON.parse(toolText(res));
    assert.equal(data.multi_account, false);
    assert.deepEqual(
      data.accounts.map((a) => a.username),
      [ACCOUNTS.second.username],
    );
    await client.close();
  });

  it('has no /accounts page', async () => {
    const r = await fetch(`${srv.base}/accounts`);
    assert.equal(r.status, 404);
  });
});

describe('HTTP configuration checks', () => {
  it('refuses IG_ACCESS_TOKEN without MCP_AUTH_PASSWORD', async () => {
    const dataDir = makeDataDir();
    const { code, stderr } = await runOnce(dataDir, ['--http'], { IG_ACCESS_TOKEN: ENV_TOKEN, PORT: '0' });
    assert.equal(code, 1);
    assert.match(stderr, /MCP_AUTH_PASSWORD is required/);
  });

  it('refuses a non-HTTPS public URL', async () => {
    const dataDir = makeDataDir();
    const { code, stderr } = await runOnce(dataDir, ['--http'], {
      IG_APP_ID: APP_ID,
      IG_APP_SECRET: 'x',
      PUBLIC_URL: 'http://example.com',
      PORT: '0',
    });
    assert.equal(code, 1);
    assert.match(stderr, /must use https/);
  });
});
