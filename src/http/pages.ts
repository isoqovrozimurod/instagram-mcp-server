import { LANG_NAMES, LANGS, messages, type Lang } from './i18n.js';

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
  .card { position: relative; width: 100%; max-width: 440px; background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 28px; }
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
  .langs { position: absolute; top: 18px; right: 18px; display: flex; gap: 2px; margin: 0; font-size: 12px; }
  .langs a, .langs button, .langs span { padding: 3px 7px; border-radius: 6px; border: 0; background: transparent; color: var(--muted);
          font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
  .langs a:hover, .langs button:hover { color: var(--text); }
  .langs .active { background: var(--border); color: var(--text); cursor: default; }
`;

function layout(lang: Lang, title: string, body: string, switcher = ''): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body><main class="card">${switcher}<div class="logo">IG</div>${body}</main></body>
</html>`;
}

/** Language links for pages that are reached with GET (home, /accounts). */
function linkSwitcher(lang: Lang, path: string): string {
  const items = LANGS.map((l) =>
    l === lang
      ? `<span class="active" aria-current="true">${l.toUpperCase()}</span>`
      : `<a href="${path}?lang=${l}" hreflang="${l}" lang="${l}" title="${escapeHtml(LANG_NAMES[l])}">${l.toUpperCase()}</a>`,
  );
  return `<nav class="langs" aria-label="Language">${items.join('')}</nav>`;
}

/**
 * Language buttons for the consent page: it belongs to a pending OAuth request,
 * so the choice is posted together with the request id instead of reloading /authorize.
 */
function consentSwitcher(lang: Lang, requestId: string): string {
  const items = LANGS.map((l) =>
    l === lang
      ? `<span class="active" aria-current="true">${l.toUpperCase()}</span>`
      : `<button name="lang" value="${l}" lang="${l}" title="${escapeHtml(LANG_NAMES[l])}">${l.toUpperCase()}</button>`,
  );
  return `<form class="langs" method="post" action="/oauth/consent" aria-label="Language">
  <input type="hidden" name="request_id" value="${escapeHtml(requestId)}">
  <input type="hidden" name="action" value="lang">${items.join('')}</form>`;
}

export interface ConsentPageOptions {
  lang: Lang;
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
  const t = messages(o.lang);
  const buttons: string[] = [];
  if (o.privateMode) {
    if (o.hasAccounts) buttons.push(`<button class="btn primary" name="action" value="connect">${escapeHtml(t.btnConnect)}</button>`);
    if (o.instagramLogin) {
      buttons.push(
        `<button class="btn ${o.hasAccounts ? 'secondary' : 'primary'}" name="action" value="instagram">${escapeHtml(t.btnAddWithInstagram)}</button>`,
      );
    }
  } else if (o.instagramLogin) {
    buttons.push(`<button class="btn primary" name="action" value="instagram">${escapeHtml(t.btnLoginWithInstagram)}</button>`);
  }
  buttons.push(`<button class="btn ghost" name="action" value="deny" formnovalidate>${escapeHtml(t.btnDeny)}</button>`);

  return layout(
    o.lang,
    t.consentTitle,
    `<h1>${escapeHtml(t.consentHeading)}</h1>
<p>${t.consentIntroHtml(escapeHtml(o.clientName), escapeHtml(o.redirectHost))}</p>
<ul>
  <li>${escapeHtml(t.consentScopeView)}</li>
  <li>${escapeHtml(t.consentScopePublish)}</li>
  <li>${escapeHtml(t.consentScopeManage)}</li>
</ul>
<p>${o.privateMode ? t.consentPrivateNoteHtml : t.consentPublicNoteHtml}</p>
${o.error ? `<div class="error">${escapeHtml(o.error)}</div>` : ''}
<form method="post" action="/oauth/consent" autocomplete="off">
  <input type="hidden" name="request_id" value="${escapeHtml(o.requestId)}">
  ${
    o.privateMode
      ? `<label for="password">${escapeHtml(t.passwordLabel)}</label>
  <input id="password" type="password" name="password" required autofocus placeholder="MCP_AUTH_PASSWORD">`
      : ''
  }
  ${buttons.join('\n  ')}
</form>
<p class="note">${escapeHtml(t.consentFooter)}</p>`,
    consentSwitcher(o.lang, o.requestId),
  );
}

