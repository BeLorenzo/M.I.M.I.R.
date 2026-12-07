import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import require_auth
from app.database import get_db
from app.models.event import Event, EventPerson
from app.models.sync import ExternalSync
from app.routers._helpers import apply_updates, ensure_people_exist
from app.schemas.event import EventCreate, EventOut, EventPersonLink, EventUpdate
from app.services.google_calendar import GOOGLE_CALENDAR_PROVIDER, sync_event_to_calendar

router = APIRouter(
    prefix="/api/events",
    tags=["events"],
    dependencies=[Depends(require_auth)],
)


async def _get_event_or_404(db: AsyncSession, event_id: uuid.UUID) -> Event:
    stmt = (
        select(Event)
        .options(selectinload(Event.people_links))
        .where(Event.id == event_id, Event.deleted_at.is_(None))
    )
    event = (await db.execute(stmt)).scalar_one_or_none()
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    return event


def _dedupe_event_people(links: list[EventPersonLink]) -> list[EventPersonLink]:
    seen: dict[uuid.UUID, EventPersonLink] = {}
    for link in links:
        seen[link.person_id] = link
    return list(seen.values())


async def _load_event_sync_map(
    db: AsyncSession, event_ids: list[uuid.UUID]
) -> dict[uuid.UUID, str]:
    if not event_ids:
        return {}
    rows = (
        await db.execute(
            select(ExternalSync.event_id, ExternalSync.sync_status).where(
                ExternalSync.provider == GOOGLE_CALENDAR_PROVIDER,
                ExternalSync.event_id.in_(event_ids),
            )
        )
    ).all()
    return {event_id: sync_status for event_id, sync_status in rows if event_id is not None}


@router.get("", response_model=list[EventOut])
async def list_events(
    from_at: datetime | None = None,
    to_at: datetime | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    source: str | None = None,
    person_id: uuid.UUID | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[EventOut]:
    stmt = (
        select(Event)
        .options(selectinload(Event.people_links))
        .where(Event.deleted_at.is_(None))
    )
    if from_at is not None:
        stmt = stmt.where(Event.end_at >= from_at)
    if to_at is not None:
        stmt = stmt.where(Event.start_at <= to_at)
    if status_filter:
        stmt = stmt.where(Event.status == status_filter)
    if source:
        stmt = stmt.where(Event.source == source)
    if person_id is not None:
        stmt = stmt.join(EventPerson, EventPerson.event_id == Event.id).where(
            EventPerson.person_id == person_id
        )

    stmt = stmt.order_by(Event.start_at.asc()).limit(limit).offset(offset)
    events = (await db.execute(stmt)).scalars().unique().all()
    sync_map = await _load_event_sync_map(db, [event.id for event in events])
    return [EventOut.from_model(event, sync_status=sync_map.get(event.id)) for event in events]


@router.post("", response_model=EventOut, status_code=status.HTTP_201_CREATED)
async def create_event(
    payload: EventCreate,
    db: AsyncSession = Depends(get_db),
) -> EventOut:
    people_links = _dedupe_event_people(payload.people)
    await ensure_people_exist(db, [link.person_id for link in people_links])

    data = payload.model_dump(exclude={"people"})
    event = Event(**data)
    event.people_links = [
        EventPerson(person_id=link.person_id, role=link.role) for link in people_links
    ]
    db.add(event)
    await db.commit()
    event = await _get_event_or_404(db, event.id)
    sync_row = await sync_event_to_calendar(db, event)
    return EventOut.from_model(event, sync_status=sync_row.sync_status if sync_row else None)


@router.get("/{event_id}", response_model=EventOut)
async def get_event(
    event_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> EventOut:
    event = await _get_event_or_404(db, event_id)
    sync_map = await _load_event_sync_map(db, [event.id])
    return EventOut.from_model(event, sync_status=sync_map.get(event.id))


@router.patch("/{event_id}", response_model=EventOut)
async def update_event(
    event_id: uuid.UUID,
    payload: EventUpdate,
    db: AsyncSession = Depends(get_db),
) -> EventOut:
    event = await _get_event_or_404(db, event_id)
    updates = payload.model_dump(exclude_unset=True)

    new_start = updates.get("start_at", event.start_at)
    new_end = updates.get("end_at", event.end_at)
    if new_end < new_start:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_at must be greater than or equal to start_at",
        )

    people_update = updates.pop("people", None)
    apply_updates(event, updates)

    if people_update is not None:
        links = _dedupe_event_people([EventPersonLink(**item) for item in people_update])
        await ensure_people_exist(db, [link.person_id for link in links])
        event.people_links.clear()
        await db.flush()
        event.people_links.extend(
            EventPerson(person_id=link.person_id, role=link.role) for link in links
        )

    await db.commit()
    event = await _get_event_or_404(db, event.id)
    sync_row = await sync_event_to_calendar(db, event)
    if sync_row is not None:
        return EventOut.from_model(event, sync_status=sync_row.sync_status)
    sync_map = await _load_event_sync_map(db, [event.id])
    return EventOut.from_model(event, sync_status=sync_map.get(event.id))


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(
    event_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    event = await _get_event_or_404(db, event_id)
    event.deleted_at = datetime.now(UTC)
    await db.commit()
    await sync_event_to_calendar(db, event)
