import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.event import Event
from app.models.idea import Idea
from app.models.person import Person
from app.models.record import Record, RecordPerson
from app.models.staging import StagingProposal
from app.models.task import Task
from app.schemas.pipeline import Step1Extraction


def _as_utc(dt: datetime) -> datetime:
    """Normalize a naive or aware datetime to UTC for safe comparisons."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _parse_iso_dt(value: Any) -> datetime | None:
    """Safely parse an ISO-8601 string or datetime into UTC."""
    if isinstance(value, datetime):
        return _as_utc(value)
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return None
        try:
            return _as_utc(datetime.fromisoformat(cleaned))
        except ValueError:
            return None
    return None


def parse_uuid(value: str | None) -> uuid.UUID | None:
    """Safely parse a string UUID, returning None on invalid input."""
    if not value:
        return None
    try:
        return uuid.UUID(str(value).strip())
    except (ValueError, AttributeError):
        return None


def _matches_person(person: Person, spoken_name: str) -> bool:
    needle = spoken_name.strip().lower()
    if not needle:
        return False
    if needle in person.display_name.lower():
        return True
    if person.relation and needle == person.relation.strip().lower():
        return True
    for alias in person.aliases or []:
        if needle == alias.strip().lower() or needle in alias.strip().lower():
            return True
    return False


def _serialize_record_brief(record: Record, similarity: float | None = None) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": str(record.id),
        "kind": record.kind,
        "title": record.title,
        "summary": record.summary,
        "occurred_on": record.occurred_on.isoformat() if record.occurred_on else None,
        "attributes": record.attributes or {},
        "tags": list(record.tags or []),
    }
    if similarity is not None:
        data["similarity"] = round(float(similarity), 4)
    return data


async def build_local_context(
    db: AsyncSession,
    extraction: Step1Extraction,
    item_embeddings: dict[str, list[float]],
) -> dict[str, Any]:
    """Query Postgres + pgvector for person history, semantic matches, and calendar overlaps."""
    all_people = (
        await db.execute(select(Person).where(Person.archived_at.is_(None)))
    ).scalars().all()
    people_by_id: dict[uuid.UUID, Person] = {p.id: p for p in all_people}

    candidate_person_ids: set[uuid.UUID] = set()
    spoken_names: set[str] = set()

    for mention in extraction.people_mentions:
        if pid := parse_uuid(mention.matched_person_id):
            if pid in people_by_id:
                candidate_person_ids.add(pid)
        for cand in mention.candidate_person_ids:
            if pid := parse_uuid(cand):
                if pid in people_by_id:
                    candidate_person_ids.add(pid)
        if mention.spoken_name:
            spoken_names.add(mention.spoken_name)

    for rec in extraction.records:
        for role_link in rec.mentioned_people:
            if pid := parse_uuid(role_link.matched_person_id):
                if pid in people_by_id:
                    candidate_person_ids.add(pid)
            if role_link.spoken_name:
                spoken_names.add(role_link.spoken_name)

    for ev in extraction.events:
        spoken_names.update(name for name in ev.mentioned_people if name)

    for task in extraction.tasks:
        if task.mentioned_person:
            spoken_names.add(task.mentioned_person)

    for person in all_people:
        if any(_matches_person(person, name) for name in spoken_names):
            candidate_person_ids.add(person.id)

    people_contexts: list[dict[str, Any]] = []
    for pid in sorted(candidate_person_ids, key=str):
        person = people_by_id[pid]

        recent_stmt = (
            select(Record)
            .join(RecordPerson, RecordPerson.record_id == Record.id)
            .where(RecordPerson.person_id == pid, Record.deleted_at.is_(None))
            .order_by(Record.occurred_on.desc().nullslast(), Record.created_at.desc())
            .limit(15)
        )
        recent_records = (await db.execute(recent_stmt)).scalars().all()

        rants_stmt = (
            select(Record)
            .join(RecordPerson, RecordPerson.record_id == Record.id)
            .where(
                RecordPerson.person_id == pid,
                Record.kind == "rant",
                Record.deleted_at.is_(None),
            )
            .order_by(Record.created_at.desc())
            .limit(10)
        )
        past_rants = (await db.execute(rants_stmt)).scalars().all()

        semantic_by_record: dict[str, list[dict[str, Any]]] = {}
        for ext_rec in extraction.records:
            vec = item_embeddings.get(f"record:{ext_rec.temp_id}")
            if not vec:
                continue
            distance = Record.embedding.cosine_distance(vec)
            sim_col = (1.0 - distance).label("similarity")
            sem_stmt = (
                select(Record, sim_col)
                .join(RecordPerson, RecordPerson.record_id == Record.id)
                .where(
                    RecordPerson.person_id == pid,
                    Record.deleted_at.is_(None),
                    Record.embedding.is_not(None),
                )
                .order_by(distance)
                .limit(5)
            )
            sem_rows = (await db.execute(sem_stmt)).all()
            if sem_rows:
                semantic_by_record[ext_rec.temp_id] = [
                    _serialize_record_brief(rec, sim) for rec, sim in sem_rows
                ]

        people_contexts.append(
            {
                "id": str(person.id),
                "display_name": person.display_name,
                "aliases": list(person.aliases or []),
                "relation": person.relation,
                "sentiment": person.sentiment,
                "sentiment_note": person.sentiment_note,
                "recent_records": [_serialize_record_brief(r) for r in recent_records],
                "past_rants": [_serialize_record_brief(r) for r in past_rants],
                "semantic_record_matches": semantic_by_record,
            }
        )

    overlapping_events: list[dict[str, Any]] = []
    pending_event_proposals: list[StagingProposal] = []
    if extraction.events:
        pending_event_proposals = (
            await db.execute(
                select(StagingProposal)
                .where(
                    StagingProposal.target_table == "events",
                    StagingProposal.status == "pending",
                )
                .order_by(StagingProposal.created_at.desc())
                .limit(50)
            )
        ).scalars().all()

    for ev in extraction.events:
        win_start = ev.start_at - timedelta(hours=3)
        win_end = ev.end_at + timedelta(hours=3)
        ev_stmt = (
            select(Event)
            .options(selectinload(Event.people_links))
            .where(
                Event.deleted_at.is_(None),
                Event.status != "cancelled",
                Event.end_at >= win_start,
                Event.start_at <= win_end,
            )
            .order_by(Event.start_at.asc())
            .limit(15)
        )
        matches = (await db.execute(ev_stmt)).scalars().unique().all()
        existing_events: list[dict[str, Any]] = [
            {
                "id": str(m.id),
                "title": m.title,
                "description": m.description,
                "start_at": m.start_at.isoformat(),
                "end_at": m.end_at.isoformat(),
                "location": m.location,
                "source": m.source,
            }
            for m in matches
        ]

        win_start_utc = _as_utc(win_start)
        win_end_utc = _as_utc(win_end)
        for sp in pending_event_proposals:
            pdata = sp.proposed_data or {}
            sp_start = _parse_iso_dt(pdata.get("start_at"))
            if sp_start is None:
                continue
            sp_end = _parse_iso_dt(pdata.get("end_at")) or (sp_start + timedelta(hours=1))
            if sp_end >= win_start_utc and sp_start <= win_end_utc:
                existing_events.append(
                    {
                        "id": str(sp.id),
                        "title": pdata.get("title"),
                        "description": pdata.get("description"),
                        "start_at": pdata.get("start_at"),
                        "end_at": pdata.get("end_at"),
                        "location": pdata.get("location"),
                        "source": "pending_inbox",
                    }
                )

        overlapping_events.append(
            {
                "for_temp_id": ev.temp_id,
                "existing_events": existing_events,
            }
        )

    open_tasks: list[dict[str, Any]] = []
    if extraction.tasks:
        open_task_rows = (
            await db.execute(
                select(Task)
                .where(Task.deleted_at.is_(None), Task.is_completed.is_(False))
                .order_by(Task.created_at.desc())
                .limit(50)
            )
        ).scalars().all()
        for t in open_task_rows:
            open_tasks.append(
                {
                    "id": str(t.id),
                    "title": t.title,
                    "notes": t.notes,
                    "list_group": t.list_group,
                    "due_at": t.due_at.isoformat() if t.due_at else None,
                    "source": "open_task",
                }
            )

        pending_task_proposals = (
            await db.execute(
                select(StagingProposal)
                .where(
                    StagingProposal.target_table == "tasks",
                    StagingProposal.status == "pending",
                )
                .order_by(StagingProposal.created_at.desc())
                .limit(20)
            )
        ).scalars().all()
        for sp in pending_task_proposals:
            pdata = sp.proposed_data or {}
            open_tasks.append(
                {
                    "id": str(sp.id),
                    "title": pdata.get("title"),
                    "notes": pdata.get("notes"),
                    "list_group": pdata.get("list_group"),
                    "due_at": pdata.get("due_at"),
                    "source": "pending_inbox",
                }
            )

    similar_tasks: list[dict[str, Any]] = []
    for ext_task in extraction.tasks:
        vec = item_embeddings.get(f"task:{ext_task.temp_id}")
        if not vec:
            continue
        distance = Task.embedding.cosine_distance(vec)
        sim_col = (1.0 - distance).label("similarity")
        t_stmt = (
            select(Task, sim_col)
            .where(
                Task.deleted_at.is_(None),
                Task.is_completed.is_(False),
                Task.embedding.is_not(None),
            )
            .order_by(distance)
            .limit(3)
        )
        t_rows = (await db.execute(t_stmt)).all()
        if t_rows:
            similar_tasks.append(
                {
                    "for_temp_id": ext_task.temp_id,
                    "matches": [
                        {
                            "id": str(t.id),
                            "title": t.title,
                            "notes": t.notes,
                            "list_group": t.list_group,
                            "due_at": t.due_at.isoformat() if t.due_at else None,
                            "similarity": round(float(sim), 4),
                        }
                        for t, sim in t_rows
                    ],
                }
            )

    similar_ideas: list[dict[str, Any]] = []
    for ext_idea in extraction.ideas:
        vec = item_embeddings.get(f"idea:{ext_idea.temp_id}")
        if not vec:
            continue
        distance = Idea.embedding.cosine_distance(vec)
        sim_col = (1.0 - distance).label("similarity")
        i_stmt = (
            select(Idea, sim_col)
            .where(Idea.deleted_at.is_(None), Idea.embedding.is_not(None))
            .order_by(distance)
            .limit(3)
        )
        i_rows = (await db.execute(i_stmt)).all()
        if i_rows:
            similar_ideas.append(
                {
                    "for_temp_id": ext_idea.temp_id,
                    "matches": [
                        {
                            "id": str(idea.id),
                            "title": idea.title,
                            "status": idea.status,
                            "similarity": round(float(sim), 4),
                        }
                        for idea, sim in i_rows
                    ],
                }
            )

    return {
        "people_contexts": people_contexts,
        "overlapping_events": overlapping_events,
        "open_tasks": open_tasks,
        "similar_tasks": similar_tasks,
        "similar_ideas": similar_ideas,
    }
