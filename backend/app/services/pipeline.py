import logging
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.idea import Idea
from app.models.person import Person
from app.models.record import Record, RecordPerson
from app.models.recording import Recording
from app.models.staging import StagingProposal
from app.models.task import Task
from app.schemas.pipeline import (
    EventRoutingDecision,
    IdeaRoutingDecision,
    PersonProposalDecision,
    RecordRoutingDecision,
    Step1Extraction,
    Step2Decision,
    TaskRoutingDecision,
    TokenUsageStep,
)
from app.services.audio import is_archived_opus_path, transcode_to_opus
from app.services.context_lookup import build_local_context, parse_uuid
from app.services.gemini_client import GeminiProvider
from app.services.google_calendar import sync_task_to_calendar
from app.services.i18n import get_active_language
from app.services.web_push import notify_recording_finished

logger = logging.getLogger("mimir.pipeline")

_MIME_BY_SUFFIX: dict[str, str] = {
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".mp3": "audio/mp3",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
    ".webm": "audio/webm",
}


def _guess_mime_type(path: Path) -> str:
    return _MIME_BY_SUFFIX.get(path.suffix.lower(), "audio/ogg")


def record_attributes_from_decision(rec: RecordRoutingDecision) -> dict[str, Any]:
    """Convert typed gift/rant details into JSONB attributes matching the DB schema."""
    attrs: dict[str, Any] = {}
    if rec.gift_details is not None:
        attrs.update(rec.gift_details.model_dump(exclude_none=True))
    if rec.rant_details is not None:
        attrs.update(rec.rant_details.model_dump(exclude_none=True))
    return attrs


def enforce_routing_guardrails(
    decision: Step2Decision,
    valid_person_ids: set[uuid.UUID],
) -> Step2Decision:
    """Apply deterministic safety rules so events, people, and alerts never auto-commit."""
    guarded = decision.model_copy(deep=True)

    for ev in guarded.events:
        ev.routing = "needs_review"
        if ev.end_at < ev.start_at:
            ev.end_at = ev.start_at + timedelta(hours=1)

    for task in guarded.tasks:
        has_alerts = len(task.alerts) > 0
        unresolved_person = False
        if task.person_id is not None:
            pid = parse_uuid(task.person_id)
            if pid is None or pid not in valid_person_ids:
                unresolved_person = True
        elif task.person_name and task.person_name.strip():
            unresolved_person = True
        if has_alerts or unresolved_person:
            task.routing = "needs_review"

    for idea in guarded.ideas:
        if idea.alerts:
            idea.routing = "needs_review"

    for rec in guarded.records:
        has_alerts = len(rec.alerts) > 0
        unresolved_person = any(
            (parse_uuid(p.person_id) is None or parse_uuid(p.person_id) not in valid_person_ids)
            for p in rec.people
        )
        if has_alerts or unresolved_person:
            rec.routing = "needs_review"

    return guarded


def _build_embedding_inputs(extraction: Step1Extraction) -> tuple[list[str], list[str]]:
    keys: list[str] = []
    texts: list[str] = []

    for task in extraction.tasks:
        keys.append(f"task:{task.temp_id}")
        texts.append(f"{task.title} {task.notes or ''}".strip())

    for idea in extraction.ideas:
        keys.append(f"idea:{idea.temp_id}")
        texts.append(f"{idea.title} {idea.summary or ''} {idea.details or ''}".strip())

    for rec in extraction.records:
        keys.append(f"record:{rec.temp_id}")
        extra = ""
        if rec.gift_details and rec.gift_details.item:
            extra = f" {rec.gift_details.item} {rec.gift_details.occasion or ''}"
        texts.append(f"{rec.kind}: {rec.title} {rec.summary}{extra}".strip())

    return keys, texts


def _aggregate_token_usage(steps: list[TokenUsageStep]) -> dict[str, Any]:
    return {
        "steps": [s.model_dump() for s in steps],
        "total_input_tokens": sum(s.input_tokens for s in steps),
        "total_output_tokens": sum(s.output_tokens for s in steps),
        "total_thought_tokens": sum(s.thought_tokens for s in steps),
        "cost_usd_est": round(sum(s.cost_usd_est for s in steps), 6),
    }


