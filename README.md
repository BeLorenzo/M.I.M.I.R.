# M.I.M.I.R.

**Modular Intelligent Memory, Intent & Recall** — Assistente vocale, Personal CRM e agenda self-hosted progettato per funzionare in autonomia su Raspberry Pi 4 (o qualsiasi host Docker) dietro VPN privata.

M.I.M.I.R. trasforma note vocali rapide in dati strutturati e ricercabili: trascrive l'audio, riconosce persone, impegni, task e idee, gestisce i casi ambigui in una coda di conferma, sincronizza Google Calendar e rende consultabile tutta la memoria personale sia tramite Progressive Web App (PWA) mobile-first che tramite server MCP (Model Context Protocol).

---

## Indice

- [Funzionalità Principali](#funzionalità-principali)
- [Architettura e Stack](#architettura-e-stack)
- [Struttura del Repository](#struttura-del-repository)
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
│   ├── alembic/              # Migrazioni database PostgreSQL/pgvector
│   ├── app/
│   │   ├── routers/          # Router FastAPI (auth, recordings, tasks, events, people, ideas, records, staging, calendar, notifications, dashboard, health)
│   │   ├── config.py         # Configurazione Pydantic via variabili ambiente
│   │   ├── main.py           # Entrypoint FastAPI + static PWA serving
│   │   └── worker.py         # Worker asincrono elaborazione audio & sync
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
