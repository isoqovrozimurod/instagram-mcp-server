import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { config } from '../config.js';
import { checkLocalVideo, type InstagramClient, type ProgressReporter } from '../instagram/client.js';
import { defineTool, type ToolDeps } from './util.js';

// ---------------------------------------------------------------------------
// Shared input schemas
// ---------------------------------------------------------------------------

const caption = z.string().max(2200).optional().describe('Post caption (max 2,200 characters, 30 hashtags, 20 @mentions)');

const userTag = z.object({
  username: z.string().min(1).describe('Username to tag, without @'),
  x: z.number().min(0).max(1).optional().describe('Horizontal position 0.0-1.0 (required for photos)'),
  y: z.number().min(0).max(1).optional().describe('Vertical position 0.0-1.0 (required for photos)'),
});

const userTags = z.array(userTag).max(20).optional().describe('People to tag in the media');
const collaborators = z.array(z.string()).max(3).optional().describe('Up to 3 usernames to invite as collaborators (feed posts, Reels, carousels)');
const locationId = z.string().optional().describe('Facebook Page ID of a location to tag');
const isAiGenerated = z.boolean().optional().describe('Mark the post with the "AI info" label');
const publishNow = z
  .boolean()
  .default(true)
  .describe('true = publish immediately. false = only create and prepare the container; publish it later with ig_publish_container');
const maxWait = z
  .number()
  .int()
  .min(0)
  .max(900)
  .optional()
  .describe(`Seconds to wait for Instagram to process video before returning (default ${config.publishMaxWaitSeconds})`);

const videoSource = {
  video_url: z.string().url().optional().describe('Public URL of the video file (MP4/MOV)'),
  video_path: z
    .string()
    .optional()
    .describe('Absolute path of a local video file to upload directly (MP4/MOV, up to 1 GB). Use instead of video_url when the server runs on your computer.'),
};

function cleanTags(tags?: z.infer<typeof userTags>) {
  return tags?.map((t) => ({ ...t, username: t.username.replace(/^@/, '') }));
}

function cleanCollaborators(list?: string[]) {
  return list?.map((u) => u.replace(/^@/, '').trim()).filter(Boolean);
}

function requireOneVideoSource(video_url?: string, video_path?: string): void {
  if (!!video_url === !!video_path) throw new Error('Give exactly one of video_url or video_path.');
}

// ---------------------------------------------------------------------------
// Publishing pipeline
// ---------------------------------------------------------------------------

interface CreateOptions {
  videoPath?: string;
  signal?: AbortSignal;
  progress: ProgressReporter;
  label?: string;
}

/** Creates a media container (uploading the local video if needed) and returns its ID. */
async function createContainer(client: InstagramClient, params: Record<string, unknown>, opts: CreateOptions): Promise<string> {
  const body = { ...params };
  if (opts.videoPath) {
    await checkLocalVideo(opts.videoPath); // fail before creating anything on Instagram
    body.upload_type = 'resumable';
  }
  const container = await client.createContainer(body, opts.signal);
  if (opts.videoPath) {
    await opts.progress(`Uploading ${opts.label ?? 'video'} to Instagram…`);
    await client.uploadLocalVideo(container.id, opts.videoPath, container.uri, opts.signal);
  }
  return container.id;
}

