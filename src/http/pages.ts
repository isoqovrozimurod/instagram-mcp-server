export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const STYLE = `
  :root { color-scheme: light dark; --accent: #d62976; --bg: #f6f6f7; --card: #fff; --text: #1d1d1f; --muted: #6e6e73; --border: #e3e3e6; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111113; --card: #1c1c1f; --text: #f2f2f4; --muted: #a1a1a8; --border: #2e2e33; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--text);
         font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; padding: 24px; }
  .card { width: 100%; max-width: 440px; background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 28px; }
  .logo { width: 44px; height: 44px; border-radius: 12px; background: linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5);
          display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 20px; margin-bottom: 16px; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { margin: 0 0 14px; color: var(--muted); }
  p b, li b { color: var(--text); }
  ul { margin: 0 0 16px; padding-left: 18px; color: var(--muted); }
  label { display: block; font-weight: 600; margin: 8px 0 6px; }
  input[type=password] { width: 100%; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 15px; }
  .btn { display: block; width: 100%; margin-top: 10px; padding: 12px; border-radius: 10px; border: 0; font-size: 15px; font-weight: 600; cursor: pointer; }
  .primary { background: var(--accent); color: #fff; }
  .secondary { background: transparent; color: var(--text); border: 1px solid var(--border); }
  .ghost { background: transparent; color: var(--muted); }
  .error { background: #ff3b3022; color: #ff3b30; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; }
  .note { font-size: 13px; margin-top: 16px; }
  code { font-size: 13px; word-break: break-all; }
  a { color: var(--accent); }
  .ok { background: #34c75922; color: #248a3d; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; }
  .rows { list-style: none; padding: 0; margin: 0 0 8px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--border); }
  .row .error { margin: 6px 0 0; padding: 6px 8px; }
  .inline { margin: 0; }
  .muted { color: var(--muted); }
  .small-text { font-size: 13px; }
  .small { padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: transparent; color: var(--text); cursor: pointer; font-size: 13px; }
  .danger { color: #ff3b30; border-color: #ff3b3055; }
`;

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main class="card"><div class="logo">IG</div>${body}</main></body>
</html>`;
}

export interface ConsentPageOptions {
  requestId: string;
  clientName: string;
  redirectHost: string;
  /** MCP_AUTH_PASSWORD is set: password required, the connection may use every account on the server. */
  privateMode: boolean;
  /** At least one Instagram account is already connected to the server. */
  hasAccounts: boolean;
  instagramLogin: boolean;
  error?: string;
}

export function consentPage(o: ConsentPageOptions): string {
  const buttons: string[] = [];
  if (o.privateMode) {
    if (o.hasAccounts) buttons.push(`<button class="btn primary" name="action" value="connect">Ulash</button>`);
    if (o.instagramLogin) {
      buttons.push(
        `<button class="btn ${o.hasAccounts ? 'secondary' : 'primary'}" name="action" value="instagram">Instagram orqali yangi akkaunt qo‘shish</button>`,
      );
    }
  } else if (o.instagramLogin) {
    buttons.push(`<button class="btn primary" name="action" value="instagram">Instagram orqali kirish</button>`);
  }
  buttons.push(`<button class="btn ghost" name="action" value="deny" formnovalidate>Rad etish</button>`);

  const scopeNote = o.privateMode
    ? '<p>Parol bilan ulanganda Claude serverdagi <b>barcha</b> Instagram akkauntlardan foydalana oladi (har bir amalda akkaunt nomi tanlanadi).</p>'
    : '<p>Instagram’ga kirganingizdan keyin Claude faqat <b>o‘zingizning</b> akkauntingiz bilan ishlaydi.</p>';

  return layout(
    'Instagram MCP — ulanishni tasdiqlash',
    `<h1>Ulanishni tasdiqlang</h1>
<p><b>${escapeHtml(o.clientName)}</b> (${escapeHtml(o.redirectHost)}) Instagram akkauntingiz bilan ishlash uchun ruxsat so‘ramoqda:</p>
<ul>
  <li>profil, postlar va statistikani ko‘rish</li>
  <li>post, Reels, story va karusel nashr qilish</li>
  <li>izohlar va Direct xabarlarni boshqarish</li>
</ul>
${scopeNote}
${o.error ? `<div class="error">${escapeHtml(o.error)}</div>` : ''}
<form method="post" action="/oauth/consent" autocomplete="off">
  <input type="hidden" name="request_id" value="${escapeHtml(o.requestId)}">
  ${
    o.privateMode
      ? `<label for="password">Server paroli</label>
  <input id="password" type="password" name="password" required autofocus placeholder="MCP_AUTH_PASSWORD">`
      : ''
  }
  ${buttons.join('\n  ')}
