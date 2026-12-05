#!/usr/bin/env node
// Opens a Cloudflare quick tunnel (https://*.trycloudflare.com) and starts the
// HTTP server with PUBLIC_URL set to the tunnel address. Ctrl+C stops both.
//
// Usage: npm run tunnel   (needs cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'dist', 'index.js');
const say = (msg) => console.log(`[tunnel] ${msg}`);

/** PORT from the environment or the same .env file the server reads. */
function port() {
  if (process.env.PORT) return Number(process.env.PORT);
  for (const file of [process.env.INSTAGRAM_MCP_ENV_FILE, path.join(process.cwd(), '.env'), path.join(ROOT, '.env')]) {
    if (!file || !fs.existsSync(file)) continue;
    const value = parseEnv(fs.readFileSync(file, 'utf8')).PORT;
    return value ? Number(value) : 3000;
  }
  return 3000;
}

function cloudflaredPath() {
  if (process.env.CLOUDFLARED_PATH) return process.env.CLOUDFLARED_PATH;
  if (process.platform === 'win32') {
    for (const dir of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
      const exe = dir && path.join(dir, 'cloudflared', 'cloudflared.exe');
      if (exe && fs.existsSync(exe)) return exe;
    }
  }
  return 'cloudflared';
}

if (!fs.existsSync(ENTRY)) {
  say('dist/index.js not found: run "npm run build" first.');
  process.exit(1);
}

const localPort = port();
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill();
  setTimeout(() => process.exit(code), 500).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

say(`Opening a Cloudflare quick tunnel to http://127.0.0.1:${localPort} …`);
const tunnel = spawn(cloudflaredPath(), ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${localPort}`], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
children.push(tunnel);
tunnel.on('error', (err) => {
  say(
    err.code === 'ENOENT'
      ? 'cloudflared is not installed (Windows: winget install --id Cloudflare.cloudflared). Or set CLOUDFLARED_PATH.'
      : `cloudflared failed: ${err.message}`,
  );
  stop(1);
});
tunnel.on('exit', (code) => {
  if (!stopping) {
    say(`cloudflared stopped (exit code ${code}).`);
    stop(code ?? 1);
  }
});

let publicUrl;
const timer = setTimeout(() => {
  if (!publicUrl) {
    say('No tunnel address after 60 seconds. Check your internet connection and try again.');
    stop(1);
  }
}, 60_000);

let buffer = '';
function onTunnelOutput(chunk) {
  buffer += chunk;
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    if (!publicUrl) {
      const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (match) {
        publicUrl = match[0];
        clearTimeout(timer);
        startServer();
        continue;
      }
    }
    if (/\bERR\b|error/i.test(line)) say(`cloudflared: ${line.trim()}`);
  }
}
tunnel.stdout.setEncoding('utf8').on('data', onTunnelOutput);
tunnel.stderr.setEncoding('utf8').on('data', onTunnelOutput);

function startServer() {
  say(`Public address: ${publicUrl}`);
  say(`Add this URL to Claude (Settings → Connectors → Add custom connector): ${publicUrl}/mcp`);
  say('The address changes every time the tunnel starts: update the connector (and the Instagram redirect URI) after a restart.');
  const server = spawn(process.execPath, [ENTRY, '--http'], {
    env: { ...process.env, PUBLIC_URL: publicUrl, PORT: String(localPort) },
    stdio: 'inherit',
  });
  children.push(server);
  server.on('exit', (code) => {
    if (!stopping) {
      say(`The server stopped (exit code ${code}).`);
      stop(code ?? 1);
    }
  });
}
