import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.database import get_db
from app.models.recording import Recording
from app.routers._helpers import apply_updates
from app.schemas.recording import RecordingCreate, RecordingOut, RecordingUpdate

router = APIRouter(
    prefix="/api/recordings",
    tags=["recordings"],
    dependencies=[Depends(require_auth)],
)


async def _get_recording_or_404(db: AsyncSession, recording_id: uuid.UUID) -> Recording:
    stmt = select(Recording).where(Recording.id == recording_id)
    recording = (await db.execute(stmt)).scalar_one_or_none()
    if recording is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recording not found")
    return recording


@router.get("", response_model=list[RecordingOut])
async def list_recordings(
    status_filter: str | None = Query(default=None, alias="status"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[RecordingOut]:
    stmt = select(Recording)
    if status_filter:
        stmt = stmt.where(Recording.status == status_filter)
    stmt = stmt.order_by(Recording.created_at.desc()).limit(limit).offset(offset)
    recordings = (await db.execute(stmt)).scalars().all()
    return [RecordingOut.from_model(rec) for rec in recordings]


@router.post("", response_model=RecordingOut, status_code=status.HTTP_201_CREATED)
async def create_recording(
    payload: RecordingCreate,
    db: AsyncSession = Depends(get_db),
) -> RecordingOut:
    data = payload.model_dump(exclude_none=True)
    recording = Recording(**data)
    db.add(recording)
    await db.commit()
    await db.refresh(recording)
    return RecordingOut.from_model(recording)


@router.get("/{recording_id}", response_model=RecordingOut)
async def get_recording(
    recording_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> RecordingOut:
    recording = await _get_recording_or_404(db, recording_id)
    return RecordingOut.from_model(recording)


@router.patch("/{recording_id}", response_model=RecordingOut)
async def update_recording(
    recording_id: uuid.UUID,
    payload: RecordingUpdate,
    db: AsyncSession = Depends(get_db),
) -> RecordingOut:
    recording = await _get_recording_or_404(db, recording_id)
    updates = payload.model_dump(exclude_unset=True)
    apply_updates(recording, updates)
    await db.commit()
    await db.refresh(recording)
    return RecordingOut.from_model(recording)


@router.delete("/{recording_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_recording(
    recording_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    recording = await _get_recording_or_404(db, recording_id)
    await db.delete(recording)
    await db.commit()