export function messagePage(lang: Lang, title: string, message: string): string {
  return layout(lang, title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>`);
}

export function homePage(
  lang: Lang,
  opts: { mcpUrl: string; instagramLogin: boolean; envAccount: boolean; privateMode: boolean },
): string {
  const t = messages(lang);
  return layout(
    lang,
    t.homeTitle,
    `<h1>${escapeHtml(t.homeHeading)}</h1>
<p>${t.homeAddHtml}</p>
<p><code>${escapeHtml(opts.mcpUrl)}</code></p>
<ul>
  <li>${escapeHtml(t.homeMode)}: <b>${escapeHtml(opts.privateMode ? t.modePrivate : t.modePublic)}</b></li>
  <li>${escapeHtml(t.homeEnvAccount)}: <b>${escapeHtml(opts.envAccount ? t.yes : t.no)}</b></li>
  <li>${escapeHtml(t.homeInstagramLogin)}: <b>${escapeHtml(opts.instagramLogin ? t.enabled : t.disabled)}</b></li>
</ul>
${opts.privateMode ? `<p><a href="/accounts">${escapeHtml(t.homeManageLink)}</a></p>` : ''}`,
    linkSwitcher(lang, '/'),
  );
}

export function accountsLoginPage(lang: Lang, error?: string): string {
  const t = messages(lang);
  return layout(
    lang,
    t.accountsTitle,
    `<h1>${escapeHtml(t.accountsLoginHeading)}</h1>
<p>${escapeHtml(t.accountsLoginText)}</p>
${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
<form method="post" action="/accounts/login" autocomplete="off">
  <label for="password">${escapeHtml(t.passwordLabel)}</label>
  <input id="password" type="password" name="password" required autofocus placeholder="MCP_AUTH_PASSWORD">
  <button class="btn primary">${escapeHtml(t.btnLogIn)}</button>
</form>`,
    linkSwitcher(lang, '/accounts'),
  );
}

export interface AccountRow {
  key: string;
  label: string;
  source: 'env' | 'oauth';
  loginType: string;
  expiresAt?: string;
  /** Already translated. */
  problem?: string;
}

export function accountsPage(
  lang: Lang,
  o: {
    csrf: string;
    accounts: AccountRow[];
    instagramLogin: boolean;
    mcpUrl: string;
    notice?: string;
    error?: string;
  },
): string {
  const t = messages(lang);
  const rows = o.accounts
    .map((a) => {
      const meta = [
        a.source === 'env' ? t.viaEnv : t.viaInstagram,
        a.loginType === 'facebook' ? 'Facebook Login' : a.loginType === 'instagram' ? 'Instagram Login' : '',
        a.expiresAt ? t.tokenUntil(a.expiresAt.slice(0, 10)) : '',
      ]
        .filter(Boolean)
        .map(escapeHtml)
        .join(' · ');
      const action =
        a.source === 'oauth'
          ? `<form method="post" action="/accounts/remove" class="inline">
      <input type="hidden" name="csrf" value="${escapeHtml(o.csrf)}">
      <input type="hidden" name="key" value="${escapeHtml(a.key)}">
      <button class="small danger" title="${escapeHtml(t.removeTitle)}">${escapeHtml(t.btnRemove)}</button>
    </form>`
          : `<span class="muted small-text">${escapeHtml(t.managedInEnv)}</span>`;
      return `<li class="row">
    <div><b>${escapeHtml(a.label)}</b><div class="muted small-text">${meta}</div>${
      a.problem ? `<div class="error small-text">${escapeHtml(a.problem)}</div>` : ''
    }</div>
    ${action}
  </li>`;
    })
    .join('\n  ');

  return layout(
    lang,
    t.accountsTitle,
    `<h1>${escapeHtml(t.accountsHeading)}</h1>
${o.notice ? `<div class="ok">${escapeHtml(o.notice)}</div>` : ''}
${o.error ? `<div class="error">${escapeHtml(o.error)}</div>` : ''}
${o.accounts.length ? `<ul class="rows">\n  ${rows}\n</ul>` : `<p>${escapeHtml(t.accountsEmpty)}</p>`}
${
  o.instagramLogin
    ? `<form method="post" action="/accounts/add">
  <input type="hidden" name="csrf" value="${escapeHtml(o.csrf)}">
  <button class="btn primary">${escapeHtml(t.btnAddAccount)}</button>
</form>
<p class="note">${escapeHtml(t.addAccountNote)}</p>`
    : `<p class="note">${escapeHtml(t.instagramLoginOff)}</p>`
}
<p class="note">${t.accountsFooterHtml(escapeHtml(o.mcpUrl))}</p>
<form method="post" action="/accounts/logout">
  <input type="hidden" name="csrf" value="${escapeHtml(o.csrf)}">
  <button class="btn ghost">${escapeHtml(t.btnLogOut)}</button>
</form>`,
    linkSwitcher(lang, '/accounts'),
  );
}
