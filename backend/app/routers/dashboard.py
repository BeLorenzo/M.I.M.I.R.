import uuid
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import require_auth
from app.config import settings
from app.database import get_db
from app.models.event import Event
from app.models.idea import Idea
from app.models.person import Person
from app.models.record import Record
from app.models.recording import Recording
from app.models.task import Task
from app.schemas.event import EventOut
from app.schemas.idea import IdeaOut
from app.schemas.person import PersonOut
from app.schemas.record import RecordOut
from app.schemas.task import TaskOut

router = APIRouter(
    prefix="/api/dashboard",
    tags=["dashboard"],
    dependencies=[Depends(require_auth)],
)


class UsageTotals(BaseModel):
    recordings_count: int
    cost_usd_est: float
    input_tokens: int
    output_tokens: int
    thought_tokens: int


class RecordingCostItem(BaseModel):
    id: uuid.UUID
    created_at: datetime
    duration_sec: int | None
    status: str
    summary: str | None
    cost_usd_est: float
    input_tokens: int
    output_tokens: int
    thought_tokens: int


class DashboardUsageResponse(BaseModel):
    month_label: str
    monthly_credit_usd: float = 10.0
    current_month: UsageTotals
    all_time: UsageTotals
    status_counts: dict[str, int]
    recent_costs: list[RecordingCostItem]


class GlobalSearchResponse(BaseModel):
    query: str
    people: list[PersonOut]
    events: list[EventOut]
    tasks: list[TaskOut]
    ideas: list[IdeaOut]
    records: list[RecordOut]


def _extract_usage_numbers(token_usage: dict[str, Any] | None) -> tuple[float, int, int, int]:
    if not isinstance(token_usage, dict):
        return 0.0, 0, 0, 0
    cost = float(token_usage.get("cost_usd_est") or 0.0)
    in_tok = int(token_usage.get("total_input_tokens") or token_usage.get("input_tokens") or 0)
    out_tok = int(token_usage.get("total_output_tokens") or token_usage.get("output_tokens") or 0)
    thought_tok = int(
        token_usage.get("total_thought_tokens") or token_usage.get("thought_tokens") or 0
    )
    return cost, in_tok, out_tok, thought_tok


@router.get("/usage", response_model=DashboardUsageResponse)
async def get_dashboard_usage(db: AsyncSession = Depends(get_db)) -> DashboardUsageResponse:
    """Aggregate current-month and all-time Gemini token usage and costs."""
    tz = ZoneInfo(settings.tz)
    now_local = datetime.now(tz)
    month_start_local = now_local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    month_label = now_local.strftime("%Y-%m")

    rows = (
        await db.execute(select(Recording).order_by(Recording.created_at.desc()))
    ).scalars().all()

    status_counts: dict[str, int] = {}
    all_cost = 0.0
    all_in = all_out = all_thought = 0
    month_count = 0
    month_cost = 0.0
    month_in = month_out = month_thought = 0
    recent_costs: list[RecordingCostItem] = []

    for rec in rows:
        status_counts[rec.status] = status_counts.get(rec.status, 0) + 1
        cost, in_tok, out_tok, thought_tok = _extract_usage_numbers(rec.token_usage)
        all_cost += cost
        all_in += in_tok
        all_out += out_tok
        all_thought += thought_tok

        rec_local = rec.created_at.astimezone(tz)
        if rec_local >= month_start_local:
            month_count += 1
            month_cost += cost
            month_in += in_tok
            month_out += out_tok
            month_thought += thought_tok

        if rec.token_usage is not None and len(recent_costs) < 15:
            recent_costs.append(
                RecordingCostItem(
                    id=rec.id,
                    created_at=rec.created_at,
                    duration_sec=rec.duration_sec,
                    status=rec.status,
                    summary=rec.summary,
                    cost_usd_est=round(cost, 6),
                    input_tokens=in_tok,
                    output_tokens=out_tok,
                    thought_tokens=thought_tok,
                )
            )

    return DashboardUsageResponse(
        month_label=month_label,
        current_month=UsageTotals(
            recordings_count=month_count,
            cost_usd_est=round(month_cost, 6),
            input_tokens=month_in,
            output_tokens=month_out,
            thought_tokens=month_thought,
        ),
        all_time=UsageTotals(
            recordings_count=len(rows),
            cost_usd_est=round(all_cost, 6),
            input_tokens=all_in,
            output_tokens=all_out,
            thought_tokens=all_thought,
        ),
        status_counts=status_counts,
        recent_costs=recent_costs,
    )


