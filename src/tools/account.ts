import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { config } from '../config.js';
import { graphFetch } from '../instagram/graph.js';
import { defineTool, errorResult, fieldsInput, getWithFallback, jsonResult, requireFacebookLogin, type ToolDeps } from './util.js';

const IG_LOGIN_PROFILE_FIELDS =
  'id,user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count,biography,website';
const FB_LOGIN_PROFILE_FIELDS =
  'id,ig_id,username,name,profile_picture_url,followers_count,follows_count,media_count,biography,website';
const BASIC_PROFILE_FIELDS = 'id,username,followers_count,follows_count,media_count';

function iso(ms?: number): string | undefined {
  return ms ? new Date(ms).toISOString() : undefined;
}

export function registerAccountTools(server: McpServer, deps: ToolDeps): void {
  // Registered directly: it must work even when no account is usable yet.
  server.registerTool(
    'ig_list_accounts',
    {
      title: 'List connected Instagram accounts',
      description:
        'Lists the Instagram accounts this connection can use, and which one is the default. When several are connected, pass the username as "account" to other tools to choose one (required for publishing, replying, messaging and deleting).',
      inputSchema: {},
      annotations: { title: 'List connected Instagram accounts', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const list = await deps.accounts.listAccessible(deps.scope);
        let defaultKey: string | undefined;
        try {
          defaultKey = deps.accounts.defaultKey(deps.scope);
        } catch {
          defaultKey = undefined;
        }
        const accounts = list.map((a) => ({
          username: a.username,
          ig_user_id: a.igUserId,
          default: a.key === defaultKey,
          login_type: a.loginType,
          connected_via: a.source === 'env' ? 'IG_ACCESS_TOKEN' : 'Login with Instagram',
          token_expires_at: iso(a.expiresAt),
        }));
        return jsonResult({
          accounts,
          multi_account: deps.scope.admin,
          hint:
            accounts.length === 0
              ? 'No account is connected yet. Set IG_ACCESS_TOKEN or add one with "Login with Instagram" (the /accounts page of the server).'
              : accounts.length > 1
                ? 'Pass "account" (username) to choose an account. Actions that change something require it.'
                : undefined,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_account',
    {
      title: 'Get Instagram account profile',
      description:
        'Returns the connected Instagram professional account: username, name, bio, website, profile picture, follower/following/media counts, plus connection details (account ID, login type, API version). Call this first to learn which account you are acting on.',
      input: { fields: fieldsInput('profile fields for the login type') },
    },
    async ({ fields }, { client }) => {
      const defaults = client.isFacebookLogin ? FB_LOGIN_PROFILE_FIELDS : IG_LOGIN_PROFILE_FIELDS;
      const profile = await getWithFallback(client, client.igUserId, {}, fields ?? defaults, BASIC_PROFILE_FIELDS);
      return {
        profile,
        connection: {
          ig_user_id: client.igUserId,
          facebook_page_id: client.account.pageId,
          login_type: client.loginType,
          graph_host: client.host,
          api_version: config.apiVersion,
          read_only_mode: config.readOnly,
        },
      };
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_token_status',
    {
      title: 'Check access token status',
      description:
        'Shows the state of the Instagram access token used by this server: login type, when it was obtained/refreshed, when it expires and whether automatic refresh is on. Use it to diagnose authentication errors.',
      input: {},
    },
    async (_args, { client }) => {
      const acc = client.account;
      const now = Date.now();
      const result: Record<string, unknown> = {
        account: acc.username ? `@${acc.username}` : acc.igUserId,
        source: acc.source === 'env' ? 'IG_ACCESS_TOKEN (server configuration)' : 'Login with Instagram (OAuth)',
        login_type: acc.loginType,
        token_prefix: `${acc.token.slice(0, 6)}…`,
        permissions: acc.permissions,
        obtained_at: iso(acc.tokenObtainedAt),
        last_refreshed_at: iso(acc.lastRefreshedAt),
        expires_at: iso(acc.expiresAt),
        days_until_expiry: acc.expiresAt ? Math.floor((acc.expiresAt - now) / 86_400_000) : undefined,
        auto_refresh: config.autoRefresh && acc.loginType === 'instagram',
        last_refresh_error: acc.lastRefreshError,
      };
      if (acc.loginType === 'facebook') {
        try {
          const dbg = await graphFetch<any>('GET', 'debug_token', acc.token, {
            host: client.host,
            query: { input_token: acc.token },
          });
          const d = dbg?.data ?? {};
          result.debug_token = {
            type: d.type,
            app: d.application,
            is_valid: d.is_valid,
            expires_at: d.expires_at ? new Date(d.expires_at * 1000).toISOString() : d.expires_at === 0 ? 'never' : undefined,
            data_access_expires_at: d.data_access_expires_at ? new Date(d.data_access_expires_at * 1000).toISOString() : undefined,
            scopes: d.scopes,
          };
        } catch (err) {
          result.debug_token_error = (err as Error).message;
        }
      }
      return result;
    },
  );

  defineTool(
    server,
    deps,
    'ig_refresh_token',
    {
      title: 'Refresh the access token',
      description:
        'Refreshes the long-lived Instagram Login token now, extending it to 60 days, and saves the new token. The server also does this automatically every few days. The token must be at least 24 hours old.',
      input: {},
      write: true,
      idempotent: true,
    },
    async (_args, { client, deps: d }) => {
      const acc = await d.accounts.refreshToken(client.account.key);
      return {
        refreshed: true,
        account: acc.username ? `@${acc.username}` : acc.igUserId,
        expires_at: iso(acc.expiresAt),
      };
    },
  );

  defineTool(
    server,
    deps,
    'ig_business_discovery',
    {
      title: 'Look up another business/creator account',
      description:
        "Gets public data about another Instagram Business or Creator account by username: bio, follower/following/media counts and (optionally) its recent posts with like/comment counts. Useful for competitor research. Requires Facebook Login. Personal accounts can't be looked up.",
      input: {
        username: z.string().min(1).describe('Instagram username to look up, without @'),
        media_limit: z.number().int().min(0).max(50).default(12).describe('How many recent posts to include (0-50, default 12)'),
        media_after: z.string().optional().describe('Cursor for the next page of that account\'s posts'),
      },
    },
    async ({ username, media_limit, media_after }, { client }) => {
      requireFacebookLogin(client, 'Business Discovery');
      const user = username.replace(/^@/, '').trim();
      const profileFields = 'id,ig_id,username,name,biography,website,profile_picture_url,followers_count,follows_count,media_count';
      const mediaEdge =
        media_limit > 0
          ? `,media${media_after ? `.after(${media_after})` : ''}.limit(${media_limit}){id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,media_url,thumbnail_url}`
          : '';
      const res = await client.get(client.igUserId, {
        fields: `business_discovery.username(${user}){${profileFields}${mediaEdge}}`,
      });
      const bd = res?.business_discovery ?? {};
      if (bd.media) {
        const paging = bd.media.paging ?? {};
        bd.media = { data: bd.media.data ?? [], next_cursor: paging.next ? paging.cursors?.after : undefined };
      }
      return bd;
    },
  );
}
