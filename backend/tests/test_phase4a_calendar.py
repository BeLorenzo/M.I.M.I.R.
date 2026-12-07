import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.event import Event
from app.models.recording import Recording
from app.models.staging import StagingProposal
from app.models.sync import ExternalSync, SyncState
from app.models.task import Task
from app.schemas.pipeline import ExtractedEvent, Step1Extraction
from app.services.context_lookup import build_local_context
from app.services.google_calendar import (
    GOOGLE_CALENDAR_PROVIDER,
    CalendarRemoteNotFoundError,
    CalendarSyncTokenExpiredError,
    set_calendar_provider_override,
)


class FakeCalendarProvider:
    """In-memory Google Calendar v3 double supporting syncToken, 410 Gone, and fault injection."""

    def __init__(self) -> None:
        self.events: dict[str, dict[str, Any]] = {}
        self.changes: list[dict[str, Any]] = []
        self.fail_next_push: bool = False
        self.expire_next_sync_token: bool = False
        self._seq: int = 0

    def _next_id(self, prefix: str = "gcal") -> str:
        self._seq += 1
        return f"{prefix}_{self._seq}"

    def _record_change(self, item: dict[str, Any]) -> None:
        self.changes.append(dict(item))

    async def create_event(self, calendar_id: str, body: dict[str, Any]) -> dict[str, Any]:
        if self.fail_next_push:
            self.fail_next_push = False
            raise RuntimeError("Simulated Google Calendar 503 error")

        ext_id = self._next_id()
        etag = f'"etag-{len(self.changes) + 1}"'
        stored = {
            **body,
            "id": ext_id,
            "etag": etag,
            "status": "confirmed",
            "calendarId": calendar_id,
        }
        self.events[ext_id] = stored
        self._record_change(stored)
        return dict(stored)

    async def update_event(
        self, calendar_id: str, external_id: str, body: dict[str, Any]
    ) -> dict[str, Any]:
        if self.fail_next_push:
            self.fail_next_push = False
            raise RuntimeError("Simulated Google Calendar 503 error")

        existing = self.events.get(external_id)
        if existing is None or existing.get("status") == "cancelled":
            raise CalendarRemoteNotFoundError(f"{external_id} not found")

        etag = f'"etag-{len(self.changes) + 1}"'
        updated = {
            **existing,
            **body,
            "id": external_id,
            "etag": etag,
            "status": "confirmed",
            "calendarId": calendar_id,
        }
        self.events[external_id] = updated
        self._record_change(updated)
        return dict(updated)

    async def delete_event(self, calendar_id: str, external_id: str) -> None:
        if self.fail_next_push:
            self.fail_next_push = False
            raise RuntimeError("Simulated Google Calendar 503 error")

        existing = self.events.get(external_id)
        if existing is None:
            return
        cancelled = {
            "id": external_id,
            "etag": f'"etag-{len(self.changes) + 1}"',
            "status": "cancelled",
            "extendedProperties": existing.get("extendedProperties"),
        }
        self.events[external_id] = cancelled
        self._record_change(cancelled)

    async def list_events(
        self,
        calendar_id: str,
        sync_token: str | None = None,
        time_min: datetime | None = None,
        time_max: datetime | None = None,
    ) -> tuple[list[dict[str, Any]], str | None]:
        if sync_token is not None:
            if self.expire_next_sync_token:
                self.expire_next_sync_token = False
                raise CalendarSyncTokenExpiredError("syncToken expired (410)")
            try:
                idx = int(sync_token.split(":", 1)[1])
            except (IndexError, ValueError):
                raise CalendarSyncTokenExpiredError("invalid syncToken")
            delta = [dict(c) for c in self.changes[idx:]]
            next_token = f"tok:{len(self.changes)}"
            return delta, next_token

        all_items: list[dict[str, Any]] = []
        for ev in self.events.values():
            if ev.get("status") == "cancelled":
                all_items.append(dict(ev))
                continue
            start_obj = ev.get("start") or {}
            ev_start: datetime | None = None
            if start_obj.get("dateTime"):
                ev_start = datetime.fromisoformat(str(start_obj["dateTime"]))
            elif start_obj.get("date"):
                ev_start = datetime.fromisoformat(f"{start_obj['date']}T00:00:00+00:00")
            if ev_start is not None:
                if ev_start.tzinfo is None:
                    ev_start = ev_start.replace(tzinfo=UTC)
                if time_min is not None and ev_start < time_min:
                    continue
                if time_max is not None and ev_start > time_max:
                    continue
            all_items.append(dict(ev))

        next_token = f"tok:{len(self.changes)}"
        return all_items, next_token

    def seed_external_event(
        self,
        *,
        ext_id: str,
        summary: str,
        start_at: datetime,
        end_at: datetime,
        location: str | None = None,
    ) -> dict[str, Any]:
        item = {
            "id": ext_id,
            "etag": f'"etag-ext-{len(self.changes) + 1}"',
            "status": "confirmed",
            "summary": summary,
            "location": location,
            "start": {"dateTime": start_at.isoformat()},
            "end": {"dateTime": end_at.isoformat()},
        }
        self.events[ext_id] = item
        self._record_change(item)
        return item

    def cancel_external_event(self, ext_id: str) -> None:
        item = {
            "id": ext_id,
            "etag": f'"etag-cancel-{len(self.changes) + 1}"',
            "status": "cancelled",
        }
        self.events[ext_id] = item
        self._record_change(item)


