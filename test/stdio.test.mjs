// Offline tests of stdio mode (Claude Desktop local server).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ACCOUNTS, ENTRY, ENV_TOKEN, envAccount, makeDataDir, oauthAccount, serverEnv, toolText } from './helpers.mjs';

async function connect(dataDir, vars = {}) {
  const client = new Client({ name: 'stdio-test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [ENTRY],
      cwd: dataDir,
      env: serverEnv(dataDir, vars),
      stderr: 'ignore',
    }),
  );
  return client;
}

describe('stdio mode with one account', () => {
  let client;
  before(async () => {
    client = await connect(makeDataDir({ accounts: [envAccount()] }), { IG_ACCESS_TOKEN: ENV_TOKEN });
  });
  after(async () => client?.close());

  it('lists the tools and prompts', async () => {
    const { tools } = await client.listTools();
    assert.ok(tools.length >= 40, `${tools.length} tools`);
    for (const name of ['ig_list_accounts', 'ig_get_account', 'ig_publish_photo', 'ig_send_message', 'ig_get_account_insights']) {
      assert.ok(tools.some((t) => t.name === name), name);
    }
    const { prompts } = await client.listPrompts();
    assert.ok(prompts.length >= 4);
  });

  it('with a single account, actions do not need "account"', async () => {
    const res = await client.callTool({ name: 'ig_publish_reel', arguments: { video_path: 'Z:/definitely/missing.mp4' } });
    assert.equal(res.isError, true);
    assert.match(toolText(res), /File not found/);
  });

  it('ig_list_accounts shows the configured account', async () => {
    const data = JSON.parse(toolText(await client.callTool({ name: 'ig_list_accounts', arguments: {} })));
    assert.deepEqual(
      data.accounts.map((a) => [a.username, a.default]),
      [[ACCOUNTS.main.username, true]],
    );
  });
});

describe('stdio mode with several accounts', () => {
  let client;
  before(async () => {
    client = await connect(makeDataDir({ accounts: [envAccount(), oauthAccount('second')] }), { IG_ACCESS_TOKEN: ENV_TOKEN });
  });
  after(async () => client?.close());

  it('sees every stored account', async () => {
    const data = JSON.parse(toolText(await client.callTool({ name: 'ig_list_accounts', arguments: {} })));
    assert.equal(data.accounts.length, 2);
  });

  it('requires "account" for actions', async () => {
    const res = await client.callTool({ name: 'ig_delete_comment', arguments: { comment_id: '123' } });
    assert.equal(res.isError, true);
    assert.match(toolText(res), /pass "account"/);
  });
});

describe('stdio mode, read-only', () => {
  let client;
  before(async () => {
    client = await connect(makeDataDir({ accounts: [envAccount()] }), { IG_ACCESS_TOKEN: ENV_TOKEN, IG_READ_ONLY: 'true' });
  });
  after(async () => client?.close());

  it('hides tools that change something', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(!names.includes('ig_publish_photo'));
    assert.ok(!names.includes('ig_send_message'));
    assert.ok(names.includes('ig_list_media'));
    assert.ok(tools.every((t) => t.name === 'ig_graph_api_request' || t.annotations?.readOnlyHint !== false));
  });
});
