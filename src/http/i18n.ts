import type { Request, Response } from 'express';
import { config } from '../config.js';

/**
 * Texts of the server's web pages (consent, /accounts, home) in English,
 * Russian and Uzbek.
 *
 * Convention: keys ending in "Html" are trusted HTML and their arguments
 * must already be escaped by the caller; every other text is plain and is
 * escaped when it is put into a page.
 */

export const LANGS = ['en', 'ru', 'uz'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'en';
export const LANG_COOKIE = 'igmcp_lang';

export const LANG_NAMES: Record<Lang, string> = {
  en: 'English',
  ru: 'Русский',
  uz: 'O‘zbekcha',
};

const en = {
  // ---- consent page ----
  consentTitle: 'Instagram MCP — approve the connection',
  consentHeading: 'Approve the connection',
  consentIntroHtml: (client: string, host: string) => `<b>${client}</b> (${host}) wants to work with your Instagram account:`,
  consentScopeView: 'view your profile, posts and insights',
  consentScopePublish: 'publish posts, Reels, stories and carousels',
  consentScopeManage: 'manage comments and Direct messages',
  consentPrivateNoteHtml:
    'With the password, Claude can use <b>every</b> Instagram account on this server (the account is chosen for each action).',
  consentPublicNoteHtml: 'After you log in with Instagram, Claude works only with <b>your own</b> account.',
  passwordLabel: 'Server password',
  btnConnect: 'Connect',
  btnAddWithInstagram: 'Add a new account with Instagram',
  btnLoginWithInstagram: 'Log in with Instagram',
  btnDeny: 'Deny',
  consentFooter: 'If you did not start this request, click “Deny”.',

  // ---- errors during connection ----
  expiredTitle: 'The request has expired',
  expiredText: 'Go back to Claude and start connecting again.',
  tooManyTitle: 'Too many attempts',
  tooManyText: 'The password was wrong several times. Start connecting again.',
  wrongPassword: 'Wrong password.',
  envTokenFailed: (error: string) => `The configured token (IG_ACCESS_TOKEN) does not work: ${error}`,
  noAccountsYet: 'No Instagram account is connected yet. Add one with Instagram.',
  unknownAction: 'Unknown action.',
  igCancelled: 'Login with Instagram was cancelled.',
  igNoCode: 'The Instagram response has no code.',
  igNotAllowed: (username: string) => `${username} is not allowed on this server (ALLOWED_INSTAGRAM_USERNAMES).`,
  igFailed: (error: string) => `Login with Instagram failed: ${error}`,
  igFailedGeneric: 'Login with Instagram failed. See the server log for details.',

  // ---- home page ----
  homeTitle: 'Instagram MCP server',
  homeHeading: 'Instagram MCP server is running',
  homeAddHtml: 'In Claude, open <b>Settings → Connectors → Add custom connector</b> and enter this URL:',
  homeMode: 'Mode',
  modePrivate: 'private (password, several accounts)',
  modePublic: 'public (everyone connects their own account)',
  homeEnvAccount: 'Configured account (IG_ACCESS_TOKEN)',
  homeInstagramLogin: '“Login with Instagram”',
  yes: 'yes',
  no: 'no',
  enabled: 'on',
  disabled: 'off',
  homeManageLink: 'Manage accounts →',

  // ---- /accounts ----
  accountsTitle: 'Instagram MCP — accounts',
  accountsLoginHeading: 'Manage accounts',
  accountsLoginText: 'Enter the server password to continue.',
  btnLogIn: 'Log in',
  accountsHeading: 'Connected accounts',
  accountsEmpty: 'No account is connected yet.',
  viaEnv: 'IG_ACCESS_TOKEN',
  viaInstagram: 'connected with Instagram',
  tokenUntil: (date: string) => `token valid until ${date}`,
  managedInEnv: 'set in .env',
  btnRemove: 'Remove',
  removeTitle: 'Remove from the server',
  btnAddAccount: 'Add an account with Instagram',
  addAccountNote: 'To add a different account, first switch to it on instagram.com (or log out and in again).',
  instagramLoginOff: '“Login with Instagram” is off: set IG_APP_ID and IG_APP_SECRET.',
  accountsFooterHtml: (mcpUrl: string) =>
    `A connector connected in Claude with the password sees every account; actions choose one with the <code>account</code> parameter. MCP URL: <code>${mcpUrl}</code>`,
  btnLogOut: 'Log out',
  sessionExpired: 'Your session has expired. Log in again.',
  forbiddenTitle: 'Not allowed',
  forbiddenText: 'Reload the page and submit the form again.',
  refreshError: (error: string) => `Token refresh failed: ${error}`,
  envTokenBroken: 'The token does not work (see the server log).',
  pageDisabledTitle: 'Page not enabled',
  pageDisabledText: 'The account management page works only when MCP_AUTH_PASSWORD is set.',
  accountAdded: (label: string) => `${label} was added.`,
  cannotRemoveEnv: 'This account cannot be removed here (the IG_ACCESS_TOKEN account is managed in .env).',
  accountRemoved: (label: string) => `${label} was removed from the server.`,
};

export type Messages = typeof en;

const ru: Messages = {
  consentTitle: 'Instagram MCP — подтверждение подключения',
  consentHeading: 'Подтвердите подключение',
  consentIntroHtml: (client, host) => `<b>${client}</b> (${host}) запрашивает доступ к вашему аккаунту Instagram:`,
  consentScopeView: 'просмотр профиля, публикаций и статистики',
  consentScopePublish: 'публикация постов, Reels, сторис и каруселей',
  consentScopeManage: 'управление комментариями и сообщениями Direct',
  consentPrivateNoteHtml:
    'С паролем Claude сможет использовать <b>все</b> аккаунты Instagram на этом сервере (аккаунт выбирается для каждого действия).',
  consentPublicNoteHtml: 'После входа через Instagram Claude будет работать только с <b>вашим</b> аккаунтом.',
  passwordLabel: 'Пароль сервера',
  btnConnect: 'Подключить',
  btnAddWithInstagram: 'Добавить новый аккаунт через Instagram',
  btnLoginWithInstagram: 'Войти через Instagram',
  btnDeny: 'Отклонить',
  consentFooter: 'Если вы не начинали этот запрос, нажмите «Отклонить».',

  expiredTitle: 'Срок запроса истёк',
  expiredText: 'Вернитесь в Claude и начните подключение заново.',
  tooManyTitle: 'Слишком много попыток',
  tooManyText: 'Пароль несколько раз введён неверно. Начните подключение заново.',
  wrongPassword: 'Неверный пароль.',
  envTokenFailed: (error) => `Настроенный токен (IG_ACCESS_TOKEN) не работает: ${error}`,
  noAccountsYet: 'Пока не подключено ни одного аккаунта Instagram. Добавьте аккаунт через Instagram.',
  unknownAction: 'Неизвестное действие.',
  igCancelled: 'Вход через Instagram отменён.',
  igNoCode: 'В ответе Instagram нет кода.',
  igNotAllowed: (username) => `${username} не разрешён на этом сервере (ALLOWED_INSTAGRAM_USERNAMES).`,
  igFailed: (error) => `Ошибка входа через Instagram: ${error}`,
  igFailedGeneric: 'Ошибка входа через Instagram. Подробности в логе сервера.',

  homeTitle: 'Instagram MCP server',
  homeHeading: 'Instagram MCP server работает',
  homeAddHtml: 'В Claude откройте <b>Settings → Connectors → Add custom connector</b> и введите этот адрес:',
  homeMode: 'Режим',
  modePrivate: 'личный (пароль, несколько аккаунтов)',
  modePublic: 'публичный (каждый подключает свой аккаунт)',
  homeEnvAccount: 'Настроенный аккаунт (IG_ACCESS_TOKEN)',
  homeInstagramLogin: '«Вход через Instagram»',
  yes: 'есть',
  no: 'нет',
  enabled: 'включён',
  disabled: 'выключен',
  homeManageLink: 'Управление аккаунтами →',

  accountsTitle: 'Instagram MCP — аккаунты',
  accountsLoginHeading: 'Управление аккаунтами',
  accountsLoginText: 'Чтобы продолжить, введите пароль сервера.',
  btnLogIn: 'Войти',
  accountsHeading: 'Подключённые аккаунты',
  accountsEmpty: 'Пока не подключено ни одного аккаунта.',
  viaEnv: 'IG_ACCESS_TOKEN',
  viaInstagram: 'подключён через Instagram',
  tokenUntil: (date) => `токен действует до ${date}`,
  managedInEnv: 'задан в .env',
  btnRemove: 'Удалить',
  removeTitle: 'Удалить с сервера',
  btnAddAccount: 'Добавить аккаунт через Instagram',
  addAccountNote: 'Чтобы добавить другой аккаунт, сначала переключитесь на него на instagram.com (или выйдите и войдите снова).',
  instagramLoginOff: '«Вход через Instagram» выключен: задайте IG_APP_ID и IG_APP_SECRET.',
  accountsFooterHtml: (mcpUrl) =>
    `Коннектор, подключённый в Claude с паролем, видит все аккаунты; в действиях аккаунт выбирается параметром <code>account</code>. Адрес MCP: <code>${mcpUrl}</code>`,
  btnLogOut: 'Выйти',
  sessionExpired: 'Сессия истекла. Войдите снова.',
  forbiddenTitle: 'Доступ запрещён',
  forbiddenText: 'Обновите страницу и отправьте форму ещё раз.',
  refreshError: (error) => `Ошибка продления токена: ${error}`,
  envTokenBroken: 'Токен не работает (см. лог сервера).',
  pageDisabledTitle: 'Страница не включена',
  pageDisabledText: 'Страница управления аккаунтами работает только при заданном MCP_AUTH_PASSWORD.',
  accountAdded: (label) => `${label} добавлен.`,
  cannotRemoveEnv: 'Этот аккаунт нельзя удалить здесь (аккаунт IG_ACCESS_TOKEN задаётся в .env).',
  accountRemoved: (label) => `${label} удалён с сервера.`,
};

const uz: Messages = {
  consentTitle: 'Instagram MCP — ulanishni tasdiqlash',
  consentHeading: 'Ulanishni tasdiqlang',
  consentIntroHtml: (client, host) => `<b>${client}</b> (${host}) Instagram akkauntingiz bilan ishlash uchun ruxsat so‘ramoqda:`,
  consentScopeView: 'profil, postlar va statistikani ko‘rish',
  consentScopePublish: 'post, Reels, story va karusel nashr qilish',
  consentScopeManage: 'izohlar va Direct xabarlarni boshqarish',
  consentPrivateNoteHtml:
    'Parol bilan ulanganda Claude serverdagi <b>barcha</b> Instagram akkauntlardan foydalana oladi (har bir amalda akkaunt tanlanadi).',
  consentPublicNoteHtml: 'Instagram’ga kirganingizdan keyin Claude faqat <b>o‘zingizning</b> akkauntingiz bilan ishlaydi.',
  passwordLabel: 'Server paroli',
  btnConnect: 'Ulash',
  btnAddWithInstagram: 'Instagram orqali yangi akkaunt qo‘shish',
  btnLoginWithInstagram: 'Instagram orqali kirish',
  btnDeny: 'Rad etish',
  consentFooter: 'Agar bu so‘rovni siz boshlamagan bo‘lsangiz, “Rad etish”ni bosing.',

  expiredTitle: 'So‘rov muddati tugagan',
  expiredText: 'Claude’ga qaytib, ulanishni qaytadan boshlang.',
  tooManyTitle: 'Juda ko‘p urinish',
  tooManyText: 'Parol bir necha marta noto‘g‘ri kiritildi. Ulanishni qaytadan boshlang.',
  wrongPassword: 'Parol noto‘g‘ri.',
  envTokenFailed: (error) => `Sozlangan token (IG_ACCESS_TOKEN) ishlamadi: ${error}`,
  noAccountsYet: 'Hali birorta Instagram akkaunt ulanmagan. Instagram orqali akkaunt qo‘shing.',
  unknownAction: 'Noma’lum amal.',
  igCancelled: 'Instagram orqali kirish bekor qilindi.',
  igNoCode: 'Instagram javobida kod yo‘q.',
  igNotAllowed: (username) => `${username} bu serverda ruxsat etilmagan (ALLOWED_INSTAGRAM_USERNAMES).`,
  igFailed: (error) => `Instagram orqali kirishda xato: ${error}`,
  igFailedGeneric: 'Instagram orqali kirishda xato. Tafsilotlar server logida.',

  homeTitle: 'Instagram MCP server',
  homeHeading: 'Instagram MCP server ishlayapti',
  homeAddHtml: 'Claude’da <b>Settings → Connectors → Add custom connector</b> bo‘limiga quyidagi manzilni kiriting:',
  homeMode: 'Rejim',
  modePrivate: 'shaxsiy (parol bilan, bir nechta akkaunt)',
  modePublic: 'ommaviy (har kim o‘z akkaunti bilan)',
  homeEnvAccount: 'Sozlangan akkaunt (IG_ACCESS_TOKEN)',
  homeInstagramLogin: '“Instagram orqali kirish”',
  yes: 'bor',
  no: 'yo‘q',
  enabled: 'yoqilgan',
  disabled: 'o‘chirilgan',
  homeManageLink: 'Akkauntlarni boshqarish →',

  accountsTitle: 'Instagram MCP — akkauntlar',
  accountsLoginHeading: 'Akkauntlarni boshqarish',
  accountsLoginText: 'Davom etish uchun server parolini kiriting.',
  btnLogIn: 'Kirish',
  accountsHeading: 'Ulangan akkauntlar',
  accountsEmpty: 'Hozircha birorta akkaunt ulanmagan.',
  viaEnv: 'IG_ACCESS_TOKEN',
  viaInstagram: 'Instagram orqali ulangan',
  tokenUntil: (date) => `token ${date} gacha`,
  managedInEnv: '.env orqali',
  btnRemove: 'O‘chirish',
  removeTitle: 'Serverdan o‘chirish',
  btnAddAccount: 'Instagram orqali akkaunt qo‘shish',
  addAccountNote: 'Boshqa akkauntni qo‘shish uchun avval instagram.com’da o‘sha akkauntga o‘ting (yoki chiqib, qayta kiring).',
  instagramLoginOff: '“Instagram orqali kirish” o‘chirilgan: IG_APP_ID va IG_APP_SECRET ni sozlang.',
  accountsFooterHtml: (mcpUrl) =>
    `Claude’da parol bilan ulangan connector barcha akkauntlarni ko‘radi; amallarda akkaunt <code>account</code> parametri bilan tanlanadi. MCP manzili: <code>${mcpUrl}</code>`,
  btnLogOut: 'Chiqish',
  sessionExpired: 'Sessiya tugagan. Qaytadan kiring.',
  forbiddenTitle: 'Ruxsat yo‘q',
  forbiddenText: 'Sahifani yangilab, formani qaytadan yuboring.',
  refreshError: (error) => `Tokenni yangilashda xato: ${error}`,
  envTokenBroken: 'Token ishlamayapti (server logini ko‘ring).',
  pageDisabledTitle: 'Sahifa yoqilmagan',
  pageDisabledText: 'Akkauntlarni boshqarish sahifasi faqat MCP_AUTH_PASSWORD o‘rnatilganda ishlaydi.',
  accountAdded: (label) => `${label} qo‘shildi.`,
  cannotRemoveEnv: 'Bu akkauntni bu yerdan o‘chirib bo‘lmaydi (IG_ACCESS_TOKEN akkaunti .env orqali boshqariladi).',
  accountRemoved: (label) => `${label} serverdan o‘chirildi.`,
};

const DICTIONARIES: Record<Lang, Messages> = { en, ru, uz };

export function messages(lang: Lang): Messages {
  return DICTIONARIES[lang];
}

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

function cookieValue(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** Best match of an Accept-Language header ("ru-RU,ru;q=0.9,en;q=0.8"), if any. */
export function fromAcceptLanguage(header: string | undefined): Lang | undefined {
  if (!header) return undefined;
  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { lang: tag.trim().toLowerCase().split('-')[0], q: q ? Number(q.slice(2)) || 0 : 1, index };
    })
    .filter((x) => x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  return ranked.find((x) => isLang(x.lang))?.lang as Lang | undefined;
}

/** Page language: ?lang= link, then the remembered choice, then the browser's languages, then English. */
export function pickLang(req: Request | undefined): Lang {
  if (!req) return DEFAULT_LANG;
  const query = req.query?.lang;
  if (isLang(query)) return query;
  const cookie = cookieValue(req, LANG_COOKIE);
  if (isLang(cookie)) return cookie;
  return fromAcceptLanguage(req.headers['accept-language']) ?? DEFAULT_LANG;
}

/** Remembers the chosen language for a year (not a secret; readable only by this server). */
export function rememberLang(res: Response, lang: Lang): void {
  const secure = config.publicUrl.startsWith('https:') ? '; Secure' : '';
  res.append('Set-Cookie', `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`);
}
