# M.I.M.I.R. — Memory, Ideas, Meetings & Interpersonal Records
*Architettura e Piano Implementativo — Assistente Vocale & Personal CRM*

> **Obiettivo:** Avere un unico hub personale dove buttare dentro vocali anche lunghi e caotici, farli analizzare nativamente da Gemini con cross-check sulla tua memoria storica, salvare in automatico le cose semplici (con Undo immediato), fermare in Inbox di revisione solo appuntamenti/persone/alert (*"hai già regalato quel profumo a tua madre l'anno scorso"*), gestire tutto anche a mano e sincronizzare gli impegni con Google Calendar.
>
> **Infrastruttura:** Tutto self-hosted sul tuo **Raspberry Pi 4** (OS su SSD + 2 HDD, ~2 GB RAM liberi) esposto in privato tramite **Tailscale** (zero porte aperte, zero conflitti VPN sul Pixel 6a).

---

## 1. Decisioni Architetturali Consolidate

### 1.1 Strategia Registratore Pragmatica (Zero Telegram, zero over-engineering subito)
* **Oggi (Pixel 6a + PC/Portatile):** **PWA in React + TypeScript + Tailwind CSS (Vite)** installabile sulla home Android con **Web Share Target API** (`manifest.json` configurato per ricevere file `audio/*`).
  * **Flusso su Pixel 6a:** registri comodamente col **Registratore nativo di Google** (che gestisce già pausa/riprendi, interruzione automatica su telefonate, schermo spento e non perde un secondo) → fai *Condividi → Tua App* (2 tap) e parte la pipeline.
  * **Dentro la PWA:** hai comunque un tasto **REC web** (`MediaRecorder`) comodo per vocali rapidi dal PC/portatile e per caricare file audio a mano.
* **Domani (Fase 5 opzionale — quando cambierai telefono non-Pixel):** la stessa identica UI React viene impacchettata in APK tramite **Capacitor + piccolo plugin Kotlin nativo (~200 righe)** (`VoiceChunkRecorder` a segmenti AAC `.m4a`, auto-pausa su chiamata via `AudioFocus`/`TelephonyCallback`, auto-pausa su uscita app via `ProcessLifecycleOwner`). Nessun lavoro buttato, ma eviti di bloccarti per settimane prima di avere il cervello dell'app funzionante in mano.

### 1.2 Semaforo "Casa Online / Offline" & Resilienza
* **Indicatore sempre visibile nell'header dell'app:** all'apertura (e ogni 30s) la PWA fa un ping veloce a `/health` sul Raspberry.
  * **Verde (`Raspberry Online`):** puoi registrare/inviare subito.
  * **Rosso (`Casa Offline — luce o fibra giù`):** lo sai all'istante prima ancora di metterti a registrare un vocale di 10 minuti, oppure l'eventuale file già registrato resta nella coda locale del telefono (`IndexedDB`) e parte quando torna connessione.

### 1.3 Server su Raspberry Pi 4 (convivenza sicura con Jellyfin & Pi-hole)
Hai un **Pi 4 (≥4 GB RAM)** con OS su **SSD** e **2 HDD**, di cui ~2 GB usati da Jellyfin, Pi-hole e altro (~2 GB liberi). Lo stack è leggero ma va blindato per non mandare mai in swap/OOM i servizi esistenti:

| Componente | Scelta Tecnica | Budget RAM (`mem_limit`) & Note |
| :--- | :--- | :--- |
| **Backend API** | **Python 3.12 + FastAPI + Pydantic v2** | ~250 MB. Orchestrazione AI, auth, CRUD manuale, Google Calendar. |
| **Worker Coda** | **Worker asyncio Python + FFmpeg** | ~250 MB (niente Redis/Celery: legge la tabella `recordings`). Compressione audio in Opus 24 kbps (~10 MB/ora). |
| **Database** | **PostgreSQL 17 + `pgvector`** (`pgvector/pgvector:pg17` ARM64) | `mem_limit: 512m` (`shared_buffers=128MB`, `work_mem=4MB`). Dati su SSD; **archivio audio e backup notturni su uno dei 2 HDD**. |
| **Accesso Remoto** | **Tailscale + `tailscale serve --bg http://localhost:8000`** | Zero porte aperte sul router, **HTTPS automatico** (`https://<pi>.<tailnet>.ts.net`). Verificare in Fase 0 che MagicDNS e Pi-hole non si pestino i piedi. |
| **Sicurezza App** | PIN/Password personale + Session Cookie `HttpOnly` / Bearer Token | Protezione extra applicativa anche dentro la tailnet. |
| **Backup Doppio** | Cron notturno `pg_dump` compresso → **HDD locale + Google Drive cifrato (`rclone`)** | Ripristino istantaneo da HDD + sicurezza off-site sul tuo spazio Google AI Pro. |