</form>
<p class="note">Agar bu so‘rovni siz boshlamagan bo‘lsangiz, “Rad etish”ni bosing.</p>`,
  );
}

export function messagePage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>`);
}

export function homePage(opts: { mcpUrl: string; instagramLogin: boolean; envAccount: boolean; privateMode: boolean }): string {
  return layout(
    'Instagram MCP server',
    `<h1>Instagram MCP server ishlayapti</h1>
<p>Claude’da <b>Settings → Connectors → Add custom connector</b> bo‘limiga quyidagi manzilni kiriting:</p>
<p><code>${escapeHtml(opts.mcpUrl)}</code></p>
<ul>
  <li>Rejim: <b>${opts.privateMode ? 'shaxsiy (parol bilan, bir nechta akkaunt)' : 'ommaviy (har kim o‘z akkaunti bilan)'}</b></li>
  <li>Sozlangan akkaunt (IG_ACCESS_TOKEN): <b>${opts.envAccount ? 'bor' : 'yo‘q'}</b></li>
  <li>“Instagram orqali kirish”: <b>${opts.instagramLogin ? 'yoqilgan' : 'o‘chirilgan'}</b></li>
</ul>
${opts.privateMode ? '<p><a href="/accounts">Akkauntlarni boshqarish →</a></p>' : ''}`,
  );
}

export function accountsLoginPage(error?: string): string {
  return layout(
    'Instagram MCP — akkauntlar',
    `<h1>Akkauntlarni boshqarish</h1>
<p>Davom etish uchun server parolini kiriting.</p>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="/accounts/login" autocomplete="off">
  <label for="password">Server paroli</label>
  <input id="password" type="password" name="password" required autofocus placeholder="MCP_AUTH_PASSWORD">
  <button class="btn primary">Kirish</button>
</form>`,
  );
}

export interface AccountRow {
  key: string;
  label: string;
  source: 'env' | 'oauth';
  loginType: string;
  expiresAt?: string;
  problem?: string;
}

export function accountsPage(o: {
  csrf: string;
  accounts: AccountRow[];
  instagramLogin: boolean;
  mcpUrl: string;
  notice?: string;
  error?: string;
}): string {
  const rows = o.accounts
    .map((a) => {
      const meta = [
        a.source === 'env' ? 'IG_ACCESS_TOKEN' : 'Instagram orqali ulangan',
        a.loginType === 'facebook' ? 'Facebook Login' : 'Instagram Login',
        a.expiresAt ? `token ${escapeHtml(a.expiresAt.slice(0, 10))} gacha` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const action =
        a.source === 'oauth'
          ? `<form method="post" action="/accounts/remove" class="inline">
      <input type="hidden" name="csrf" value="${escapeHtml(o.csrf)}">
      <input type="hidden" name="key" value="${escapeHtml(a.key)}">
      <button class="small danger" title="Serverdan o‘chirish">O‘chirish</button>
    </form>`
          : '<span class="muted small-text">.env orqali</span>';
      return `<li class="row">
    <div><b>${escapeHtml(a.label)}</b><div class="muted small-text">${meta}</div>${
      a.problem ? `<div class="error small-text">${escapeHtml(a.problem)}</div>` : ''
    }</div>
    ${action}
  </li>`;
    })
    .join('\n  ');

  return layout(
    'Instagram MCP — akkauntlar',
    `<h1>Ulangan akkauntlar</h1>
${o.notice ? `<div class="ok">${escapeHtml(o.notice)}</div>` : ''}
${o.error ? `<div class="error">${escapeHtml(o.error)}</div>` : ''}
${o.accounts.length ? `<ul class="rows">\n  ${rows}\n</ul>` : '<p>Hozircha birorta akkaunt ulanmagan.</p>'}
${
  o.instagramLogin
    ? `<form method="post" action="/accounts/add">
  <input type="hidden" name="csrf" value="${escapeHtml(o.csrf)}">
  <button class="btn primary">Instagram orqali akkaunt qo‘shish</button>
</form>
<p class="note">Instagram’da boshqa akkauntni qo‘shish uchun avval instagram.com’da o‘sha akkauntga o‘ting (yoki chiqib, qayta kiring).</p>`
    : '<p class="note">“Instagram orqali kirish” o‘chirilgan: IG_APP_ID va IG_APP_SECRET ni sozlang.</p>'
}
<p class="note">Claude’da parol bilan ulangan connector barcha akkauntlarni ko‘radi; amallarda <code>account</code> parametri bilan tanlanadi. MCP manzili: <code>${escapeHtml(o.mcpUrl)}</code></p>
<form method="post" action="/accounts/logout">
  <input type="hidden" name="csrf" value="${escapeHtml(o.csrf)}">
  <button class="btn ghost">Chiqish</button>
</form>`,
  );
}
