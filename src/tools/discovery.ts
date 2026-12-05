import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { InstagramClient } from '../instagram/client.js';
import { cursorInput, defineTool, limitInput, requireFacebookLogin, type ToolDeps } from './util.js';

const HASHTAG_MEDIA_FIELDS = 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,media_url';

async function hashtagId(client: InstagramClient, hashtag: string): Promise<{ id: string; name: string }> {
  const name = hashtag.replace(/^#/, '').trim();
  if (/^\d{6,}$/.test(name)) return { id: name, name };
  const res = await client.get('ig_hashtag_search', { user_id: client.igUserId, q: name });
  const id = res?.data?.[0]?.id;
  if (!id) throw new Error(`Hashtag #${name} was not found.`);
  return { id, name };
}

export function registerDiscoveryTools(server: McpServer, deps: ToolDeps): void {
  defineTool(
    server,
    deps,
    'ig_search_hashtag',
    {
      title: 'Find a hashtag ID',
      description:
        'Looks up the ID of a hashtag (needed for hashtag media). An account can query at most 30 unique hashtags per rolling 7 days. Requires Facebook Login.',
      input: { hashtag: z.string().min(1).describe('Hashtag, with or without #') },
    },
    async ({ hashtag }, { client }) => {
      requireFacebookLogin(client, 'Hashtag search');
      return hashtagId(client, hashtag);
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_hashtag_media',
    {
      title: 'Top or recent posts for a hashtag',
      description:
        'Returns the most popular (top) or most recent (last 24 hours) public posts that use a hashtag, with caption, permalink and like/comment counts. Counts towards the 30-hashtags-per-7-days limit. Requires Facebook Login.',
      input: {
        hashtag: z.string().min(1).describe('Hashtag name (with or without #) or hashtag ID'),
        edge: z.enum(['top', 'recent']).default('top').describe('top = most popular, recent = last 24 hours'),
        limit: limitInput(25, 50),
        after: cursorInput,
      },
    },
    async ({ hashtag, edge, limit, after }, { client }) => {
      requireFacebookLogin(client, 'Hashtag search');
      const tag = await hashtagId(client, hashtag);
      const page = await client.collect(
        `${tag.id}/${edge}_media`,
        { user_id: client.igUserId, fields: HASHTAG_MEDIA_FIELDS, after },
        limit,
      );
      return { hashtag: tag, edge, ...page };
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_recent_hashtags',
    {
      title: 'Hashtags searched this week',
      description: 'Lists the hashtags this account has queried in the last 7 days (they count towards the 30-hashtag limit). Requires Facebook Login.',
      input: {},
    },
    async (_args, { client }) => {
      requireFacebookLogin(client, 'Hashtag search');
      return client.getPage(`${client.igUserId}/recently_searched_hashtags`, { limit: 30 });
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_mention',
    {
      title: 'Get a post or comment that mentions me',
      description:
        "Reads a post (media_id) or a comment (comment_id) in which another account @mentioned you. The IDs come from Instagram 'mentions' webhooks. Requires Facebook Login.",
      input: {
        media_id: z.string().optional().describe('ID of the media where you were mentioned in the caption'),
        comment_id: z.string().optional().describe('ID of the comment where you were mentioned'),
      },
    },
    async ({ media_id, comment_id }, { client }) => {
      requireFacebookLogin(client, 'Mentions');
      if (!!media_id === !!comment_id) throw new Error('Give exactly one of media_id or comment_id.');
      const fields = media_id
        ? `mentioned_media.media_id(${media_id}){id,caption,media_type,media_url,permalink,timestamp,username,like_count,comments_count}`
        : `mentioned_comment.comment_id(${comment_id}){id,text,timestamp,like_count,media{id,permalink,username}}`;
      const res = await client.get(client.igUserId, { fields });
      return res?.mentioned_media ?? res?.mentioned_comment ?? res;
    },
  );

  defineTool(
    server,
    deps,
    'ig_reply_to_mention',
    {
      title: 'Reply to a mention',
      description:
        'Posts a comment on a post (or replies to a comment) in which another account @mentioned you. Requires Facebook Login.',
      input: {
        media_id: z.string().min(1).describe('ID of the media where you were mentioned'),
        comment_id: z.string().optional().describe('If you were mentioned in a comment, that comment\'s ID'),
        message: z.string().min(1).max(2200).describe('Reply text'),
      },
      write: true,
    },
    async ({ media_id, comment_id, message }, { client }) => {
      requireFacebookLogin(client, 'Mentions');
      const res = await client.post(`${client.igUserId}/mentions`, { media_id, comment_id, message });
      return { replied: true, ...res };
    },
  );
}
