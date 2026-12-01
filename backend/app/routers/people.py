import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.database import get_db
from app.models.person import Person
from app.routers._helpers import apply_updates
from app.schemas.common import VectorSearchRequest
from app.schemas.person import PersonCreate, PersonOut, PersonUpdate, PersonVectorHit

router = APIRouter(
    prefix="/api/people",
    tags=["people"],
    dependencies=[Depends(require_auth)],
)


async def _get_person_or_404(
    db: AsyncSession,
    person_id: uuid.UUID,
    include_archived: bool = False,
) -> Person:
    stmt = select(Person).where(Person.id == person_id)
    if not include_archived:
        stmt = stmt.where(Person.archived_at.is_(None))
    person = (await db.execute(stmt)).scalar_one_or_none()
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    return person


@router.get("", response_model=list[PersonOut])
async def list_people(
    q: str | None = None,
    relation: str | None = None,
    sentiment: int | None = Query(default=None, ge=-2, le=2),
    sentiment_max: int | None = Query(default=None, ge=-2, le=2),
    include_archived: bool = False,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[PersonOut]:
    stmt = select(Person)
    if not include_archived:
        stmt = stmt.where(Person.archived_at.is_(None))
    if relation:
        stmt = stmt.where(Person.relation.ilike(f"%{relation.strip()}%"))
    if sentiment is not None:
        stmt = stmt.where(Person.sentiment == sentiment)
    if sentiment_max is not None:
        stmt = stmt.where(Person.sentiment <= sentiment_max)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Person.display_name.ilike(pattern),
                Person.notes.ilike(pattern),
                func.array_to_string(Person.aliases, " ").ilike(pattern),
            )
        )

    stmt = stmt.order_by(Person.display_name.asc()).limit(limit).offset(offset)
    people = (await db.execute(stmt)).scalars().all()
    return [PersonOut.from_model(person) for person in people]


@router.post("", response_model=PersonOut, status_code=status.HTTP_201_CREATED)
async def create_person(
    payload: PersonCreate,
    db: AsyncSession = Depends(get_db),
) -> PersonOut:
    data = payload.model_dump()
    data["extra_metadata"] = data.pop("metadata")
    person = Person(**data)
    db.add(person)
    await db.commit()
    await db.refresh(person)
    return PersonOut.from_model(person)


@router.post("/search/vector", response_model=list[PersonVectorHit])
async def search_people_vector(
    payload: VectorSearchRequest,
    db: AsyncSession = Depends(get_db),
) -> list[PersonVectorHit]:
    distance = Person.embedding.cosine_distance(payload.embedding)
    similarity = (1.0 - distance).label("similarity")
    stmt = (
        select(Person, similarity)
        .where(Person.archived_at.is_(None), Person.embedding.is_not(None))
        .order_by(distance)
        .limit(payload.limit)
    )
    rows = (await db.execute(stmt)).all()
    return [
        PersonVectorHit(item=PersonOut.from_model(person), similarity=float(sim))
        for person, sim in rows
    ]


@router.get("/{person_id}", response_model=PersonOut)
async def get_person(
    person_id: uuid.UUID,
    include_archived: bool = False,
    db: AsyncSession = Depends(get_db),
) -> PersonOut:
    person = await _get_person_or_404(db, person_id, include_archived=include_archived)
    return PersonOut.from_model(person)


@router.patch("/{person_id}", response_model=PersonOut)
async def update_person(
    person_id: uuid.UUID,
    payload: PersonUpdate,
    db: AsyncSession = Depends(get_db),
) -> PersonOut:
    person = await _get_person_or_404(db, person_id, include_archived=True)
    updates = payload.model_dump(exclude_unset=True)
    if "metadata" in updates:
        updates["extra_metadata"] = updates.pop("metadata")
    apply_updates(person, updates)
    await db.commit()
    await db.refresh(person)
    return PersonOut.from_model(person)


@router.delete("/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_person(
    person_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    person = await _get_person_or_404(db, person_id)
    person.archived_at = datetime.now(UTC)
    await db.commit()
