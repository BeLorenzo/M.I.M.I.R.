import asyncio
import json
import logging
import sys
import uuid
from datetime import datetime, time, timedelta
from typing import Any

from mcp.server.fastmcp import FastMCP

try:
    from .client import MimirApiClient, get_zone, normalize_date_bound, normalize_due_at
except ImportError:
    from client import MimirApiClient, get_zone, normalize_date_bound, normalize_due_at

logging.basicConfig(
    stream=sys.stderr,
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("mimir.mcp")

mcp = FastMCP("mimir")
_client = MimirApiClient()


def _dump(data: Any) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2)


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value.strip())
        return True
    except (ValueError, AttributeError):
        return False


@mcp.tool()
async def mimir_get_overview(days_ahead: int = 7) -> str:
    """Restituisce una panoramica di Mimir per oggi e i prossimi giorni:
    eventi in agenda, task aperti in scadenza (e scaduti), proposte in attesa in Inbox,
    stato salute server e sincronizzazione Google Calendar.
    """
    days = max(1, min(days_ahead, 90))
    tz = get_zone(_client.tz_name)
    now_local = datetime.now(tz)
    today_start = datetime.combine(now_local.date(), time(0, 0, 0), tzinfo=tz)
    window_end = datetime.combine(
        now_local.date() + timedelta(days=days),
        time(23, 59, 59),
        tzinfo=tz,
    )

    health_res, cal_res, events_res, due_tasks_res, inbox_res = await asyncio.gather(
        _client.request("GET", "/health", auth=False),
        _client.request("GET", "/api/calendar/status"),
        _client.request(
            "GET",
            "/api/events",
            params={
                "from_at": today_start.isoformat(),
                "to_at": window_end.isoformat(),
                "status": "confirmed",
                "limit": 100,
            },
        ),
        _client.request(
            "GET",
            "/api/tasks",
            params={
                "is_completed": False,
                "has_due": True,
                "due_before": window_end.isoformat(),
                "limit": 100,
            },
        ),
        _client.request(
            "GET",
            "/api/staging",
            params={"status": "pending", "limit": 50},
        ),
    )

    overdue_tasks: list[dict[str, Any]] = []
    upcoming_tasks: list[dict[str, Any]] = []
    for task in due_tasks_res or []:
        due_raw = task.get("due_at")
        if due_raw:
            due_dt = datetime.fromisoformat(due_raw)
            if due_dt.tzinfo is None:
                due_dt = due_dt.replace(tzinfo=tz)
            if due_dt < now_local:
                overdue_tasks.append(task)
            else:
                upcoming_tasks.append(task)

    return _dump(
        {
            "generated_at": now_local.isoformat(),
            "timezone": _client.tz_name,
            "days_ahead": days,
            "health": health_res,
            "google_calendar": cal_res,
            "pending_inbox_count": len(inbox_res or []),
            "events": events_res or [],
            "overdue_tasks": overdue_tasks,
            "upcoming_due_tasks": upcoming_tasks,
        }
    )


@mcp.tool()
async def mimir_get_tasks(
    list_group: str | None = None,
    is_completed: bool | None = False,
    due_before: str | None = None,
    due_after: str | None = None,
    has_due: bool | None = None,
    q: str | None = None,
    limit: int = 50,
) -> str:
    """Lista e filtra task e liste di Mimir (spesa, casa, lavoro, generale).
    Supporta date YYYY-MM-DD o ISO-8601 per due_before/due_after e has_due=true/false.
    """
    params = {
        "list_group": list_group,
        "is_completed": is_completed,
        "due_after": normalize_date_bound(due_after, is_end=False, tz_name=_client.tz_name),
        "due_before": normalize_date_bound(due_before, is_end=True, tz_name=_client.tz_name),
        "has_due": has_due,
        "q": q,
        "limit": max(1, min(limit, 200)),
    }
    tasks = await _client.request("GET", "/api/tasks", params=params)
    return _dump({"count": len(tasks or []), "tasks": tasks or []})


@mcp.tool()
async def mimir_get_agenda(
    from_date: str | None = None,
    to_date: str | None = None,
    include_past: bool = False,
    limit: int = 50,
) -> str:
    """Restituisce gli eventi in agenda (inclusi quelli importati da Google Calendar).
    Accetta date YYYY-MM-DD o ISO-8601. Se from_date è vuoto e include_past=False,
    parte dall'inizio della giornata corrente.
    """
    tz = get_zone(_client.tz_name)
    effective_from = normalize_date_bound(from_date, is_end=False, tz_name=_client.tz_name)
    if effective_from is None and not include_past:
        today_start = datetime.combine(datetime.now(tz).date(), time(0, 0, 0), tzinfo=tz)
        effective_from = today_start.isoformat()

    effective_to = normalize_date_bound(to_date, is_end=True, tz_name=_client.tz_name)
    events = await _client.request(
        "GET",
        "/api/events",
        params={
            "from_at": effective_from,
            "to_at": effective_to,
            "limit": max(1, min(limit, 200)),
        },
    )
    return _dump({"count": len(events or []), "events": events or []})