@pytest.fixture
def fake_calendar() -> FakeCalendarProvider:
    provider = FakeCalendarProvider()
    set_calendar_provider_override(provider)
    try:
        yield provider
    finally:
        set_calendar_provider_override(None)


@pytest.mark.asyncio
async def test_calendar_unconfigured_is_safe(auth_client: AsyncClient) -> None:
    set_calendar_provider_override(None)

    status_resp = await auth_client.get("/api/calendar/status")
    assert status_resp.status_code == 200
    data = status_resp.json()
    assert data["configured"] is False
    assert data["reason"] is not None

    sync_resp = await auth_client.post("/api/calendar/sync")
    assert sync_resp.status_code == 400

    # Manual CRUD works seamlessly when Calendar is disabled
    now = datetime.now(UTC).replace(microsecond=0)
    ev_resp = await auth_client.post(
        "/api/events",
        json={
            "title": "Riunione locale",
            "start_at": now.isoformat(),
            "end_at": (now + timedelta(hours=1)).isoformat(),
        },
    )
    assert ev_resp.status_code == 201
    assert ev_resp.json()["sync_status"] is None

    task_resp = await auth_client.post(
        "/api/tasks",
        json={"title": "Task locale con scadenza", "due_at": now.isoformat()},
    )
    assert task_resp.status_code == 201


