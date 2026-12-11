import uuid
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.database import get_db
from app.models.event import Event, EventPerson
from app.models.idea import Idea
from app.models.person import Person
from app.models.record import Record, RecordPerson
from app.models.recording import Recording
from app.models.staging import StagingProposal
from app.models.task import Task
from app.routers._helpers import ensure_people_exist
from app.schemas.staging import (
    ApproveAllRequest,
    ApproveProposalRequest,
    ApproveProposalResponse,
    StagingProposalOut,
)
from app.services.context_lookup import parse_uuid
from app.services.google_calendar import sync_event_to_calendar, sync_task_to_calendar
from app.services.i18n import normalize_list_group

router = APIRouter(
    prefix="/api/staging",
    tags=["staging"],
    dependencies=[Depends(require_auth)],
)

_TABLE_APPLY_ORDER = {
    "people": 0,
    "events": 1,
    "tasks": 2,
    "ideas": 3,
    "records": 4,
}


def _parse_datetime(value: Any, field_name: str) -> datetime:
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid datetime for {field_name}: {value}",
            ) from exc
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail=f"Missing or invalid datetime for {field_name}",
    )


def _parse_optional_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid date: {value}",
            ) from exc
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail="Invalid date value",
    )


def _merge_unique_strings(existing: list[str], additions: list[str]) -> list[str]:
    seen = {s.strip().lower(): s for s in existing if s and s.strip()}
    result = list(existing)
    for item in additions:
        cleaned = item.strip()
        if cleaned and cleaned.lower() not in seen:
            seen[cleaned.lower()] = cleaned
            result.append(cleaned)
    return result


async def _get_proposal_or_404(db: AsyncSession, proposal_id: uuid.UUID) -> StagingProposal:
    proposal = (
        await db.execute(select(StagingProposal).where(StagingProposal.id == proposal_id))
    ).scalar_one_or_none()
    if proposal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proposal not found")
    return proposal


async def _apply_person_proposal(
    db: AsyncSession,
    proposal: StagingProposal,
    data: dict[str, Any],
) -> uuid.UUID:
    if proposal.action == "create":
        display_name = (data.get("display_name") or "").strip()
        if not display_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="display_name is required",
            )
        person = Person(
            display_name=display_name,
            aliases=list(data.get("aliases") or []),
            relation=data.get("relation"),
            sentiment=data.get("sentiment"),
            sentiment_note=data.get("sentiment_note"),
            extra_metadata=dict(data.get("metadata") or {}),
            notes=data.get("notes"),
        )
        db.add(person)
        await db.flush()
        return person.id

    target_uuid = proposal.target_id or parse_uuid(data.get("target_person_id"))
    if target_uuid is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="target_person_id is required for update/merge_person",
        )
    person = (
        await db.execute(
            select(Person).where(Person.id == target_uuid, Person.archived_at.is_(None))
        )
    ).scalar_one_or_none()
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target person not found")

    incoming_aliases = list(data.get("aliases") or [])
    if proposal.action == "merge_person":
        proposed_name = (data.get("display_name") or "").strip()
        if proposed_name and proposed_name.lower() != person.display_name.lower():
            incoming_aliases.append(proposed_name)
        person.aliases = _merge_unique_strings(list(person.aliases or []), incoming_aliases)
    else:
        if "display_name" in data and data["display_name"]:
            person.display_name = data["display_name"].strip()
        if incoming_aliases:
            person.aliases = _merge_unique_strings(list(person.aliases or []), incoming_aliases)

    for field in ("relation", "sentiment", "sentiment_note", "notes"):
        if field in data and data[field] is not None:
            setattr(person, field, data[field])

    await db.flush()
    return person.id


async def _resolve_person_id(
    db: AsyncSession,
    raw_id: Any,
    raw_name: Any = None,
) -> uuid.UUID | None:
    """Resolve an explicit UUID or unambiguously match a person by name, alias, or relation."""
    pid = parse_uuid(raw_id)
    if pid is not None:
        exists = (
            await db.execute(
                select(Person.id).where(Person.id == pid, Person.archived_at.is_(None))
            )
        ).scalar_one_or_none()
        if exists is not None:
            return pid

    needle = str(raw_name).strip().lower() if raw_name else ""
    if not needle:
        return None

    people = (
        await db.execute(select(Person).where(Person.archived_at.is_(None)))
    ).scalars().all()

    exact_names = [p.id for p in people if p.display_name.strip().lower() == needle]
    if len(exact_names) == 1:
        return exact_names[0]

    exact_aliases = [
        p.id for p in people if any(a.strip().lower() == needle for a in (p.aliases or []))
    ]
    if len(exact_aliases) == 1:
        return exact_aliases[0]

    exact_relations = [
        p.id for p in people if p.relation and p.relation.strip().lower() == needle
    ]
    if len(exact_relations) == 1:
        return exact_relations[0]

    partial_names = [p.id for p in people if needle in p.display_name.strip().lower()]
    if len(partial_names) == 1:
        return partial_names[0]

    return None


