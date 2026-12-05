import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { cursorInput, dateInput, defineTool, fieldsInput, getWithFallback, isInvalidParam, limitInput, toUnixSeconds, type ToolDeps } from './util.js';

export const MEDIA_FIELDS =
  'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,shortcode,timestamp,like_count,comments_count,is_comment_enabled,username';
const MEDIA_FIELDS_BASIC = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count';
const CHILD_FIELDS = 'id,media_type,media_url,thumbnail_url,permalink,timestamp';

export function registerMediaTools(server: McpServer, deps: ToolDeps): void {
  defineTool(
    server,
    deps,
    'ig_list_media',
    {
      title: 'List my posts',
      description:
        "Lists the connected account's published posts (feed photos, videos, Reels, carousels) newest first, with caption, type, permalink, timestamp and like/comment counts. Supports date filters and cursor pagination. Stories are listed separately with ig_list_stories.",
      input: {
        limit: limitInput(25),
        after: cursorInput,
        since: dateInput,
        until: dateInput,
        fields: fieldsInput(MEDIA_FIELDS),
      },
    },
    async ({ limit, after, since, until, fields }, { client }) => {
      const query = { limit, after, since: toUnixSeconds(since), until: toUnixSeconds(until) };
      const f = fields ?? MEDIA_FIELDS;
      try {
        return await client.collect(`${client.igUserId}/media`, { ...query, fields: f }, limit);
      } catch (err) {
        if (fields || !isInvalidParam(err)) throw err;
        return client.collect(`${client.igUserId}/media`, { ...query, fields: MEDIA_FIELDS_BASIC }, limit);
      }
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_media',
    {
      title: 'Get a post',
      description:
        'Returns details of one post/Reel/story by media ID: caption, type, URLs, permalink, timestamp, like and comment counts, comments-enabled flag, and the items of a carousel.',
      input: {
        media_id: z.string().min(1).describe('Instagram media ID'),
        include_children: z.boolean().default(true).describe('For carousels, also return the individual items'),
        fields: fieldsInput(MEDIA_FIELDS),
      },
    },
    async ({ media_id, include_children, fields }, { client }) => {
      const media = await getWithFallback<any>(client, media_id, {}, fields ?? MEDIA_FIELDS, MEDIA_FIELDS_BASIC);
      if (include_children && media?.media_type === 'CAROUSEL_ALBUM') {
        try {
          const children = await client.get(`${media_id}/children`, { fields: CHILD_FIELDS });
          media.children = children?.data ?? [];
        } catch (err) {
          media.children_error = (err as Error).message;
        }
      }
      return media;
    },
  );

  defineTool(
    server,
    deps,
    'ig_list_stories',
    {
      title: 'List my active stories',
      description: 'Lists the stories the connected account currently has live (stories disappear after 24 hours).',
      input: { fields: fieldsInput(MEDIA_FIELDS_BASIC) },
    },
    async ({ fields }, { client }) => {
      return client.getPage(`${client.igUserId}/stories`, { fields: fields ?? 'id,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,caption' });
    },
  );

  defineTool(
    server,
    deps,
    'ig_list_tagged_media',
    {
      title: 'List posts I am tagged in',
      description: 'Lists media in which the connected account has been tagged by other accounts.',
      input: { limit: limitInput(25), after: cursorInput },
    },
    async ({ limit, after }, { client }) => {
      return client.collect(
        `${client.igUserId}/tags`,
        { after, fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,username,like_count,comments_count' },
        limit,
      );
    },
  );

  defineTool(
    server,
    deps,
    'ig_set_comments_enabled',
    {
      title: 'Turn comments on/off for a post',
      description: 'Enables or disables comments on one of your posts.',
      input: {
        media_id: z.string().min(1).describe('Media ID of your post'),
        enabled: z.boolean().describe('true = allow comments, false = turn comments off'),
      },
      write: true,
      idempotent: true,
    },
    async ({ media_id, enabled }, { client }) => {
      const res = await client.post(media_id, { comment_enabled: enabled });
      return { media_id, comments_enabled: enabled, result: res };
    },
  );

  defineTool(
    server,
    deps,
    'ig_delete_media',
    {
      title: 'Delete a post',
      description:
        'Permanently deletes one of your posts, Reels or stories. This cannot be undone: always confirm with the user first. Requires the instagram_manage_contents permission.',
      input: { media_id: z.string().min(1).describe('Media ID to delete') },
      write: true,
      destructive: true,
    },
    async ({ media_id }, { client }) => {
      const res = await client.delete(media_id);
      return { deleted: true, media_id, result: res };
    },
  );

  defineTool(
    server,
    deps,
    'ig_like',
    {
      title: 'Like or unlike a post or comment',
      description:
        'Likes (or removes the like from) a post or a comment as the connected account. Give media_id or comment_id. Requires Facebook Login and the instagram_manage_engagement permission; stories and private accounts are not supported.',
      input: {
        media_id: z.string().optional().describe('Media ID to like/unlike'),
        comment_id: z.string().optional().describe('Comment ID to like/unlike'),
        unlike: z.boolean().default(false).describe('true removes the like'),
      },
      write: true,
      idempotent: true,
    },
    async ({ media_id, comment_id, unlike }, { client }) => {
      if (!!media_id === !!comment_id) throw new Error('Give exactly one of media_id or comment_id.');
      const target = media_id ? { media_id } : { comment_id };
      const res = unlike
        ? await client.delete(`${client.igUserId}/likes`, target)
        : await client.post(`${client.igUserId}/likes`, target);
      return { ...target, liked: !unlike, result: res };
    },
  );
}