@pytest.mark.asyncio
async def test_event_lifecycle_staging_patch_delete(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    fake_calendar: FakeCalendarProvider,
) -> None:
    start_at = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)
    end_at = datetime(2026, 12, 10, 16, 0, tzinfo=UTC)

    async with test_session_maker() as db:
        rec = Recording(status="pending_review", source_device="pixel_share")
        db.add(rec)
        await db.flush()
        prop = StagingProposal(
            recording_id=rec.id,
            target_table="events",
            action="create",
            proposed_data={
                "title": "Dentista",
                "start_at": start_at.isoformat(),
                "end_at": end_at.isoformat(),
                "location": "Studio Rossi",
                "people": [],
            },
            alerts=[],
            status="pending",
        )
        db.add(prop)
        await db.commit()
        prop_id = prop.id

    # 1. Approve proposal -> creates event & pushes to Google Calendar
    app_resp = await auth_client.post(f"/api/staging/{prop_id}/approve")
    assert app_resp.status_code == 200, app_resp.text
    event_id = app_resp.json()["applied_id"]

    assert len(fake_calendar.events) == 1
    ext_id, remote_ev = next(iter(fake_calendar.events.items()))
    assert remote_ev["summary"] == "Dentista"
    assert remote_ev["location"] == "Studio Rossi"
    assert remote_ev["extendedProperties"]["private"]["mimir_entity"] == "event"
    assert remote_ev["extendedProperties"]["private"]["mimir_id"] == event_id

    get_resp = await auth_client.get(f"/api/events/{event_id}")
    assert get_resp.status_code == 200
    assert get_resp.json()["sync_status"] == "synced"

    # 2. Update event -> updates remote event
    patch_resp = await auth_client.patch(
        f"/api/events/{event_id}",
        json={"title": "Dentista (Controllo)", "location": "Via Roma 10"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["sync_status"] == "synced"
    assert fake_calendar.events[ext_id]["summary"] == "Dentista (Controllo)"
    assert fake_calendar.events[ext_id]["location"] == "Via Roma 10"

    # 3. Delete event -> deletes remote event and marks deleted_remote
    del_resp = await auth_client.delete(f"/api/events/{event_id}")
    assert del_resp.status_code == 204
    assert fake_calendar.events[ext_id]["status"] == "cancelled"

    async with test_session_maker() as db:
        sync_row = (
            await db.execute(
                select(ExternalSync).where(ExternalSync.event_id == uuid.UUID(event_id))
            )
        ).scalar_one()
        assert sync_row.sync_status == "deleted_remote"


@pytest.mark.asyncio
async def test_task_due_at_lifecycle_and_undo(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    fake_calendar: FakeCalendarProvider,
) -> None:
    # 1. Task without due_at is NOT pushed
    no_due_resp = await auth_client.post(
        "/api/tasks",
        json={"title": "Compra il latte", "list_group": "spesa"},
    )
    assert no_due_resp.status_code == 201
    assert len(fake_calendar.events) == 0

    # 2. Task with due_at IS pushed as transparent all-day reminder
    due_at = datetime(2026, 12, 12, 22, 59, tzinfo=UTC)  # 23:59 Europe/Rome
    task_resp = await auth_client.post(
        "/api/tasks",
        json={
            "title": "Invia fattura",
            "list_group": "lavoro",
            "due_at": due_at.isoformat(),
            "notes": "Controlla IVA",
        },
    )
    assert task_resp.status_code == 201
    task_id = task_resp.json()["id"]

    assert len(fake_calendar.events) == 1
    ext_id, remote_task = next(iter(fake_calendar.events.items()))
    assert remote_task["summary"] == "[Lavoro] Invia fattura"
    assert remote_task["transparency"] == "transparent"
    assert remote_task["start"] == {"date": "2026-12-12"}
    assert remote_task["end"] == {"date": "2026-12-13"}
    assert remote_task["extendedProperties"]["private"]["mimir_entity"] == "task"

    # 3. Update due_at + title -> updates remote event
    new_due = datetime(2026, 12, 14, 10, 0, tzinfo=UTC)  # 11:00 Europe/Rome
    upd_resp = await auth_client.patch(
        f"/api/tasks/{task_id}",
        json={"title": "Invia fattura urgente", "due_at": new_due.isoformat()},
    )
    assert upd_resp.status_code == 200
    assert fake_calendar.events[ext_id]["summary"] == "[Lavoro] Invia fattura urgente"
    assert fake_calendar.events[ext_id]["start"] == {"date": "2026-12-14"}
    assert "Scadenza: 11:00" in fake_calendar.events[ext_id]["description"]

    # 4. Complete task -> deleted from Google Calendar & ExternalSync row removed
    comp_resp = await auth_client.patch(f"/api/tasks/{task_id}", json={"is_completed": True})
    assert comp_resp.status_code == 200
    assert fake_calendar.events[ext_id]["status"] == "cancelled"

    async with test_session_maker() as db:
        row = (
            await db.execute(select(ExternalSync).where(ExternalSync.task_id == uuid.UUID(task_id)))
        ).scalar_one_or_none()
        assert row is None

    # 5. Reopen task -> re-pushed with fresh remote ID
    reopen_resp = await auth_client.patch(f"/api/tasks/{task_id}", json={"is_completed": False})
    assert reopen_resp.status_code == 200
    active_task_events = [
        ev for ev in fake_calendar.events.values() if ev.get("status") != "cancelled"
    ]
    assert len(active_task_events) == 1
    reopened_ext_id = active_task_events[0]["id"]

    # 6. Auto-committed task undone via /api/recordings/{id}/undo -> removed from Calendar
    async with test_session_maker() as db:
        rec = Recording(status="completed", source_device="web_desktop")
        db.add(rec)
        await db.flush()
        auto_task = Task(
            title="Prenota revisione auto",
            list_group="generale",
            due_at=datetime(2026, 12, 18, 22, 59, tzinfo=UTC),
            source_recording_id=rec.id,
        )
        db.add(auto_task)
        await db.flush()
        rec.auto_applied_refs = [
            {"table": "tasks", "id": str(auto_task.id), "title": auto_task.title, "undone": False}
        ]
        await db.commit()
        rec_id = rec.id
        auto_task_id = auto_task.id

    # Simulate initial push of the auto task via manual sync or task endpoint
    await auth_client.patch(
        f"/api/tasks/{auto_task_id}",
        json={"title": "Prenota revisione auto"},
    )
    active_after_auto = [
        ev for ev in fake_calendar.events.values() if ev.get("status") != "cancelled"
    ]
    assert len(active_after_auto) == 2

    undo_resp = await auth_client.post(f"/api/recordings/{rec_id}/undo")
    assert undo_resp.status_code == 200
    assert undo_resp.json()["undone_count"] == 1

    active_after_undo = [
        ev for ev in fake_calendar.events.values() if ev.get("status") != "cancelled"
    ]
    assert len(active_after_undo) == 1
    assert active_after_undo[0]["id"] == reopened_ext_id


@pytest.mark.asyncio
async def test_sliding_window_pull_conflict_detection_and_purge(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    fake_calendar: FakeCalendarProvider,
) -> None:
    # Seed:
    # - 1 event within window (+13 days)
    # - 1 far-future recurring instance beyond +365 days (+500 days -> must NOT be pulled)
    # - 1 Mimir task event (must be skipped on pull)
    # - 1 stale pre-existing 2030 event in local DB from google_calendar (must be purged)
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    ext_start = now + timedelta(days=13)
    ext_end = ext_start + timedelta(minutes=90)
    fake_calendar.seed_external_event(
        ext_id="ext_call_1",
        summary="Call Cliente Rossi",
        start_at=ext_start,
        end_at=ext_end,
        location="Google Meet",
    )
    fake_calendar.seed_external_event(
        ext_id="ext_far_future_2028",
        summary="Compleanno Alessandro",
        start_at=now + timedelta(days=500),
        end_at=now + timedelta(days=500, hours=1),
    )
    await auth_client.post(
        "/api/tasks",
        json={
            "title": "Task da non re-importare",
            "list_group": "lavoro",
            "due_at": (now + timedelta(days=14)).isoformat(),
        },
    )

    async with test_session_maker() as db:
        stale_ev = Event(
            title="Compleanno Alessandro",
            start_at=now + timedelta(days=900),
            end_at=now + timedelta(days=900, hours=1),
            source=GOOGLE_CALENDAR_PROVIDER,
            status="confirmed",
        )
        db.add(stale_ev)
        await db.flush()
        db.add(
            ExternalSync(
                entity_type="event",
                event_id=stale_ev.id,
                provider=GOOGLE_CALENDAR_PROVIDER,
                external_id="stale_2029_instance",
                calendar_id="test-calendar@example.com",
                sync_status="synced",
            )
        )
        await db.commit()

    # 1. Pull imports ext_call_1, skips task & far-future >365d, purges stale_2029_instance
    sync_resp = await auth_client.post("/api/calendar/sync")
    assert sync_resp.status_code == 200, sync_resp.text
    sync_data = sync_resp.json()
    assert sync_data["pull"]["created"] == 1
    assert sync_data["pull"]["deleted"] == 1
    assert sync_data["pull"]["skipped"] >= 1

    events_resp = await auth_client.get("/api/events")
    assert events_resp.status_code == 200
    events_list = events_resp.json()
    assert len(events_list) == 1
    assert events_list[0]["title"] == "Call Cliente Rossi"
    assert events_list[0]["source"] == GOOGLE_CALENDAR_PROVIDER
    assert events_list[0]["sync_status"] == "synced"

    # 2. Step 2 context lookup sees the pulled Google Calendar event as an overlapping conflict
    async with test_session_maker() as db:
        extraction = Step1Extraction(
            transcript="Devo mettere un appuntamento tra 13 giorni",
            summary="Appuntamento in conflitto",
            events=[
                ExtractedEvent(
                    temp_id="ev_new",
                    title="Dal commercialista",
                    start_at=ext_start + timedelta(minutes=30),
                    end_at=ext_start + timedelta(minutes=90),
                )
            ],
        )
        ctx = await build_local_context(db, extraction, {})
        overlaps = ctx["overlapping_events"][0]["existing_events"]
        assert len(overlaps) == 1
        assert overlaps[0]["title"] == "Call Cliente Rossi"
        assert overlaps[0]["source"] == "google_calendar"

        state = (await db.execute(select(SyncState))).scalar_one()
        assert state.last_pull_at is not None

    # 3. Remote update -> pull updates local event
    fake_calendar.seed_external_event(
        ext_id="ext_call_1",
        summary="Call Cliente Rossi (Spostata)",
        start_at=ext_start + timedelta(hours=1),
        end_at=ext_end + timedelta(hours=1),
        location="Zoom",
    )
    sync_upd = await auth_client.post("/api/calendar/sync")
    assert sync_upd.status_code == 200
    assert sync_upd.json()["pull"]["updated"] == 1

    events_after_upd = (await auth_client.get("/api/events")).json()
    assert events_after_upd[0]["title"] == "Call Cliente Rossi (Spostata)"
    assert events_after_upd[0]["location"] == "Zoom"

    # 4. Remote cancellation -> soft-deletes local event
    fake_calendar.cancel_external_event("ext_call_1")
    sync_del = await auth_client.post("/api/calendar/sync")
    assert sync_del.status_code == 200
    assert sync_del.json()["pull"]["deleted"] == 1

    events_after_del = (await auth_client.get("/api/events")).json()
    assert events_after_del == []


@pytest.mark.asyncio
async def test_push_failure_degrades_gracefully_and_retries(
    auth_client: AsyncClient,
    fake_calendar: FakeCalendarProvider,
) -> None:
    fake_calendar.fail_next_push = True
    start_at = datetime(2026, 12, 25, 12, 0, tzinfo=UTC)
    end_at = datetime(2026, 12, 25, 14, 0, tzinfo=UTC)

    ev_resp = await auth_client.post(
        "/api/events",
        json={
            "title": "Pranzo di Natale",
            "start_at": start_at.isoformat(),
            "end_at": end_at.isoformat(),
        },
    )
    assert ev_resp.status_code == 201
    ev_data = ev_resp.json()
    assert ev_data["sync_status"] == "pending_push"
    assert len(fake_calendar.events) == 0

    status_before = (await auth_client.get("/api/calendar/status")).json()
    assert status_before["pending_count"] == 1

    retry_resp = await auth_client.post("/api/calendar/sync")
    assert retry_resp.status_code == 200
    assert retry_resp.json()["push"]["retried"] == 1
    assert retry_resp.json()["push"]["succeeded"] == 1
    assert retry_resp.json()["status"]["pending_count"] == 0
    assert retry_resp.json()["status"]["synced_events_count"] == 1

    refetched = (await auth_client.get(f"/api/events/{ev_data['id']}")).json()
    assert refetched["sync_status"] == "synced"