async def _apply_event_proposal(
    db: AsyncSession,
    proposal: StagingProposal,
    data: dict[str, Any],
) -> uuid.UUID:
    start_at = _parse_datetime(data.get("start_at"), "start_at")
    end_at = _parse_datetime(data.get("end_at"), "end_at")
    if end_at < start_at:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="end_at must be greater than or equal to start_at",
        )

    raw_people = list(data.get("people") or [])
    valid_links: list[tuple[uuid.UUID, str]] = []
    seen_ids: set[uuid.UUID] = set()
    for item in raw_people:
        if not isinstance(item, dict):
            continue
        pid = await _resolve_person_id(
            db,
            item.get("person_id"),
            item.get("person_name") or item.get("role"),
        )
        if pid is not None and pid not in seen_ids:
            seen_ids.add(pid)
            role = item.get("role") or "participant"
            valid_links.append((pid, role))

    await ensure_people_exist(db, [pid for pid, _ in valid_links])

    event = Event(
        title=data.get("title") or "Evento",
        description=data.get("description"),
        start_at=start_at,
        end_at=end_at,
        all_day=bool(data.get("all_day", False)),
        location=data.get("location"),
        status=data.get("status") or "confirmed",
        source=data.get("source") or "app",
        source_recording_id=proposal.recording_id,
    )
    event.people_links = [EventPerson(person_id=pid, role=role) for pid, role in valid_links]
    db.add(event)
    await db.flush()
    return event.id


async def _apply_task_proposal(
    db: AsyncSession,
    proposal: StagingProposal,
    data: dict[str, Any],
) -> uuid.UUID:
    person_id = await _resolve_person_id(db, data.get("person_id"), data.get("person_name"))
    if person_id is not None:
        await ensure_people_exist(db, [person_id])

    due_at = _parse_datetime(data["due_at"], "due_at") if data.get("due_at") else None
    task = Task(
        title=data.get("title") or "Task",
        notes=data.get("notes"),
        list_group=normalize_list_group(data.get("list_group") or "general"),
        due_at=due_at,
        priority=int(data.get("priority", 0)),
        person_id=person_id,
        source_recording_id=proposal.recording_id,
        embedding=data.get("embedding"),
    )
    db.add(task)
    await db.flush()
    return task.id


async def _apply_idea_proposal(
    db: AsyncSession,
    proposal: StagingProposal,
    data: dict[str, Any],
) -> uuid.UUID:
    idea = Idea(
        title=data.get("title") or "Idea",
        summary=data.get("summary"),
        details=data.get("details"),
        ai_critique=data.get("ai_critique"),
        next_steps=list(data.get("next_steps") or []),
        tags=list(data.get("tags") or []),
        status=data.get("status") or "active",
        source_recording_id=proposal.recording_id,
        embedding=data.get("embedding"),
    )
    db.add(idea)
    await db.flush()
    return idea.id


async def _apply_record_proposal(
    db: AsyncSession,
    proposal: StagingProposal,
    data: dict[str, Any],
) -> uuid.UUID:
    raw_people = list(data.get("people") or [])
    valid_links: list[tuple[uuid.UUID, str]] = []
    seen_pairs: set[tuple[uuid.UUID, str]] = set()
    for item in raw_people:
        if not isinstance(item, dict):
            continue
        pid = await _resolve_person_id(
            db,
            item.get("person_id"),
            item.get("person_name") or item.get("role"),
        )
        role = item.get("role") or "subject"
        if pid is not None and (pid, role) not in seen_pairs:
            seen_pairs.add((pid, role))
            valid_links.append((pid, role))

    await ensure_people_exist(db, [pid for pid, _ in valid_links])

    record = Record(
        kind=data.get("kind") or "note",
        title=data.get("title") or "Nota",
        summary=data.get("summary"),
        occurred_on=_parse_optional_date(data.get("occurred_on")),
        attributes=dict(data.get("attributes") or {}),
        tags=list(data.get("tags") or []),
        source_recording_id=proposal.recording_id,
        embedding=data.get("embedding"),
    )
    record.people_links = [RecordPerson(person_id=pid, role=role) for pid, role in valid_links]
    db.add(record)
    await db.flush()
    return record.id


async def _sync_recording_completion(db: AsyncSession, recording_id: uuid.UUID) -> None:
    pending_count = (
        await db.execute(
            select(func.count(StagingProposal.id)).where(
                StagingProposal.recording_id == recording_id,
                StagingProposal.status == "pending",
            )
        )
    ).scalar_one()
    if pending_count == 0:
        recording = (
            await db.execute(select(Recording).where(Recording.id == recording_id))
        ).scalar_one_or_none()
        if recording is not None and recording.status in {"partial_auto", "pending_review"}:
            recording.status = "completed"


