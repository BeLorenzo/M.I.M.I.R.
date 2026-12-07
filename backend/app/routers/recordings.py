import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.config import settings
from app.database import get_db
from app.models.idea import Idea
from app.models.record import Record
from app.models.recording import Recording
from app.models.task import Task
from app.routers._helpers import apply_updates
from app.schemas.recording import (
    RecordingCreate,
    RecordingOut,
    RecordingUpdate,
    UndoRefItem,
    UndoRequest,
    UndoResponse,
)
from app.services.audio import save_uploaded_audio
from app.services.google_calendar import sync_task_to_calendar

router = APIRouter(
    prefix="/api/recordings",
    tags=["recordings"],
    dependencies=[Depends(require_auth)],
)

_UNDO_MODEL_MAP = {
    "tasks": Task,
    "ideas": Idea,
    "records": Record,
}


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


@router.post("/upload", response_model=RecordingOut, status_code=status.HTTP_201_CREATED)
async def upload_recording(
    file: UploadFile = File(...),
    source_device: str = Form(default="web_desktop"),
    recorded_at: datetime | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
) -> RecordingOut:
    """Upload a raw audio file and enqueue it for FFmpeg Opus + Gemini analysis."""
    recording_id = uuid.uuid4()
    storage_root = Path(settings.audio_storage_path)
    saved_path = await save_uploaded_audio(
        file=file,
        storage_root=storage_root,
        recording_id=recording_id,
        max_mb=settings.max_upload_mb,
    )

    recording = Recording(
        id=recording_id,
        recorded_at=recorded_at or datetime.now(UTC),
        audio_path=str(saved_path),
        source_device=source_device,
        status="queued",
    )
    db.add(recording)
    try:
        await db.commit()
    except Exception:
        saved_path.unlink(missing_ok=True)
        raise
    await db.refresh(recording)
    return RecordingOut.from_model(recording)


@router.get("/{recording_id}", response_model=RecordingOut)
async def get_recording(
    recording_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> RecordingOut:
    recording = await _get_recording_or_404(db, recording_id)
    return RecordingOut.from_model(recording)


@router.get("/{recording_id}/audio")
async def stream_recording_audio(
    recording_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    """Stream the stored audio file for playback in the UI."""
    recording = await _get_recording_or_404(db, recording_id)
    if not recording.audio_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recording has no audio")

    audio_file = Path(recording.audio_path)
    if not audio_file.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found")

    media_type = (
        "audio/ogg" if audio_file.suffix.lower() in {".ogg", ".opus"} else "application/octet-stream"
    )
    return FileResponse(path=audio_file, media_type=media_type, filename=audio_file.name)


@router.post("/{recording_id}/reprocess", response_model=RecordingOut)
async def reprocess_recording(
    recording_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> RecordingOut:
    """Re-queue a failed recording for processing."""
    recording = await _get_recording_or_404(db, recording_id)
    if recording.status == "processing":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Recording is currently being processed",
        )
    if recording.status not in {"failed", "queued"}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot reprocess recording with status '{recording.status}'",
        )

    recording.status = "queued"
    recording.error_message = None
    await db.commit()
    await db.refresh(recording)
    return RecordingOut.from_model(recording)


@router.post("/{recording_id}/undo", response_model=UndoResponse)
async def undo_recording_auto_commits(
    recording_id: uuid.UUID,
    payload: UndoRequest | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> UndoResponse:
    """Soft-delete all (or one specific) auto-committed items created by this recording."""
    recording = await _get_recording_or_404(db, recording_id)
    req = payload or UndoRequest()
    refs = list(recording.auto_applied_refs or [])
    now = datetime.now(UTC)

    updated_refs: list[dict] = []
    undone_items: list[UndoRefItem] = []
    undone_tasks: list[Task] = []

    for ref in refs:
        ref_copy = dict(ref)
        table = ref_copy.get("table")
        raw_id = ref_copy.get("id")
        already_undone = bool(ref_copy.get("undone", False))

        matches_filter = (
            (req.target_table is None or table == req.target_table)
            and (req.target_id is None or raw_id == str(req.target_id))
        )

        if not already_undone and matches_filter and table in _UNDO_MODEL_MAP and raw_id:
            model_cls = _UNDO_MODEL_MAP[table]
            try:
                item_uuid = uuid.UUID(str(raw_id))
            except ValueError:
                item_uuid = None

            if item_uuid is not None:
                row = (
                    await db.execute(select(model_cls).where(model_cls.id == item_uuid))
                ).scalar_one_or_none()
                if row is not None and row.deleted_at is None:
                    row.deleted_at = now
                    if table == "tasks":
                        undone_tasks.append(row)
                ref_copy["undone"] = True
                ref_copy["undone_at"] = now.isoformat()
                undone_items.append(UndoRefItem(**ref_copy))

        updated_refs.append(ref_copy)

    recording.auto_applied_refs = updated_refs
    await db.commit()
    for task in undone_tasks:
        await sync_task_to_calendar(db, task)
    return UndoResponse(
        recording_id=recording.id,
        undone_count=len(undone_items),
        undone_refs=undone_items,
    )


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
