import uuid
from datetime import UTC, date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import require_auth
from app.database import get_db
from app.models.record import Record, RecordPerson
from app.routers._helpers import apply_updates, ensure_people_exist
from app.schemas.record import (
    RecordCreate,
    RecordOut,
    RecordPersonLink,
    RecordUpdate,
    RecordVectorHit,
    RecordVectorSearchRequest,
)

router = APIRouter(
    prefix="/api/records",
    tags=["records"],
    dependencies=[Depends(require_auth)],
)


async def _get_record_or_404(db: AsyncSession, record_id: uuid.UUID) -> Record:
    stmt = (
        select(Record)
        .options(selectinload(Record.people_links))
        .where(Record.id == record_id, Record.deleted_at.is_(None))
    )
    record = (await db.execute(stmt)).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Record not found")
    return record


def _dedupe_record_people(links: list[RecordPersonLink]) -> list[RecordPersonLink]:
    seen: dict[tuple[uuid.UUID, str], RecordPersonLink] = {}
    for link in links:
        seen[(link.person_id, link.role)] = link
    return list(seen.values())


@router.get("", response_model=list[RecordOut])
async def list_records(
    kind: str | None = None,
    person_id: uuid.UUID | None = None,
    role: str | None = None,
    tag: str | None = None,
    from_date: date | None = None,
    to_date: date | None = None,
    q: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[RecordOut]:
    stmt = (
        select(Record)
        .options(selectinload(Record.people_links))
        .where(Record.deleted_at.is_(None))
    )
    if kind:
        stmt = stmt.where(Record.kind == kind)
    if tag:
        stmt = stmt.where(Record.tags.contains([tag]))
    if from_date is not None:
        stmt = stmt.where(Record.occurred_on >= from_date)
    if to_date is not None:
        stmt = stmt.where(Record.occurred_on <= to_date)
    if person_id is not None or role is not None:
        stmt = stmt.join(RecordPerson, RecordPerson.record_id == Record.id)
        if person_id is not None:
            stmt = stmt.where(RecordPerson.person_id == person_id)
        if role is not None:
            stmt = stmt.where(RecordPerson.role == role)
    if q and q.strip():
        query_text = q.strip()
        pattern = f"%{query_text}%"
        fts_clause = text(
            "to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '')) "
            "@@ websearch_to_tsquery('italian', :q)"
        ).bindparams(q=query_text)
        stmt = stmt.where(
            or_(
                fts_clause,
                Record.title.ilike(pattern),
                Record.summary.ilike(pattern),
            )
        )

    stmt = (
        stmt.order_by(Record.occurred_on.desc().nullslast(), Record.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    records = (await db.execute(stmt)).scalars().unique().all()
    return [RecordOut.from_model(record) for record in records]


@router.post("", response_model=RecordOut, status_code=status.HTTP_201_CREATED)
async def create_record(
    payload: RecordCreate,
    db: AsyncSession = Depends(get_db),
) -> RecordOut:
    people_links = _dedupe_record_people(payload.people)
    await ensure_people_exist(db, [link.person_id for link in people_links])

    data = payload.model_dump(exclude={"people"})
    record = Record(**data)
    record.people_links = [
        RecordPerson(person_id=link.person_id, role=link.role) for link in people_links
    ]
    db.add(record)
    await db.commit()
    record = await _get_record_or_404(db, record.id)
    return RecordOut.from_model(record)


@router.post("/search/vector", response_model=list[RecordVectorHit])
async def search_records_vector(
    payload: RecordVectorSearchRequest,
    db: AsyncSession = Depends(get_db),
) -> list[RecordVectorHit]:
    distance = Record.embedding.cosine_distance(payload.embedding)
    similarity = (1.0 - distance).label("similarity")
    stmt = (
        select(Record, similarity)
        .options(selectinload(Record.people_links))
        .where(Record.deleted_at.is_(None), Record.embedding.is_not(None))
    )
    if payload.kind:
        stmt = stmt.where(Record.kind == payload.kind)
    if payload.person_id is not None:
        stmt = stmt.join(RecordPerson, RecordPerson.record_id == Record.id).where(
            RecordPerson.person_id == payload.person_id
        )

    stmt = stmt.order_by(distance).limit(payload.limit)
    rows = (await db.execute(stmt)).all()
    return [
        RecordVectorHit(item=RecordOut.from_model(record), similarity=float(sim))
        for record, sim in rows
    ]


@router.get("/{record_id}", response_model=RecordOut)
async def get_record(
    record_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> RecordOut:
    record = await _get_record_or_404(db, record_id)
    return RecordOut.from_model(record)


@router.patch("/{record_id}", response_model=RecordOut)
async def update_record(
    record_id: uuid.UUID,
    payload: RecordUpdate,
    db: AsyncSession = Depends(get_db),
) -> RecordOut:
    record = await _get_record_or_404(db, record_id)
    updates = payload.model_dump(exclude_unset=True)

    people_update = updates.pop("people", None)
    apply_updates(record, updates)

    if people_update is not None:
        links = _dedupe_record_people([RecordPersonLink(**item) for item in people_update])
        await ensure_people_exist(db, [link.person_id for link in links])
        record.people_links.clear()
        await db.flush()
        record.people_links.extend(
            RecordPerson(person_id=link.person_id, role=link.role) for link in links
        )

    await db.commit()
    record = await _get_record_or_404(db, record.id)
    return RecordOut.from_model(record)


@router.delete("/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_record(
    record_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    record = await _get_record_or_404(db, record_id)
    record.deleted_at = datetime.now(UTC)
    await db.commit()
