import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.database import get_db
from app.models.task import Task
from app.routers._helpers import apply_updates, ensure_people_exist
from app.schemas.task import (
    TaskCreate,
    TaskOut,
    TaskUpdate,
    TaskVectorHit,
    TaskVectorSearchRequest,
)
from app.services.google_calendar import sync_task_to_calendar
from app.services.i18n import normalize_list_group

router = APIRouter(
    prefix="/api/tasks",
    tags=["tasks"],
    dependencies=[Depends(require_auth)],
)


async def _get_task_or_404(db: AsyncSession, task_id: uuid.UUID) -> Task:
    stmt = select(Task).where(Task.id == task_id, Task.deleted_at.is_(None))
    task = (await db.execute(stmt)).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task


@router.get("", response_model=list[TaskOut])
async def list_tasks(
    list_group: str | None = None,
    is_completed: bool | None = None,
    person_id: uuid.UUID | None = None,
    priority: int | None = Query(default=None, ge=0, le=2),
    due_after: datetime | None = None,
    due_before: datetime | None = None,
    has_due: bool | None = None,
    q: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[TaskOut]:
    stmt = select(Task).where(Task.deleted_at.is_(None))
    if list_group:
        stmt = stmt.where(Task.list_group == normalize_list_group(list_group))
    if is_completed is not None:
        stmt = stmt.where(Task.is_completed == is_completed)
    if person_id is not None:
        stmt = stmt.where(Task.person_id == person_id)
    if priority is not None:
        stmt = stmt.where(Task.priority == priority)
    if due_after is not None:
        stmt = stmt.where(Task.due_at.is_not(None), Task.due_at >= due_after)
    if due_before is not None:
        stmt = stmt.where(Task.due_at.is_not(None), Task.due_at <= due_before)
    if has_due is True:
        stmt = stmt.where(Task.due_at.is_not(None))
    elif has_due is False:
        stmt = stmt.where(Task.due_at.is_(None))
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(or_(Task.title.ilike(pattern), Task.notes.ilike(pattern)))

    stmt = stmt.order_by(
        Task.is_completed.asc(),
        Task.due_at.asc().nullslast(),
        Task.priority.desc(),
        Task.created_at.desc(),
    )
    stmt = stmt.limit(limit).offset(offset)
    tasks = (await db.execute(stmt)).scalars().all()
    return [TaskOut.from_model(task) for task in tasks]


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    if payload.person_id is not None:
        await ensure_people_exist(db, [payload.person_id])

    data = payload.model_dump()
    if data["is_completed"]:
        data["completed_at"] = datetime.now(UTC)

    task = Task(**data)
    db.add(task)
    await db.commit()
    await db.refresh(task)
    if task.due_at is not None and not task.is_completed:
        await sync_task_to_calendar(db, task)
    return TaskOut.from_model(task)


@router.post("/search/vector", response_model=list[TaskVectorHit])
async def search_tasks_vector(
    payload: TaskVectorSearchRequest,
    db: AsyncSession = Depends(get_db),
) -> list[TaskVectorHit]:
    distance = Task.embedding.cosine_distance(payload.embedding)
    similarity = (1.0 - distance).label("similarity")
    stmt = select(Task, similarity).where(Task.deleted_at.is_(None), Task.embedding.is_not(None))
    if payload.is_completed is not None:
        stmt = stmt.where(Task.is_completed == payload.is_completed)
    stmt = stmt.order_by(distance).limit(payload.limit)

    rows = (await db.execute(stmt)).all()
    return [
        TaskVectorHit(item=TaskOut.from_model(task), similarity=float(sim))
        for task, sim in rows
    ]


@router.get("/{task_id}", response_model=TaskOut)
async def get_task(
    task_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    task = await _get_task_or_404(db, task_id)
    return TaskOut.from_model(task)


@router.patch("/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    db: AsyncSession = Depends(get_db),
) -> TaskOut:
    task = await _get_task_or_404(db, task_id)
    updates = payload.model_dump(exclude_unset=True)

    if updates.get("person_id") is not None:
        await ensure_people_exist(db, [updates["person_id"]])

    if "is_completed" in updates:
        if updates["is_completed"] and not task.is_completed:
            updates["completed_at"] = datetime.now(UTC)
        elif not updates["is_completed"]:
            updates["completed_at"] = None

    apply_updates(task, updates)
    await db.commit()
    await db.refresh(task)
    await sync_task_to_calendar(db, task)
    return TaskOut.from_model(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    task = await _get_task_or_404(db, task_id)
    task.deleted_at = datetime.now(UTC)
    await db.commit()
    await sync_task_to_calendar(db, task)
