import asyncio
import logging
import uuid
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.event import Event
from app.models.sync import ExternalSync, SyncState
from app.models.task import Task
from app.services.i18n import (
    get_active_language,
    get_calendar_due_label,
    get_calendar_sync_footer,
    get_calendar_untitled,
    get_task_group_prefix,
)

logger = logging.getLogger("mimir.google_calendar")

GOOGLE_CALENDAR_PROVIDER = "google_calendar"
CALENDAR_SCOPES = ("https://www.googleapis.com/auth/calendar",)
_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3"


class CalendarSyncTokenExpiredError(Exception):
    """Raised when Google Calendar returns HTTP 410 Gone for an expired syncToken."""


class CalendarRemoteNotFoundError(Exception):
    """Raised when a remote Google Calendar event no longer exists (404/410)."""


class CalendarProvider(Protocol):
    """Async abstraction over Google Calendar v3 event operations."""

    async def create_event(self, calendar_id: str, body: dict[str, Any]) -> dict[str, Any]: ...

    async def update_event(
        self, calendar_id: str, external_id: str, body: dict[str, Any]
    ) -> dict[str, Any]: ...

    async def delete_event(self, calendar_id: str, external_id: str) -> None: ...

    async def list_events(
        self,
        calendar_id: str,
        sync_token: str | None = None,
        time_min: datetime | None = None,
        time_max: datetime | None = None,
    ) -> tuple[list[dict[str, Any]], str | None]: ...


_provider_override: CalendarProvider | None = None


def set_calendar_provider_override(provider: CalendarProvider | None) -> None:
    """Override the Calendar provider (intended for deterministic offline testing)."""
    global _provider_override
    _provider_override = provider


def get_calendar_config_status() -> tuple[bool, str | None]:
    """Return (configured, reason) describing whether Google Calendar sync can run."""
    if _provider_override is not None:
        return True, None
    if not settings.google_calendar_enabled:
        return False, "Google Calendar sync disabled (GOOGLE_CALENDAR_ENABLED=false)"
    if not settings.google_calendar_id.strip():
        return False, "Calendar ID not configured (GOOGLE_CALENDAR_ID)"
    cred_path = Path(settings.google_calendar_credentials_path)
    if not cred_path.is_file():
        return (
            False,
            f"Service Account credentials file not found ({settings.google_calendar_credentials_path})",
        )
    return True, None


def get_active_calendar_id() -> str:
    """Return the configured calendar ID, or a safe test fallback when mocked."""
    cal_id = settings.google_calendar_id.strip()
    if cal_id:
        return cal_id
    if _provider_override is not None:
        return "test-calendar@example.com"
    return ""


def _resolve_provider(provider: CalendarProvider | None) -> CalendarProvider | None:
    if provider is not None:
        return provider
    if _provider_override is not None:
        return _provider_override
    configured, _ = get_calendar_config_status()
    if not configured:
        return None
    return RealGoogleCalendarProvider(settings.google_calendar_credentials_path)


