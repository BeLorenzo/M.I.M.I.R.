# M.I.M.I.R.

**Modular Intelligent Memory, Intent & Recall** — Assistente vocale, Personal CRM e agenda self-hosted progettato per funzionare in autonomia su Raspberry Pi 4 (o qualsiasi host Docker) dietro VPN privata.

M.I.M.I.R. trasforma note vocali rapide in dati strutturati e ricercabili: trascrive l'audio, riconosce persone, impegni, task e idee, gestisce i casi ambigui in una coda di conferma, sincronizza Google Calendar e rende consultabile tutta la memoria personale sia tramite Progressive Web App (PWA) mobile-first che tramite server MCP (Model Context Protocol).

---

## Indice

- [Funzionalità Principali](#funzionalità-principali)
- [Architettura e Stack](#architettura-e-stack)
- [Struttura del Repository](#struttura-del-repository)
- [Schema del Database](#schema-del-database)
- [Estensione e Personalizzazione del Database](#estensione-e-personalizzazione-del-database)
- [Avvio Rapido con Docker Compose](#avvio-rapido-con-docker-compose)
- [Configurazione Produzione (Raspberry Pi 4)](#configurazione-produzione-raspberry-pi-4)
- [Sviluppo Locale e Test](#sviluppo-locale-e-test)
- [Sicurezza e Privacy](#sicurezza-e-privacy)

---

## Funzionalità Principali

- **Cattura Vocale & Coda Offline (PWA)**: installabile su smartphone, supporta sia la registrazione diretta in app sia la ricezione di file audio dal menu di sistema Android tramite Web Share Target (`/share-target`). Se il server domestico è offline o non raggiungibile, il Service Worker accoda l'audio in locale (`IndexedDB`) e lo sincronizza automaticamente al ritorno della connessione.
- **Pipeline AI Asincrona a Due Stadi**: un worker dedicato elabora le registrazioni tramite Google Gemini API (`google-genai`), eseguendo prima la trascrizione (arricchita dal contesto dei contatti noti in rubrica) e poi l'estrazione semantica strutturata con livelli di reasoning configurabili.
- **Smistamento Intelligente & Inbox di Conferma (`Staging`)**: eventi, task, note relazionali, idee e appunti generali vengono instradati nelle rispettive viste. In presenza di ambiguità o omonimie, l'elemento viene parcheggiato in Inbox per l'approvazione, la modifica o il merge manuale.
- **Personal CRM, Agenda, Task, Idee e Archivio**: gestione completa di rubrica contatti (con alias, note storiche e collegamenti alle registrazioni), calendario cronologico, liste operative, raccolta idee e archivio record con ricerca full-text e semantica vettoriale tramite `pgvector`.
- **Integrazione Google Calendar**: sincronizzazione opzionale basata su Service Account Google montato in sola lettura nel container.
- **Notifiche Web Push (VAPID)**: avvisi push asincroni configurabili via chiavi VAPID standard.
- **Server MCP Dedicato**: espone 10 tool pronti per assistenti AI in [`mcp_server/README.md`](mcp_server/README.md) (`mimir_get_overview`, `mimir_get_tasks`, `mimir_get_agenda`, `mimir_get_person`, `mimir_search`, `mimir_get_ideas`, `mimir_get_records`, `mimir_get_inbox`, `mimir_add_task`, `mimir_complete_task`).

---

## Architettura e Stack

L'intero sistema gira in tre container separati con limiti di memoria calibrati per rimanere entro circa 1 GB di RAM complessiva su Raspberry Pi 4:

```mermaid
flowchart LR
    PWA["PWA Client (React 19 + Service Worker / IndexedDB)"] -->|HTTPS via Tailscale| API["FastAPI API + SPA Static (256 MB)"]
    MCP["Client MCP (STDIO)"] -->|HTTP / Tailscale| API
    API -->|asyncpg + SQLAlchemy| DB["PostgreSQL 17 + pgvector (512 MB)"]
    Worker["Async Worker (256 MB)"] -->|Polling & Stato| DB
    Worker -->|Audio Storage| Vol["Volume Audio Locale"]
    Worker -->|Trascrizione & Analisi| Gemini["Google Gemini API"]
    Worker -.->|Sync Opzionale| GCal["Google Calendar API"]
    Worker -.->|VAPID Push| Push["Web Push Endpoints"]
```

| Componente | Tecnologia | Ruolo | Limite RAM (Compose) |
| :--- | :--- | :--- | :--- |
| `db` | PostgreSQL 17 + `pgvector` | Persistenza relazionale e indici vettoriali | 512 MB (`shared_buffers=128MB`) |
| `api` | Python 3.12, FastAPI, Uvicorn, Alembic, React 19 + Vite 6 + Tailwind v4 | API REST (`/api/*`), autenticazione JWT/Argon2id e serving statico SPA (`/app/static`) | 256 MB |
| `worker` | Python 3.12, `ffmpeg`, `google-genai`, `pywebpush`, `google-auth` | Elaborazione code audio, trascrizione/estrazione AI, sync Calendar e invio Web Push | 256 MB |
| `mcp_server` | Python (`mcp_server/server.py`) | Bridge locale STDIO verso l'API M.I.M.I.R. per agenti AI | Processo client |

---

## Struttura del Repository

```text
.
├── backend/
│   ├── alembic/              # Ambiente Alembic e migrazioni PostgreSQL/pgvector (0001..0003)
│   ├── app/
│   │   ├── models/           # Modelli SQLAlchemy (9 moduli per le 13 tabelle DB)
│   │   ├── routers/          # Router FastAPI (auth, recordings, tasks, events, people, ideas, records, staging, calendar, notifications, dashboard, health)
│   │   ├── schemas/          # Schemi Pydantic REST e payload strutturati Gemini (Step1/Step2)
│   │   ├── services/         # Logica AI e integrazioni (gemini_client, pipeline, context_lookup, audio, google_calendar, web_push)
│   │   ├── config.py         # Configurazione Pydantic via variabili ambiente
│   │   ├── database.py       # Engine AsyncIO SQLAlchemy e session factory
│   │   ├── main.py           # Entrypoint FastAPI + static PWA serving
│   │   └── worker.py         # Worker asincrono elaborazione audio, sync Calendar e Web Push
│   ├── Dockerfile            # Multi-stage build (frontend Vite + Python 3.12 + ffmpeg)
│   └── requirements.txt
├── frontend/
│   ├── public/               # manifest.webmanifest, Service Worker (sw.js), icone PWA
│   ├── src/                  # Componenti React 19, temi locali (@fontsource/*), hook React Query
│   └── package.json
├── mcp_server/               # Server MCP (10 tool) e guida di configurazione dedicata
├── scripts/                  # Script backup/restore PostgreSQL (backup_db.sh, backup_db.ps1, restore_db.sh)
├── .dockerignore             # Esclude .git, .env, secrets/, data/, node_modules e cache build
├── .env.example              # Template completo delle variabili d'ambiente
└── docker-compose.yml        # Orchestrazione db, api e worker
```

---

## Schema del Database

Il database gira su **PostgreSQL 17** (`pgvector/pgvector:pg17`) con estensioni `vector` (indici HNSW `vector_cosine_ops` a 768 dimensioni per ricerca semantica su `people`, `tasks`, `ideas` e `records`) e `pgcrypto` (`gen_random_uuid()`).

Convenzioni comuni dello schema:

- **Trigger `set_updated_at()`**: funzione PL/pgSQL `BEFORE UPDATE` agganciata alle tabelle `people`, `events`, `tasks`, `ideas`, `records`, `sync_states` e `push_subscriptions`.
- **Soft-delete & Archiviazione**: `events`, `tasks`, `ideas` e `records` usano `deleted_at TIMESTAMPTZ`; `people` usa `archived_at TIMESTAMPTZ`.
- **Full-Text Search italiana**: indici GIN dedicati con `to_tsvector('italian', ...)` su `ideas` (`idx_ideas_fts`) e `records` (`idx_records_fts`).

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

### Dettaglio delle 13 Tabelle (Migrazioni `0001` – `0003`)

| Tabella | Migrazione | Scopo e Colonne Principali | Vincoli e Indici Chiave |
| :--- | :--- | :--- | :--- |
| `recordings` | `0001` | Coda audio e audit pipeline AI (`recorded_at`, `duration_sec`, `audio_path`, `source_device`, `status`, `error_message`, `transcript`, `summary`, `raw_extraction`, `auto_applied_refs`, `token_usage`) | PK `id UUID` (`gen_random_uuid()`); `status` default `'queued'` |
| `people` | `0001` | Rubrica Personal CRM (`display_name`, `aliases TEXT[]`, `relation`, `sentiment SMALLINT`, `sentiment_note`, `metadata JSONB`, `notes`, `embedding vector(768)`, `archived_at`) | `CHECK (sentiment BETWEEN -2 AND 2)`; GIN su `aliases`; HNSW su `embedding` |
| `events` | `0001` | Appuntamenti agenda (`title`, `description`, `start_at`, `end_at`, `all_day`, `location`, `status`, `source`, `source_recording_id`, `deleted_at`) | FK `source_recording_id` (`ON DELETE SET NULL`); indice parziale `idx_events_range (start_at, end_at)` con `deleted_at IS NULL` |
| `event_people` | `0001` | Associazione N:M tra eventi e contatti (`event_id`, `person_id`, `role`) | PK composita `(event_id, person_id)`; `ON DELETE CASCADE` verso `events` e `people` |
| `tasks` | `0001` | Task e liste operative (`title`, `notes`, `list_group TEXT`, `due_at`, `priority SMALLINT`, `is_completed`, `completed_at`, `person_id`, `source_recording_id`, `embedding vector(768)`, `deleted_at`) | Indice parziale `idx_tasks_open (list_group, is_completed, due_at)` con `deleted_at IS NULL`; HNSW su `embedding` |
| `ideas` | `0001` | Raccolta idee con critica AI (`title`, `summary`, `details`, `ai_critique`, `next_steps JSONB`, `tags TEXT[]`, `status`, `source_recording_id`, `embedding vector(768)`, `deleted_at`) | GIN su `tags` (`idx_ideas_tags`) e su `to_tsvector('italian', ...)` (`idx_ideas_fts`); HNSW su `embedding` |
| `records` | `0001` | Memoria estensibile multi-tipo (`kind TEXT`, `title`, `summary`, `occurred_on DATE`, `attributes JSONB`, `tags TEXT[]`, `source_recording_id`, `embedding vector(768)`, `deleted_at`) | Indice parziale `(kind, occurred_on DESC)` con `deleted_at IS NULL`; GIN su `attributes` e FTS italiano; HNSW su `embedding` |
| `record_people` | `0001` | Associazione N:M tra record e persone con ruolo (`record_id`, `person_id`, `role`) | PK composita `(record_id, person_id, role)`; indice `idx_record_people_person(person_id)` |
| `staging_proposals` | `0001` | Coda di conferma / Inbox (`recording_id`, `target_table`, `action`, `target_id`, `proposed_data JSONB`, `alerts JSONB`, `status`) | FK `recording_id` (`ON DELETE CASCADE`); indice `idx_staging_pending (recording_id, status)` |
| `external_syncs` | `0001`, `0002` | Stato sync esterno verso provider calendario (`event_id`, `task_id`, `entity_type`, `provider`, `external_id`, `calendar_id`, `etag`, `last_synced_at`, `sync_status`, `last_error`) | `UNIQUE (provider, external_id)`; `CHECK` XOR tra `event_id` e `task_id` (`ck_external_syncs_entity_target`); indici univoci parziali per `event_id` e `task_id`; indice `(provider, sync_status)` |
| `sync_states` | `0002` | Cursore incrementale `sync_token` per pull calendario (`provider`, `calendar_id`, `sync_token`, `last_pull_at`, `last_error`, `updated_at`) | PK composita `(provider, calendar_id)` |
| `push_subscriptions` | `0003` | Sottoscrizioni browser Web Push VAPID (`endpoint`, `p256dh`, `auth`, `device_label`, `user_agent`, `is_active`, `last_sent_at`, `last_error`) | `endpoint` `UNIQUE` |
| `notification_logs` | `0003` | Audit e deduplica notifiche push inviate (`dedup_key`, `category`, `title`, `body`, `target_url`, `sent_count`, `failed_count`) | `dedup_key` `UNIQUE`; indice `created_at DESC` (`idx_notification_logs_created`) |

---

## Estensione e Personalizzazione del Database

M.I.M.I.R. separa in modo netto i modelli SQLAlchemy (`backend/app/models/`), gli schemi Pydantic/AI (`backend/app/schemas/`) e le migrazioni (`backend/alembic/versions/`), invece di introdurre astrazioni dinamiche o tabelle EAV a runtime. Questa scelta mantiene affidabile l'output strutturato JSON di Gemini (`Step1Extraction` / `Step2Decision`) e preserva la sicurezza di validazione su input AI ed endpoint HTTP.

A seconda dell'intervento che ti serve, ci sono tre livelli di modifica:

### Livello 1 — Nuove categorie o liste senza migrazioni DB

Lo schema prevede già colonne `TEXT` libere (senza `ENUM` rigidi in PostgreSQL) e campi `JSONB` indicizzati:

- **Aggiungere un nuovo tipo di `records`** (`RecordKind`, oggi `gift_given`, `gift_idea`, `rant`, `fact`, `preference`, `note`), sfruttando `records.kind` e `records.attributes` (`JSONB` + indice GIN `idx_records_attributes`):
  1. `backend/app/schemas/pipeline.py`: aggiungi il nuovo valore a `RecordKind` e, se servono campi strutturati dedicati, definisci il relativo modello Pydantic in `ExtractedRecord` e `RecordRoutingDecision`.
  2. `backend/app/services/gemini_client.py`: descrivi il nuovo `kind` in `STEP1_SYSTEM_PROMPT` e le eventuali regole di alert/routing in `STEP2_SYSTEM_PROMPT`.
  3. `backend/app/services/pipeline.py`: aggiorna `record_attributes_from_decision()` e `_build_embedding_inputs()` se i nuovi attributi JSONB devono entrare nei testi usati per l'embedding.
  4. Frontend: aggiorna filtri, form e card in `frontend/src/components/RecordCard.tsx`, `frontend/src/components/RecordModal.tsx`, `frontend/src/views/DiaryView.tsx` e `frontend/src/views/InboxView.tsx`.
- **Aggiungere una nuova lista operativa ai `tasks`** (`ListGroup`, oggi `spesa`, `casa`, `lavoro`, `generale`, salvate in `tasks.list_group TEXT`):
  1. `backend/app/schemas/pipeline.py` e `backend/app/schemas/task.py`: aggiungi il valore a `ListGroup`.
  2. `backend/app/services/gemini_client.py`: aggiorna l'elenco ammissibile in `STEP1_SYSTEM_PROMPT`.
  3. Frontend: aggiorna `ListGroup` in `frontend/src/types/api.ts` e `QUICK_GROUP_OPTIONS` in `frontend/src/views/TasksView.tsx`.
- **Metadati extra sui contatti**: usa direttamente `people.metadata` (`JSONB`) senza alterare la tabella `people`.

### Livello 2 — Aggiungere o modificare colonne su tabelle esistenti

1. **`backend/app/models/<entita>.py`**: aggiungi o modifica il campo `Mapped[...]` e gli eventuali indici o `CheckConstraint` in `__table_args__`.
2. **`backend/alembic/versions/`**: genera una nuova migrazione (`0004_...`) con `ALTER TABLE` reversibile sia in `upgrade()` che in `downgrade()`.
3. **`backend/app/schemas/`**: aggiorna i contratti API (`<entita>.py`: `*Create`, `*Update`, `*Out.from_model`) e, se il campo viene estratto dall'audio, `backend/app/schemas/pipeline.py`.
4. **`backend/app/services/` e `backend/app/routers/`**: propaga il campo in `gemini_client.py`, `pipeline.py`, `routers/staging.py` (conferma da Inbox) e nel router CRUD `routers/<entita>.py`.
5. **Frontend & MCP**: aggiorna `frontend/src/types/api.ts`, le viste/modali interessate e, se necessario, gli endpoint/tool in `mcp_server/server.py`.

### Livello 3 — Aggiungere una nuova tabella/entità da zero

1. **Modello ORM**: crea `backend/app/models/<nuova_entita>.py` ereditando da `Base` ed esporta la classe in `backend/app/models/__init__.py` (letto automaticamente da `backend/alembic/env.py` via `Base.metadata`).
2. **Migrazione Alembic**: aggiungi `CREATE TABLE`, eventuali indici B-Tree/GIN/HNSW (`vector(768)`) e, se presente `updated_at`, il trigger `trg_<tabella>_set_updated_at` che richiama `set_updated_at()`.
3. **Pipeline AI & Inbox**: se la nuova entità deve essere alimentata dalle note vocali, estendi `Step1Extraction` e `Step2Decision` in `backend/app/schemas/pipeline.py`, aggiorna i prompt in `backend/app/services/gemini_client.py`, aggiungi i controlli deterministici in `enforce_routing_guardrails()` e le funzioni di commit/staging in `backend/app/services/pipeline.py`, aggiorna `backend/app/services/context_lookup.py` e aggiungi la tabella a `_TABLE_APPLY_ORDER` e al gestore di approvazione in `backend/app/routers/staging.py`.
4. **Router API & Ricerca**: crea `backend/app/routers/<nuova_entita>.py` (protetto con `dependencies=[Depends(require_auth)]`), registralo in `backend/app/main.py` e, se rilevante, includilo in `global_search()` dentro `backend/app/routers/dashboard.py`.
5. **Frontend & MCP**: aggiungi tipi e chiamate in `frontend/src/types/api.ts` e `frontend/src/lib/api.ts`, la relativa vista in `frontend/src/views/`, e l'eventuale tool in `mcp_server/server.py`.

### Gestione sicura delle migrazioni Alembic

- **Backup prima di toccare il DB**: prima di applicare qualsiasi cambio schema su un'istanza attiva, esegui sempre un backup completo con [`scripts/backup_db.sh`](scripts/backup_db.sh) (o [`scripts/backup_db.ps1`](scripts/backup_db.ps1)).
- **Migrazioni immutabili**: non modificare mai retroattivamente `0001`, `0002` o `0003` su ambienti già avviati; crea sempre una nuova revisione incrementale.
- **Avvio container**: all'avvio di produzione il servizio `api` esegue automaticamente `alembic upgrade head`, quindi verifica sempre ogni nuova migrazione in locale prima del rebuild.

Comandi principali (dalla directory `backend/` con `DATABASE_URL` configurato):

```bash
alembic current                        # Revisione attualmente applicata al database
alembic history                        # Storico completo delle migrazioni
alembic revision -m "descrizione"      # Crea una nuova migrazione in backend/alembic/versions/
alembic upgrade head                   # Applica tutte le migrazioni pendenti
alembic downgrade -1                   # Annulla l'ultima migrazione (da testare in locale)
```

Prima di deployare su produzione, testa sempre in locale il ciclo completo `alembic upgrade head` -> `alembic downgrade -1` -> `alembic upgrade head` e lancia `pytest` in `backend/`.

---

## Avvio Rapido con Docker Compose

### Prerequisiti

- Docker e Docker Compose v2
- Una chiave Google Gemini API (`GEMINI_API_KEY`) — consigliato il tier a pagamento per garantire elaborazione audio ad alta affidabilità e policy dati dedicata

### 1. Configura le variabili d'ambiente

Copia il file di esempio nella root del progetto e compila i segreti reali in `.env` (il file `.env` è escluso da Git e dalle immagini Docker):

```bash
cp .env.example .env
```

Parametri minimi obbligatori da valorizzare in `.env`:

- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` (e corrispondente `DATABASE_URL` coerente)
- `AUTH_SECRET_KEY`: chiave casuale ad alta entropia per la firma JWT (es. generabile con `python -c "import secrets; print(secrets.token_urlsafe(32))"`)
- `AUTH_PASSWORD_HASH`: hash Argon2id della password di accesso alla dashboard web
- `GEMINI_API_KEY`: chiave API Google Gemini

### 2. Avvia lo stack

```bash
docker compose up -d --build
```

All'avvio, il servizio `api` esegue automaticamente `alembic upgrade head` prima di aprire la porta applicativa su `127.0.0.1:8000` (personalizzabile via `API_PORT`).

### 3. Verifica lo stato dei servizi

```bash
docker compose ps
curl http://127.0.0.1:8000/health
```

---

## Configurazione Produzione (Raspberry Pi 4)

### Esposizione privata via Tailscale HTTPS

Per sicurezza, `docker-compose.yml` lega la porta HTTP del container `api` esclusivamente su `127.0.0.1:${API_PORT:-8000}:8000`. Su Raspberry Pi 4 è sufficiente esporre l'istanza verso la propria tailnet con certificato TLS automatico (necessario anche per il funzionamento completo di Service Worker, PWA installabile e notifiche Web Push):

```bash
tailscale serve --bg 8000
```

Ricorda di impostare `CORS_ORIGINS` nel `.env` con l'URL HTTPS assegnato al nodo sulla tailnet (oltre agli eventuali origin locali di sviluppo).

### Google Calendar (Service Account)

1. Crea una cartella `./secrets` (già esclusa da `.gitignore` e `.dockerignore`) e salva il file JSON delle credenziali del Service Account Google al percorso indicato dal mount (es. `./secrets/google-calendar-sa.json`).
2. Condividi il tuo calendario Google di destinazione con l'indirizzo email `client_email` del Service Account, concedendo i permessi di modifica eventi.
3. Imposta in `.env`:
   - `GOOGLE_CALENDAR_ENABLED=true`
   - `GOOGLE_CALENDAR_SECRETS_DIR=./secrets`
   - `GOOGLE_CALENDAR_CREDENTIALS_PATH=/run/secrets/google-calendar-sa.json`
   - `GOOGLE_CALENDAR_ID=<il-tuo-calendar-id>` (non usare `"primary"`, perché con i Service Account punta al calendario interno del bot anziché a quello personale)

### Web Push (VAPID)

Per abilitare le notifiche push verso browser e smartphone, genera una coppia di chiavi VAPID e imposta in `.env`:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (es. `mailto:admin@example.com`)

### Backup e Ripristino Database

La cartella [`scripts/`](scripts/) contiene gli strumenti di backup e restore automatico di PostgreSQL:

- [`scripts/backup_db.sh`](scripts/backup_db.sh): genera un dump compresso `.sql.gz` tramite `docker compose exec` e ruota automaticamente i backup più vecchi in base a `BACKUP_RETENTION_DAYS` (default 30 giorni). Pensato per esecuzione periodica via `cron` verso disco esterno.
- [`scripts/backup_db.ps1`](scripts/backup_db.ps1): equivalente per ambienti Windows PowerShell.
- [`scripts/restore_db.sh`](scripts/restore_db.sh): ripristina un archivio `.sql.gz` sul database attivo.

### Server MCP

Per collegare assistenti AI compatibili MCP alla memoria di M.I.M.I.R., segui le istruzioni dedicate in [`mcp_server/README.md`](mcp_server/README.md).

---

## Sviluppo Locale e Test

### Frontend (`frontend/`)

```bash
cd frontend
npm ci
npm run dev        # Avvio server Vite locale
npm run typecheck  # Verifica TypeScript
npm run build      # Build di produzione
```

### Backend (`backend/`)

Con database PostgreSQL locale raggiungibile e dipendenze installate da `backend/requirements.txt`:

```bash
cd backend
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

In un secondo terminale, per elaborare la coda audio in locale:

```bash
cd backend
python -m app.worker
```

Esecuzione test backend:

```bash
cd backend
pytest
```

---

## Sicurezza e Privacy

- **Zero segreti tracciati**: credenziali reali, chiavi API, token VAPID, file JSON di Service Account e dati audio/database restano confinati in `.env`, `./secrets` e `./data`, tutti esclusi da `.gitignore` e `.dockerignore`.
- **Mount in sola lettura**: la directory `./secrets` viene montata in `/run/secrets:ro` all'interno dei container applicativi.
- **Autenticazione robusta**: password verificata tramite Argon2id e sessioni basate su token JWT firmati con `AUTH_SECRET_KEY`.
- **Superficie di rete minimale**: nessun servizio è esposto pubblicamente su Internet; il binding di default è limitato a `127.0.0.1` e l'accesso remoto è pensato per passare esclusivamente attraverso tunnel cifrato Tailscale.