@mcp.tool()
async def mimir_get_person(query: str) -> str:
    """Cerca una persona per nome, alias, relazione o UUID e restituisce scheda CRM,
    eventi collegati, task collegati e record storici (regali fatti/idee, sfoghi, fatti).
    """
    needle = query.strip()
    if not needle:
        return _dump({"matches": [], "primary_dossier": None})

    matches: list[dict[str, Any]]
    if _is_uuid(needle):
        person = await _client.request("GET", f"/api/people/{needle}")
        matches = [person] if person else []
    else:
        matches = await _client.request("GET", "/api/people", params={"q": needle, "limit": 10}) or []
        if not matches:
            matches = (
                await _client.request("GET", "/api/people", params={"relation": needle, "limit": 10})
                or []
            )

    if not matches:
        return _dump({"matches": [], "primary_dossier": None})

    primary = matches[0]
    pid = primary["id"]
    events, tasks, records = await asyncio.gather(
        _client.request("GET", "/api/events", params={"person_id": pid, "limit": 50}),
        _client.request("GET", "/api/tasks", params={"person_id": pid, "limit": 50}),
        _client.request("GET", "/api/records", params={"person_id": pid, "limit": 100}),
    )

    return _dump(
        {
            "matches": matches,
            "primary_dossier": {
                "person": primary,
                "events": events or [],
                "tasks": tasks or [],
                "records": records or [],
            },
        }
    )


@mcp.tool()
async def mimir_search(query: str, limit: int = 10) -> str:
    """Ricerca globale unificata su tutto il database Mimir:
    persone, eventi, task, idee e record (regali, sfoghi, fatti, note).
    """
    res = await _client.request(
        "GET",
        "/api/dashboard/search",
        params={"q": query.strip(), "limit": max(1, min(limit, 30))},
    )
    return _dump(res)


@mcp.tool()
async def mimir_get_ideas(
    status: str | None = "active",
    q: str | None = None,
    tag: str | None = None,
    limit: int = 30,
) -> str:
    """Lista e cerca idee salvate con valutazione critica AI (ai_critique) e next_steps."""
    ideas = await _client.request(
        "GET",
        "/api/ideas",
        params={
            "status": status,
            "q": q,
            "tag": tag,
            "limit": max(1, min(limit, 200)),
        },
    )
    return _dump({"count": len(ideas or []), "ideas": ideas or []})


@mcp.tool()
async def mimir_get_records(
    kind: str | None = None,
    q: str | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
    limit: int = 30,
) -> str:
    """Lista e cerca record personali (gift_given, gift_idea, rant, fact, preference, note)."""
    records = await _client.request(
        "GET",
        "/api/records",
        params={
            "kind": kind,
            "q": q,
            "from_date": from_date,
            "to_date": to_date,
            "limit": max(1, min(limit, 200)),
        },
    )
    return _dump({"count": len(records or []), "records": records or []})


@mcp.tool()
async def mimir_get_inbox(status: str = "pending", limit: int = 30) -> str:
    """Mostra le proposte e gli alert fermi nella Inbox di revisione di Mimir."""
    items = await _client.request(
        "GET",
        "/api/staging",
        params={"status": status, "limit": max(1, min(limit, 200))},
    )
    return _dump({"count": len(items or []), "proposals": items or []})


@mcp.tool()
async def mimir_add_task(
    title: str,
    list_group: str = "generale",
    due_at: str | None = None,
    priority: int = 0,
    notes: str | None = None,
    person_id: str | None = None,
) -> str:
    """Crea un nuovo task su Mimir (sincronizzato con Google Calendar se ha due_at).
    list_group: spesa | casa | lavoro | generale. due_at accetta YYYY-MM-DD o ISO-8601.
    """
    payload: dict[str, Any] = {
        "title": title.strip(),
        "list_group": list_group,
        "priority": max(0, min(priority, 2)),
    }
    if due_at is not None and due_at.strip():
        payload["due_at"] = normalize_due_at(due_at, tz_name=_client.tz_name)
    if notes is not None:
        payload["notes"] = notes
    if person_id is not None and person_id.strip():
        payload["person_id"] = person_id.strip()

    created = await _client.request("POST", "/api/tasks", json=payload)
    return _dump(created)


@mcp.tool()
async def mimir_complete_task(task_id: str, is_completed: bool = True) -> str:
    """Marca un task come completato (o lo riapre con is_completed=False)."""
    updated = await _client.request(
        "PATCH",
        f"/api/tasks/{task_id.strip()}",
        json={"is_completed": is_completed},
    )
    return _dump(updated)


if __name__ == "__main__":
    mcp.run(transport="stdio")
