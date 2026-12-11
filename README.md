# M.I.M.I.R.

**Modular Intelligent Memory, Intent & Recall** — A self-hosted voice assistant, personal CRM, and daily memory hub built around an always-on home server and accessed securely over a private network.

Named after Mímir, the guardian of the well of memory and counsel in Norse mythology, this project was born from a direct personal need: turning fleeting voice notes recorded throughout the day into structured, searchable memory without handing private life logs to third-party productivity clouds. You talk; M.I.M.I.R. transcribes, identifies people, extracts events, action lists, ideas, and diary entries, critiques proposals when useful, syncs your calendar, and keeps everything queryable from both a mobile-first Progressive Web App and an MCP server.

---

## Table of Contents

- [Why M.I.M.I.R. Exists and Who It Is For](#why-mimir-exists-and-who-it-is-for)
- [Interface Preview](#interface-preview)
- [Opinionated Constraints](#opinionated-constraints)
- [Multi-Language Support and Personalization](#multi-language-support-and-personalization)
- [Architecture and Stack](#architecture-and-stack)
- [Repository Layout](#repository-layout)
- [Database Schema](#database-schema)
- [Extending and Modifying M.I.M.I.R.](#extending-and-modifying-mimir)
- [Setup and Production Deployment (Raspberry Pi 4)](#setup-and-production-deployment-raspberry-pi-4)
- [Local Development and Testing](#local-development-and-testing)
- [Security and Privacy](#security-and-privacy)
- [License](#license)

---

## Why M.I.M.I.R. Exists and Who It Is For

Most capture tools either stop at raw audio transcripts or force manual tagging after every thought. M.I.M.I.R. closes the loop for single-user daily capture:

- **Voice Capture & Offline Queue (PWA)**: Record directly inside the web app or share audio clips from your phone OS via the Web Share Target (`/share-target`). If the home server is unreachable, the Service Worker (`frontend/public/sw.js`) queues audio locally in `IndexedDB` and syncs automatically once connectivity returns.
- **Two-Stage Asynchronous AI Pipeline**: A dedicated background worker normalizes uploaded audio to Opus via `ffmpeg`, runs **Step 1** (`gemini-3.8-flash`) with known people/context for accurate transcription and raw extraction, and then runs **Step 2** (`gemini-4-hydrogen`) against open tasks and upcoming events to produce a deterministic routing decision.
- **Smart Routing & Confirmation Inbox**: Clear, unambiguous captures (groceries, personal notes, straightforward tasks, standalone ideas) are applied immediately to the database with one-click **Undo** support. Ambiguous dates, schedule overlaps, or person matches (such as homonyms) pause in **Inbox Review** (`staging_proposals`) for manual approval, editing, or person merging.
- **Structured Life Pillars**: Organized views for **Home & REC**, **Inbox Review**, **Agenda**, **Lists & Tasks**, **Ideas** (with AI critique and concrete next steps), **People CRM** (aliases, relationship, sentiment, structured JSONB metadata), **Diary & Rants**, and **Search & System** (global hybrid FTS + `pgvector` semantic search, token/cost telemetry, calendar sync controls, and Web Push device management).
- **MCP Integration**: A dedicated stdio MCP server in [`mcp_server/README.md`](mcp_server/README.md) exposes 10 tools (`mimir_get_overview`, `mimir_get_tasks`, `mimir_get_agenda`, `mimir_get_person`, `mimir_search`, `mimir_get_ideas`, `mimir_get_records`, `mimir_get_inbox`, `mimir_add_task`, `mimir_complete_task`) so coding or desktop AI agents can query and append tasks directly against your memory hub.

---

## Interface Preview

M.I.M.I.R. is designed mobile-first for fast voice capture and one-handed navigation over Tailscale HTTPS. Below are sample mobile views in the default Obsidian & Champagne palette (rendered with synthetic demo data):

| Home & REC | Agenda | People CRM |
| :---: | :---: | :---: |
| <img src="docs/screenshots/mobile-home.png" width="250" alt="M.I.M.I.R. mobile Home and Voice Stream showing auto-saved idea and task" /> | <img src="docs/screenshots/mobile-agenda.png" width="250" alt="M.I.M.I.R. mobile Agenda timeline with Google Calendar sync status" /> | <img src="docs/screenshots/mobile-people.png" width="250" alt="M.I.M.I.R. mobile People CRM directory with sentiment scores and aliases" /> |

| Navigation Drawer | Personalize & Languages | Preferences & Quick Dock |
| :---: | :---: | :---: |
| <img src="docs/screenshots/mobile-drawer.png" width="250" alt="M.I.M.I.R. mobile navigation drawer with Personalize pinned above Sign out" /> | <img src="docs/screenshots/mobile-personalize.png" width="250" alt="M.I.M.I.R. mobile Personalize view showing Live Preview and six-language selector" /> | <img src="docs/screenshots/mobile-preferences-dock.png" width="250" alt="M.I.M.I.R. mobile Preferences and configurable five-shortcut bottom Quick Dock" /> |

---

## Opinionated Constraints

M.I.M.I.R. is intentionally built as a centralized personal client-server system, not an unopinionated boilerplate where every component can be swapped out at runtime:

- **Single-User Centralized Host**: Designed to run 24/7 on a dedicated Linux Docker host such as a **Raspberry Pi 4** (with Compose memory caps totaling roughly 1 GB RAM across containers), storing audio blobs and database backups on local or external HDD storage.
- **PostgreSQL 17 + `pgvector`**: Vector similarity search (`vector(768)` HNSW indexes), JSONB attributes, `simple` GIN full-text search indexes, and Alembic migrations are tightly coupled to PostgreSQL 17.
- **Private Tailscale HTTPS Network**: The API binds strictly to `127.0.0.1:8000` inside `docker-compose.yml` and relies on `tailscale serve` for private HTTPS exposure on your tailnet (required for microphone capture, installable PWA behavior, and Web Push on mobile).
- **Google Gemini API (Paid Tier)**: Private personal audio should never be processed under Free Tier data terms. M.I.M.I.R. requires a valid `GEMINI_API_KEY` on a Paid Tier project.

---

## Multi-Language Support and Personalization

By default, the backend, database canonical keys, and UI ship in **English** (`APP_LANGUAGE=en`), while allowing seamless switching from the UI with server-side persistence in PostgreSQL (`app_settings`).

### 1. Full 6-Language Localization (`en`, `it`, `es`, `fr`, `de`, `ja`)

Selecting any of the six supported languages (**English**, **Italiano**, **Español**, **Français**, **Deutsch**, **日本語**) updates:

- Every frontend view, label, button, date/agenda formatter, and login screen control (available both on the Sign-In page and inside **Personalize**).
- Backend Gemini Step 1 & Step 2 system prompts (`backend/app/services/gemini_client.py`), so AI voice transcripts, summaries, ideas, AI critiques, and extracted tasks/notes are generated directly in your chosen language.
- Outbound **Web Push** reminder titles/bodies (`backend/app/services/web_push.py`) and **Google Calendar** task prefixes (`backend/app/services/google_calendar.py`).
- Database full-text search indexes (`idx_ideas_fts`, `idx_records_fts`) use PostgreSQL's language-neutral `'simple'` text search configuration, and task `list_group` keys are canonicalized to `groceries`, `home`, `work`, and `general` (with backward-compatible normalization for legacy Italian values `spesa`, `casa`, `lavoro`, and `generale`).

### 2. Visual Personalization (`Personalize` View)

Accessible from the dedicated **Personalize** entry in the left sidebar footer directly above **Sign out** (as well as the mobile drawer footer), user preferences are stored locally for instant zero-flash startup (anti-FOUC bootstrap script in `frontend/index.html`) and synced to the server via `GET /api/settings` and `PATCH /api/settings`:

- **Color Scheme & Palettes**: Three-state mode (`System`, `Dark`, `Light` using `color-scheme` and `light-dark()` tokens), five curated palettes (**Obsidian & Champagne**, **Nordic Slate**, **Yggdrasil Pine**, **Crimson Forge**, **Runic Mono**), plus live **Custom Background** and **Custom Accent** hex color pickers with automatic contrast calculation via `oklab` color mixing.
- **Typography**: Five locally bundled, self-hosted `@fontsource` font pairings (**Editorial Serif**, **Modern Clean**, **Geometric Tech**, **Terminal Mono**, **System Native**) with zero external font requests, paired with four global text scale steps (`Compact`, `Default`, `Large`, `Extra Large`).

### 3. Preferences & Navigation

Rather than distorting card styling with artificial layout presets, M.I.M.I.R. keeps a single consistent **Classic Editorial** visual design and gives you direct behavioral controls under **Preferences & Navigation**:

- **Horizontal Topbar on Desktop**: Switch desktop navigation between the classic left sidebar and a horizontal header navigation bar (`desktop_topbar`).
- **Bottom Quick Dock on Mobile**: Independently enable or disable a fixed thumb-friendly mobile dock (`mobile_dock`).
- **Customizable Dock Shortcuts**: Pick between 2 and 5 sections (`dock_tabs`) to display in the mobile dock, automatically adapting the grid and compact labels.
- **Default Start Screen**: Choose which tab opens immediately on launch (`start_tab`), instead of always landing on Home.
- **Instant Header Mic Recording**: When `quick_rec` is enabled, clicking the microphone button in the top header while browsing any other view jumps to Home and immediately starts recording (`autoStartRec`), instead of merely navigating back to Home.
- **Independent Time Format**: Override clock display between `Auto (Locale)`, `24-hour (14:30)`, and `12-hour (2:30 PM)` (`time_format`) independently from the active UI language.
- **Hide Unused Sections**: Hide modules you do not use (`inbox`, `agenda`, `tasks`, `ideas`, `people`, `diary`, `settings`) from the sidebar, topbar, mobile drawer, mobile dock, and start-screen picker (`hidden_tabs`), while keeping **Home** and **Personalize** pinned.

---

## Architecture and Stack

The entire system runs in three containers calibrated for low memory footprint (~1 GB total RAM ceiling in `docker-compose.yml`):

```mermaid
flowchart LR
    PWA["PWA Client (React 19 + Service Worker / IndexedDB)"] -->|HTTPS via Tailscale| API["FastAPI API + SPA Static (256 MB)"]
    MCP["MCP Client (STDIO)"] -->|HTTP / Tailscale| API
    API -->|asyncpg + SQLAlchemy| DB["PostgreSQL 17 + pgvector (512 MB)"]
    Worker["Async Worker (256 MB)"] -->|Polling & State| DB
    Worker -->|Audio Storage| Vol["Local Audio Volume"]
    Worker -->|Transcription & Analysis| Gemini["Google Gemini API (Paid Tier)"]
    Worker -.->|Optional Sync| GCal["Google Calendar API"]
    Worker -.->|VAPID Push| Push["Web Push Endpoints"]
```

| Component | Technology | Role | RAM Limit (Compose) |
| :--- | :--- | :--- | :--- |
| `db` | PostgreSQL 17 + `pgvector` | Relational storage, FTS, JSONB, and `vector(768)` HNSW indexes | 512 MB (`shared_buffers=128MB`) |
| `api` | Python 3.12, FastAPI, Uvicorn, Alembic, React 19 + Vite 6 + Tailwind v4 | REST API (`/api/*`), JWT/Argon2id authentication, and static SPA serving (`/app/static`) | 256 MB |
| `worker` | Python 3.12, `ffmpeg`, `google-genai`, `pywebpush`, `google-auth` | Audio queue normalization, two-stage Gemini pipeline, Calendar sync, and Web Push dispatch | 256 MB |
| `mcp_server` | Python (`mcp_server/server.py`) | Local STDIO MCP bridge to the M.I.M.I.R. REST API | Client process |

---

## Repository Layout

```text
.
├── backend/
│   ├── alembic/              # Alembic migrations (0001..0004)
│   ├── app/
│   │   ├── models/           # SQLAlchemy ORM models (14 database tables)
│   │   ├── routers/          # FastAPI routers (auth, recordings, tasks, events, people, ideas, records, staging, calendar, notifications, dashboard, settings, health)
│   │   ├── schemas/          # Pydantic REST and Gemini structured output schemas (Step 1 / Step 2)
│   │   ├── services/         # AI pipeline & integrations (gemini_client, pipeline, context_lookup, i18n, audio, google_calendar, web_push)
│   │   ├── config.py         # Pydantic settings loaded from environment variables
│   │   ├── database.py       # AsyncIO SQLAlchemy engine and session factory
│   │   ├── main.py           # FastAPI application entrypoint and SPA static routing
│   │   └── worker.py         # Background worker loop (audio, Calendar sync, Web Push reminders)
│   ├── tests/                # Pytest async integration suite against mimir_test
│   ├── Dockerfile            # Multi-stage build (Vite frontend + Python 3.12 + ffmpeg)
│   └── requirements.txt
├── frontend/
│   ├── public/               # manifest.webmanifest, Service Worker (sw.js), PWA icons
│   ├── src/
│   │   ├── i18n/             # 6-language typed dictionaries and React context (en, it, es, fr, de, ja)
│   │   ├── theme/            # Theme engine, color contrast utils, font/palette definitions
│   │   ├── components/       # AppShell, LoginView, modals, cards
│   │   ├── views/            # Home, Inbox, Agenda, Tasks, Ideas, People, Diary, Settings & Costs, Personalize
│   │   └── lib/              # API client, offline IndexedDB sync queue, localized formatters
│   └── package.json
├── mcp_server/               # MCP server (10 tools) and setup guide
├── scripts/                  # PostgreSQL backup/restore scripts (backup_db.sh, backup_db.ps1, restore_db.sh)
├── .dockerignore             # Excludes .git, .env, secrets/, data/, node_modules, dist
├── .env.example              # Environment variables template
└── docker-compose.yml        # Orchestration for db, api, and worker
```

---

## Database Schema

PostgreSQL 17 (`pgvector/pgvector:pg17`) runs with `vector` (768-dimensional HNSW cosine similarity indexes on `people`, `tasks`, `ideas`, and `records`) and `pgcrypto` (`gen_random_uuid()`).

Schema conventions:

- **`set_updated_at()` trigger**: PL/pgSQL `BEFORE UPDATE` trigger attached to `people`, `events`, `tasks`, `ideas`, `records`, `sync_states`, `push_subscriptions`, and `app_settings`.
- **Soft-delete & Archiving**: `events`, `tasks`, `ideas`, and `records` use `deleted_at TIMESTAMPTZ`; `people` uses `archived_at TIMESTAMPTZ`.
- **Language-Neutral Full-Text Search**: GIN indexes using `to_tsvector('simple', ...)` on `ideas` (`idx_ideas_fts`) and `records` (`idx_records_fts`).

```mermaid
erDiagram
    recordings {
        uuid id PK
        timestamptz recorded_at
        text status
        text transcript
        jsonb raw_extraction
        jsonb auto_applied_refs
        jsonb token_usage
    }
    people {
        uuid id PK
        text display_name
        text_array aliases
        text relation
        smallint sentiment
        jsonb metadata
        vector768 embedding
        timestamptz archived_at
    }
    events {
        uuid id PK
        text title
        timestamptz start_at
        timestamptz end_at
        boolean all_day
        text source
        uuid source_recording_id FK
        timestamptz deleted_at
    }
    event_people {
        uuid event_id PK,FK
        uuid person_id PK,FK
        text role
    }
    tasks {
        uuid id PK
        text title
        text list_group
        timestamptz due_at
        smallint priority
        boolean is_completed
        uuid person_id FK
        uuid source_recording_id FK
        vector768 embedding
        timestamptz deleted_at
    }
    ideas {
        uuid id PK
        text title
        text ai_critique
        jsonb next_steps
        text_array tags
        text status
        uuid source_recording_id FK
        vector768 embedding
        timestamptz deleted_at
    }
    records {
        uuid id PK
        text kind
        text title
        date occurred_on
        jsonb attributes
        text_array tags
        uuid source_recording_id FK
        vector768 embedding
        timestamptz deleted_at
    }
    record_people {
        uuid record_id PK,FK
        uuid person_id PK,FK
        text role PK
    }
    staging_proposals {
        uuid id PK
        uuid recording_id FK
        text target_table
        text action
        uuid target_id
        jsonb proposed_data
        jsonb alerts
        text status
    }
    external_syncs {
        uuid id PK
        uuid event_id FK
        uuid task_id FK
        text entity_type
        text provider
        text external_id
        text calendar_id
        text sync_status
    }
    sync_states {
        text provider PK
        text calendar_id PK
        text sync_token
        timestamptz last_pull_at
        text last_error
    }
    push_subscriptions {
        uuid id PK
        text endpoint UK
        text p256dh
        text auth
        text device_label
        boolean is_active
    }
    notification_logs {
        uuid id PK
        text dedup_key UK
        text category
        text title
        integer sent_count
        integer failed_count
    }
    app_settings {
        text key PK
        jsonb value
        timestamptz updated_at
    }

    recordings ||--o{ events : "source_recording_id"
    recordings ||--o{ tasks : "source_recording_id"
    recordings ||--o{ ideas : "source_recording_id"
    recordings ||--o{ records : "source_recording_id"
    recordings ||--o{ staging_proposals : "recording_id"
    people ||--o{ event_people : "person_id"
    events ||--o{ event_people : "event_id"
    people ||--o{ tasks : "person_id"
    people ||--o{ record_people : "person_id"
    records ||--o{ record_people : "record_id"
    events ||--o{ external_syncs : "event_id"
    tasks ||--o{ external_syncs : "task_id"
```

### Summary of All 14 Tables (Migrations `0001` – `0004`)

| Table | Migration | Purpose & Key Columns | Key Constraints & Indexes |
| :--- | :--- | :--- | :--- |
| `recordings` | `0001` | Audio queue and AI audit trail (`recorded_at`, `duration_sec`, `audio_path`, `source_device`, `status`, `error_message`, `transcript`, `summary`, `raw_extraction`, `auto_applied_refs`, `token_usage`) | PK `id UUID` (`gen_random_uuid()`); `status` defaults to `'queued'` |
| `people` | `0001` | Personal CRM directory (`display_name`, `aliases TEXT[]`, `relation`, `sentiment SMALLINT`, `sentiment_note`, `metadata JSONB`, `notes`, `embedding vector(768)`, `archived_at`) | `CHECK (sentiment BETWEEN -2 AND 2)`; GIN on `aliases`; HNSW on `embedding` |
| `events` | `0001` | Scheduled appointments (`title`, `description`, `start_at`, `end_at`, `all_day`, `location`, `status`, `source`, `source_recording_id`, `deleted_at`) | FK `source_recording_id` (`ON DELETE SET NULL`); partial `idx_events_range (start_at, end_at)` (`deleted_at IS NULL`) |
| `event_people` | `0001` | N:M join between events and contacts (`event_id`, `person_id`, `role`) | Composite PK `(event_id, person_id)`; `ON DELETE CASCADE` |
| `tasks` | `0001`, `0004` | Action items and lists (`title`, `notes`, `list_group TEXT` default `'general'`, `due_at`, `priority SMALLINT`, `is_completed`, `completed_at`, `person_id`, `source_recording_id`, `embedding vector(768)`, `deleted_at`) | Partial `idx_tasks_open (list_group, is_completed, due_at)` (`deleted_at IS NULL`); HNSW on `embedding` |
| `ideas` | `0001`, `0004` | Ideas with AI critique and next steps (`title`, `summary`, `details`, `ai_critique`, `next_steps JSONB`, `tags TEXT[]`, `status`, `source_recording_id`, `embedding vector(768)`, `deleted_at`) | GIN on `tags` (`idx_ideas_tags`) and `to_tsvector('simple', ...)` (`idx_ideas_fts`); HNSW on `embedding` |
| `records` | `0001`, `0004` | Extensible multi-kind memory (`kind TEXT`, `title`, `summary`, `occurred_on DATE`, `attributes JSONB`, `tags TEXT[]`, `source_recording_id`, `embedding vector(768)`, `deleted_at`) | Partial `(kind, occurred_on DESC)` (`deleted_at IS NULL`); GIN on `attributes` and `'simple'` FTS (`idx_records_fts`); HNSW on `embedding` |
| `record_people` | `0001` | N:M join between records and contacts (`record_id`, `person_id`, `role`) | Composite PK `(record_id, person_id, role)`; `idx_record_people_person(person_id)` |
| `staging_proposals` | `0001`, `0004` | Confirmation queue / Inbox (`recording_id`, `target_table`, `action`, `target_id`, `proposed_data JSONB`, `alerts JSONB`, `status`) | FK `recording_id` (`ON DELETE CASCADE`); `idx_staging_pending (recording_id, status)` |
| `external_syncs` | `0001`, `0002` | External calendar sync mapping (`event_id`, `task_id`, `entity_type`, `provider`, `external_id`, `calendar_id`, `etag`, `last_synced_at`, `sync_status`, `last_error`) | `UNIQUE (provider, external_id)`; `CHECK` XOR on `event_id`/`task_id` (`ck_external_syncs_entity_target`) |
| `sync_states` | `0002` | Incremental calendar `sync_token` cursor (`provider`, `calendar_id`, `sync_token`, `last_pull_at`, `last_error`, `updated_at`) | Composite PK `(provider, calendar_id)` |
| `push_subscriptions` | `0003` | VAPID browser push endpoints (`endpoint`, `p256dh`, `auth`, `device_label`, `user_agent`, `is_active`, `last_sent_at`, `last_error`) | `endpoint` `UNIQUE` |
| `notification_logs` | `0003` | Push delivery audit and deduplication (`dedup_key`, `category`, `title`, `body`, `target_url`, `sent_count`, `failed_count`) | `dedup_key` `UNIQUE`; `idx_notification_logs_created` |
| `app_settings` | `0004` | Server-persisted UI, language, and navigation preferences (`key TEXT PK`, `value JSONB`, `updated_at`) | `BEFORE UPDATE` trigger `trg_app_settings_set_updated_at` |

---

## Extending and Modifying M.I.M.I.R.

M.I.M.I.R. separates ORM models (`backend/app/models/`), Pydantic/Gemini contracts (`backend/app/schemas/`), and SQL migrations (`backend/alembic/versions/`) instead of relying on dynamic EAV tables. This keeps structured JSON outputs from Gemini predictable and validates both AI extractions and REST payloads strictly.

### Level 1 — New Categories or Lists Without Database Migrations

Columns like `records.kind`, `records.attributes` (`JSONB` + GIN index), `people.metadata` (`JSONB`), and `tasks.list_group` (`TEXT`) require no `ALTER TABLE`:

- **Add a new `records` kind** (currently `gift_given`, `gift_idea`, `rant`, `fact`, `preference`, `note`):
  1. Add the value to `RecordKind` in `backend/app/schemas/pipeline.py` (and extend structured JSONB attribute helpers if needed).
  2. Document extraction/routing rules in `build_step1_system_prompt()` and `build_step2_system_prompt()` in `backend/app/services/gemini_client.py`.
  3. Update `record_attributes_from_decision()` and `_build_embedding_inputs()` in `backend/app/services/pipeline.py`.
  4. Update filters, forms, and translations in `frontend/src/components/RecordCard.tsx`, `RecordModal.tsx`, `DiaryView.tsx`, `InboxView.tsx`, and `frontend/src/i18n/`.
- **Add a new task `list_group`** (currently `groceries`, `home`, `work`, `general`):
  1. Add the value to `ListGroup` in `backend/app/schemas/pipeline.py` and `backend/app/schemas/task.py` (and `backend/app/services/i18n.py` if adding aliases).
  2. Update `build_step1_system_prompt()` in `backend/app/services/gemini_client.py`.
  3. Update `ListGroup` in `frontend/src/types/api.ts`, `TasksView.tsx`, and translation keys in `frontend/src/i18n/`.

### Level 2 — Adding or Altering Columns on Existing Tables

1. Update the SQLAlchemy model in `backend/app/models/<entity>.py`.
2. Create a new reversible Alembic migration in `backend/alembic/versions/0005_...` implementing both `upgrade()` and `downgrade()`.
3. Update Pydantic schemas in `backend/app/schemas/` (and `pipeline.py` if populated by voice extractions).
4. Propagate changes across `backend/app/services/`, `backend/app/routers/staging.py`, the entity router, `frontend/src/`, and `mcp_server/server.py`.

### Level 3 — Adding a New Table/Entity

1. Create `backend/app/models/<entity>.py` inheriting from `Base` and export it in `backend/app/models/__init__.py`.
2. Write the migration (`CREATE TABLE`, indexes, optional `set_updated_at()` trigger).
3. Wire AI extraction (`schemas/pipeline.py`, `gemini_client.py`, `pipeline.py`, `context_lookup.py`, `routers/staging.py`), REST endpoints (`routers/<entity>.py`, registered in `main.py`), frontend views, and MCP tools.

### Safe Alembic Workflow

- Always back up PostgreSQL first with [`scripts/backup_db.sh`](scripts/backup_db.sh) (or [`scripts/backup_db.ps1`](scripts/backup_db.ps1)).
- Never edit previously applied migrations (`0001`–`0004`) retroactively; always create a new incremental revision.
- On container startup, `api` automatically runs `alembic upgrade head`, so always verify the full cycle locally against `mimir_test` before deploying:

```bash
alembic current
alembic upgrade head
alembic downgrade -1
alembic upgrade head
pytest
```

---

## Setup and Production Deployment (Raspberry Pi 4)

### 1. Environment Configuration

Copy the template file and populate real credentials in `.env` (excluded from Git and Docker images):

```bash
cp .env.example .env
```

Minimum required settings in `.env`:

- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and matching `DATABASE_URL`
- `AUTH_SECRET_KEY`: 64-char hex secret for JWT signing (`python -c "import secrets; print(secrets.token_hex(32))"`)
- `AUTH_PASSWORD_HASH`: Argon2id hash for the web login screen (recommended over plaintext `AUTH_PASSWORD` in production)
- `GEMINI_API_KEY`: Google Gemini Paid Tier API key
- `APP_LANGUAGE`: Backend bootstrap default language (`en` by default; UI selection overrides and persists this in `app_settings`)

### 2. Build and Start the Stack

```bash
docker compose up -d --build
```

Once `api` is running, generate your Argon2id password hash and VAPID push keys if needed:

```bash
docker compose exec api python -m app.auth hash-password
docker compose exec api python -m app.services.web_push generate-vapid
```

Update `AUTH_PASSWORD_HASH`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, clear `AUTH_PASSWORD`, set `AUTH_COOKIE_SECURE=true` (when behind HTTPS), and restart:

```bash
docker compose up -d
docker compose ps
curl http://127.0.0.1:8000/health
```

### 3. Private HTTPS via Tailscale

`docker-compose.yml` binds the API exclusively to `127.0.0.1:${API_PORT:-8000}:8000`. On your Raspberry Pi 4, expose it privately to your tailnet with automatic TLS:

```bash
tailscale serve --bg 8000
```

Add your tailnet HTTPS URL (e.g. `https://<node>.<tailnet>.ts.net`) to `CORS_ORIGINS` in `.env`.

### 4. Optional Google Calendar & Web Push

- **Google Calendar**: Place your Service Account JSON key inside `./secrets/google-calendar-sa.json`, share your target Google Calendar with the service account `client_email` (make-changes permission), set `GOOGLE_CALENDAR_ENABLED=true`, and set `GOOGLE_CALENDAR_ID=<your-calendar-id>` (never `"primary"`).
- **Web Push**: Set `WEB_PUSH_ENABLED=true` along with your VAPID keys and `VAPID_SUBJECT` (e.g. `mailto:you@example.com`), then enable notifications per device inside **Search & System**.

### 5. Database Backups & Restore

- [`scripts/backup_db.sh`](scripts/backup_db.sh): Dumps PostgreSQL via `docker compose exec` into `.sql.gz` and rotates archives older than `BACKUP_RETENTION_DAYS` (default `30`).
- [`scripts/backup_db.ps1`](scripts/backup_db.ps1): Windows PowerShell equivalent.
- [`scripts/restore_db.sh`](scripts/restore_db.sh): Restores a `.sql.gz` backup into the active database.

### 6. MCP Server

To connect MCP-compatible AI assistants to M.I.M.I.R., see [`mcp_server/README.md`](mcp_server/README.md).

---

## Local Development and Testing

### Frontend (`frontend/`)

```bash
cd frontend
npm ci
npm run dev        # Local Vite dev server
npm run typecheck  # TypeScript type validation
npm run build      # Production static bundle (copied into Docker image during compose build)
```

### Backend (`backend/`)

With PostgreSQL reachable and `backend/requirements.txt` installed (or inside the running `api` container):

```bash
cd backend
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Run the worker in a second terminal for local audio processing:

```bash
cd backend
python -m app.worker
```

Run the backend test suite (creates/resets `mimir_test`):

```bash
docker compose exec -T api pytest -v
```

---

## Security and Privacy

- **Zero Tracked Secrets**: `.env`, `./secrets`, and `./data` remain strictly excluded in `.gitignore` and `.dockerignore`.
- **Read-Only Secret Mounts**: `./secrets` is mounted as `/run/secrets:ro` inside containers.
- **Argon2id + Signed HttpOnly Sessions**: Passwords are verified with Argon2id and authenticated via `AUTH_SECRET_KEY`-signed JWT cookies (`SameSite=Lax`, `HttpOnly`).
- **Local-Only Host Binding**: Services never bind directly to public interfaces; remote phone and laptop access goes through your encrypted Tailscale tailnet.

---

## License

This project is released under the **MIT License**. See [LICENSE](LICENSE) for the full text.
