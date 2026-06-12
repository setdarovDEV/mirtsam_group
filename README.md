# Digital Signage System

LED panellarni markaziy boshqarish platformasi — TZ (`docs/digital_signage_TZ.docx`) asosida qurilgan to'liq tizim.

```
┌─────────────┐   REST + WS    ┌──────────────┐   Pub/Sub   ┌─────────┐
│ Admin Panel │ ─────────────▶ │   FastAPI    │ ──────────▶ │  Redis  │
│  (React)    │ ◀───────────── │  (4 worker)  │ ◀────────── │         │
└─────────────┘                └──────┬───────┘             └────┬────┘
                                      │                          │ fan-out
                               ┌──────┴───────┐            ┌─────┴──────┐
                               │  PostgreSQL  │            │ WS Manager │
                               └──────────────┘            └─────┬──────┘
                               ┌──────────────┐                  │
                               │ MinIO (S3)   │◀── presigned ────┤
                               └──────────────┘     URLs    ┌────┴─────┐
                                                            │ Flutter  │
                                                            │ Panellar │
                                                            └──────────┘
```

## Komponentlar

| Papka | Texnologiya | Tavsif |
|---|---|---|
| `backend/` | FastAPI + SQLAlchemy 2 (async) + Redis + MinIO + Celery | REST API, WebSocket, biznes logika |
| `admin/` | React 18 + TypeScript + Vite + Tailwind 4 + TanStack Query | Premium dark-glass admin panel |
| `mobile/` | Flutter 3 | Android kiosk player (offline-first) |
| `nginx/` | Nginx | Reverse proxy, WS upgrade, SSL termination joyi |

## i18n — 3 til (O'zbek / Русский / English)

- **Admin panel**: react-i18next, tarjimalar `admin/src/i18n/locales/{uz,ru,en}.ts` da.
  Til tanlagich sidebar pastida va login sahifasida; tanlov `localStorage` (`signage-lang`)
  da saqlanadi, sana formatlari ham tilga mos o'zgaradi. Default: o'zbekcha.
- **Mobil ilova**: `mobile/lib/l10n.dart` — setup ekranida til tanlanadi,
  secure storage'da saqlanadi, butun UI (parol dialogi, offline badge) tarjima qilinadi.
- Yangi til qo'shish: locale fayl yaratib `i18n/index.ts` va `l10n.dart` ro'yxatiga kiritish kifoya.

## Arxitektura qarorlari (system design)

- **Redis Pub/Sub orqali WS fan-out** — har bir uvicorn worker faqat o'z socketlarini saqlaydi; xabarlar `signage:panel:{device_id}` kanallariga publish qilinadi. Bu 4 worker × N instansiyada 1000+ panelga gorizontal scale beradi.
- **LexoRank (fractional ordering)** — pleylist drag-drop reorder O(1) bitta UPDATE bilan bajariladi, butun ro'yxat qayta raqamlanmaydi (`backend/app/services/lexorank.py`).
- **Schedule resolver** — panelga bir nechta pleylist tayinlanganda `(priority, specificity, created_at)` bo'yicha tanlanadi; tungi oraliqlar (22:00–06:00) ham to'g'ri ishlaydi (`playlist_resolver.py`).
- **Token-bucket rate limiting** — atomik Redis Lua skripti, login brute-force va register flooddan himoya (`rate_limit.py`).
- **Heartbeat reaper** — WS uzilishi kelmay qolgan (hard network drop) panellarni `last_ping` bo'yicha offline'ga o'tkazadi, 90 kundan eski loglarni tozalaydi.
- **HMAC device secret** — har bir panel uchun deterministik secret; bitta panel secreti boshqasini taqlid qila olmaydi.
- **Refresh token rotation** — har refresh'da eski token Redis blacklistga tushadi (single-use).
- **Celery** — video metadata (ffprobe) va thumbnail (ffmpeg) request yo'lidan tashqarida ishlanadi.
- **Offline-first panel** — Flutter ilova 5GB LRU cache yuritadi; internet uzilsa lokal kontent davom etadi, yangi pleylist joriy media tugagach almashtiriladi.

## Ishga tushirish

```bash
cp backend/.env.example backend/.env   # JWT_SECRET_KEY ni almashtiring!
docker compose up -d --build
```

- Admin panel: http://localhost:8080 — `admin@signage.uz` / `Admin123!` (birinchi ishga tushishda seed bo'ladi)
- API: http://localhost:8080/api/v1 (Swagger UI: http://localhost:8080/api/docs emas — nginx ortida `/docs` backend ichida)
- MinIO console: http://localhost:9003 (`minioadmin`/`minioadmin`)

Portlar `HTTP_PORT` (default 8080), `MINIO_PORT` (9002), `MINIO_CONSOLE_PORT` (9003)
env o'zgaruvchilari bilan boshqariladi — boshqa loyihalar bilan to'qnashmaslik uchun.
Panel ilovasiga server URL sifatida `http://<server-ip>:8080` kiritiladi.

### Lokal development

```bash
# Backend
cd backend && pip install -r requirements.txt
uvicorn app.main:app --reload          # postgres/redis/minio compose'dan

# Admin
cd admin && npm install && npm run dev  # http://localhost:5173 (API proxy bor)

# Mobile
cd mobile && flutter create . --org com.signage --project-name signage_panel
flutter run                             # birinchi ekranda server URL kiritiladi
```

> `mobile/` da faqat loyiha kodi bor (`lib/`, manifest, Kotlin kiosk fayllari).
> `flutter create .` platforma scaffoldini generatsiya qiladi — mavjud fayllar saqlanadi.

### Android kiosk (to'liq qulflash)

```bash
adb shell dpm set-device-owner com.signage.panel/.DeviceAdmin
```

Device Owner o'rnatilganda ilova HOME launcher + lock task rejimida ishlaydi:
Home/Back tugmalari bloklanadi, qurilma yonganda avtomatik ishga tushadi.
Chiqish: ekranning chap-yuqori burchagiga 5 marta tez bosish → admin parol
(3 xato → 30 soniya blok). Parol admin paneldagi Sozlamalar sahifasidan o'rnatiladi.

## API qisqacha

- `POST /api/v1/auth/login|refresh|logout`, `GET /auth/me` — JWT (access 15 min, refresh 7 kun, rotation)
- `/api/v1/locations|panels|media|playlists|admins` — to'liq CRUD, RBAC (super_admin / admin / viewer)
- `POST /api/v1/panels/register` — panel o'zini ro'yxatdan o'tkazadi (rate-limited)
- `POST /api/v1/panels/{id}/assign-playlist` — schedule (always/scheduled, hafta kunlari, priority)
- `WS /ws/panel/{device_id}?secret=...` — panel kanali (CONTENT_UPDATE, PING, COMMAND, VOLUME)
- `WS /ws/admin?token=...` — real-time monitoring (PANEL_ONLINE/OFFLINE/ERROR/MEDIA)