def _stage_person_proposal(
    recording_id: uuid.UUID,
    person_dec: PersonProposalDecision,
) -> StagingProposal:
    target_uuid = parse_uuid(person_dec.target_person_id)
    proposed = {
        "display_name": person_dec.display_name,
        "aliases": person_dec.aliases,
        "relation": person_dec.relation,
        "sentiment": person_dec.sentiment,
        "sentiment_note": person_dec.sentiment_note,
        "notes": person_dec.notes,
        "target_person_id": str(target_uuid) if target_uuid else None,
    }
    return StagingProposal(
        recording_id=recording_id,
        target_table="people",
        action=person_dec.action,
        target_id=target_uuid,
        proposed_data=proposed,
        alerts=[a.model_dump() for a in person_dec.alerts],
        status="pending",
    )


def _stage_event_proposal(
    recording_id: uuid.UUID,
    ev: EventRoutingDecision,
    valid_person_ids: set[uuid.UUID],
) -> StagingProposal:
    people_links = []
    for p in ev.people:
        pid = parse_uuid(p.person_id)
        people_links.append(
            {
                "person_id": str(pid) if (pid and pid in valid_person_ids) else None,
                "person_name": p.person_name,
                "role": p.role,
            }
        )
    return StagingProposal(
        recording_id=recording_id,
        target_table="events",
        action="create",
        proposed_data={
            "title": ev.title,
            "description": ev.description,
            "start_at": ev.start_at.isoformat(),
            "end_at": ev.end_at.isoformat(),
            "all_day": ev.all_day,
            "location": ev.location,
            "status": "confirmed",
            "source": "app",
            "people": people_links,
        },
        alerts=[a.model_dump() for a in ev.alerts],
        status="pending",
    )


def _stage_task_proposal(
    recording_id: uuid.UUID,
    task: TaskRoutingDecision,
    valid_person_ids: set[uuid.UUID],
    embedding: list[float] | None,
) -> StagingProposal:
    pid = parse_uuid(task.person_id)
    proposed: dict[str, Any] = {
        "title": task.title,
        "notes": task.notes,
        "list_group": task.list_group,
        "due_at": task.due_at.isoformat() if task.due_at else None,
        "priority": task.priority,
        "person_id": str(pid) if (pid and pid in valid_person_ids) else None,
        "person_name": task.person_name,
    }
    if embedding is not None:
        proposed["embedding"] = embedding
    return StagingProposal(
        recording_id=recording_id,
        target_table="tasks",
        action="create",
        proposed_data=proposed,
        alerts=[a.model_dump() for a in task.alerts],
        status="pending",
    )


def _stage_idea_proposal(
    recording_id: uuid.UUID,
    idea: IdeaRoutingDecision,
    embedding: list[float] | None,
) -> StagingProposal:
    proposed: dict[str, Any] = {
        "title": idea.title,
        "summary": idea.summary,
        "details": idea.details,
        "ai_critique": idea.ai_critique,
        "next_steps": idea.next_steps,
        "tags": idea.tags,
        "status": "active",
    }
    if embedding is not None:
        proposed["embedding"] = embedding
    return StagingProposal(
        recording_id=recording_id,
        target_table="ideas",
        action="create",
        proposed_data=proposed,
        alerts=[a.model_dump() for a in idea.alerts],
        status="pending",
    )


def _stage_record_proposal(
    recording_id: uuid.UUID,
    rec: RecordRoutingDecision,
    valid_person_ids: set[uuid.UUID],
    embedding: list[float] | None,
) -> StagingProposal:
    people_links = []
    for p in rec.people:
        pid = parse_uuid(p.person_id)
        people_links.append(
            {
                "person_id": str(pid) if (pid and pid in valid_person_ids) else None,
                "person_name": p.person_name,
                "role": p.role,
            }
        )
    proposed: dict[str, Any] = {
        "kind": rec.kind,
        "title": rec.title,
        "summary": rec.summary,
        "occurred_on": rec.occurred_on.isoformat() if rec.occurred_on else None,
        "attributes": record_attributes_from_decision(rec),
        "tags": rec.tags,
        "people": people_links,
    }
    if embedding is not None:
        proposed["embedding"] = embedding
    return StagingProposal(
        recording_id=recording_id,
        target_table="records",
        action="create",
        proposed_data=proposed,
        alerts=[a.model_dump() for a in rec.alerts],
        status="pending",
    )


