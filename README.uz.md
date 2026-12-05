# Instagram MCP Server

**🌐 [English](README.md) · [Русский](README.ru.md) · O'zbekcha**

[![CI](https://github.com/isoqovrozimurod/instagram-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/isoqovrozimurod/instagram-mcp-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen)

Instagram Professional (Business yoki Creator) akkauntni **Claude Desktop** va **Claude web (claude.ai)** bilan ulaydigan MCP server. Server Meta'ning rasmiy **Instagram Graph API**'si (v27.0) bilan ishlaydi. Login/parol yoki norasmiy kutubxona ishlatilmaydi, shuning uchun akkaunt bloklanish xavfi yo'q.

- **Claude Desktop** uchun `stdio` rejimi: kompyuteringizda ishlaydi, lokal video fayllarni ham yuklay oladi.
- **Claude web, mobil va Desktop connector** uchun `HTTP` rejimi: masofaviy MCP server, OAuth 2.1 bilan himoyalangan, parolli ulanish sahifasi bor.
- **Bir nechta akkaunt**: "Instagram orqali kirish" tugmasi bilan istalgancha akkaunt qo'shiladi. Claude har bir amalda qaysi akkauntni ishlatishni `account` parametri bilan tanlaydi.

---

## Imkoniyatlar: 41 ta tool va 4 ta tayyor prompt

| Bo'lim | Tool'lar | Nima qiladi |
|---|---|---|
| **Akkaunt** | `ig_list_accounts`, `ig_get_account`, `ig_get_token_status`, `ig_refresh_token`, `ig_business_discovery`* | Ulangan akkauntlar ro'yxati, profil, obunachilar, token holati, raqobatchi akkauntlarni tahlil qilish |
| **Postlar** | `ig_list_media`, `ig_get_media`, `ig_list_stories`, `ig_list_tagged_media`, `ig_set_comments_enabled`, `ig_delete_media`, `ig_like`* | Postlar ro'yxati, karusel elementlari, storylar, belgilangan postlar, izohlarni yoqish/o'chirish, postni o'chirish, like bosish |
| **Nashr qilish** | `ig_publish_photo`, `ig_publish_reel`, `ig_publish_carousel`, `ig_publish_story`, `ig_publish_container`, `ig_get_container_status`, `ig_get_publishing_limit` | Rasm, Reels, karusel (2–20 element), story. Caption, alt-text, odam belgilash, joylashuv, hammualliflar, cover, trial Reels, AI belgisi. Lokal videoni to'g'ridan-to'g'ri yuklash |
| **Izohlar** | `ig_list_comments`, `ig_get_comment`, `ig_post_comment`, `ig_reply_to_comment`, `ig_hide_comment`, `ig_delete_comment`, `ig_send_private_reply` | Izoh va javoblarni o'qish, javob yozish, yashirish, o'chirish, izoh egasiga DM yuborish |
| **Direct (DM)** | `ig_list_conversations`, `ig_get_conversation`, `ig_get_message`, `ig_send_message`, `ig_react_to_message`, `ig_send_sender_action`, `ig_get_user_profile` | Suhbatlarni o'qish. Matn, quick reply, rasm (10 tagacha), video, audio, fayl/PDF, yurakcha, post ulashish. Reaksiya, "yozmoqda…", "ko'rildi" |
| **Statistika** | `ig_get_account_insights`, `ig_get_media_insights` | Reach, views, interactions, follows, demografiya (yosh, shahar, davlat, jins), har bir post/Reels/story statistikasi |
| **Hashtag va mention*** | `ig_search_hashtag`, `ig_get_hashtag_media`, `ig_get_recent_hashtags`, `ig_get_mention`, `ig_reply_to_mention` | Hashtag bo'yicha top va so'nggi postlar, sizni belgilagan post va izohlarga javob |
| **Universal** | `ig_graph_api_request` | Tool'i yo'q istalgan Graph API endpoint (live_media, collaboration_invites, ig_audio, …) |

\* Bu tool'lar faqat **Facebook Login** (EAA… token, Facebook Page'ga bog'langan akkaunt) bilan ishlaydi.

**Tayyor prompt'lar** (Claude'da "+" yoki "/" menyusida chiqadi): `weekly_report` (haftalik hisobot), `comment_inbox` (izohlarni saralash va javob qoralamalari), `dm_inbox` (DM'larni ko'rib chiqish), `plan_post` (caption va hashtag tayyorlab nashr qilish).

---

## 1-qadam: Instagram tokenini olish

**Talab:** Instagram akkaunt **Professional** (Business yoki Creator) bo'lishi kerak. Ilovada: *Settings → Account type and tools → Switch to professional account*.

1. <https://developers.facebook.com/apps> sahifasida **Create App** tugmasini bosing. Use case sifatida **"Manage messaging & content on Instagram"** ni tanlang.
2. Ilova ichida **Instagram → API setup with Instagram business login** bo'limiga o'ting.
3. **"Generate access tokens"** qismida **Add account** tugmasi orqali Instagram akkauntingizni qo'shing va ruxsatlarni bering.
4. **Generate token** tugmasini bosing. `IGAA...` bilan boshlanadigan **60 kunlik** token chiqadi. Server uni avtomatik yangilab turadi.

> Ilova Development rejimida bo'lsa ham o'zingizning (ilovaga qo'shilgan) akkauntlaringiz bilan to'liq ishlaydi. App Review faqat begona akkauntlarga xizmat qilish uchun kerak.
>
> Hashtag qidiruv, business discovery va like uchun **Facebook Login** tokeni (`EAA...`) kerak. Uni Graph API Explorer'da `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_insights`, `instagram_manage_messages`, `pages_show_list`, `pages_read_engagement` ruxsatlari bilan olasiz. Server Page va Instagram ID'ni o'zi topadi.

## 2-qadam: O'rnatish

Node.js 22 yoki undan yangi versiya kerak.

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

`.env.example` faylidan nusxa olib `.env` yarating va `IG_ACCESS_TOKEN=` qatoriga tokenni yozing. Keyin tekshiring:

```powershell
npm run check
```

`OK: the token works.` va profil ma'lumotlari chiqsa, hammasi tayyor.

---

## 3-qadam (A): Claude Desktop'ga ulash (lokal, stdio)

`%APPDATA%\Claude\claude_desktop_config.json` faylini oching (macOS'da: `~/Library/Application Support/Claude/claude_desktop_config.json`; yoki Claude Desktop → Settings → Developer → **Edit Config**) va quyidagini qo'shing:

```json
{
  "mcpServers": {
    "instagram": {
      "command": "node",
      "args": ["C:\\path\\to\\instagram-mcp-server\\dist\\index.js"],
      "env": {
        "IG_ACCESS_TOKEN": "IGAA...sizning_tokeningiz..."
      }
    }
  }
}
```

`args` dagi yo'lni loyiha papkangizga moslang. Token `.env` faylida bo'lsa, `env` blokini tashlab ketish mumkin: server loyiha papkasidagi `.env` ni o'zi o'qiydi. Claude Desktop'ni to'liq yopib (tray'dan ham chiqib), qayta oching. Chat oynasidagi tool'lar menyusida **instagram** server va uning 41 ta tool'i ko'rinadi.

Lokal rejim ham `DATA_DIR` dagi barcha akkauntlarni ko'radi: HTTP rejimida "Instagram orqali kirish" bilan qo'shilgan akkauntlar (xuddi shu `DATA_DIR` bo'lsa) Claude Desktop'da ham ishlaydi.

## 3-qadam (B): Claude web'ga (claude.ai) ulash: masofaviy server

claude.ai faqat internetdan ochiq **HTTPS** manzilga ulanadi. Shuning uchun serverni HTTP rejimida ishga tushirib, uni HTTPS orqali chiqarish kerak.

Server ikki rejimda ishlaydi:

| | **Shaxsiy rejim** (tavsiya) | **Ommaviy rejim** |
|---|---|---|
| Qachon | `MCP_AUTH_PASSWORD` o'rnatilgan | Parol yo'q, faqat `IG_APP_ID` + `IG_APP_SECRET` |
| Kim ulanadi | Faqat parolni biladigan siz | Har kim o'z Instagram akkaunti bilan |
| Claude nimani ko'radi | Serverdagi **barcha** akkauntlarni | Faqat **o'z** akkauntini |
| Akkaunt qo'shish | Ulanish sahifasida yoki `/accounts` sahifasida | Ulanish sahifasida "Instagram orqali kirish" |

### 1. `.env` ni to'ldiring

```ini
PUBLIC_URL=https://sizning-domeningiz.com
MCP_AUTH_PASSWORD=uzun-va-murakkab-parol

# Variant A: bitta akkaunt tokeni
IG_ACCESS_TOKEN=IGAA...

# Variant B (yoki A bilan birga): "Instagram orqali kirish", bir nechta akkaunt
IG_APP_ID=...
IG_APP_SECRET=...
```

`IG_ACCESS_TOKEN` bo'lsa `MCP_AUTH_PASSWORD` majburiy: usiz server ishga tushmaydi, aks holda URL'ni bilgan har kim akkauntingizni boshqara olardi. `IG_APP_ID`/`IG_APP_SECRET` ni qanday olish quyida, "Bir nechta akkaunt" bo'limida.

### 2. Serverni ishga tushiring va HTTPS orqali chiqaring

**Variant 1: Cloudflare Tunnel (tez sinash uchun).** [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) ni o'rnating (Windows: `winget install --id Cloudflare.cloudflared`) va ishga tushiring:

```powershell
npm run tunnel
```

Buyruq bepul quick tunnel ochadi (`https://xxxx.trycloudflare.com`), serverni shu manzil bilan (`PUBLIC_URL`) ishga tushiradi va Claude'ga qo'shiladigan manzilni chiqaradi. Ctrl+C ikkalasini to'xtatadi. Manzil har ishga tushganda o'zgaradi, shuning uchun qayta ishga tushirgandan keyin Claude'dagi connector'ni (va Instagram redirect URI'ni) yangilang. Doimiy ishlatish uchun Cloudflare'ning nomlangan (named) tunnelidan yoki 2-variantdan foydalaning.

**Variant 2: VPS yoki Docker (doimiy).**

```powershell
docker compose up -d --build
```

Oldiga HTTPS beradigan reverse proxy (Caddy, Nginx, Cloudflare) qo'ying. Ma'lumotlar `instagram-mcp-data` volume'ida saqlanadi.

### 3. Claude'ga qo'shing

1. claude.ai → **Settings → Connectors → Add custom connector**.
2. URL maydoniga `https://sizning-domeningiz.com/mcp` ni kiriting (oxirida **/mcp** bo'lishi shart).
3. **Connect** tugmasini bosing. Ulanish sahifasi ochiladi:
   - shaxsiy rejimda parolni kiriting va **"Ulash"** (mavjud akkauntlar bilan) yoki **"Instagram orqali yangi akkaunt qo'shish"** tugmasini bosing;
   - ommaviy rejimda **"Instagram orqali kirish"** tugmasini bosing.

Server sahifalari (ulanish sahifasi, `/accounts`, bosh sahifa) o'zbek, rus va ingliz tillarida: til brauzer sozlamasiga qarab tanlanadi, burchakdagi **EN · RU · UZ** tugmalari bilan almashtiriladi.

Shu connector Claude Desktop va mobil ilovada ham avtomatik paydo bo'ladi: bir marta claude.ai'da ulasangiz yetarli.

### Bir nechta akkaunt: "Instagram orqali kirish"

Token o'rniga akkauntlarni brauzer orqali, Instagram'ga kirib ulash mumkin. Buning uchun Meta ilovasida Instagram login sozlanadi:

1. Meta App Dashboard (<https://developers.facebook.com/apps>) → ilovangiz → **Instagram → API setup with Instagram business login**.
2. **3. Set up Instagram business login** bo'limida **Business login settings** ni oching:
   - **OAuth redirect URIs** ga aynan `https://sizning-domeningiz.com/oauth/instagram/callback` ni qo'shing (server ishga tushganda logda ham shu manzil chiqadi);
   - shu yerdagi **Instagram app ID** va **Instagram app secret** ni `.env` dagi `IG_APP_ID` va `IG_APP_SECRET` ga yozing (bu Facebook App ID emas, Instagram bo'limidagi alohida ID).
3. Ilova **Development** rejimida bo'lsa, ulanadigan har bir akkauntni **App roles → Roles → Instagram Testers** ga qo'shing va akkaunt egasi Instagram'da (*Settings → Website permissions → Apps and websites → Tester invites*) taklifni qabul qilsin. Begona akkauntlar uchun ilova Live rejimida va App Review'dan o'tgan bo'lishi kerak.
4. Ixtiyoriy: `ALLOWED_INSTAGRAM_USERNAMES=brendim,dokonim` faqat shu akkauntlarga ulanishga ruxsat beradi.

**Akkaunt qo'shish (shaxsiy rejim):**

- Claude'da connector'ni ulayotganda **"Instagram orqali yangi akkaunt qo'shish"** ni bosing, yoki
- brauzerda `https://sizning-domeningiz.com/accounts` sahifasini oching, parolni kiriting va **"Instagram orqali akkaunt qo'shish"** ni bosing. Shu sahifada ulangan akkauntlarni ko'rish va o'chirish ham mumkin. Yangi akkaunt Claude'ga qayta ulanmasdan darhol ko'rinadi.

Boshqa akkauntni qo'shishdan oldin instagram.com'da o'sha akkauntga o'ting (yoki chiqib, qayta kiring): Instagram hozir kirib turgan akkauntni ulaydi.

**Claude'da ishlatish.** Claude `ig_list_accounts` bilan ulangan akkauntlarni ko'radi va har bir tool'ga `account` parametrini (`"@brendim"` yoki akkaunt ID) beradi. O'qish uchun `account` berilmasa standart akkaunt ishlatiladi. Nashr qilish, javob yozish, DM yuborish va o'chirish kabi amallarda bir nechta akkaunt bo'lsa `account` majburiy: Claude adashib boshqa akkauntdan post qo'yib yubormaydi. Masalan: *"@dokonim akkauntida oxirgi 5 ta izohga javob yoz"*.

Instagram login tokenlari 60 kun amal qiladi va server ularni avtomatik yangilab turadi.

---

## Sozlamalar (environment variables)

| O'zgaruvchi | Standart | Tavsif |
|---|---|---|
| `IG_ACCESS_TOKEN` | — | Instagram (`IGAA…`) yoki Facebook (`EAA…`) tokeni |
| `IG_USER_ID`, `FB_PAGE_ID` | avtomatik | Instagram akkaunt va Facebook Page ID |
| `IG_LOGIN_TYPE` | `auto` | `instagram` / `facebook` (token prefiksidan aniqlanadi) |
| `IG_API_VERSION` | `v27.0` | Graph API versiyasi |
| `IG_AUTO_REFRESH` | `true` | Instagram Login tokenini har 3 kunda yangilash (60 kunlik muddat uzayadi) |
| `IG_READ_ONLY` | `false` | `true` bo'lsa faqat o'qish tool'lari qoladi |
| `IG_DISABLED_TOOLS` | — | O'chiriladigan tool'lar, vergul bilan (masalan `ig_delete_media,ig_delete_comment`) |
| `IG_PUBLISH_MAX_WAIT` | `240` | Video qayta ishlanishini kutish vaqti (soniya) |
| `PUBLIC_URL` | `http://localhost:3000` | HTTP rejimda serverning tashqi HTTPS manzili |
| `PORT`, `HOST` | `3000`, `127.0.0.1` | Tinglash porti va manzili (Docker'da `0.0.0.0`) |
| `MCP_AUTH_PASSWORD` | — | Ulanish sahifasi va `/accounts` paroli. O'rnatilsa shaxsiy rejim (barcha akkauntlar) |
| `IG_APP_ID`, `IG_APP_SECRET` | — | "Instagram orqali kirish" uchun Instagram app ID va secret |
| `ALLOWED_INSTAGRAM_USERNAMES` | — | "Instagram orqali kirish"da faqat shu akkauntlarga ruxsat |
| `IG_OAUTH_SCOPES` | 5 ta `instagram_business_*` | Instagram login'da so'raladigan ruxsatlar |
| `MCP_ACCESS_TOKEN_TTL` | `86400` | Claude'ga beriladigan access token muddati (soniya). Refresh token 180 kun |
| `TRUST_PROXY` | `1` | Reverse proxy yoki tunnel orqasida ishlash |
| `ALLOWED_HOSTS` | — | Qo'shimcha ruxsat etilgan `Host` sarlavhalari |
| `DATA_DIR` | `~/.instagram-mcp` | Tokenlar saqlanadigan papka |

---

## Xavfsizlik

- Tokenlar `DATA_DIR/store.json` faylida faqat egasi o'qiy oladigan qilib saqlanadi. Claude'ga berilgan OAuth tokenlar faqat SHA-256 xesh ko'rinishida saqlanadi.
- Instagram tokeni hech qachon Claude kontekstiga chiqmaydi: tool natijalarida `access_token` maydonlari yashiriladi, `ig_graph_api_request` orqali OAuth/token endpoint'lari va begona domenlarga so'rov yuborib bo'lmaydi.
- HTTP rejimi DNS-rebinding himoyasiga (`Host` tekshiruvi), rate limit'ga, PKCE'ga, bir martalik kodlarga va refresh token rotatsiyasiga ega. Parol 5 marta noto'g'ri kiritilsa so'rov bekor qilinadi.
- "Instagram orqali kirish" faqat parol tekshirilgandan keyin boshlanadi va Instagram'ga har safar yangi, bir martalik `state` yuboriladi: callback orqali parolni chetlab o'tib bo'lmaydi. Ulanish sahifasi parol kiritilmaguncha akkaunt nomlarini ko'rsatmaydi.
- `/accounts` sahifasi parol bilan ochiladi; sessiya cookie'si `HttpOnly`, `SameSite=Lax`, HTTPS'da `Secure`, 30 daqiqa amal qiladi; har bir forma CSRF token bilan himoyalangan.
- Ommaviy rejimdagi ulanish faqat o'z akkauntini ko'radi. Akkaunt serverdan o'chirilsa, unga bog'langan ulanishlar ham bekor bo'ladi.
- Nashr, o'chirish va xabar yuborish tool'lari "destructive/write" deb belgilangan, shuning uchun Claude ularni chaqirishdan oldin ruxsat so'raydi. To'liq xavfsiz rejim uchun `IG_READ_ONLY=true` qo'ying.
- Izoh va DM matnlarini boshqa odamlar yozadi. Server Claude'ga ulardagi ko'rsatmalarni bajarmaslikni aytadi (prompt injection'dan himoya).

## Cheklovlar (Instagram API qoidalari)

- Rasm faqat **JPEG** va **ochiq URL** orqali beriladi (Instagram faylni o'zi yuklab oladi). Videoni URL orqali yoki stdio rejimida lokal fayl yo'li (`video_path`) bilan berish mumkin.
- 24 soatda API orqali 100 tagacha post nashr qilinadi (`ig_get_publishing_limit`).
- DM faqat foydalanuvchi sizga yozganidan keyingi **24 soat** ichida yuboriladi (`tag=HUMAN_AGENT` bilan 7 kun). Izohga private reply: 7 kun ichida, bir marta.
- Statistika ~90 kun saqlanadi, 48 soatgacha kechikishi mumkin. Demografiya uchun 100+ obunachi kerak.
- Hashtag qidiruv: 7 kunda 30 ta noyob hashtag.
- Shaxsiy (personal) akkauntlar API orqali ishlamaydi.

## Muammolarni hal qilish

| Xato | Sabab va yechim |
|---|---|
| `code 190` | Token yaroqsiz yoki muddati o'tgan. Yangi token oling (`ig_get_token_status` bilan tekshiring) |
| `code 10` / `200` | Ruxsat yo'q. Token kerakli scope bilan olinmagan |
| `code 9004` | Instagram media URL'ni yuklab ololmadi. URL ochiq va to'g'ridan-to'g'ri faylga yo'naltirilgan bo'lishi, rasm esa JPEG bo'lishi kerak |
| `code 9007` | Video hali qayta ishlanmoqda. Birozdan keyin `ig_publish_container` ni chaqiring |
| `code 100` | Noto'g'ri parametr yoki bu login turida mavjud bo'lmagan funksiya |
| Claude Desktop tool'larni ko'rmayapti | `npm run build` bajarilganini va konfiguratsiyadagi yo'l to'g'riligini tekshiring. Loglar: `%APPDATA%\Claude\logs\mcp-server-instagram.log` |
| claude.ai ulanmayapti | URL `https://` bilan boshlanib `/mcp` bilan tugashi, `PUBLIC_URL` esa haqiqiy tashqi manzil bo'lishi kerak |
| Instagram: "Invalid redirect_uri" | Meta App Dashboard'dagi **OAuth redirect URIs** `PUBLIC_URL` + `/oauth/instagram/callback` bilan harfma-harf bir xil bo'lishi kerak |
| Instagram: "Insufficient developer role" | Ilova Development rejimida: akkauntni **Instagram Testers** ga qo'shing va taklifni qabul qiling |
| "Several Instagram accounts are connected" | Bir nechta akkaunt bor: Claude'ga qaysi akkaunt ekanini ayting (`account` parametri) |

## Testlar

```powershell
npm test
```

Testlar internetga chiqmaydi: soxta tokenlar va vaqtinchalik `DATA_DIR` bilan stdio va HTTP rejimlarini (OAuth, PKCE, parol, bir nechta akkaunt, `/accounts`, CSRF, ommaviy rejim izolyatsiyasi, read-only) va sahifa tarjimalarini tekshiradi. GitHub Actions har bir push va pull request'da Node 22/24 (Linux) va Node 24 (Windows) da ishga tushiradi.

## Loyiha tuzilishi

```
src/
  index.ts              # kirish nuqtasi: stdio / --http / --check
  config.ts             # sozlamalar va .env o'qish
  store.ts              # tokenlar uchun JSON saqlash
  server.ts             # MCP server: tool va prompt'larni ro'yxatdan o'tkazish
  prompts.ts            # tayyor prompt'lar
  instagram/
    graph.ts            # Graph API HTTP klienti, xatolar, pagination
    client.ts           # akkauntga bog'langan klient, nashr qilish, video yuklash
    accounts.ts         # akkauntlar, akkaunt tanlash, tokenni avtomatik yangilash
  tools/                # account, media, publish, comments, messaging, insights, discovery, advanced
  http/
    app.ts              # Express: Streamable HTTP /mcp, OAuth, Instagram login, /accounts
    oauth.ts            # OAuth 2.1 server (DCR + PKCE) Claude uchun
    pages.ts            # ulanish va akkauntlar sahifalari (HTML)
    i18n.ts             # sahifa matnlari: ingliz, rus va o'zbek tillarida
scripts/tunnel.mjs      # npm run tunnel: Cloudflare tezkor tunneli + HTTP server
test/                   # oflayn e2e testlar (node:test)
.github/workflows/ci.yml
```

Ishlab chiqish rejimida build'siz ishga tushirish uchun `npm run dev` (stdio) yoki `npm run dev:http` dan foydalaning.

## Litsenziya

MIT, [LICENSE](LICENSE) faylga qarang.
