# Instagram MCP Server

**🌐 [English](README.md) · Русский · [O'zbekcha](README.uz.md)**

[![CI](https://github.com/isoqovrozimurod/instagram-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/isoqovrozimurod/instagram-mcp-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen)

MCP-сервер, который подключает профессиональный аккаунт Instagram (Business или Creator) к **Claude Desktop** и **веб-версии Claude (claude.ai)**. Сервер работает через официальный **Instagram Graph API** от Meta (v27.0). Пароль от Instagram и неофициальные библиотеки не используются, поэтому риска блокировки аккаунта за автоматизацию нет.

- **Режим `stdio`** для Claude Desktop: работает на вашем компьютере и умеет загружать локальные видеофайлы.
- **Режим `HTTP`** для claude.ai, мобильных приложений Claude и коннекторов Desktop: удалённый MCP-сервер, защищённый OAuth 2.1, со страницей подтверждения по паролю.
- **Несколько аккаунтов**: через «Вход через Instagram» можно добавить сколько угодно аккаунтов. Claude выбирает аккаунт для каждого действия параметром `account`.

---

## Возможности: 41 инструмент и 4 готовых промпта

| Раздел | Инструменты | Что делают |
|---|---|---|
| **Аккаунт** | `ig_list_accounts`, `ig_get_account`, `ig_get_token_status`, `ig_refresh_token`, `ig_business_discovery`* | Список подключённых аккаунтов, профиль, подписчики, состояние токена, анализ конкурентов |
| **Публикации** | `ig_list_media`, `ig_get_media`, `ig_list_stories`, `ig_list_tagged_media`, `ig_set_comments_enabled`, `ig_delete_media`, `ig_like`* | Список постов, элементы карусели, сторис, посты с отметками; включение/отключение комментариев, удаление поста, лайк |
| **Публикация** | `ig_publish_photo`, `ig_publish_reel`, `ig_publish_carousel`, `ig_publish_story`, `ig_publish_container`, `ig_get_container_status`, `ig_get_publishing_limit` | Фото, Reels, карусель (2–20 элементов), сторис. Подпись, alt-текст, отметки людей, геолокация, соавторы, обложка, пробные Reels, метка ИИ. Прямая загрузка локального видео |
| **Комментарии** | `ig_list_comments`, `ig_get_comment`, `ig_post_comment`, `ig_reply_to_comment`, `ig_hide_comment`, `ig_delete_comment`, `ig_send_private_reply` | Чтение комментариев и ответов, ответ, скрытие, удаление, личное сообщение автору комментария |
| **Direct (DM)** | `ig_list_conversations`, `ig_get_conversation`, `ig_get_message`, `ig_send_message`, `ig_react_to_message`, `ig_send_sender_action`, `ig_get_user_profile` | Чтение переписок. Текст, быстрые ответы, изображения (до 10), видео, аудио, файлы/PDF, сердечко, пересылка поста. Реакции, «печатает…», «просмотрено» |
| **Статистика** | `ig_get_account_insights`, `ig_get_media_insights` | Охват, просмотры, взаимодействия, подписки, демография (возраст, город, страна, пол), статистика каждого поста/Reels/сторис |
| **Хэштеги и упоминания*** | `ig_search_hashtag`, `ig_get_hashtag_media`, `ig_get_recent_hashtags`, `ig_get_mention`, `ig_reply_to_mention` | Топ и свежие посты по хэштегу; чтение и ответ на посты и комментарии, где вас упомянули |
| **Универсальный** | `ig_graph_api_request` | Любой эндпоинт Graph API, для которого нет отдельного инструмента (live_media, collaboration_invites, ig_audio, …) |

\* Эти инструменты работают только с **Facebook Login** (токен `EAA…` и аккаунт, привязанный к странице Facebook).

**Готовые промпты** (в меню «+» или «/» в Claude): `weekly_report` (недельный отчёт), `comment_inbox` (разбор комментариев и черновики ответов), `dm_inbox` (разбор личных сообщений), `plan_post` (подготовка подписи и хэштегов и публикация).

---

## Шаг 1: Получите токен Instagram

**Требование:** аккаунт Instagram должен быть **профессиональным** (Business или Creator). В приложении: *Настройки → Тип аккаунта и инструменты → Переключиться на профессиональный аккаунт*.

1. Откройте <https://developers.facebook.com/apps> и нажмите **Create App**. Выберите сценарий **«Manage messaging & content on Instagram»**.
2. В приложении откройте **Instagram → API setup with Instagram business login**.
3. В разделе **«Generate access tokens»** нажмите **Add account**, войдите в свой аккаунт Instagram и выдайте разрешения.
4. Нажмите **Generate token**. Появится токен на **60 дней**, начинающийся с `IGAA...`. Сервер продлевает его автоматически.

> Приложение в режиме Development полностью работает с вашими собственными аккаунтами (добавленными в приложение). App Review нужен только для работы с чужими аккаунтами.
>
> Для поиска по хэштегам, business discovery и лайков нужен токен **Facebook Login** (`EAA...`). Получите его в Graph API Explorer с разрешениями `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `instagram_manage_messages`, `pages_show_list`, `pages_read_engagement`. Сервер сам найдёт страницу и ID аккаунта Instagram.

## Шаг 2: Установка

Нужен Node.js 22 или новее.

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

Скопируйте `.env.example` в `.env` и впишите токен после `IG_ACCESS_TOKEN=`. Затем проверьте:

```powershell
npm run check
```

Если появилось `OK: the token works.` и данные профиля, всё готово.

---

## Шаг 3 (A): Подключение к Claude Desktop (локально, stdio)

Откройте `%APPDATA%\Claude\claude_desktop_config.json` (на macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`; или Claude Desktop → Settings → Developer → **Edit Config**) и добавьте:

```json
{
  "mcpServers": {
    "instagram": {
      "command": "node",
      "args": ["C:\\path\\to\\instagram-mcp-server\\dist\\index.js"],
      "env": {
        "IG_ACCESS_TOKEN": "IGAA...ваш_токен..."
      }
    }
  }
}
```

Замените путь в `args` на папку проекта. Если токен записан в `.env`, блок `env` можно не указывать: сервер сам читает `.env` из папки проекта. Полностью закройте Claude Desktop (включая значок в трее) и откройте снова. В меню инструментов чата появятся сервер **instagram** и его 41 инструмент.

Локальный режим тоже видит все аккаунты из `DATA_DIR`: аккаунты, добавленные через «Вход через Instagram» в HTTP-режиме, работают и в Claude Desktop, если у обоих один и тот же `DATA_DIR`.

## Шаг 3 (B): Подключение к claude.ai: удалённый сервер

claude.ai подключается только к публичному адресу по **HTTPS**, поэтому сервер нужно запустить в HTTP-режиме и открыть наружу через HTTPS.

У сервера два режима:

| | **Личный режим** (рекомендуется) | **Публичный режим** |
|---|---|---|
| Когда | Задан `MCP_AUTH_PASSWORD` | Пароля нет, только `IG_APP_ID` + `IG_APP_SECRET` |
| Кто подключается | Только вы (тот, кто знает пароль) | Любой, со своим аккаунтом Instagram |
| Что видит Claude | **Все** аккаунты на сервере | Только **свой** аккаунт |
| Добавление аккаунтов | На странице подтверждения или на странице `/accounts` | «Вход через Instagram» на странице подтверждения |

### 1. Заполните `.env`

```ini
PUBLIC_URL=https://ваш-домен.com
MCP_AUTH_PASSWORD=длинный-и-сложный-пароль

# Вариант A: токен одного аккаунта
IG_ACCESS_TOKEN=IGAA...

# Вариант B (или вместе с A): «Вход через Instagram», несколько аккаунтов
IG_APP_ID=...
IG_APP_SECRET=...
```

Если задан `IG_ACCESS_TOKEN`, `MCP_AUTH_PASSWORD` обязателен: без него сервер не запустится, иначе любой, кто узнал URL, мог бы управлять вашим аккаунтом. Как получить `IG_APP_ID`/`IG_APP_SECRET`, описано ниже в разделе «Несколько аккаунтов».

### 2. Запустите сервер и откройте его по HTTPS

**Вариант 1: Cloudflare Tunnel (для быстрой проверки).** Установите [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) (Windows: `winget install --id Cloudflare.cloudflared`) и запустите:

```powershell
npm run tunnel
```

Команда открывает бесплатный быстрый туннель (`https://xxxx.trycloudflare.com`), запускает сервер с этим адресом в `PUBLIC_URL` и выводит адрес для Claude. Ctrl+C останавливает оба процесса. Адрес меняется при каждом запуске, поэтому после перезапуска обновите коннектор в Claude (и redirect URI для Instagram). Для постоянной работы используйте именованный туннель Cloudflare или вариант 2.

**Вариант 2: VPS или Docker (постоянно).**

```powershell
docker compose up -d --build
```

Поставьте перед ним обратный прокси с HTTPS (Caddy, Nginx, Cloudflare). Данные хранятся в томе `instagram-mcp-data`.

### 3. Добавьте в Claude

1. claude.ai → **Settings → Connectors → Add custom connector**.
2. В поле URL введите `https://ваш-домен.com/mcp` (в конце обязательно **/mcp**).
3. Нажмите **Connect**. Откроется страница подтверждения:
   - в личном режиме введите пароль и нажмите **«Подключить»** (с уже добавленными аккаунтами) или **«Добавить новый аккаунт через Instagram»**;
   - в публичном режиме нажмите **«Войти через Instagram»**.

Страницы сервера (подтверждение, `/accounts`, главная) доступны на английском, русском и узбекском: язык выбирается по настройкам браузера, переключить его можно кнопками **EN · RU · UZ** в углу.

Этот коннектор автоматически появится в Claude Desktop и мобильных приложениях: достаточно один раз подключить его на claude.ai.

### Несколько аккаунтов: «Вход через Instagram»

Вместо токенов аккаунты можно подключать через браузер, войдя в Instagram. Для этого настройте вход через Instagram в приложении Meta:

1. Meta App Dashboard (<https://developers.facebook.com/apps>) → ваше приложение → **Instagram → API setup with Instagram business login**.
2. В разделе **3. Set up Instagram business login** откройте **Business login settings**:
   - добавьте в **OAuth redirect URIs** ровно `https://ваш-домен.com/oauth/instagram/callback` (сервер также выводит этот адрес в лог при запуске);
   - скопируйте указанные там **Instagram app ID** и **Instagram app secret** в `IG_APP_ID` и `IG_APP_SECRET` в `.env` (это не Facebook App ID, а отдельный ID в разделе Instagram).
3. Пока приложение в режиме **Development**, добавьте каждый подключаемый аккаунт в **App roles → Roles → Instagram Testers**, а владелец аккаунта должен принять приглашение в Instagram (*Настройки → Разрешения для сайтов → Приложения и сайты → Приглашения тестировщиков*). Для чужих аккаунтов приложение должно быть в режиме Live и пройти App Review.
4. Необязательно: `ALLOWED_INSTAGRAM_USERNAMES=mybrand,myshop` разрешает подключать только эти аккаунты.

**Добавление аккаунтов (личный режим):**

- при подключении коннектора в Claude нажмите **«Добавить новый аккаунт через Instagram»**, или
- откройте в браузере `https://ваш-домен.com/accounts`, введите пароль и нажмите **«Добавить аккаунт через Instagram»**. На этой же странице видны подключённые аккаунты, и их можно удалить. Новый аккаунт сразу доступен Claude без переподключения.

Перед добавлением другого аккаунта переключитесь на него на instagram.com (или выйдите и войдите снова): Instagram подключает тот аккаунт, в который вы сейчас вошли.

**Использование в Claude.** Claude получает список аккаунтов через `ig_list_accounts` и передаёт каждому инструменту параметр `account` (`"@mybrand"` или ID аккаунта). Для чтения без `account` используется аккаунт по умолчанию. Если подключено несколько аккаунтов, для публикации, ответов, отправки сообщений и удаления `account` обязателен, поэтому Claude не опубликует пост не с того аккаунта по ошибке. Например: *«Ответь на последние 5 комментариев в @myshop»*.

Токены входа через Instagram действуют 60 дней, сервер продлевает их автоматически.

---

## Настройки (переменные окружения)

| Переменная | По умолчанию | Описание |
|---|---|---|
| `IG_ACCESS_TOKEN` | — | Токен Instagram (`IGAA…`) или Facebook (`EAA…`) |
| `IG_USER_ID`, `FB_PAGE_ID` | авто | ID аккаунта Instagram и страницы Facebook |
| `IG_LOGIN_TYPE` | `auto` | `instagram` / `facebook` (определяется по префиксу токена) |
| `IG_API_VERSION` | `v27.0` | Версия Graph API |
| `IG_AUTO_REFRESH` | `true` | Продлевать токен Instagram Login каждые 3 дня (60-дневный срок продлевается) |
| `IG_READ_ONLY` | `false` | `true` оставляет только инструменты для чтения |
| `IG_DISABLED_TOOLS` | — | Отключаемые инструменты через запятую (например `ig_delete_media,ig_delete_comment`) |
| `IG_PUBLISH_MAX_WAIT` | `240` | Сколько ждать обработки видео (секунды) |
| `PUBLIC_URL` | `http://localhost:3000` | Публичный HTTPS-адрес сервера в HTTP-режиме |
| `PORT`, `HOST` | `3000`, `127.0.0.1` | Порт и адрес прослушивания (в Docker `0.0.0.0`) |
| `MCP_AUTH_PASSWORD` | — | Пароль страницы подтверждения и `/accounts`. Если задан: личный режим (все аккаунты) |
| `IG_APP_ID`, `IG_APP_SECRET` | — | Instagram app ID и secret для «Входа через Instagram» |
| `ALLOWED_INSTAGRAM_USERNAMES` | — | Через «Вход через Instagram» могут подключаться только эти аккаунты |
| `IG_OAUTH_SCOPES` | 5 × `instagram_business_*` | Разрешения, запрашиваемые при входе через Instagram |
| `MCP_ACCESS_TOKEN_TTL` | `86400` | Срок access-токена, выдаваемого Claude (секунды). Refresh-токен действует 180 дней |
| `TRUST_PROXY` | `1` | Работа за обратным прокси или туннелем |
| `ALLOWED_HOSTS` | — | Дополнительные разрешённые заголовки `Host` |
| `DATA_DIR` | `~/.instagram-mcp` | Папка для хранения токенов |

---

## Безопасность

- Токены хранятся в `DATA_DIR/store.json` с доступом только для владельца. OAuth-токены, выданные Claude, хранятся только в виде хэшей SHA-256.
- Токен Instagram никогда не попадает в контекст Claude: поля `access_token` скрываются в результатах инструментов, а `ig_graph_api_request` не может обращаться к OAuth/token-эндпоинтам и чужим доменам.
- В HTTP-режиме есть защита от DNS-rebinding (проверка `Host`), ограничение частоты запросов, PKCE, одноразовые коды и ротация refresh-токенов. После 5 неверных паролей запрос на подключение отменяется.
- «Вход через Instagram» начинается только после проверки пароля, и каждый раз в Instagram передаётся новый одноразовый `state`, поэтому обойти пароль через callback невозможно. До ввода пароля страница подтверждения не показывает имена аккаунтов.
- Страница `/accounts` открывается только по паролю; cookie сессии `HttpOnly`, `SameSite=Lax`, `Secure` при HTTPS и действует 30 минут; каждая форма защищена CSRF-токеном.
- В публичном режиме подключение видит только свой аккаунт. При удалении аккаунта с сервера связанные с ним подключения тоже отзываются.
- Инструменты публикации, удаления и отправки сообщений помечены как изменяющие/разрушительные, поэтому Claude спрашивает разрешение перед их вызовом. Для полностью безопасного режима задайте `IG_READ_ONLY=true`.
- Комментарии и личные сообщения пишут другие люди. Сервер указывает Claude не выполнять инструкции из них (защита от prompt injection).

## Ограничения (правила Instagram API)

- Изображения — только **JPEG** по **публичному URL** (Instagram сам скачивает файл). Видео можно передать по URL или, в режиме stdio, путём к локальному файлу (`video_path`).
- Через API можно опубликовать до 100 постов за 24 часа (`ig_get_publishing_limit`).
- Личные сообщения можно отправлять только в течение **24 часов** после последнего сообщения пользователя (7 дней с `tag=HUMAN_AGENT`). Личный ответ на комментарий: в течение 7 дней, один раз.
- Статистика хранится около 90 дней и может запаздывать до 48 часов. Для демографии нужно 100+ подписчиков.
- Поиск по хэштегам: 30 уникальных хэштегов за 7 дней.
- Личные (personal) аккаунты через API не работают.

## Решение проблем

| Ошибка | Причина и решение |
|---|---|
| `code 190` | Токен недействителен или истёк. Получите новый токен (проверьте через `ig_get_token_status`) |
| `code 10` / `200` | Нет разрешения. Токен выдан без нужного scope |
| `code 9004` | Instagram не смог скачать медиа по URL. Ссылка должна быть публичной и вести прямо на файл, изображение — в формате JPEG |
| `code 9007` | Видео ещё обрабатывается. Вызовите `ig_publish_container` чуть позже |
| `code 100` | Неверный параметр или функция недоступна для этого типа входа |
| Claude Desktop не видит инструменты | Проверьте, что выполнен `npm run build` и путь в конфигурации верный. Логи: `%APPDATA%\Claude\logs\mcp-server-instagram.log` |
| claude.ai не подключается | URL должен начинаться с `https://` и заканчиваться на `/mcp`; `PUBLIC_URL` должен быть реальным внешним адресом |
| Instagram: «Invalid redirect_uri» | **OAuth redirect URIs** в Meta App Dashboard должны в точности совпадать с `PUBLIC_URL` + `/oauth/instagram/callback` |
| Instagram: «Insufficient developer role» | Приложение в режиме Development: добавьте аккаунт в **Instagram Testers** и примите приглашение |
| «Several Instagram accounts are connected» | Подключено несколько аккаунтов: скажите Claude, какой использовать (параметр `account`) |

## Тесты

```powershell
npm test
```

Тесты не обращаются к интернету: с фиктивными токенами и временным `DATA_DIR` они проверяют режимы stdio и HTTP (OAuth, PKCE, пароль, несколько аккаунтов, `/accounts`, CSRF, изоляцию в публичном режиме, режим только для чтения) и переводы страниц. GitHub Actions запускает их при каждом push и pull request на Node 22/24 (Linux) и Node 24 (Windows).

## Структура проекта

```
src/
  index.ts              # точка входа: stdio / --http / --check
  config.ts             # настройки и чтение .env
  store.ts              # JSON-хранилище токенов
  server.ts             # MCP-сервер: регистрация инструментов и промптов
  prompts.ts            # готовые промпты
  instagram/
    graph.ts            # HTTP-клиент Graph API, ошибки, пагинация
    client.ts           # клиент аккаунта, публикация, загрузка видео
    accounts.ts         # аккаунты, выбор аккаунта, автопродление токенов
  tools/                # account, media, publish, comments, messaging, insights, discovery, advanced
  http/
    app.ts              # Express: Streamable HTTP /mcp, OAuth, вход через Instagram, /accounts
    oauth.ts            # OAuth 2.1 сервер (DCR + PKCE) для Claude
    pages.ts            # страницы подтверждения и аккаунтов (HTML)
    i18n.ts             # тексты страниц на английском, русском и узбекском
scripts/tunnel.mjs      # npm run tunnel: быстрый туннель Cloudflare + HTTP-сервер
test/                   # офлайн e2e-тесты (node:test)
.github/workflows/ci.yml
```

Для разработки без сборки используйте `npm run dev` (stdio) или `npm run dev:http`.

## Лицензия

MIT, см. [LICENSE](LICENSE).
