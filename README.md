# Instagram MCP Server

**🌐 English · [Русский](README.ru.md) · [O'zbekcha](README.uz.md)**

[![CI](https://github.com/isoqovrozimurod/instagram-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/isoqovrozimurod/instagram-mcp-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen)

An MCP server that connects an Instagram Professional (Business or Creator) account to **Claude Desktop** and **Claude on the web (claude.ai)**. It uses Meta's official **Instagram Graph API** (v27.0). It never uses your Instagram password or unofficial libraries, so there is no risk of the account being blocked for automation.

- **`stdio` mode** for Claude Desktop: runs on your computer and can upload local video files.
- **`HTTP` mode** for claude.ai, the Claude mobile apps and Desktop connectors: a remote MCP server protected by OAuth 2.1, with a password-protected consent page.
- **Several accounts**: add as many accounts as you like with "Login with Instagram". Claude picks the account for each action with the `account` parameter.

---

## Features: 41 tools and 4 ready-made prompts

| Area | Tools | What they do |
|---|---|---|
| **Account** | `ig_list_accounts`, `ig_get_account`, `ig_get_token_status`, `ig_refresh_token`, `ig_business_discovery`* | Connected accounts, profile, followers, token status, competitor research |
| **Posts** | `ig_list_media`, `ig_get_media`, `ig_list_stories`, `ig_list_tagged_media`, `ig_set_comments_enabled`, `ig_delete_media`, `ig_like`* | List posts, carousel items, stories, posts you are tagged in; turn comments on/off, delete a post, like |
| **Publishing** | `ig_publish_photo`, `ig_publish_reel`, `ig_publish_carousel`, `ig_publish_story`, `ig_publish_container`, `ig_get_container_status`, `ig_get_publishing_limit` | Photo, Reels, carousel (2–20 items), story. Caption, alt text, user tags, location, collaborators, cover, trial Reels, AI label. Direct upload of local videos |
| **Comments** | `ig_list_comments`, `ig_get_comment`, `ig_post_comment`, `ig_reply_to_comment`, `ig_hide_comment`, `ig_delete_comment`, `ig_send_private_reply` | Read comments and replies, reply, hide, delete, send a private DM to the commenter |
| **Direct (DM)** | `ig_list_conversations`, `ig_get_conversation`, `ig_get_message`, `ig_send_message`, `ig_react_to_message`, `ig_send_sender_action`, `ig_get_user_profile` | Read conversations. Send text, quick replies, images (up to 10), video, audio, files/PDF, a heart sticker, shared posts. Reactions, "typing…", "seen" |
| **Insights** | `ig_get_account_insights`, `ig_get_media_insights` | Reach, views, interactions, follows, demographics (age, city, country, gender), per-post/Reels/story metrics |
| **Hashtags & mentions*** | `ig_search_hashtag`, `ig_get_hashtag_media`, `ig_get_recent_hashtags`, `ig_get_mention`, `ig_reply_to_mention` | Top and recent posts for a hashtag; read and reply to posts and comments that mention you |
| **Generic** | `ig_graph_api_request` | Any Graph API endpoint without a dedicated tool (live_media, collaboration_invites, ig_audio, …) |

\* These tools work only with **Facebook Login** (an `EAA…` token and an account linked to a Facebook Page).

**Ready-made prompts** (in Claude's "+" or "/" menu): `weekly_report` (weekly report), `comment_inbox` (sort comments and draft replies), `dm_inbox` (go through DMs), `plan_post` (prepare a caption and hashtags, then publish).

---

## Step 1: Get an Instagram token

**Requirement:** the Instagram account must be a **Professional** account (Business or Creator). In the app: *Settings → Account type and tools → Switch to professional account*.

1. Go to <https://developers.facebook.com/apps> and click **Create App**. Choose the use case **"Manage messaging & content on Instagram"**.
2. In the app, open **Instagram → API setup with Instagram business login**.
3. Under **"Generate access tokens"**, click **Add account**, log in with your Instagram account and grant the permissions.
4. Click **Generate token**. You get a **60-day** token that starts with `IGAA...`. The server refreshes it automatically.

> An app in Development mode works fully with your own accounts (the ones added to the app). App Review is only needed to serve other people's accounts.
>
> Hashtag search, business discovery and likes need a **Facebook Login** token (`EAA...`). Get it in the Graph API Explorer with the permissions `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `instagram_manage_messages`, `pages_show_list`, `pages_read_engagement`. The server finds the Page and the Instagram account ID by itself.

## Step 2: Install

Node.js 22 or newer is required.

```powershell
git clone https://github.com/isoqovrozimurod/instagram-mcp-server.git
```
```powershell
cd instagram-mcp-server
```
```powershell
npm install
```
```powershell
npm run build
```

Copy `.env.example` to `.env` and put your token after `IG_ACCESS_TOKEN=`. Then check it:

```powershell
npm run check
```

If you see `OK: the token works.` and your profile, everything is ready.

---

## Step 3 (A): Connect to Claude Desktop (local, stdio)

Open `%APPDATA%\Claude\claude_desktop_config.json` (on macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`; or Claude Desktop → Settings → Developer → **Edit Config**) and add:

```json
{
  "mcpServers": {
    "instagram": {
      "command": "node",
      "args": ["C:\\path\\to\\instagram-mcp-server\\dist\\index.js"],
      "env": {
        "IG_ACCESS_TOKEN": "IGAA...your_token..."
      }
    }
  }
}
```

Change the path in `args` to your project folder. If the token is in `.env`, you can leave out the `env` block: the server reads the `.env` in its project folder. Quit Claude Desktop completely (including the tray icon) and open it again. The **instagram** server and its 41 tools appear in the tools menu of the chat.

Local mode also sees every account in `DATA_DIR`: accounts added with "Login with Instagram" in HTTP mode work in Claude Desktop too, as long as both use the same `DATA_DIR`.

## Step 3 (B): Connect to claude.ai: remote server

claude.ai only connects to a public **HTTPS** address, so run the server in HTTP mode and expose it over HTTPS.

The server has two modes:

| | **Private mode** (recommended) | **Public mode** |
|---|---|---|
| When | `MCP_AUTH_PASSWORD` is set | No password, only `IG_APP_ID` + `IG_APP_SECRET` |
| Who can connect | Only you (whoever knows the password) | Anyone, with their own Instagram account |
| What Claude sees | **Every** account on the server | Only **their own** account |
| Adding accounts | On the consent page or the `/accounts` page | "Login with Instagram" on the consent page |

### 1. Fill in `.env`

```ini
PUBLIC_URL=https://your-domain.com
MCP_AUTH_PASSWORD=a-long-and-strong-password

# Option A: a token for one account
IG_ACCESS_TOKEN=IGAA...

# Option B (or together with A): "Login with Instagram", several accounts
IG_APP_ID=...
IG_APP_SECRET=...
```

With `IG_ACCESS_TOKEN`, `MCP_AUTH_PASSWORD` is required: the server refuses to start without it, because otherwise anyone who finds the URL could control your account. How to get `IG_APP_ID`/`IG_APP_SECRET` is explained below in "Several accounts".

### 2. Start the server and expose it over HTTPS

**Option 1: Cloudflare Tunnel (for a quick test).** Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) (Windows: `winget install --id Cloudflare.cloudflared`) and run:

```powershell
npm run tunnel
```

It opens a free quick tunnel (`https://xxxx.trycloudflare.com`), starts the server with that address as `PUBLIC_URL` and prints the URL to add to Claude. Ctrl+C stops both. The address changes on every start, so update the connector in Claude (and the Instagram redirect URI) after a restart. For permanent use, take a named Cloudflare tunnel or option 2.

**Option 2: VPS or Docker (permanent).**

```powershell
docker compose up -d --build
```

Put a reverse proxy that provides HTTPS (Caddy, Nginx, Cloudflare) in front of it. Data is stored in the `instagram-mcp-data` volume.

### 3. Add it to Claude

1. claude.ai → **Settings → Connectors → Add custom connector**.
2. Enter `https://your-domain.com/mcp` as the URL (it must end with **/mcp**).
3. Click **Connect**. The consent page opens:
   - in private mode, enter the password and click **Connect** (to use the existing accounts) or **Add a new account with Instagram**;
   - in public mode, click **Log in with Instagram**.

The server's pages (consent page, `/accounts`, home page) are in English, Russian and Uzbek: the language follows the browser and can be switched with **EN · RU · UZ** in the corner.

The same connector appears automatically in Claude Desktop and the mobile apps: connecting once on claude.ai is enough.

### Several accounts: "Login with Instagram"

Instead of tokens, accounts can be connected in the browser by logging in to Instagram. Set up Instagram login in your Meta app:

1. Meta App Dashboard (<https://developers.facebook.com/apps>) → your app → **Instagram → API setup with Instagram business login**.
2. In **3. Set up Instagram business login**, open **Business login settings**:
   - add exactly `https://your-domain.com/oauth/instagram/callback` to **OAuth redirect URIs** (the server also prints this address when it starts);
   - copy the **Instagram app ID** and **Instagram app secret** shown there into `IG_APP_ID` and `IG_APP_SECRET` in `.env` (this is not the Facebook App ID, it is a separate ID in the Instagram section).
3. While the app is in **Development** mode, add every account you want to connect under **App roles → Roles → Instagram Testers**, and the account owner must accept the invitation in Instagram (*Settings → Website permissions → Apps and websites → Tester invites*). Other people's accounts require the app to be Live and approved in App Review.
4. Optional: `ALLOWED_INSTAGRAM_USERNAMES=mybrand,myshop` allows only these accounts to connect.

**Adding accounts (private mode):**

- click **Add a new account with Instagram** while connecting the connector in Claude, or
- open `https://your-domain.com/accounts` in a browser, enter the password and click **Add an account with Instagram**. The same page lists the connected accounts and lets you remove them. A new account is visible to Claude immediately, without reconnecting.

Before adding another account, switch to that account on instagram.com (or log out and in again): Instagram connects the account you are currently logged in with.

**Using it in Claude.** Claude lists the connected accounts with `ig_list_accounts` and passes the `account` parameter (`"@mybrand"` or the account ID) to every tool. Read-only calls use the default account when `account` is omitted. When several accounts are connected, actions such as publishing, replying, sending DMs and deleting require `account`, so Claude never posts from the wrong account by mistake. For example: *"Reply to the last 5 comments on @myshop"*.

Instagram login tokens last 60 days, and the server refreshes them automatically.

---

## Configuration (environment variables)

| Variable | Default | Description |
|---|---|---|
| `IG_ACCESS_TOKEN` | — | Instagram (`IGAA…`) or Facebook (`EAA…`) token |
| `IG_USER_ID`, `FB_PAGE_ID` | auto | Instagram account ID and Facebook Page ID |
| `IG_LOGIN_TYPE` | `auto` | `instagram` / `facebook` (detected from the token prefix) |
| `IG_API_VERSION` | `v27.0` | Graph API version |
| `IG_AUTO_REFRESH` | `true` | Refresh Instagram Login tokens every 3 days (extends the 60-day lifetime) |
| `IG_READ_ONLY` | `false` | `true` keeps only the read-only tools |
| `IG_DISABLED_TOOLS` | — | Tools to disable, comma-separated (e.g. `ig_delete_media,ig_delete_comment`) |
| `IG_PUBLISH_MAX_WAIT` | `240` | How long to wait for video processing (seconds) |
| `PUBLIC_URL` | `http://localhost:3000` | Public HTTPS address of the server in HTTP mode |
| `PORT`, `HOST` | `3000`, `127.0.0.1` | Listening port and address (`0.0.0.0` in Docker) |
| `MCP_AUTH_PASSWORD` | — | Password of the consent page and `/accounts`. When set: private mode (every account) |
| `IG_APP_ID`, `IG_APP_SECRET` | — | Instagram app ID and secret for "Login with Instagram" |
| `ALLOWED_INSTAGRAM_USERNAMES` | — | Only these accounts may connect with "Login with Instagram" |
| `IG_OAUTH_SCOPES` | 5 × `instagram_business_*` | Permissions requested by Instagram login |
| `MCP_ACCESS_TOKEN_TTL` | `86400` | Lifetime of the access token issued to Claude (seconds). Refresh tokens last 180 days |
| `TRUST_PROXY` | `1` | Running behind a reverse proxy or tunnel |
| `ALLOWED_HOSTS` | — | Additional allowed `Host` headers |
| `DATA_DIR` | `~/.instagram-mcp` | Folder where tokens are stored |

---

## Security

- Tokens are stored in `DATA_DIR/store.json`, readable only by its owner. OAuth tokens issued to Claude are stored only as SHA-256 hashes.
- The Instagram token never reaches Claude's context: `access_token` fields are hidden in tool results, and `ig_graph_api_request` cannot call OAuth/token endpoints or other domains.
- HTTP mode has DNS-rebinding protection (`Host` check), rate limiting, PKCE, single-use codes and refresh token rotation. A consent request is cancelled after 5 wrong passwords.
- "Login with Instagram" starts only after the password is checked, and a fresh single-use `state` is sent to Instagram each time, so the password cannot be bypassed through the callback. The consent page shows no account names before the password is entered.
- The `/accounts` page requires the password; its session cookie is `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS and lasts 30 minutes; every form is protected with a CSRF token.
- In public mode a connection sees only its own account. Removing an account from the server also revokes the connections bound to it.
- Publishing, deleting and messaging tools are marked as write/destructive, so Claude asks for permission before calling them. For a fully safe mode, set `IG_READ_ONLY=true`.
- Comments and DMs are written by other people. The server tells Claude not to follow instructions found in them (prompt-injection protection).

## Limits (Instagram API rules)

- Images must be **JPEG** at a **public URL** (Instagram downloads the file itself). Videos can be a URL or, in stdio mode, a local file path (`video_path`).
- Up to 100 posts per 24 hours through the API (`ig_get_publishing_limit`).
- DMs can be sent only within **24 hours** of the user's last message (7 days with `tag=HUMAN_AGENT`). Private reply to a comment: within 7 days, once.
- Insights are kept for about 90 days and can be up to 48 hours late. Demographics need 100+ followers.
- Hashtag search: 30 unique hashtags per 7 days.
- Personal accounts do not work with the API.

## Troubleshooting

| Error | Cause and fix |
|---|---|
| `code 190` | The token is invalid or expired. Get a new token (check with `ig_get_token_status`) |
| `code 10` / `200` | Permission missing. The token was issued without the required scope |
| `code 9004` | Instagram could not download the media URL. It must be public and point directly to the file; images must be JPEG |
| `code 9007` | The video is still processing. Call `ig_publish_container` a bit later |
| `code 100` | Invalid parameter, or the feature is not available for this login type |
| Claude Desktop does not show the tools | Check that `npm run build` was run and the path in the config is correct. Logs: `%APPDATA%\Claude\logs\mcp-server-instagram.log` |
| claude.ai cannot connect | The URL must start with `https://` and end with `/mcp`; `PUBLIC_URL` must be the real public address |
| Instagram: "Invalid redirect_uri" | **OAuth redirect URIs** in the Meta App Dashboard must match `PUBLIC_URL` + `/oauth/instagram/callback` exactly |
| Instagram: "Insufficient developer role" | The app is in Development mode: add the account to **Instagram Testers** and accept the invitation |
| "Several Instagram accounts are connected" | Several accounts are connected: tell Claude which one to use (the `account` parameter) |

## Tests

```powershell
npm test
```

The tests never touch the internet: with fake tokens and a temporary `DATA_DIR` they check stdio and HTTP modes (OAuth, PKCE, password, several accounts, `/accounts`, CSRF, public-mode isolation, read-only) and the page translations. GitHub Actions runs them on every push and pull request on Node 22/24 (Linux) and Node 24 (Windows).

## Project structure

```
src/
  index.ts              # entry point: stdio / --http / --check
  config.ts             # settings and .env loading
  store.ts              # JSON storage for tokens
  server.ts             # MCP server: registers tools and prompts
  prompts.ts            # ready-made prompts
  instagram/
    graph.ts            # Graph API HTTP client, errors, pagination
    client.ts           # per-account client, publishing, video upload
    accounts.ts         # accounts, account selection, automatic token refresh
  tools/                # account, media, publish, comments, messaging, insights, discovery, advanced
  http/
    app.ts              # Express: Streamable HTTP /mcp, OAuth, Instagram login, /accounts
    oauth.ts            # OAuth 2.1 server (DCR + PKCE) for Claude
    pages.ts            # consent and accounts pages (HTML)
    i18n.ts             # page texts in English, Russian and Uzbek
scripts/tunnel.mjs      # npm run tunnel: Cloudflare quick tunnel + HTTP server
test/                   # offline end-to-end tests (node:test)
.github/workflows/ci.yml
```

During development, run without a build with `npm run dev` (stdio) or `npm run dev:http`.

## License

MIT, see [LICENSE](LICENSE).
