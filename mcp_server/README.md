# M.I.M.I.R. MCP Server (`mimir-mcp`)

Server MCP stdio leggero collegato alle REST API di M.I.M.I.R. per interrogare e aggiornare il tuo database personale direttamente da Antigravity (costo \$0 di `GEMINI_API_KEY`).

## Setup ambiente isolato (Windows / Linux / macOS)

```powershell
# Windows (PowerShell dalla root del repository)
python -m venv .\mcp_server\.venv
.\mcp_server\.venv\Scripts\python.exe -m pip install -r .\mcp_server\requirements.txt
```

```bash
# Linux / macOS (dalla root del repository)
python3 -m venv ./mcp_server/.venv
./mcp_server/.venv/bin/python -m pip install -r ./mcp_server/requirements.txt
```

## Registrazione client MCP (`~/.gemini/config/mcp_config.json`)

```json
{
  "mcpServers": {
    "mimir": {
      "command": "<PATH_TO_MIMIR>/mcp_server/.venv/Scripts/python.exe",
      "args": [
        "<PATH_TO_MIMIR>/mcp_server/server.py"
      ],
      "env": {
        "MIMIR_BASE_URL": "http://127.0.0.1:8000",
        "MIMIR_PASSWORD": "<la-tua-password-mimir>",
        "MIMIR_TZ": "Europe/Rome"
      }
    }
  }
}
```

### Passaggio al Raspberry Pi 4 (Tailscale)

Quando sposti Mimir sul Raspberry Pi, ti basta cambiare `MIMIR_BASE_URL` (e l'eventuale nuova `MIMIR_PASSWORD`) dentro `~/.gemini/config/mcp_config.json` (su Windows `%USERPROFILE%\.gemini\config\mcp_config.json`):

```json
"MIMIR_BASE_URL": "https://<tuo-pi>.<tua-tailnet>.ts.net"
```

Puoi anche passare `MIMIR_API_TOKEN` al posto di `MIMIR_PASSWORD` se preferisci un Bearer token statico.

## Tool esposti
- `mimir_get_overview` — Panoramica oggi / prossimi N giorni (eventi, scadenze, scaduti, Inbox, stato Google Calendar)
- `mimir_get_tasks` — Lista/filtra task per gruppo, completamento, `due_before`/`due_after`/`has_due`, testo
- `mimir_get_agenda` — Eventi calendario per finestra date
- `mimir_get_person` — Dossier completo su una persona (scheda, eventi, task, regali, sfoghi)
- `mimir_search` — Ricerca globale unificata su tutto il DB
- `mimir_get_ideas` — Idee con critica AI e micro-azioni
- `mimir_get_records` — Regali, sfoghi, fatti, preferenze, note
- `mimir_get_inbox` — Proposte e alert in attesa di conferma
- `mimir_add_task` — Crea un task al volo
- `mimir_complete_task` — Completa o riapre un task
