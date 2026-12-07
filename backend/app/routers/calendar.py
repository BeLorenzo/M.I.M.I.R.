from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.config import settings
from app.database import get_db
from app.models.sync import ExternalSync, SyncState
from app.services.google_calendar import (
    GOOGLE_CALENDAR_PROVIDER,
    get_active_calendar_id,
    get_calendar_config_status,
    run_calendar_sync_cycle,
)

router = APIRouter(
    prefix="/api/calendar",
    tags=["calendar"],
    dependencies=[Depends(require_auth)],
)


class CalendarStatusOut(BaseModel):
    enabled: bool
    configured: bool
    reason: str | None
    calendar_id: str | None
    sync_interval_min: int
    last_pull_at: datetime | None
    last_error: str | None
    synced_events_count: int
    synced_tasks_count: int
    pending_count: int
    error_count: int


class CalendarSyncResponse(BaseModel):
    push: dict[str, int]
    pull: dict[str, int]
    status: CalendarStatusOut


async def _build_calendar_status(db: AsyncSession) -> CalendarStatusOut:
    configured, reason = get_calendar_config_status()
    calendar_id = get_active_calendar_id() or None

    state = None
    if calendar_id:
        state = (
            await db.execute(
                select(SyncState).where(
                    SyncState.provider == GOOGLE_CALENDAR_PROVIDER,
                    SyncState.calendar_id == calendar_id,
                )
            )
        ).scalar_one_or_none()

    synced_events_count = (
        await db.execute(
            select(func.count(ExternalSync.id)).where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.entity_type == "event",
                ExternalSync.sync_status == "synced",
            )
        )
    ).scalar_one()

    synced_tasks_count = (
        await db.execute(
            select(func.count(ExternalSync.id)).where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.entity_type == "task",
                ExternalSync.sync_status == "synced",
            )
        )
    ).scalar_one()

    pending_count = (
        await db.execute(
            select(func.count(ExternalSync.id)).where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.sync_status.in_(["pending_push", "pending_delete"]),
            )
        )
    ).scalar_one()

    error_count = (
        await db.execute(
            select(func.count(ExternalSync.id)).where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.sync_status == "error",
            )
        )
    ).scalar_one()

    return CalendarStatusOut(
        enabled=settings.google_calendar_enabled or configured,
        configured=configured,
        reason=reason,
        calendar_id=calendar_id,
        sync_interval_min=settings.google_calendar_sync_interval_min,
        last_pull_at=state.last_pull_at if state else None,
        last_error=state.last_error if state else None,
        synced_events_count=int(synced_events_count),
        synced_tasks_count=int(synced_tasks_count),
        pending_count=int(pending_count),
        error_count=int(error_count),
    )


@router.get("/status", response_model=CalendarStatusOut)
async def get_calendar_status(db: AsyncSession = Depends(get_db)) -> CalendarStatusOut:
    """Return Google Calendar configuration, last pull timestamp, and sync counters."""
    return await _build_calendar_status(db)


@router.post("/sync", response_model=CalendarSyncResponse)
async def trigger_calendar_sync(db: AsyncSession = Depends(get_db)) -> CalendarSyncResponse:
    """Manually trigger pending push retries and an incremental Google Calendar pull."""
    configured, reason = get_calendar_config_status()
    if not configured:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=reason or "Google Calendar non configurato",
        )

    try:
        result: dict[str, Any] = await run_calendar_sync_cycle(db)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Errore sincronizzazione Google Calendar: {exc}",
        ) from exc

    cal_status = await _build_calendar_status(db)
    return CalendarSyncResponse(
        push=result["push"],
        pull=result["pull"],
        status=cal_status,
    )
