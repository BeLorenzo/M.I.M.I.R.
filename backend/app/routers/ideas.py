import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.database import get_db
from app.models.idea import Idea
from app.routers._helpers import apply_updates
from app.schemas.common import VectorSearchRequest
from app.schemas.idea import IdeaCreate, IdeaOut, IdeaUpdate, IdeaVectorHit

router = APIRouter(
    prefix="/api/ideas",
    tags=["ideas"],
    dependencies=[Depends(require_auth)],
)


async def _get_idea_or_404(db: AsyncSession, idea_id: uuid.UUID) -> Idea:
    stmt = select(Idea).where(Idea.id == idea_id, Idea.deleted_at.is_(None))
    idea = (await db.execute(stmt)).scalar_one_or_none()
    if idea is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Idea not found")
    return idea


@router.get("", response_model=list[IdeaOut])
async def list_ideas(
    status_filter: str | None = Query(default=None, alias="status"),
    tag: str | None = None,
    q: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[IdeaOut]:
    stmt = select(Idea).where(Idea.deleted_at.is_(None))
    if status_filter:
        stmt = stmt.where(Idea.status == status_filter)
    if tag:
        stmt = stmt.where(Idea.tags.contains([tag]))
    if q and q.strip():
        query_text = q.strip()
        pattern = f"%{query_text}%"
        fts_clause = text(
            "to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(details, '')) "
            "@@ websearch_to_tsquery('italian', :q)"
        ).bindparams(q=query_text)
        stmt = stmt.where(
            or_(
                fts_clause,
                Idea.title.ilike(pattern),
                Idea.summary.ilike(pattern),
                Idea.details.ilike(pattern),
            )
        )

    stmt = stmt.order_by(Idea.created_at.desc()).limit(limit).offset(offset)
    ideas = (await db.execute(stmt)).scalars().all()
    return [IdeaOut.from_model(idea) for idea in ideas]


@router.post("", response_model=IdeaOut, status_code=status.HTTP_201_CREATED)
async def create_idea(
    payload: IdeaCreate,
    db: AsyncSession = Depends(get_db),
) -> IdeaOut:
    idea = Idea(**payload.model_dump())
    db.add(idea)
    await db.commit()
    await db.refresh(idea)
    return IdeaOut.from_model(idea)


@router.post("/search/vector", response_model=list[IdeaVectorHit])
async def search_ideas_vector(
    payload: VectorSearchRequest,
    db: AsyncSession = Depends(get_db),
) -> list[IdeaVectorHit]:
    distance = Idea.embedding.cosine_distance(payload.embedding)
    similarity = (1.0 - distance).label("similarity")
    stmt = (
        select(Idea, similarity)
        .where(Idea.deleted_at.is_(None), Idea.embedding.is_not(None))
        .order_by(distance)
        .limit(payload.limit)
    )
    rows = (await db.execute(stmt)).all()
    return [
        IdeaVectorHit(item=IdeaOut.from_model(idea), similarity=float(sim))
        for idea, sim in rows
    ]


@router.get("/{idea_id}", response_model=IdeaOut)
async def get_idea(
    idea_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> IdeaOut:
    idea = await _get_idea_or_404(db, idea_id)
    return IdeaOut.from_model(idea)


@router.patch("/{idea_id}", response_model=IdeaOut)
async def update_idea(
    idea_id: uuid.UUID,
    payload: IdeaUpdate,
    db: AsyncSession = Depends(get_db),
) -> IdeaOut:
    idea = await _get_idea_or_404(db, idea_id)
    updates = payload.model_dump(exclude_unset=True)
    apply_updates(idea, updates)
    await db.commit()
    await db.refresh(idea)
    return IdeaOut.from_model(idea)


@router.delete("/{idea_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_idea(
    idea_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    idea = await _get_idea_or_404(db, idea_id)
    idea.deleted_at = datetime.now(UTC)
    await db.commit()
