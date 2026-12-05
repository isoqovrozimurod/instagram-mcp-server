import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { config } from '../config.js';
import { defineTool, type ToolDeps } from './util.js';

/** Paths that would hand tokens or app secrets to the conversation. */
const BLOCKED_PATH = /^(oauth|access_token|refresh_access_token|debug_token)(\/|$)/i;

function normalizePath(raw: string): string {
  let p = raw.trim();
  if (/^[a-z]+:\/\//i.test(p) || p.startsWith('//')) {
    throw new Error('Give a Graph API path such as "me/media" or "{ig_user_id}/insights", not a full URL.');
  }
  p = p.replace(/^\/+/, '').replace(/^v\d+(\.\d+)?\//, '');
  if (p.split(/[/?#]/).some((seg) => seg === '..' || seg === '.')) throw new Error('Path traversal is not allowed.');
  if (p.includes('?') || p.includes('#')) throw new Error('Put query parameters in "query", not in the path.');
  if (BLOCKED_PATH.test(p)) throw new Error('Token and OAuth endpoints are not available through this tool.');
  return p;
}

export function registerAdvancedTools(server: McpServer, deps: ToolDeps): void {
  defineTool(
    server,
    deps,
    'ig_graph_api_request',
    {
      title: 'Raw Instagram Graph API request',
      description: `Calls any Instagram Graph API endpoint directly, for features without a dedicated tool (e.g. live_media, collaboration_invites, collaborative_media, product tags, ig_audio, oEmbed). The token is added automatically and the API version (${config.apiVersion}) is prefixed. Placeholders {ig_user_id} and {page_id} are replaced with the connected account's IDs. Example: GET "{ig_user_id}/live_media" with query {"fields":"id,media_type"}. POST and DELETE change data: confirm with the user first.`,
      input: {
        method: z.enum(['GET', 'POST', 'DELETE']).default('GET'),
        path: z.string().min(1).describe('Graph path, e.g. "{ig_user_id}/media" or "17895695668004550/comments"'),
        query: z.record(z.string(), z.any()).optional().describe('Query string parameters (objects/arrays are JSON-encoded)'),
        body: z.record(z.string(), z.any()).optional().describe('JSON body for POST requests'),
      },
      // In read-only mode the tool stays available but only accepts GET.
      write: !config.readOnly,
    },
    async ({ method, path, query, body }, { client, extra }) => {
      if (config.readOnly && method !== 'GET') throw new Error('The server runs in read-only mode (IG_READ_ONLY=true): only GET is allowed.');
      if ('access_token' in (query ?? {}) || 'access_token' in (body ?? {})) {
        throw new Error('Do not pass access_token: the server adds it.');
      }
      const p = normalizePath(path);
      const res = await client.request(method, p, { query, body: method === 'POST' ? body : undefined, signal: extra.signal, retries: method === 'GET' ? 2 : 0 });
      return res;
    },
  );
}