class RealGoogleCalendarProvider:
    """Lightweight async Google Calendar API v3 client using google-auth + httpx."""

    def __init__(self, credentials_path: str) -> None:
        self._creds = service_account.Credentials.from_service_account_file(
            credentials_path,
            scopes=CALENDAR_SCOPES,
        )

    def _get_token_sync(self) -> str:
        if not self._creds.valid or not self._creds.token:
            self._creds.refresh(GoogleAuthRequest())
        if not self._creds.token:
            raise RuntimeError("Failed to obtain Google OAuth access token from Service Account")
        return str(self._creds.token)

    async def _auth_headers(self) -> dict[str, str]:
        token = await asyncio.to_thread(self._get_token_sync)
        return {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }

    @staticmethod
    def _events_url(calendar_id: str, external_id: str | None = None) -> str:
        encoded_cal = quote(calendar_id, safe="")
        base = f"{_CALENDAR_API_BASE}/calendars/{encoded_cal}/events"
        if external_id is not None:
            return f"{base}/{quote(external_id, safe='')}"
        return base

    async def create_event(self, calendar_id: str, body: dict[str, Any]) -> dict[str, Any]:
        headers = await self._auth_headers()
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(self._events_url(calendar_id), headers=headers, json=body)
            resp.raise_for_status()
            return resp.json()

    async def update_event(
        self, calendar_id: str, external_id: str, body: dict[str, Any]
    ) -> dict[str, Any]:
        headers = await self._auth_headers()
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.patch(
                self._events_url(calendar_id, external_id),
                headers=headers,
                json=body,
            )
            if resp.status_code in (404, 410):
                raise CalendarRemoteNotFoundError(
                    f"Google Calendar event {external_id} not found ({resp.status_code})"
                )
            resp.raise_for_status()
            return resp.json()

    async def delete_event(self, calendar_id: str, external_id: str) -> None:
        headers = await self._auth_headers()
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.delete(
                self._events_url(calendar_id, external_id),
                headers=headers,
            )
            if resp.status_code in (200, 204, 404, 410):
                return
            resp.raise_for_status()

    async def list_events(
        self,
        calendar_id: str,
        sync_token: str | None = None,
        time_min: datetime | None = None,
        time_max: datetime | None = None,
    ) -> tuple[list[dict[str, Any]], str | None]:
        headers = await self._auth_headers()
        items: list[dict[str, Any]] = []
        next_page_token: str | None = None
        next_sync_token: str | None = None

        async with httpx.AsyncClient(timeout=25.0) as client:
            while True:
                if sync_token:
                    # Google Calendar rejects syncToken combined with timeMin/singleEvents
                    params: dict[str, str] = {
                        "syncToken": sync_token,
                        "maxResults": "250",
                    }
                else:
                    params = {
                        "singleEvents": "true",
                        "showDeleted": "true",
                        "maxResults": "250",
                    }
                    if time_min is not None:
                        params["timeMin"] = time_min.astimezone(UTC).isoformat()
                    if time_max is not None:
                        params["timeMax"] = time_max.astimezone(UTC).isoformat()

                if next_page_token:
                    params["pageToken"] = next_page_token

                resp = await client.get(
                    self._events_url(calendar_id),
                    headers=headers,
                    params=params,
                )
                if resp.status_code == 410:
                    raise CalendarSyncTokenExpiredError("Google Calendar syncToken expired")
                resp.raise_for_status()

                data = resp.json()
                items.extend(data.get("items") or [])
                next_page_token = data.get("nextPageToken")
                if data.get("nextSyncToken"):
                    next_sync_token = data["nextSyncToken"]
                if not next_page_token:
                    break

        return items, next_sync_token


def build_event_payload(event: Event) -> dict[str, Any]:
    """Convert a local Event into a Google Calendar v3 event payload."""
    tz_name = settings.tz
    tz = ZoneInfo(tz_name)

    if event.all_day:
        start_local = event.start_at.astimezone(tz)
        end_local = event.end_at.astimezone(tz)
        start_date = start_local.date()
        if end_local.date() > start_date and end_local.time() == time(0, 0, 0):
            exclusive_end_date = end_local.date()
        else:
            exclusive_end_date = max(start_date, end_local.date()) + timedelta(days=1)
        start_block: dict[str, str] = {"date": start_date.isoformat()}
        end_block: dict[str, str] = {"date": exclusive_end_date.isoformat()}
    else:
        start_block = {
            "dateTime": event.start_at.astimezone(tz).isoformat(),
            "timeZone": tz_name,
        }
        end_block = {
            "dateTime": event.end_at.astimezone(tz).isoformat(),
            "timeZone": tz_name,
        }

    return {
        "summary": event.title,
        "description": event.description or "",
        "location": event.location or "",
        "start": start_block,
        "end": end_block,
        "extendedProperties": {
            "private": {
                "mimir_entity": "event",
                "mimir_id": str(event.id),
            }
        },
    }