async def _approve_single(
    db: AsyncSession,
    proposal: StagingProposal,
    overrides: dict[str, Any] | None,
) -> ApproveProposalResponse:
    if proposal.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Proposal is already '{proposal.status}'",
        )

    merged_data = {**(proposal.proposed_data or {}), **(overrides or {})}
    table = proposal.target_table

    if table == "people":
        applied_id = await _apply_person_proposal(db, proposal, merged_data)
    elif table == "events":
        applied_id = await _apply_event_proposal(db, proposal, merged_data)
    elif table == "tasks":
        applied_id = await _apply_task_proposal(db, proposal, merged_data)
    elif table == "ideas":
        applied_id = await _apply_idea_proposal(db, proposal, merged_data)
    elif table == "records":
        applied_id = await _apply_record_proposal(db, proposal, merged_data)
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported target_table: {table}",
        )

    proposal.status = "edited" if overrides else "approved"
    proposal.target_id = applied_id
    if overrides:
        proposal.proposed_data = merged_data

    await db.flush()
    await _sync_recording_completion(db, proposal.recording_id)
    await db.commit()
    await db.refresh(proposal)

    if table == "events":
        synced_event = (
            await db.execute(select(Event).where(Event.id == applied_id))
        ).scalar_one_or_none()
        if synced_event is not None:
            await sync_event_to_calendar(db, synced_event)
    elif table == "tasks":
        synced_task = (
            await db.execute(select(Task).where(Task.id == applied_id))
        ).scalar_one_or_none()
        if synced_task is not None and synced_task.due_at is not None:
            await sync_task_to_calendar(db, synced_task)

    return ApproveProposalResponse(
        proposal=StagingProposalOut.from_model(proposal),
        applied_table=table,
        applied_id=applied_id,
    )


@router.get("", response_model=list[StagingProposalOut])
async def list_staging_proposals(
    status_filter: str = Query(default="pending", alias="status"),
    recording_id: uuid.UUID | None = None,
    target_table: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[StagingProposalOut]:
    stmt = select(StagingProposal)
    if status_filter != "all":
        stmt = stmt.where(StagingProposal.status == status_filter)
    if recording_id is not None:
        stmt = stmt.where(StagingProposal.recording_id == recording_id)
    if target_table:
        stmt = stmt.where(StagingProposal.target_table == target_table)

    stmt = stmt.order_by(StagingProposal.created_at.asc()).limit(limit).offset(offset)
    rows = list((await db.execute(stmt)).scalars().all())
    rows.sort(key=lambda p: (_TABLE_APPLY_ORDER.get(p.target_table, 99), p.created_at))
    return [StagingProposalOut.from_model(row) for row in rows]


@router.post("/approve-all", response_model=list[ApproveProposalResponse])
async def approve_all_proposals(
    recording_id: uuid.UUID | None = Query(default=None),
    payload: ApproveAllRequest | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[ApproveProposalResponse]:
    """Approve all pending proposals (optionally filtered by recording_id)."""
    effective_recording_id = recording_id or (payload.recording_id if payload else None)
    stmt = select(StagingProposal).where(StagingProposal.status == "pending")
    if effective_recording_id is not None:
        stmt = stmt.where(StagingProposal.recording_id == effective_recording_id)

    proposals = list((await db.execute(stmt)).scalars().all())
    proposals.sort(key=lambda p: (_TABLE_APPLY_ORDER.get(p.target_table, 99), p.created_at))

    results: list[ApproveProposalResponse] = []
    for prop in proposals:
        results.append(await _approve_single(db, prop, overrides=None))
    return results


@router.get("/{proposal_id}", response_model=StagingProposalOut)
async def get_staging_proposal(
    proposal_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> StagingProposalOut:
    proposal = await _get_proposal_or_404(db, proposal_id)
    return StagingProposalOut.from_model(proposal)


@router.post("/{proposal_id}/approve", response_model=ApproveProposalResponse)
async def approve_staging_proposal(
    proposal_id: uuid.UUID,
    payload: ApproveProposalRequest | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> ApproveProposalResponse:
    proposal = await _get_proposal_or_404(db, proposal_id)
    overrides = payload.overrides if payload else None
    return await _approve_single(db, proposal, overrides=overrides)


@router.post("/{proposal_id}/reject", response_model=StagingProposalOut)
async def reject_staging_proposal(
    proposal_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> StagingProposalOut:
    proposal = await _get_proposal_or_404(db, proposal_id)
    if proposal.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Proposal is already '{proposal.status}'",
        )
    proposal.status = "rejected"
    await db.flush()
    await _sync_recording_completion(db, proposal.recording_id)
    await db.commit()
    await db.refresh(proposal)
    return StagingProposalOut.from_model(proposal)