async function finishAndPublish(
  client: InstagramClient,
  containerId: string,
  opts: { publish: boolean; maxWaitSeconds?: number; progress: ProgressReporter; signal?: AbortSignal },
): Promise<Record<string, unknown>> {
  const status = await client.waitForContainer(
    containerId,
    opts.maxWaitSeconds ?? config.publishMaxWaitSeconds,
    opts.progress,
    opts.signal,
  );
  if (status.status_code !== 'FINISHED') {
    return {
      published: false,
      container_id: containerId,
      status: status.status_code,
      waited_seconds: status.waited_seconds,
      next_step: 'Instagram is still processing the media. Check ig_get_container_status in a minute, then call ig_publish_container with this container_id. Containers expire after 24 hours.',
    };
  }
  if (!opts.publish) {
    return {
      published: false,
      container_id: containerId,
      status: status.status_code,
      next_step: 'Ready. Call ig_publish_container with this container_id to publish (within 24 hours).',
    };
  }
  await opts.progress('Publishing…');
  const published = await client.publishContainer(containerId, opts.signal);
  const media = await client.getPublishedMedia(published.id, opts.signal);
  return { published: true, media_id: published.id, container_id: containerId, ...media };
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

export function registerPublishTools(server: McpServer, deps: ToolDeps): void {
  defineTool(
    server,
    deps,
    'ig_publish_photo',
    {
      title: 'Publish a photo post',
      description:
        'Publishes a single-image feed post. The image must be a JPEG at a public URL that Instagram can download directly. Supports caption, alt text, people tags, location and collaborators. Confirm the final caption with the user before publishing.',
      input: {
        image_url: z.string().url().describe('Public URL of a JPEG image'),
        caption,
        alt_text: z.string().max(1000).optional().describe('Accessibility description of the image'),
        user_tags: userTags,
        location_id: locationId,
        collaborators,
        is_ai_generated: isAiGenerated,
        publish: publishNow,
      },
      write: true,
    },
    async (a, { client, extra, progress }) => {
      const id = await createContainer(
        client,
        {
          image_url: a.image_url,
          caption: a.caption,
          alt_text: a.alt_text,
          user_tags: cleanTags(a.user_tags),
          location_id: a.location_id,
          collaborators: cleanCollaborators(a.collaborators),
          is_ai_generated: a.is_ai_generated,
        },
        { signal: extra.signal, progress },
      );
      return finishAndPublish(client, id, { publish: a.publish, progress, signal: extra.signal, maxWaitSeconds: 60 });
    },
  );

  defineTool(
    server,
    deps,
    'ig_publish_reel',
    {
      title: 'Publish a Reel (video)',
      description:
        'Publishes a video as a Reel (all feed videos are Reels). Give a public video_url, or video_path for a local file which is uploaded directly. Supports caption, cover image or frame, audio name, share-to-feed, people tags, location, collaborators and trial Reels. Processing can take a few minutes; if it is not done in time, the container ID is returned to publish later.',
      input: {
        ...videoSource,
        caption,
        share_to_feed: z.boolean().optional().describe('true = show in Feed and Reels tab (default), false = Reels tab only'),
        cover_url: z.string().url().optional().describe('Public URL of a cover image'),
        thumb_offset: z.number().int().min(0).optional().describe('Millisecond offset of the frame to use as cover (ignored if cover_url is set)'),
        audio_name: z.string().optional().describe('Name for the Reel\'s original audio'),
        user_tags: userTags,
        location_id: locationId,
        collaborators,
        trial_graduation_strategy: z
          .enum(['MANUAL', 'SS_PERFORMANCE'])
          .optional()
          .describe('Publish as a trial Reel (shown to non-followers first). MANUAL = you decide later, SS_PERFORMANCE = auto-share if it performs well'),
        is_ai_generated: isAiGenerated,
        publish: publishNow,
        max_wait_seconds: maxWait,
      },
      write: true,
    },
    async (a, { client, extra, progress }) => {
      requireOneVideoSource(a.video_url, a.video_path);
      const id = await createContainer(
        client,
        {
          media_type: 'REELS',
          video_url: a.video_url,
          caption: a.caption,
          share_to_feed: a.share_to_feed,
          cover_url: a.cover_url,
          thumb_offset: a.thumb_offset,
          audio_name: a.audio_name,
          user_tags: cleanTags(a.user_tags),
          location_id: a.location_id,
          collaborators: cleanCollaborators(a.collaborators),
          trial_params: a.trial_graduation_strategy ? { graduation_strategy: a.trial_graduation_strategy } : undefined,
          is_ai_generated: a.is_ai_generated,
        },
        { videoPath: a.video_path, signal: extra.signal, progress },
      );
      return finishAndPublish(client, id, { publish: a.publish, progress, signal: extra.signal, maxWaitSeconds: a.max_wait_seconds });
    },
  );

  defineTool(
    server,
    deps,
    'ig_publish_story',
    {
      title: 'Publish a story',
      description:
        'Publishes a story from an image (public JPEG URL) or a video (public URL or local file path). Stories disappear after 24 hours.',
      input: {
        image_url: z.string().url().optional().describe('Public URL of a JPEG image'),
        ...videoSource,
        user_tags: userTags,
        publish: publishNow,
        max_wait_seconds: maxWait,
      },
      write: true,
    },
    async (a, { client, extra, progress }) => {
      const sources = [a.image_url, a.video_url, a.video_path].filter(Boolean).length;
      if (sources !== 1) throw new Error('Give exactly one of image_url, video_url or video_path.');
      const id = await createContainer(
        client,
        {
          media_type: 'STORIES',
          image_url: a.image_url,
          video_url: a.video_url,
          user_tags: cleanTags(a.user_tags),
        },
        { videoPath: a.video_path, signal: extra.signal, progress },
      );
      return finishAndPublish(client, id, { publish: a.publish, progress, signal: extra.signal, maxWaitSeconds: a.max_wait_seconds });
    },
  );

  defineTool(
    server,
    deps,
    'ig_publish_carousel',
    {
      title: 'Publish a carousel (album)',
      description:
        'Publishes a carousel post with 2-20 images and/or videos. Each item is a public image_url (JPEG), a public video_url, or a local video_path. The caption, location and collaborators apply to the whole carousel.',
      input: {
        items: z
          .array(
            z.object({
              image_url: z.string().url().optional().describe('Public JPEG URL'),
              video_url: z.string().url().optional().describe('Public video URL'),
              video_path: z.string().optional().describe('Local video file path'),
              alt_text: z.string().max(1000).optional().describe('Alt text (images only)'),
              user_tags: userTags,
            }),
          )
          .min(2)
          .max(20)
          .describe('Carousel items in display order'),
        caption,
        location_id: locationId,
        collaborators,
        is_ai_generated: isAiGenerated,
        publish: publishNow,
        max_wait_seconds: maxWait,
      },
      write: true,
    },
    async (a, { client, extra, progress }) => {
      // Validate every item before creating anything on Instagram.
      for (const [i, item] of a.items.entries()) {
        const sources = [item.image_url, item.video_url, item.video_path].filter(Boolean).length;
        if (sources !== 1) throw new Error(`Item ${i + 1}: give exactly one of image_url, video_url or video_path.`);
        if (item.video_path) await checkLocalVideo(item.video_path);
      }

      const childIds: string[] = [];
      for (const [i, item] of a.items.entries()) {
        const isVideo = Boolean(item.video_url || item.video_path);
        await progress(`Preparing item ${i + 1}/${a.items.length}…`, i, a.items.length);
        const childId = await createContainer(
          client,
          {
            is_carousel_item: true,
            media_type: isVideo ? 'VIDEO' : undefined,
            image_url: item.image_url,
            video_url: item.video_url,
            alt_text: isVideo ? undefined : item.alt_text,
            user_tags: cleanTags(item.user_tags),
          },
          { videoPath: item.video_path, signal: extra.signal, progress, label: `item ${i + 1}` },
        );
        childIds.push(childId);
      }

      // Video items must finish processing before the carousel container can be created.
      for (const [i, childId] of childIds.entries()) {
        const st = await client.waitForContainer(childId, a.max_wait_seconds ?? config.publishMaxWaitSeconds, progress, extra.signal);
        if (st.status_code !== 'FINISHED') {
          return {
            published: false,
            child_container_ids: childIds,
            pending_item: i + 1,
            status: st.status_code,
            next_step: 'A video item is still processing. Wait, then run ig_publish_carousel again (or create the carousel container with ig_graph_api_request once all children are FINISHED).',
          };
        }
      }

      const carouselId = await createContainer(
        client,
        {
          media_type: 'CAROUSEL',
          children: childIds.join(','),
          caption: a.caption,
          location_id: a.location_id,
          collaborators: cleanCollaborators(a.collaborators),
          is_ai_generated: a.is_ai_generated,
        },
        { signal: extra.signal, progress },
      );
      const result = await finishAndPublish(client, carouselId, {
        publish: a.publish,
        progress,
        signal: extra.signal,
        maxWaitSeconds: a.max_wait_seconds,
      });
      return { ...result, child_container_ids: childIds };
    },
  );

  defineTool(
    server,
    deps,
    'ig_get_container_status',
    {
      title: 'Check media container status',
      description:
        'Checks the processing status of a media container: IN_PROGRESS, FINISHED (ready to publish), PUBLISHED, ERROR or EXPIRED (not published within 24 hours).',
      input: { container_id: z.string().min(1).describe('Container ID returned by a publish tool') },
    },
    async ({ container_id }, { client }) => client.getContainerStatus(container_id),
  );

  defineTool(
    server,
    deps,
    'ig_publish_container',
    {
      title: 'Publish a prepared container',
      description:
        'Publishes a media container created earlier (with publish=false, or one that was still processing). Waits for processing to finish first.',
      input: {
        container_id: z.string().min(1).describe('Container ID to publish'),
        max_wait_seconds: maxWait,
      },
      write: true,
    },
    async ({ container_id, max_wait_seconds }, { client, extra, progress }) =>
      finishAndPublish(client, container_id, { publish: true, progress, signal: extra.signal, maxWaitSeconds: max_wait_seconds }),
  );

  defineTool(
    server,
    deps,
    'ig_get_publishing_limit',
    {
      title: 'Check publishing quota',
      description: 'Shows how many posts the account has published through the API in the last 24 hours and the current limit.',
      input: {},
    },
    async (_args, { client }) => {
      const res = await client.get(`${client.igUserId}/content_publishing_limit`, { fields: 'config,quota_usage' });
      return res?.data?.[0] ?? res;
    },
  );
}
