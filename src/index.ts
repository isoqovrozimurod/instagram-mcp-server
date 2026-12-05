#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config, log, SERVER_NAME, SERVER_VERSION } from './config.js';
import { createHttpApp, validateHttpConfig } from './http/app.js';
import { AccountManager, ENV_ACCOUNT_KEY } from './instagram/accounts.js';
import { GraphApiError } from './instagram/graph.js';
import { createInstagramServer } from './server.js';
import { JsonStore } from './store.js';

const HELP = `${SERVER_NAME} ${SERVER_VERSION}

Usage:
  instagram-mcp            stdio mode (Claude Desktop local server)
  instagram-mcp --http     HTTP mode with OAuth (claude.ai / Claude Desktop custom connectors)
  instagram-mcp --check    test IG_ACCESS_TOKEN and print the connected account

Configuration is read from environment variables or a .env file (see .env.example).`;

async function runCheck(accounts: AccountManager): Promise<void> {
  if (!config.accessToken) {
    console.log('IG_ACCESS_TOKEN is not set.');
    process.exitCode = 1;
    return;
  }
  try {
    const client = await accounts.clientFor(ENV_ACCOUNT_KEY);
    const profile = await client.get(client.igUserId, {
      fields: client.isFacebookLogin
        ? 'id,username,name,followers_count,media_count'
        : 'id,user_id,username,name,account_type,followers_count,media_count',
    });
    console.log('OK: the token works.');
    console.log(
      JSON.stringify(
        {
          login_type: client.loginType,
          graph_host: client.host,
          api_version: config.apiVersion,
          ig_user_id: client.igUserId,
          facebook_page_id: client.account.pageId,
          profile,
          data_dir: config.dataDir,
          env_file: config.loadedEnvFile,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.log('FAILED:', err instanceof GraphApiError ? JSON.stringify(err.toJSON(), null, 2) : (err as Error).message);
    process.exitCode = 1;
  }
}

async function runStdio(accounts: AccountManager): Promise<void> {
  // Local stdio is used only by the machine's owner: every stored account is available.
  const server = createInstagramServer(accounts, { admin: true });
  await server.connect(new StdioServerTransport());
  log(`${SERVER_NAME} ${SERVER_VERSION} running on stdio.`);
  if (!config.accessToken) {
    if (accounts.oauthAccounts().length === 0) {
      log('WARNING: IG_ACCESS_TOKEN is not set; tools will return an error until it is configured.');
    }
  } else {
    // Resolve the account ID in the background so the first tool call is fast.
    accounts.getEnvAccount().catch((err) => log('Could not connect to Instagram:', err instanceof GraphApiError ? err.toJSON() : err.message));
  }
}

async function runHttp(store: JsonStore, accounts: AccountManager): Promise<void> {
  const problems = validateHttpConfig();
  if (problems.length) {
    for (const p of problems) log(`CONFIG ERROR: ${p}`);
    process.exit(1);
  }
  if (!config.authPassword && config.allowedUsernames.size === 0) {
    log('WARNING: neither MCP_AUTH_PASSWORD nor ALLOWED_INSTAGRAM_USERNAMES is set: anyone with the URL can connect their own Instagram account through your app.');
  }

  const { app, mcpUrl, instagramRedirectUri } = createHttpApp(store, accounts);
  const httpServer = app.listen(config.port, config.host, () => {
    log(`${SERVER_NAME} ${SERVER_VERSION} listening on http://${config.host}:${config.port}`);
    log(`MCP endpoint (add this URL to Claude): ${mcpUrl.href}`);
    if (config.appId) log(`Instagram OAuth redirect URI (add it in the Meta App Dashboard): ${instagramRedirectUri}`);
  });
  httpServer.on('error', (err) => {
    log('HTTP server error:', err);
    process.exit(1);
  });

  if (config.accessToken) {
    accounts.getEnvAccount().catch((err) => log('Could not connect IG_ACCESS_TOKEN account:', err instanceof GraphApiError ? err.toJSON() : err.message));
  }

  // Keep long-lived tokens alive and clean up expired OAuth tokens.
  const timer = setInterval(() => {
    store.purgeExpired();
    void accounts.refreshAllDue();
  }, 12 * 3600 * 1000);
  timer.unref();

  const shutdown = () => {
    log('Shutting down…');
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }
  if (args.includes('--version') || args.includes('-v')) {
    console.log(SERVER_VERSION);
    return;
  }

  const store = new JsonStore();
  const accounts = new AccountManager(store);

  if (args.includes('--check')) return runCheck(accounts);
  if (args.includes('--http') || process.env.MCP_TRANSPORT?.toLowerCase() === 'http') return runHttp(store, accounts);
  return runStdio(accounts);
}

main().catch((err) => {
  log('Fatal error:', err);
  process.exit(1);
});