def build_task_payload(task: Task, language: str = "en") -> dict[str, Any]:
    """Convert a Task with due_at into an all-day transparent Google Calendar reminder."""
    if task.due_at is None:
        raise ValueError("Cannot build Google Calendar payload for task without due_at")

    tz = ZoneInfo(settings.tz)
    due_local = task.due_at.astimezone(tz)
    due_date = due_local.date()
    prefix = get_task_group_prefix(task.list_group, language)

    desc_parts: list[str] = []
    if task.notes and task.notes.strip():
        desc_parts.append(task.notes.strip())
    if (due_local.hour, due_local.minute) != (23, 59):
        desc_parts.append(get_calendar_due_label(due_local.strftime("%H:%M"), language))
    desc_parts.append(get_calendar_sync_footer(language))

    return {
        "summary": f"{prefix} {task.title}",
        "description": "\n\n".join(desc_parts),
        "start": {"date": due_date.isoformat()},
        "end": {"date": (due_date + timedelta(days=1)).isoformat()},
        "transparency": "transparent",
        "extendedProperties": {
            "private": {
                "mimir_entity": "task",
                "mimir_id": str(task.id),
            }
        },
    }


async def _get_event_sync_row(db: AsyncSession, event_id: uuid.UUID) -> ExternalSync | None:
    stmt = select(ExternalSync).where(
        ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
        ExternalSync.event_id == event_id,
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def _get_task_sync_row(db: AsyncSession, task_id: uuid.UUID) -> ExternalSync | None:
    stmt = select(ExternalSync).where(
        ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
        ExternalSync.task_id == task_id,
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def sync_event_to_calendar(
    db: AsyncSession,
    event: Event,
    provider: CalendarProvider | None = None,
) -> ExternalSync | None:
    """Best-effort push/delete of a local Event to Google Calendar."""
    active_provider = _resolve_provider(provider)
    if active_provider is None:
        return None

    calendar_id = get_active_calendar_id()
    sync_row = await _get_event_sync_row(db, event.id)
    now = datetime.now(UTC)

    should_delete = event.deleted_at is not None or event.status == "cancelled"

    if should_delete:
        if sync_row is None:
            return None
        if not sync_row.external_id:
            await db.delete(sync_row)
            await db.commit()
            return None
        try:
            await active_provider.delete_event(sync_row.calendar_id or calendar_id, sync_row.external_id)
            sync_row.sync_status = "deleted_remote"
            sync_row.last_synced_at = now
            sync_row.last_error = None
        except Exception as exc:
            logger.warning("Failed deleting event %s on Google Calendar: %s", event.id, exc)
            sync_row.sync_status = "pending_delete"
            sync_row.last_error = str(exc)[:500]
        await db.commit()
        await db.refresh(sync_row)
        return sync_row

    if sync_row is None:
        sync_row = ExternalSync(
            entity_type="event",
            event_id=event.id,
            provider=GOOGLE_CALENDAR_PROVIDER,
            calendar_id=calendar_id,
            sync_status="pending_push",
        )
        db.add(sync_row)

    body = build_event_payload(event)
    try:
        if sync_row.external_id:
            try:
                remote = await active_provider.update_event(
                    sync_row.calendar_id or calendar_id,
                    sync_row.external_id,
                    body,
                )
            except CalendarRemoteNotFoundError:
                remote = await active_provider.create_event(calendar_id, body)
        else:
            remote = await active_provider.create_event(calendar_id, body)

        sync_row.external_id = remote.get("id") or sync_row.external_id
        sync_row.etag = remote.get("etag")
        sync_row.calendar_id = calendar_id
        sync_row.sync_status = "synced"
        sync_row.last_synced_at = now
        sync_row.last_error = None
    except Exception as exc:
        logger.warning("Failed pushing event %s to Google Calendar: %s", event.id, exc)
        sync_row.sync_status = "pending_push"
        sync_row.last_error = str(exc)[:500]

    await db.commit()
    await db.refresh(sync_row)
    return sync_row


async def sync_task_to_calendar(
    db: AsyncSession,
    task: Task,
    provider: CalendarProvider | None = None,
    language: str | None = None,
) -> ExternalSync | None:
    """Best-effort push/delete of a Task with due_at to Google Calendar."""
    active_provider = _resolve_provider(provider)
    if active_provider is None:
        return None

    active_lang = language or await get_active_language(db)
    calendar_id = get_active_calendar_id()
    sync_row = await _get_task_sync_row(db, task.id)
    now = datetime.now(UTC)

    should_be_on_calendar = (
        task.deleted_at is None and not task.is_completed and task.due_at is not None
    )

    if not should_be_on_calendar:
        if sync_row is None:
            return None
        if not sync_row.external_id:
            await db.delete(sync_row)
            await db.commit()
            return None
        try:
            await active_provider.delete_event(sync_row.calendar_id or calendar_id, sync_row.external_id)
            await db.delete(sync_row)
            await db.commit()
            return None
        except Exception as exc:
            logger.warning("Failed deleting task %s on Google Calendar: %s", task.id, exc)
            sync_row.sync_status = "pending_delete"
            sync_row.last_error = str(exc)[:500]
            await db.commit()
            await db.refresh(sync_row)
            return sync_row

    if sync_row is None:
        sync_row = ExternalSync(
            entity_type="task",
            task_id=task.id,
            provider=GOOGLE_CALENDAR_PROVIDER,
            calendar_id=calendar_id,
            sync_status="pending_push",
        )
        db.add(sync_row)

    body = build_task_payload(task, language=active_lang)
    try:
        if sync_row.external_id:
            try:
                remote = await active_provider.update_event(
                    sync_row.calendar_id or calendar_id,
                    sync_row.external_id,
                    body,
                )
            except CalendarRemoteNotFoundError:
                remote = await active_provider.create_event(calendar_id, body)
        else:
            remote = await active_provider.create_event(calendar_id, body)

        sync_row.external_id = remote.get("id") or sync_row.external_id
        sync_row.etag = remote.get("etag")
        sync_row.calendar_id = calendar_id
        sync_row.sync_status = "synced"
        sync_row.last_synced_at = now
        sync_row.last_error = None
    except Exception as exc:
        logger.warning("Failed pushing task %s to Google Calendar: %s", task.id, exc)
        sync_row.sync_status = "pending_push"
        sync_row.last_error = str(exc)[:500]

    await db.commit()
    await db.refresh(sync_row)
    return sync_row


async def retry_pending_pushes(
    db: AsyncSession,
    provider: CalendarProvider | None = None,
) -> dict[str, int]:
    """Retry any pending_push / pending_delete / error rows in external_syncs."""
    active_provider = _resolve_provider(provider)
    if active_provider is None:
        return {"retried": 0, "succeeded": 0, "failed": 0}

    rows = (
        await db.execute(
            select(ExternalSync).where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.sync_status.in_(["pending_push", "pending_delete", "error"]),
            )
        )
    ).scalars().all()

    retried = 0
    succeeded = 0
    failed = 0

    active_lang = await get_active_language(db)
    for row in rows:
        retried += 1
        if row.entity_type == "event" and row.event_id is not None:
            event = (
                await db.execute(select(Event).where(Event.id == row.event_id))
            ).scalar_one_or_none()
            if event is None:
                await db.delete(row)
                await db.commit()
                succeeded += 1
                continue
            updated = await sync_event_to_calendar(db, event, provider=active_provider)
            if updated is None or updated.sync_status in {"synced", "deleted_remote"}:
                succeeded += 1
            else:
                failed += 1
        elif row.entity_type == "task" and row.task_id is not None:
            task = (
                await db.execute(select(Task).where(Task.id == row.task_id))
            ).scalar_one_or_none()
            if task is None:
                await db.delete(row)
                await db.commit()
                succeeded += 1
                continue
            updated = await sync_task_to_calendar(
                db, task, provider=active_provider, language=active_lang
            )
            if updated is None or updated.sync_status == "synced":
                succeeded += 1
            else:
                failed += 1

    return {"retried": retried, "succeeded": succeeded, "failed": failed}


def _parse_google_event_times(item: dict[str, Any]) -> tuple[datetime, datetime, bool] | None:
    tz = ZoneInfo(settings.tz)
    start_obj = item.get("start") or {}
    end_obj = item.get("end") or {}

    if "date" in start_obj and start_obj["date"]:
        try:
            start_d = date.fromisoformat(str(start_obj["date"]))
            end_d_raw = str(end_obj.get("date") or start_obj["date"])
            end_d_excl = date.fromisoformat(end_d_raw)
        except ValueError:
            return None
        last_inclusive_d = max(start_d, end_d_excl - timedelta(days=1))
        start_at = datetime.combine(start_d, time(0, 0, 0), tzinfo=tz)
        end_at = datetime.combine(last_inclusive_d, time(23, 59, 59), tzinfo=tz)
        return start_at, end_at, True

    if "dateTime" in start_obj and start_obj["dateTime"]:
        try:
            start_at = datetime.fromisoformat(str(start_obj["dateTime"]))
            if start_at.tzinfo is None:
                start_at = start_at.replace(tzinfo=tz)
            if end_obj.get("dateTime"):
                end_at = datetime.fromisoformat(str(end_obj["dateTime"]))
                if end_at.tzinfo is None:
                    end_at = end_at.replace(tzinfo=tz)
            else:
                end_at = start_at + timedelta(hours=1)
        except ValueError:
            return None
        if end_at < start_at:
            end_at = start_at + timedelta(hours=1)
        return start_at, end_at, False

    return None


def _parse_uuid_safe(raw: Any) -> uuid.UUID | None:
    if not raw:
        return None
    try:
        return uuid.UUID(str(raw).strip())
    except (ValueError, AttributeError):
        return None


async def pull_calendar_changes(
    db: AsyncSession,
    provider: CalendarProvider | None = None,
) -> dict[str, int]:
    """Pull Google Calendar events within a sliding [-past_days, +future_days] window."""
    active_provider = _resolve_provider(provider)
    if active_provider is None:
        return {"created": 0, "updated": 0, "deleted": 0, "skipped": 0}

    calendar_id = get_active_calendar_id()
    state = (
        await db.execute(
            select(SyncState).where(
                SyncState.provider == GOOGLE_CALENDAR_PROVIDER,
                SyncState.calendar_id == calendar_id,
            )
        )
    ).scalar_one_or_none()
    if state is None:
        state = SyncState(provider=GOOGLE_CALENDAR_PROVIDER, calendar_id=calendar_id)
        db.add(state)
        await db.flush()

    now = datetime.now(UTC)
    win_start = now - timedelta(days=settings.google_calendar_pull_past_days)
    win_end = now + timedelta(days=settings.google_calendar_pull_future_days)

    try:
        items, _ = await active_provider.list_events(
            calendar_id, time_min=win_start, time_max=win_end
        )
    except Exception as exc:
        state.last_error = str(exc)[:500]
        await db.commit()
        raise

    active_lang = await get_active_language(db)
    untitled_fallback = get_calendar_untitled(active_lang)
    created = 0
    updated = 0
    deleted = 0
    skipped = 0
    seen_active_ext_ids: set[str] = set()

    for item in items:
        ext_id = item.get("id")
        if not ext_id:
            skipped += 1
            continue

        priv = ((item.get("extendedProperties") or {}).get("private") or {})
        if priv.get("mimir_entity") == "task":
            skipped += 1
            continue

        sync_row = (
            await db.execute(
                select(ExternalSync).where(
                    ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                    ExternalSync.external_id == ext_id,
                )
            )
        ).scalar_one_or_none()

        if item.get("status") == "cancelled":
            if sync_row is not None and sync_row.event_id is not None:
                local_event = (
                    await db.execute(select(Event).where(Event.id == sync_row.event_id))
                ).scalar_one_or_none()
                was_active = (
                    sync_row.sync_status != "deleted_remote"
                    or (local_event is not None and local_event.deleted_at is None)
                )
                if local_event is not None and local_event.deleted_at is None:
                    local_event.deleted_at = now
                    local_event.status = "cancelled"
                sync_row.sync_status = "deleted_remote"
                sync_row.etag = item.get("etag") or sync_row.etag
                sync_row.last_synced_at = now
                sync_row.last_error = None
                if was_active:
                    deleted += 1
                else:
                    skipped += 1
            else:
                skipped += 1
            continue

        parsed_times = _parse_google_event_times(item)
        if parsed_times is None:
            skipped += 1
            continue
        start_at, end_at, all_day = parsed_times
        seen_active_ext_ids.add(ext_id)

        title = (item.get("summary") or "").strip() or untitled_fallback
        description = item.get("description") or None
        location = item.get("location") or None
        etag = item.get("etag")

        if sync_row is not None and sync_row.event_id is not None:
            local_event = (
                await db.execute(select(Event).where(Event.id == sync_row.event_id))
            ).scalar_one_or_none()
            if local_event is not None:
                if etag and sync_row.etag == etag and local_event.deleted_at is None:
                    skipped += 1
                    continue
                local_event.title = title
                local_event.description = description
                local_event.location = location
                local_event.start_at = start_at
                local_event.end_at = end_at
                local_event.all_day = all_day
                local_event.status = "confirmed"
                local_event.deleted_at = None
                sync_row.etag = etag
                sync_row.calendar_id = calendar_id
                sync_row.sync_status = "synced"
                sync_row.last_synced_at = now
                sync_row.last_error = None
                updated += 1
                continue

        # Relink if item carries our own mimir_id without an ExternalSync match
        mimir_uuid = _parse_uuid_safe(priv.get("mimir_id")) if priv.get("mimir_entity") == "event" else None
        local_event = None
        if mimir_uuid is not None:
            local_event = (
                await db.execute(select(Event).where(Event.id == mimir_uuid))
            ).scalar_one_or_none()

        if local_event is not None:
            local_event.title = title
            local_event.description = description
            local_event.location = location
            local_event.start_at = start_at
            local_event.end_at = end_at
            local_event.all_day = all_day
            local_event.status = "confirmed"
            local_event.deleted_at = None
            db.add(
                ExternalSync(
                    entity_type="event",
                    event_id=local_event.id,
                    provider=GOOGLE_CALENDAR_PROVIDER,
                    external_id=ext_id,
                    calendar_id=calendar_id,
                    etag=etag,
                    sync_status="synced",
                    last_synced_at=now,
                )
            )
            updated += 1
        else:
            new_event = Event(
                title=title,
                description=description,
                location=location,
                start_at=start_at,
                end_at=end_at,
                all_day=all_day,
                status="confirmed",
                source=GOOGLE_CALENDAR_PROVIDER,
            )
            db.add(new_event)
            await db.flush()
            db.add(
                ExternalSync(
                    entity_type="event",
                    event_id=new_event.id,
                    provider=GOOGLE_CALENDAR_PROVIDER,
                    external_id=ext_id,
                    calendar_id=calendar_id,
                    etag=etag,
                    sync_status="synced",
                    last_synced_at=now,
                )
            )
            created += 1

    # Reconcile and purge any previously pulled external events missing from the active window
    # (e.g., cancelled externally or far-future recurring instances beyond pull_future_days).
    existing_synced_rows = (
        await db.execute(
            select(ExternalSync, Event)
            .join(Event, Event.id == ExternalSync.event_id)
            .where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.calendar_id == calendar_id,
                ExternalSync.entity_type == "event",
                ExternalSync.sync_status == "synced",
                Event.source == GOOGLE_CALENDAR_PROVIDER,
                Event.deleted_at.is_(None),
            )
        )
    ).all()
    for sync_row, local_event in existing_synced_rows:
        if sync_row.external_id not in seen_active_ext_ids and local_event.start_at >= win_start:
            local_event.deleted_at = now
            local_event.status = "cancelled"
            sync_row.sync_status = "deleted_remote"
            sync_row.last_synced_at = now
            sync_row.last_error = None
            deleted += 1

    state.sync_token = None
    state.last_pull_at = now
    state.last_error = None
    await db.commit()

    return {
        "created": created,
        "updated": updated,
        "deleted": deleted,
        "skipped": skipped,
    }


async def run_calendar_sync_cycle(
    db: AsyncSession,
    provider: CalendarProvider | None = None,
) -> dict[str, Any]:
    """Run pending push retries followed by an incremental pull from Google Calendar."""
    push_stats = await retry_pending_pushes(db, provider=provider)
    pull_stats = await pull_calendar_changes(db, provider=provider)
    return {
        "push": push_stats,
        "pull": pull_stats,
    }