async def process_recording(
    db: AsyncSession,
    recording_id: uuid.UUID,
    provider: GeminiProvider,
    storage_root: Path,
) -> Recording:
    """Execute the full Phase 2 audio -> Opus -> Gemini 2-step -> routing pipeline."""
    recording = (
        await db.execute(select(Recording).where(Recording.id == recording_id))
    ).scalar_one_or_none()
    if recording is None:
        raise ValueError(f"Recording {recording_id} not found")

    try:
        if not recording.audio_path:
            raise ValueError(f"Recording {recording_id} has no audio_path")

        audio_path = Path(recording.audio_path)
        if not audio_path.exists():
            raise FileNotFoundError(f"Audio file not found: {audio_path}")

        if not is_archived_opus_path(audio_path, storage_root):
            opus_path, duration_sec = await transcode_to_opus(
                input_path=audio_path,
                storage_root=storage_root,
                recording_id=recording.id,
                recorded_at=recording.recorded_at,
            )
            recording.audio_path = str(opus_path)
            if duration_sec > 0:
                recording.duration_sec = duration_sec
            audio_path = opus_path
            await db.commit()
            await db.refresh(recording)

        people_rows = (
            await db.execute(select(Person).where(Person.archived_at.is_(None)))
        ).scalars().all()
        valid_person_ids = {p.id for p in people_rows}
        people_directory = [
            {
                "id": str(p.id),
                "display_name": p.display_name,
                "aliases": list(p.aliases or []),
                "relation": p.relation,
                "sentiment": p.sentiment,
            }
            for p in people_rows
        ]

        active_lang = await get_active_language(db)
        usage_steps: list[TokenUsageStep] = []

        # Step 1: Audio understanding
        extraction, step1_usage = await provider.extract_audio(
            audio_path=audio_path,
            mime_type=_guess_mime_type(audio_path),
            recorded_at_iso=recording.recorded_at.isoformat(),
            people_directory=people_directory,
            language=active_lang,
        )
        usage_steps.append(step1_usage)
        recording.transcript = extraction.transcript
        recording.summary = extraction.summary
        recording.raw_extraction = extraction.model_dump(mode="json")
        await db.commit()
        await db.refresh(recording)

        # Embeddings for extracted tasks / ideas / records
        emb_keys, emb_texts = _build_embedding_inputs(extraction)
        vectors, emb_usage = await provider.embed_texts(emb_texts)
        if emb_texts:
            usage_steps.append(emb_usage)
        item_embeddings: dict[str, list[float]] = dict(zip(emb_keys, vectors, strict=False))

        # Local Postgres + pgvector lookup
        local_context = await build_local_context(db, extraction, item_embeddings)

        # Step 2: Cross-check, alerts & routing
        raw_decision, step2_usage = await provider.cross_check_and_route(
            extraction, local_context, language=active_lang
        )
        usage_steps.append(step2_usage)
        decision = enforce_routing_guardrails(raw_decision, valid_person_ids)

        auto_refs: list[dict[str, Any]] = []
        auto_committed_due_tasks: list[Task] = []
        staged_count = 0

        for person_dec in decision.people:
            db.add(_stage_person_proposal(recording.id, person_dec))
            staged_count += 1

        for ev in decision.events:
            db.add(_stage_event_proposal(recording.id, ev, valid_person_ids))
            staged_count += 1

        for task_dec in decision.tasks:
            emb = item_embeddings.get(f"task:{task_dec.source_temp_id}")
            if task_dec.routing == "auto_commit":
                pid = parse_uuid(task_dec.person_id)
                task = Task(
                    title=task_dec.title,
                    notes=task_dec.notes,
                    list_group=task_dec.list_group,
                    due_at=task_dec.due_at,
                    priority=task_dec.priority,
                    person_id=pid if (pid and pid in valid_person_ids) else None,
                    source_recording_id=recording.id,
                    embedding=emb,
                )
                db.add(task)
                await db.flush()
                if task.due_at is not None:
                    auto_committed_due_tasks.append(task)
                auto_refs.append(
                    {"table": "tasks", "id": str(task.id), "title": task.title, "undone": False}
                )
            else:
                db.add(_stage_task_proposal(recording.id, task_dec, valid_person_ids, emb))
                staged_count += 1

        for idea_dec in decision.ideas:
            emb = item_embeddings.get(f"idea:{idea_dec.source_temp_id}")
            if idea_dec.routing == "auto_commit":
                idea = Idea(
                    title=idea_dec.title,
                    summary=idea_dec.summary,
                    details=idea_dec.details,
                    ai_critique=idea_dec.ai_critique,
                    next_steps=idea_dec.next_steps,
                    tags=idea_dec.tags,
                    status="active",
                    source_recording_id=recording.id,
                    embedding=emb,
                )
                db.add(idea)
                await db.flush()
                auto_refs.append(
                    {"table": "ideas", "id": str(idea.id), "title": idea.title, "undone": False}
                )
            else:
                db.add(_stage_idea_proposal(recording.id, idea_dec, emb))
                staged_count += 1

        for rec_dec in decision.records:
            emb = item_embeddings.get(f"record:{rec_dec.source_temp_id}")
            if rec_dec.routing == "auto_commit":
                record = Record(
                    kind=rec_dec.kind,
                    title=rec_dec.title,
                    summary=rec_dec.summary,
                    occurred_on=rec_dec.occurred_on,
                    attributes=record_attributes_from_decision(rec_dec),
                    tags=rec_dec.tags,
                    source_recording_id=recording.id,
                    embedding=emb,
                )
                seen_links: set[tuple[uuid.UUID, str]] = set()
                for p_link in rec_dec.people:
                    pid = parse_uuid(p_link.person_id)
                    if pid and pid in valid_person_ids and (pid, p_link.role) not in seen_links:
                        seen_links.add((pid, p_link.role))
                        record.people_links.append(RecordPerson(person_id=pid, role=p_link.role))
                db.add(record)
                await db.flush()
                auto_refs.append(
                    {"table": "records", "id": str(record.id), "title": record.title, "undone": False}
                )
            else:
                db.add(_stage_record_proposal(recording.id, rec_dec, valid_person_ids, emb))
                staged_count += 1

        recording.auto_applied_refs = auto_refs
        recording.token_usage = _aggregate_token_usage(usage_steps)
        recording.error_message = None

        if staged_count > 0 and len(auto_refs) > 0:
            recording.status = "partial_auto"
        elif staged_count > 0:
            recording.status = "pending_review"
        else:
            recording.status = "completed"

        await db.commit()
        await db.refresh(recording)
        for task in auto_committed_due_tasks:
            try:
                await sync_task_to_calendar(db, task, language=active_lang)
            except Exception as cal_exc:
                logger.warning("Best-effort task calendar sync failed for %s: %s", task.id, cal_exc)
        try:
            await notify_recording_finished(
                db, recording, staged_count, len(auto_refs), language=active_lang
            )
        except Exception as push_exc:
            logger.warning("Best-effort recording Web Push failed for %s: %s", recording.id, push_exc)
        return recording
    except Exception as exc:
        await db.rollback()
        failed_rec = (
            await db.execute(select(Recording).where(Recording.id == recording_id))
        ).scalar_one_or_none()
        if failed_rec is not None:
            failed_rec.status = "failed"
            failed_rec.error_message = str(exc)[:1000]
            await db.commit()
            try:
                fail_lang = await get_active_language(db)
                await notify_recording_finished(db, failed_rec, 0, 0, language=fail_lang)
            except Exception as push_exc:
                logger.warning("Best-effort failure Web Push failed for %s: %s", failed_rec.id, push_exc)
        raise
