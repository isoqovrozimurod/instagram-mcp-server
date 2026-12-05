import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { CallToolResult, ServerNotification, ServerRequest, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { config, log } from '../config.js';
import { accountLabel, type AccessScope, type AccountManager } from '../instagram/accounts.js';
import type { InstagramClient, ProgressReporter } from '../instagram/client.js';
import { GraphApiError } from '../instagram/graph.js';

export type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>;

export interface ToolDeps {
  accounts: AccountManager;
  /** Which Instagram accounts this MCP connection may use. */
  scope: AccessScope;
}

const accountInput = z
  .string()
  .optional()
  .describe(
    'Which connected Instagram account to use: username (e.g. "mybrand" or "@mybrand") or account ID. See ig_list_accounts. Omit to use the default account; required for actions that change something when several accounts are connected.',
  );

export interface ToolContext {
  client: InstagramClient;
  extra: Extra;
  progress: ProgressReporter;
  deps: ToolDeps;
}

type Shape = Record<string, z.ZodType>;

export interface ToolSpec<S extends Shape> {
  title: string;
  description: string;
  input: S;
  /** Tools that change something on Instagram. Skipped when IG_READ_ONLY=true. */
  write?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
}

/** Recursively removes token-like values so they never reach the model's context. */
export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redactSecrets) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = /^(access_token|client_secret|refresh_token|token)$/i.test(k) ? '[redacted]' : redactSecrets(v);
    }
    return out as T;
  }
  return value;
}

export function jsonResult(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(redactSecrets(data), null, 2) }] };
}

export function errorResult(err: unknown): CallToolResult {
  if (err instanceof GraphApiError) {
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(err.toJSON(), null, 2) }] };
  }
  if (err instanceof z.ZodError) {
    return { isError: true, content: [{ type: 'text', text: `Invalid arguments: ${err.message}` }] };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { isError: true, content: [{ type: 'text', text: message }] };
}

export function makeProgress(extra: Extra): ProgressReporter {
  const token = extra._meta?.progressToken;
  return async (message, progress, total) => {
    if (token === undefined) return;
    try {
      await extra.sendNotification({
        method: 'notifications/progress',
        params: { progressToken: token, progress: progress ?? 0, ...(total ? { total } : {}), message },
      });
    } catch {
      // progress is best-effort
    }
  };
}

/**
 * Registers a tool with uniform error handling, annotations and the
 * read-only / disabled-tools switches.
 */
export function defineTool<S extends Shape>(
  server: McpServer,
  deps: ToolDeps,
  name: string,
  spec: ToolSpec<S>,
  handler: (args: z.infer<z.ZodObject<S>>, ctx: ToolContext) => Promise<unknown>,
): void {
  if (config.disabledTools.has(name)) return;
  if (spec.write && config.readOnly) return;

  const annotations: ToolAnnotations = {
    title: spec.title,
    readOnlyHint: !spec.write,
    destructiveHint: spec.write ? Boolean(spec.destructive) : false,
    idempotentHint: spec.idempotent ?? !spec.write,
    openWorldHint: true,
  };

  // Connections that can reach several accounts get an extra "account" argument on every tool.
  const multiAccount = deps.scope.admin;
  const inputSchema = multiAccount ? { ...spec.input, account: accountInput } : spec.input;

  const cb = async (rawArgs: z.infer<z.ZodObject<S>> & { account?: string }, extra: Extra): Promise<CallToolResult> => {
    try {
      const { account, ...args } = rawArgs;
      if (spec.write && multiAccount && !account?.trim()) {
        const available = await deps.accounts.listAccessible(deps.scope);
        if (available.length > 1) {
          throw new Error(
            `Several Instagram accounts are connected (${available.map(accountLabel).join(', ')}). This action changes something on Instagram, so pass "account" to say which one to use. Ask the user if it is not clear.`,
          );
        }
      }
      const key = await deps.accounts.select(deps.scope, account);
      const client = await deps.accounts.clientFor(key);
      const result = await handler(args as z.infer<z.ZodObject<S>>, { client, extra, progress: makeProgress(extra), deps });
      return jsonResult(result);
    } catch (err) {
      if (!(err instanceof GraphApiError)) log(`Tool ${name} failed: ${err instanceof Error ? err.message : String(err)}`);
      return errorResult(err);
    }
  };

  server.registerTool(name, { title: spec.title, description: spec.description, inputSchema, annotations }, cb as any);
}

/** Accepts Unix seconds, milliseconds, or any date string Date can parse ("2026-11-01"). */
export function toUnixSeconds(value: string | number | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value === 'number') return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  if (/^\d+$/.test(value)) return toUnixSeconds(Number(value));
  const t = Date.parse(value);
  if (Number.isNaN(t)) throw new Error(`Could not parse date "${value}". Use YYYY-MM-DD, an ISO date-time, or a Unix timestamp.`);
  return Math.floor(t / 1000);
}

export const dateInput = z
  .union([z.string(), z.number()])
  .optional()
  .describe('Date as YYYY-MM-DD, ISO 8601, or Unix timestamp');

export const limitInput = (def: number, max = 100) =>
  z.number().int().min(1).max(max).default(def).describe(`How many items to return (1-${max}, default ${def})`);

export const cursorInput = z.string().optional().describe('Pagination cursor: the next_cursor value from a previous call');

export const fieldsInput = (defaults: string) =>
  z.string().optional().describe(`Comma-separated Graph API fields to return. Default: ${defaults}`);

/** True when a Graph error is an "invalid field/metric/parameter" problem, so a simpler request may work. */
export function isInvalidParam(err: unknown): boolean {
  return err instanceof GraphApiError && (err.code === 100 || err.code === 2500);
}

/** Tries `fields`, and on an invalid-field error retries with `fallbackFields`. */
export async function getWithFallback<T = any>(
  client: InstagramClient,
  path: string,
  query: Record<string, unknown>,
  fields: string,
  fallbackFields: string,
): Promise<T> {
  try {
    return await client.get<T>(path, { ...query, fields } as any);
  } catch (err) {
    if (fields !== fallbackFields && isInvalidParam(err)) return client.get<T>(path, { ...query, fields: fallbackFields } as any);
    throw err;
  }
}

export function requireFacebookLogin(client: InstagramClient, feature: string): void {
  if (!client.isFacebookLogin) {
    throw new Error(
      `${feature} is only available with "Instagram API with Facebook Login" (a Facebook Page-linked account and an EAA... token). The connected account uses Instagram Login. You can still use ig_graph_api_request to try other endpoints.`,
    );
  }
}
