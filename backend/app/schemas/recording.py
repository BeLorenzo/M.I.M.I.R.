import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.models.recording import Recording

RecordingStatus = Literal[
    "queued",
    "processing",
    "partial_auto",
    "pending_review",
    "completed",
    "failed",
]


class UndoRequest(BaseModel):
    target_table: Literal["tasks", "ideas", "records"] | None = None
    target_id: uuid.UUID | None = None


class UndoRefItem(BaseModel):
    table: str
    id: str
    title: str | None = None
    undone: bool = False
    undone_at: str | None = None


class UndoResponse(BaseModel):
    recording_id: uuid.UUID
    undone_count: int
    undone_refs: list[UndoRefItem]


class RecordingCreate(BaseModel):
    recorded_at: datetime | None = None
    duration_sec: int | None = Field(default=None, ge=0)
    audio_path: str | None = None
    source_device: str | None = None
    status: RecordingStatus = "queued"
    error_message: str | None = None
    transcript: str | None = None
    summary: str | None = None
    raw_extraction: dict[str, Any] | list[Any] | None = None
    auto_applied_refs: list[dict[str, Any]] = Field(default_factory=list)
    token_usage: dict[str, Any] | None = None


class RecordingUpdate(BaseModel):
    recorded_at: datetime | None = None
    duration_sec: int | None = Field(default=None, ge=0)
    audio_path: str | None = None
    source_device: str | None = None
    status: RecordingStatus | None = None
    error_message: str | None = None
    transcript: str | None = None
    summary: str | None = None
    raw_extraction: dict[str, Any] | list[Any] | None = None
    auto_applied_refs: list[dict[str, Any]] | None = None
    token_usage: dict[str, Any] | None = None


class RecordingOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    recorded_at: datetime
    duration_sec: int | None
    audio_path: str | None
    source_device: str | None
    status: str
    error_message: str | None
    transcript: str | None
    summary: str | None
    raw_extraction: dict[str, Any] | list[Any] | None
    auto_applied_refs: list[dict[str, Any]]
    token_usage: dict[str, Any] | None

    @classmethod
    def from_model(cls, recording: Recording) -> "RecordingOut":
        return cls(
            id=recording.id,
            created_at=recording.created_at,
            recorded_at=recording.recorded_at,
            duration_sec=recording.duration_sec,
            audio_path=recording.audio_path,
            source_device=recording.source_device,
            status=recording.status,
            error_message=recording.error_message,
            transcript=recording.transcript,
            summary=recording.summary,
            raw_extraction=recording.raw_extraction,
            auto_applied_refs=list(recording.auto_applied_refs or []),
            token_usage=recording.token_usage,
        )