@router.get("/search", response_model=GlobalSearchResponse)
async def global_search(
    q: str = Query(min_length=1, max_length=200),
    limit: int = Query(default=10, ge=1, le=30),
    db: AsyncSession = Depends(get_db),
) -> GlobalSearchResponse:
    """Unified search across people, events, tasks, ideas, and records."""
    query_text = q.strip()
    if not query_text:
        return GlobalSearchResponse(
            query="",
            people=[],
            events=[],
            tasks=[],
            ideas=[],
            records=[],
        )

    pattern = f"%{query_text}%"

    people_rows = (
        await db.execute(
            select(Person)
            .where(
                Person.archived_at.is_(None),
                or_(
                    Person.display_name.ilike(pattern),
                    Person.notes.ilike(pattern),
                    func.array_to_string(Person.aliases, " ").ilike(pattern),
                ),
            )
            .order_by(Person.display_name.asc())
            .limit(limit)
        )
    ).scalars().all()

    events_rows = (
        await db.execute(
            select(Event)
            .options(selectinload(Event.people_links))
            .where(
                Event.deleted_at.is_(None),
                or_(
                    Event.title.ilike(pattern),
                    Event.description.ilike(pattern),
                    Event.location.ilike(pattern),
                ),
            )
            .order_by(Event.start_at.desc())
            .limit(limit)
        )
    ).scalars().unique().all()

    tasks_rows = (
        await db.execute(
            select(Task)
            .where(
                Task.deleted_at.is_(None),
                or_(Task.title.ilike(pattern), Task.notes.ilike(pattern)),
            )
            .order_by(Task.is_completed.asc(), Task.created_at.desc())
            .limit(limit)
        )
    ).scalars().all()

    ideas_fts = text(
        "to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(details, '')) "
        "@@ websearch_to_tsquery('italian', :q)"
    ).bindparams(q=query_text)
    ideas_rows = (
        await db.execute(
            select(Idea)
            .where(
                Idea.deleted_at.is_(None),
                or_(
                    ideas_fts,
                    Idea.title.ilike(pattern),
                    Idea.summary.ilike(pattern),
                    Idea.details.ilike(pattern),
                ),
            )
            .order_by(Idea.created_at.desc())
            .limit(limit)
        )
    ).scalars().all()

    records_fts = text(
        "to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '')) "
        "@@ websearch_to_tsquery('italian', :q)"
    ).bindparams(q=query_text)
    records_rows = (
        await db.execute(
            select(Record)
            .options(selectinload(Record.people_links))
            .where(
                Record.deleted_at.is_(None),
                or_(
                    records_fts,
                    Record.title.ilike(pattern),
                    Record.summary.ilike(pattern),
                ),
            )
            .order_by(Record.occurred_on.desc().nullslast(), Record.created_at.desc())
            .limit(limit)
        )
    ).scalars().unique().all()

    return GlobalSearchResponse(
        query=query_text,
        people=[PersonOut.from_model(p) for p in people_rows],
        events=[EventOut.from_model(e) for e in events_rows],
        tasks=[TaskOut.from_model(t) for t in tasks_rows],
        ideas=[IdeaOut.from_model(i) for i in ideas_rows],
        records=[RecordOut.from_model(r) for r in records_rows],
    )