> **Nota audio raw:** A differenza di un piano "tutto su browser", avendo **2 HDD** sul Raspberry non sei costretto a buttare i file audio subito dopo l'analisi. Conviene comprimerli in **Opus 24 kbps** sugli HDD (100 ore di vocali = ~1 GB) con eventuale pulizia automatica solo dopo 60–90 giorni.

### 1.4 Motore AI (Gemini API 2026) & Costi
* **Audio nativo (niente Speech-to-Text separato):** Gemini ascolta l'audio direttamente cogliendo parole, sarcasmo, tono e livello di rabbia.
* **SDK Ufficiale:** `google-genai` (Python), **Interactions API** + **Files API** (`files.upload` per audio lunghi + `files.delete` immediato subito dopo l'analisi per non lasciare file sui server Google).
* **Modelli:**
  * **Step 1 (Audio → Estrazione grezza):** `gemini-3.8-flash` (veloce, economico, JSON strutturato).
  * **Step 2 (Cross-check DB, Alert & Smart Routing):** `gemini-4-hydrogen` (ragionamento su conflitti, regali duplicati e ambiguità).
  * **Embeddings:** `gemini-embedding-2` troncato a **768 dimensioni** (Matryoshka) per risparmiare RAM e velocizzare `pgvector` sul Pi 4.
* **Costi & Privacy:** riscatta i **\$10/mese inclusi in Google AI Pro** su Google AI Studio, collega billing + **Budget Alert** (\$3 / \$6 / \$9) e usa **solo il Paid Tier** (zero training sui tuoi audio privati, mai il Free Tier). Costo reale stimato: **\$1–\$4/mese** anche parlandoci tanto.

---

## 2. Architettura Complessiva & Doppia Strada di Approvazione

```mermaid
flowchart LR
    subgraph Client["Pixel 6a + Fisso / Portatile (via Tailscale HTTPS)"]
        PIX["Registratore Pixel → Share Target"]
        PWA["PWA React (REC Web + Dashboard + Semaforo Casa)"]
    end

    subgraph Pi["Raspberry Pi 4 (Docker Compose - mem_limit blindati)"]
        API["FastAPI + Auth + Web UI"]
        WRK["Async Worker + FFmpeg"]
        DB[("Postgres 17 + pgvector<br/>(SSD)")]
        HDD[("2 HDD Locali<br/>(Audio Opus + Dump DB)")]
    end

    subgraph Cloud["Servizi Esterni"]
        GEM["Gemini API<br/>(3.8 Flash / 4 Hydrogen / Embedding 2)"]
        GCAL["Google Calendar<br/>(Service Account 2-Way)"]
        GDRV["Google Drive<br/>(rclone Backup Cifrato)"]
    end

    PIX -->|"Condividi Audio"| PWA
    PWA -->|"HTTPS Tailnet"| API
    API <--> DB
    API --> HDD
    WRK <--> DB
    WRK <--> HDD
    WRK -->|"Step 1 + Embeddings + Step 2"| GEM
    API <-->|"Push Approvati / Pull Conflitti"| GCAL
    WRK -.->|"Cron Notturno"| GDRV
```

### Smart Routing (Doppia Strada di Approvazione)
Niente Inbox intasata da approvazioni inutili per *"compra il latte"*, ma zero rischi sui dati delicati:

| Destinazione | Cosa ci finisce | Comportamento UI |
| :--- | :--- | :--- |
| **Auto-Commit Immediato** | Task e liste semplici (spesa/casa), Idee (con critica AI), Note generiche, Sfoghi/Fatti su persona **già certa** e **senza alert** | Entra subito nel DB e compare nel feed **"Appena inseriti"** con tasto **Annulla / Modifica a 1 tap**. |
| **Inbox di Revisione (OK Obbligatorio)** | Tutti gli **Eventi destinati a Google Calendar**, **Persone nuove o ambigue** (*"Marco"* con 2 omonimi), e **qualsiasi elemento con Alert** (regalo duplicato, conflitto orario, idea duplicata) | Resta parcheggiato in `staging_proposals` finché non clicchi **Approva** (o modifichi/scarti). |

---

## 3. Pipeline AI a 2 Passaggi + Spunti Specializzati

### Passaggio 1 — Ascolto & Estrazione (`gemini-3.8-flash`)
Invia l'audio + timestamp corrente (`Europe/Rome`) + **rubrica compatta delle persone esistenti** (`id`, `display_name`, `aliases`, `relation`). Estrae JSON rigoroso con:
* `transcript` (fedele, integrale) e `summary` (2–3 righe).
* **`events`** (appuntamenti con date/ore risolte).
* **`tasks`** (con `list_group`: `spesa` | `casa` | `lavoro` | `generale`, scadenza e persona eventuale).
* **`ideas` (Filtro Anti-Fuffa):** oltre a `title` e `details` a punti elenco, genera sempre **`ai_critique`** (parere schietto e diretto: punti di forza, falle evidenti, fattibilità reale senza adulazione) + **`next_steps`** (2–3 micro-azioni concrete).
* **`records` (inclusi Regali & Modalità `SFOGO`):**
  * `gift_given` / `gift_idea`: destinatario, oggetto, occasione, fascia prezzo/note.
  * **`rant` (Modalità Sfogo — Verbale Lucido):** trasforma un audio pieno di insulti/frustrazione in un **verbale oggettivo e lucido di 1–2 frasi** (*"Accumulo continuo di ritardi non avvisati da parte di..."*), stima dal testo e dal **tono di voce** `anger_level` (`1–5`), rileva se è un problema ricorrente e propone `cool_down_action` (spunto pratico a mente fredda).
  * `fact` / `preference` / `note`: informazioni permanenti su persone o contesti.

### Lookup Locale su Postgres (Costo \$0, < 100 ms)
1. Calcola embedding (`gemini-embedding-2`, 768 dim) per gli elementi estratti.
2. Per ogni persona citata: carica scheda + ultimi 15 record + **top-5 record semanticamente simili** (così *"Chanel N°5"* dell'anno scorso viene beccato quando oggi dici *"profumo"*).
3. Controlla eventuali `rant` passati con quella persona per verificare ricorrenze reali.
4. Per ogni `event`: cerca sovrapposizioni nella finestra `[start_at - 3h, end_at + 3h]` tra eventi app ed eventi importati da Google Calendar.
5. Per ogni `task`/`idea`: cerca top-3 attivi simili per evitare doppioni.

### Passaggio 2 — Cross-Check, Alert & Routing (`gemini-4-hydrogen`)
Riceve Step 1 + contesto estratto dal DB locale:
* Risolve o segnala ambiguità sulle persone (`ambiguous_person`).
* Genera **`alerts`** espliciti: `duplicate_gift`, `calendar_conflict`, `recurring_rant`, `duplicate_item`, `sentiment_update`.
* Decide il routing di ogni item (`auto_commit` vs `needs_review`).

---

## 4. Schema Database Equilibrato (Pilastri Tipizzati + `records` Estensibile)

Niente secchio `JSONB` unico per tutto (che poi fa casino su liste spesa e calendari), ma nemmeno 25 tabelle rigide. **4 pilastri certi** (`people`, `events`, `tasks`, `ideas`) + **`records` estensibile** per regali, sfoghi, fatti e future espansioni (prestiti, spese, libri, ecc.):

```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. REGISTRAZIONI AUDIO (Input grezzo, costi e supporto Undo)
CREATE TABLE recordings (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    duration_sec       INTEGER,
    audio_path         TEXT,                           -- su HDD locale (compresso Opus)
    source_device      TEXT,                           -- 'pixel_share' | 'web_desktop'
    status             TEXT NOT NULL DEFAULT 'queued', -- queued | processing | partial_auto | pending_review | completed | failed
    error_message      TEXT,
    transcript         TEXT,                           -- conservata sempre
    summary            TEXT,
    raw_extraction     JSONB,
    auto_applied_refs  JSONB NOT NULL DEFAULT '[]',    -- riferimenti creati in auto-commit per Undo a 1 tap
    token_usage        JSONB                           -- {input_tokens, output_tokens, cost_usd_est, model}
);

-- 2. PERSONE (Personal CRM)
CREATE TABLE people (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    display_name    TEXT NOT NULL,                  -- es. "Maria Rossi"
    aliases         TEXT[] NOT NULL DEFAULT '{}',   -- es. {"Mamma", "Mia madre"}
    relation        TEXT,                           -- es. "madre", "collega", "amico"
    sentiment       SMALLINT CHECK (sentiment BETWEEN -2 AND 2), -- -2=sul cazzo ... +2=top
    sentiment_note  TEXT,
    metadata        JSONB NOT NULL DEFAULT '{}',    -- {"birthday": "1964-05-12", "phone": "..."}
    notes           TEXT,
    embedding       vector(768),
    archived_at     TIMESTAMPTZ
);

CREATE INDEX idx_people_aliases ON people USING GIN(aliases);
CREATE INDEX idx_people_embedding ON people USING hnsw (embedding vector_cosine_ops);

-- 3. EVENTI / CALENDARIO (Sempre confermati prima del push su Google Calendar)
CREATE TABLE events (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    title               TEXT NOT NULL,
    description         TEXT,
    start_at            TIMESTAMPTZ NOT NULL,
    end_at              TIMESTAMPTZ NOT NULL,
    all_day             BOOLEAN NOT NULL DEFAULT false,
    location            TEXT,
    status              TEXT NOT NULL DEFAULT 'confirmed', -- confirmed | cancelled
    source              TEXT NOT NULL DEFAULT 'app',       -- app | google_calendar
    source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
    deleted_at          TIMESTAMPTZ
);

CREATE INDEX idx_events_range ON events(start_at, end_at) WHERE deleted_at IS NULL;

CREATE TABLE event_people (
    event_id    UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id   UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    role        TEXT NOT NULL DEFAULT 'participant',
    PRIMARY KEY (event_id, person_id)
);

-- 4. TASK & LISTE (Spesa, Casa, Lavoro, Azioni)
CREATE TABLE tasks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    title               TEXT NOT NULL,
    notes               TEXT,
    list_group          TEXT NOT NULL DEFAULT 'generale', -- spesa | casa | lavoro | generale
    due_at              TIMESTAMPTZ,
    priority            SMALLINT NOT NULL DEFAULT 0,      -- 0=normale, 1=media, 2=alta
    is_completed        BOOLEAN NOT NULL DEFAULT false,
    completed_at        TIMESTAMPTZ,
    person_id           UUID REFERENCES people(id) ON DELETE SET NULL,
    source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
    embedding           vector(768),
    deleted_at          TIMESTAMPTZ
);

CREATE INDEX idx_tasks_open ON tasks(list_group, is_completed, due_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_embedding ON tasks USING hnsw (embedding vector_cosine_ops);

-- 5. IDEE (Con filtro critico anti-fuffa integrato)
CREATE TABLE ideas (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    title               TEXT NOT NULL,
    summary             TEXT,
    details             TEXT,
    ai_critique         TEXT,                           -- valutazione critica schietta (forze/falle/fattibilità)
    next_steps          JSONB NOT NULL DEFAULT '[]',    -- ["micro-azione 1", "micro-azione 2"]
    tags                TEXT[] NOT NULL DEFAULT '{}',
    status              TEXT NOT NULL DEFAULT 'active', -- active | parked | done | dropped
    source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
    embedding           vector(768),
    deleted_at          TIMESTAMPTZ
);

CREATE INDEX idx_ideas_tags ON ideas USING GIN(tags);
CREATE INDEX idx_ideas_embedding ON ideas USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_ideas_fts ON ideas USING GIN(
    to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(details, ''))
);

-- 6. RECORDS ESTENSIBILE (Regali, Sfoghi, Fatti su persone e moduli futuri senza migrazioni)
CREATE TABLE records (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    kind                TEXT NOT NULL,                  -- gift_given | gift_idea | rant | fact | preference | note
                                                        -- (futuri: loan | expense | book | medical ...)
    title               TEXT NOT NULL,
    summary             TEXT,                           -- per rant: verbale lucido e oggettivo
    occurred_on         DATE,                           -- es. data reale del regalo passato o dell'episodio
    attributes          JSONB NOT NULL DEFAULT '{}',    -- rant: {"anger_level":4,"is_recurring":true,"cool_down_action":"..."}
                                                        -- gift: {"item":"Chanel N5","occasion":"Compleanno","price":90}
    tags                TEXT[] NOT NULL DEFAULT '{}',
    source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
    embedding           vector(768),
    deleted_at          TIMESTAMPTZ
);

CREATE INDEX idx_records_kind ON records(kind, occurred_on DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_records_attributes ON records USING GIN(attributes);
CREATE INDEX idx_records_embedding ON records USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_records_fts ON records USING GIN(
    to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, ''))
);

CREATE TABLE record_people (
    record_id   UUID NOT NULL REFERENCES records(id) ON DELETE CASCADE,
    person_id   UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    role        TEXT NOT NULL DEFAULT 'subject',        -- recipient | subject | mentioned | giver
    PRIMARY KEY (record_id, person_id, role)
);

CREATE INDEX idx_record_people_person ON record_people(person_id);

-- 7. INBOX DI REVISIONE (Solo per Calendar, Persone nuove/ambigue e Alert)
CREATE TABLE staging_proposals (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    recording_id    UUID NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    target_table    TEXT NOT NULL,                  -- events | people | tasks | ideas | records
    action          TEXT NOT NULL,                  -- create | update | merge_person
    target_id       UUID,
    proposed_data   JSONB NOT NULL,
    alerts          JSONB NOT NULL DEFAULT '[]',    -- [{"severity":"warning","type":"duplicate_gift","message":"..."}]
    status          TEXT NOT NULL DEFAULT 'pending' -- pending | approved | edited | rejected
);

CREATE INDEX idx_staging_pending ON staging_proposals(recording_id, status);

-- 8. SYNC ESTERNO (Google Calendar Bidirezionale)
CREATE TABLE external_syncs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id        UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    provider        TEXT NOT NULL DEFAULT 'google_calendar',
    external_id     TEXT NOT NULL,
    calendar_id     TEXT NOT NULL DEFAULT 'primary',
    etag            TEXT,
    last_synced_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    sync_status     TEXT NOT NULL DEFAULT 'synced', -- synced | pending_push | error | deleted_remote
    UNIQUE (provider, external_id)
);
```

---

## 5. Integrazione Google Calendar (Senza Scadenza OAuth a 7 Giorni)

Lasciare un'app OAuth Google in *"Testing"* fa scadere il refresh token ogni 7 giorni.
**Soluzione pulita:** **Google Service Account**:
1. Abiliti **Google Calendar API** nello stesso progetto Google Cloud dei crediti AI Pro.
2. Crei un Service Account, scarichi la chiave JSON sul Raspberry (montata read-only nel container).
3. Condividi il tuo Google Calendar personale con l'indirizzo email del Service Account (`...@...iam.gserviceaccount.com`) con permesso *"Apportare modifiche agli eventi"*.
4. Risultato: sync bidirezionale eterna senza dover mai rifare login, e lo Step 2 legge anche gli appuntamenti che inserisci a mano sul telefono per segnalarti i conflitti.
5. **Scadenze dei Task (`tasks.due_at`):** sempre in Fase 4, anche i `tasks` con scadenza esplicita (`due_at` valorizzato) vengono sincronizzati su Google Calendar (es. come evento *all-day* / promemoria sul giorno di scadenza, aggiornato o rimosso al completamento o modifica della data, estendendo `external_syncs`).

---

## 6. Piano Implementativo End-to-End

### Fase 0 — Fondamenta Raspberry Pi 4, Tailscale & Crediti Google
* **Obiettivo:** Server raggiungibile in HTTPS privato da tutti i dispositivi, spazio HDD configurato e chiavi pronte.
* **Attività:**
  1. Verificare spazio/mount su SSD e sui **2 HDD** del Pi 4; creare le directory dedicate per archivio audio Opus e backup DB sugli HDD.
  2. Verificare Docker + Docker Compose e convivenza **Tailscale + Pi-hole** (MagicDNS/DNS locale).
  3. Attivare `tailscale serve --bg http://localhost:8000` per avere certificato HTTPS automatico (`https://<pi>.<tailnet>.ts.net`).
  4. Su Google AI Studio: riscattare i **\$10/mese di Google AI Pro**, creare API Key su Paid Tier e impostare **Budget Alert** (\$3 / \$6 / \$9).
  5. Su Google Cloud: creare Service Account per Google Calendar e condividere il calendario personale.
* **Verifica:** Dal browser del Pixel 6a (sotto 4G/5G) apri `https://<pi>.<tailnet>.ts.net/health` col lucchetto HTTPS verde.

### Fase 1 — Backend Core & Database Equilibrato
* **Obiettivo:** Stack Docker funzionante entro i limiti RAM e CRUD manuale completo.
* **Attività:**
  1. Struttura mono-repo (`/backend`, `/frontend`, `/docker-compose.yml` con `mem_limit` espliciti per non intaccare Jellyfin/Pi-hole).
  2. Postgres 17 + `pgvector` + migrazioni Alembic con le 8 tabelle dello schema sopra.
  3. Auth personale (PIN/Password + session cookie `HttpOnly` + Bearer token).
  4. Endpoint `/health` (per il semaforo Casa Online/Offline) + CRUD REST completo (Create/Read/Update/Soft-Delete + ricerca FTS/vettoriale) su `/people`, `/events`, `/tasks`, `/ideas`, `/records`, `/recordings`.
* **Verifica:** Test automatizzati CRUD + inserimento manuale di una persona ("Mamma") e di un regalo passato ("Chanel N°5") con verifica su Postgres.

### Fase 2 — Pipeline AI a 2 Passaggi, Smart Routing & Worker
* **Obiettivo:** Mandare un audio via API e vedere funzionare auto-commit + Inbox con alert reali.
* **Attività:**
  1. Upload audio su `/api/recordings` + normalizzazione/compressione FFmpeg in Opus su HDD.
  2. Worker async:
     * upload audio su Gemini Files API → **Step 1** (`gemini-3.8-flash` con schema JSON, rubrica persone, `SFOGO` verbale lucido + `anger_level`, `IDEA` + `ai_critique`) → `files.delete` immediato;
     * calcolo `gemini-embedding-2` (768 dim) + lookup locale su `pgvector` (regali/fatti/sfoghi passati, idee/task simili, finestre calendario);
     * **Step 2** (`gemini-4-hydrogen`) per alert e decisione routing (`auto_commit` vs `staging_proposals`).
  3. Endpoint per **Undo rapido** degli `auto_applied_refs` e per **Approva / Modifica / Scarta** da `staging_proposals`.
* **Verifica:** Test reale con **5–10 vocali caotici**: inclusa la prova regina *"voglio regalare un profumo a mia madre"* → deve scattare l'alert `duplicate_gift` sul vecchio Chanel N°5, mentre un banale *"compra il pane"* deve finire auto-salvato.

### Fase 3 — PWA Dashboard + Pixel Share Target (MVP Usabile Ogni Giorno)
* **Obiettivo:** Usare il sistema tutti i giorni dal Pixel 6a e dal PC.
* **Attività:**
  1. Setup React + Vite + TypeScript + Tailwind CSS + TanStack Query.
  2. Header persistente con **semaforo `Casa Online / Offline`**.
  3. Configurazione **PWA (`manifest.json` + Service Worker)** con **Web Share Target** per ricevere i file audio direttamente dal Registratore nativo di Google sul Pixel + pagina REC web (`MediaRecorder`) per PC/upload manuale + coda offline locale se cade la rete in invio.
  4. Viste principali con **editing e inserimento manuale completo**:
     * **Home / Feed "Appena inseriti":** card appena auto-salvate con tasto Undo/Modifica a 1 tap + stato coda elaborazione.
     * **Inbox Conferme & Alert:** banner alert colorati, card editabili inline, merge omonimi, tasto *Approva tutto*.
     * **Calendario & Liste/Task:** agenda eventi + checklist divise per `spesa`, `casa`, `lavoro`, `generale`.
     * **Idee:** bacheca con box dedicato alla **valutazione critica AI** e prossimi passi.
     * **Persone (CRM):** rubrica filtrabile anche per sentiment (*"Chi mi sta sul cazzo"*), scheda persona con alias, note, timeline regali/fatti e storico sfoghi con livello rabbia `1–5`.
     * **Impostazioni & Costi:** monitoraggio spesa reale del mese da `token_usage` + ricerca globale ibrida.
* **Verifica:** Installi la PWA sulla home del Pixel, registri un vocale lungo col Registratore Google, fai *Condividi → App*, ti arrivano auto-commit + alert in Inbox e modifichi un dato a mano da PC.

### Fase 4 — Google Calendar Sync Bidirezionale & Hardening
* **Obiettivo:** Sync completo col calendario reale e zero rischio di perdere dati.
* **Attività:**
  1. Push automatico su Google Calendar alla conferma degli `events` (e sync di modifiche/cancellazioni fatte a mano in app).
  2. **Sync su Google Calendar dei `tasks` con scadenza (`due_at`):** quando un task ha una `due_at` esplicita, creazione/aggiornamento automatico di un promemoria/evento *all-day* sul giorno di scadenza (e rimozione/aggiornamento quando il task viene completato, modificato o eliminato, estendendo `external_syncs`).
  3. Job ogni 15 minuti per pull incrementale degli eventi dal tuo Google Calendar (per vederli in app e rilevare conflitti nello Step 2).
  4. **Notifiche push sul telefono:** via Web Push PWA (o `ntfy`), soprattutto come **reminder quando stanno scadendo task/attività** sincronizzate col calendario, più avvisi su fine analisi vocale ed eventuali alert fermi in Inbox.
  5. Cronjob notturno sul Raspberry: `pg_dump` compresso su HDD locale + copia cifrata su Google Drive (`rclone`).
  *(Nota: le domande in linguaggio naturale su Mimir passano via **Fase 6 (`mimir-mcp`)** dentro Antigravity a costo \$0 di API Key; in PWA resta la ricerca globale SQL/FTS gratuita.)*
* **Verifica:** Crei un impegno sul sito di Google Calendar da PC, poi mandi un vocale dal Pixel su quell'orario → l'Inbox ti blocca segnalando il conflitto.

### Fase 5 (Futura / Opzionale — al Cambio Telefono)
* **Quando serve:** Se sostituendo il Pixel 6a il nuovo smartphone non avrà un registratore nativo comodo quanto quello Google, oppure se vorrai il tasto REC stile WhatsApp direttamente dentro l'app.
* **Come si fa:** Impacchettamento della stessa UI React con **Capacitor** + plugin Kotlin nativo `VoiceChunkRecorder` (chunk AAC `.m4a`, `AudioFocus` + `TelephonyCallback` su chiamate, `ProcessLifecycleOwner` su uscita app, toggle opzionale `ForegroundService` per schermo spento). Zero riscrittura del backend o del frontend.

### Fase 6 (Futura) — Integrazione Nativa Antigravity (MCP Server Mimir)
* **Obiettivo:** Poter chiedere direttamente ad Antigravity in qualsiasi chat o chiamata vocale (anche fuori dal workspace `D:\mimir`) cosa hai in programma oggi/questa settimana, quali scadenze hai entro una certa data o cosa avevi segnato su una persona/nota, senza usare SSH né esporre Postgres.
* **Come si fa:** Piccolo MCP Server dedicato (`mimir-mcp`) collegato alle REST API di Mimir tramite **HTTPS Tailscale + Bearer Token** (con aggiunta di filtri `due_before` / `due_after` su `GET /api/tasks`):
  * **Tool di lettura/ricerca:** `mimir_get_tasks` (oggi, settimana, scadenze entro data X), `mimir_get_agenda` (eventi in finestra date), `mimir_get_person` (scheda, eventi, task, regali e sfoghi collegati), `mimir_search` (ricerca globale ibrida su tutto il DB).
  * **Tool di azione rapida (opzionali):** `mimir_complete_task`, `mimir_add_task` per aggiornare al volo mentre parli.
* **Note architetturali:** Indipendente da Fase 4 e Fase 5; da telefono dentro la PWA resta attiva la Ricerca Globale SQL/FTS (costo \$0), mentre l'interrogazione conversazionale avviene tramite `mimir-mcp` in Antigravity senza consumare crediti `GEMINI_API_KEY`.

---

## 7. Prossimo Step per Partire Subito

Progetto battezzato: **M.I.M.I.R.** (`D:\mimir`, futura repository `BeLorenzo/mimir`).

Per partire subito con la **Fase 0**:
1. Aprire `D:\mimir` come workspace in Antigravity e inizializzare lo scaffolding base (`/backend`, `/frontend`, `/docker-compose.yml`).
2. Sul **Raspberry Pi 4**: verificare RAM libera (`free -h` / `docker stats`), mount SSD/HDD, convivenza Tailscale + Pi-hole e attivare `tailscale serve`.
3. Preparare crediti Google AI Pro su Google AI Studio + Budget Alert e Service Account per Google Calendar.
