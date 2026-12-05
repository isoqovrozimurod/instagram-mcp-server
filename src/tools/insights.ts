import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { InstagramClient } from '../instagram/client.js';
import { GraphApiError } from '../instagram/graph.js';
import { dateInput, defineTool, isInvalidParam, toUnixSeconds, type ToolDeps } from './util.js';

const DEFAULT_ACCOUNT_METRICS = [
  'reach',
  'views',
  'accounts_engaged',
  'total_interactions',
  'likes',
  'comments',
  'shares',
  'saves',
  'replies',
  'reposts',
  'follows_and_unfollows',
  'profile_links_taps',
];

const DEMOGRAPHIC_METRICS = new Set(['follower_demographics', 'engaged_audience_demographics']);

const DEFAULT_MEDIA_METRICS: Record<string, string[]> = {
  FEED: ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'reposts', 'total_interactions', 'profile_visits', 'follows'],
  REELS: ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'reposts', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  STORY: ['reach', 'views', 'replies', 'shares', 'total_interactions', 'navigation', 'follows', 'profile_visits'],
};

interface MetricResult {
  name: string;
  period?: string;
  title?: string;
  total_value?: unknown;
  values?: unknown;
}

function compact(data: any[]): MetricResult[] {
  return (data ?? []).map((m) => ({
    name: m.name,
    period: m.period,
    title: m.title,
    total_value: m.total_value,
    values: m.values,
  }));
}

/**
 * Requests all metrics at once; if Instagram rejects the batch because one
 * metric is not valid for this account/media, retries metric by metric and
 * reports which ones failed instead of failing the whole call.
 */
async function resilientInsights(
  client: InstagramClient,
  path: string,
  metrics: string[],
  query: Record<string, unknown>,
): Promise<{ metrics: MetricResult[]; unavailable?: Record<string, string> }> {
  try {
    const res = await client.get(path, { ...query, metric: metrics.join(',') } as any);
    return { metrics: compact(res?.data) };
  } catch (err) {
    if (metrics.length === 1 || !(err instanceof GraphApiError) || !isInvalidParam(err)) throw err;
  }
  const results: MetricResult[] = [];
  const unavailable: Record<string, string> = {};
  for (const metric of metrics) {
    try {
      const res = await client.get(path, { ...query, metric } as any);
      results.push(...compact(res?.data));
    } catch (err) {
      unavailable[metric] = (err as Error).message;
    }
  }
  if (results.length === 0) {
    throw new Error(`None of the requested metrics are available: ${JSON.stringify(unavailable)}`);
  }
  return { metrics: results, unavailable: Object.keys(unavailable).length ? unavailable : undefined };
}

export function registerInsightTools(server: McpServer, deps: ToolDeps): void {
  defineTool(
    server,
    deps,
    'ig_get_account_insights',
    {
      title: 'Account insights (analytics)',
      description: `Returns account-level analytics. Interaction metrics (period=day): ${DEFAULT_ACCOUNT_METRICS.join(', ')}. Audience metrics (period=lifetime, need timeframe and breakdown age/city/country/gender, and 100+ followers): follower_demographics, engaged_audience_demographics. Use since/until for a date range (data is kept ~90 days and may lag up to 48 hours). breakdown values for interaction metrics: media_product_type, follow_type, follower_type, contact_button_type (only with metric_type=total_value). Metrics not valid for the account are reported in "unavailable".`,
      input: {
        metrics: z.array(z.string()).optional().describe('Metric names (default: a broad engagement set)'),
        period: z.enum(['day', 'lifetime']).optional().describe('day for interaction metrics (default), lifetime for demographics'),
        metric_type: z.enum(['total_value', 'time_series']).optional().describe('total_value = one sum for the range (default); time_series = per-day values (only reach supports it)'),
        breakdown: z.string().optional().describe('Breakdown, e.g. media_product_type, follow_type, age, city, country, gender'),
        timeframe: z
          .enum(['last_14_days', 'last_30_days', 'last_90_days', 'prev_month', 'this_month', 'this_week'])
          .optional()
          .describe('Required for demographics metrics'),
        since: dateInput,
        until: dateInput,
      },
    },
    async (a, { client }) => {
      const metrics = a.metrics?.length ? a.metrics : DEFAULT_ACCOUNT_METRICS;
      const demographics = metrics.some((m) => DEMOGRAPHIC_METRICS.has(m));
      const query: Record<string, unknown> = {
        period: a.period ?? (demographics ? 'lifetime' : 'day'),
        metric_type: a.metric_type ?? 'total_value',
        breakdown: a.breakdown ?? (demographics ? 'country' : undefined),
        timeframe: a.timeframe ?? (demographics ? 'last_30_days' : undefined),
      };
      if (!demographics) {
        const until = toUnixSeconds(a.until) ?? Math.floor(Date.now() / 1000);
        const since = toUnixSeconds(a.since) ?? until - 7 * 86400;
        query.since = since;
        query.until = until;
      }
      const result = await resilientInsights(client, `${client.igUserId}/insights`, metrics, query);
      return {
        range:
          query.since !== undefined
            ? { since: new Date((query.since as number) * 1000).toISOString(), until: new Date((query.until as number) * 1000).toISOString() }
            : { timeframe: query.timeframe },
        ...result,
      };
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_media_insights',
    {
      title: 'Post / Reel / story insights',
      description:
        'Returns analytics for one post, Reel or story: reach, views, likes, comments, shares, saves, reposts, total interactions, profile visits, follows; Reels also average watch time and total watch time; stories also replies and navigation (taps forward/back, exits). Story insights are only available while the story is live (24h). Metrics are chosen automatically for the media type unless you pass them.',
      input: {
        media_id: z.string().min(1).describe('Media ID'),
        metrics: z.array(z.string()).optional().describe('Metric names (default: chosen for the media type)'),
        breakdown: z
          .enum(['action_type', 'story_navigation_action_type'])
          .optional()
          .describe('action_type works with profile_activity; story_navigation_action_type with navigation'),
      },
    },
    async ({ media_id, metrics, breakdown }, { client }) => {
      const media = await client.get(media_id, { fields: 'id,media_type,media_product_type,timestamp,permalink' });
      const productType: string = media?.media_product_type ?? (media?.media_type === 'VIDEO' ? 'REELS' : 'FEED');
      const chosen = metrics?.length ? metrics : (DEFAULT_MEDIA_METRICS[productType] ?? DEFAULT_MEDIA_METRICS.FEED!);
      const result = await resilientInsights(client, `${media_id}/insights`, chosen, { breakdown });
      return { media, ...result };
    },
  );
}
