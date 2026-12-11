import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.models.task import Task
from app.schemas.common import Embedding768, VectorSearchRequest
from app.services.i18n import normalize_list_group

ListGroup = Literal["groceries", "home", "work", "general"]


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    notes: str | None = None
    list_group: ListGroup = "general"
    due_at: datetime | None = None
    priority: int = Field(default=0, ge=0, le=2)
    is_completed: bool = False
    person_id: uuid.UUID | None = None
    source_recording_id: uuid.UUID | None = None
    embedding: Embedding768 | None = None

    @field_validator("list_group", mode="before")
    @classmethod
    def _normalize_list_group(cls, value: Any) -> Any:
        return normalize_list_group(value)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    notes: str | None = None
    list_group: ListGroup | None = None
    due_at: datetime | None = None
    priority: int | None = Field(default=None, ge=0, le=2)
    is_completed: bool | None = None
    person_id: uuid.UUID | None = None
    embedding: Embedding768 | None = None

    @field_validator("list_group", mode="before")
    @classmethod
    def _normalize_list_group(cls, value: Any) -> Any:
        if value is None:
            return None
        return normalize_list_group(value)


class TaskOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    title: str
    notes: str | None
    list_group: str
    due_at: datetime | None
    priority: int
    is_completed: bool
    completed_at: datetime | None
    person_id: uuid.UUID | None
    source_recording_id: uuid.UUID | None
    has_embedding: bool

    @classmethod
    def from_model(cls, task: Task) -> "TaskOut":
        return cls(
            id=task.id,
            created_at=task.created_at,
            updated_at=task.updated_at,
            title=task.title,
            notes=task.notes,
            list_group=task.list_group,
            due_at=task.due_at,
            priority=task.priority,
            is_completed=task.is_completed,
            completed_at=task.completed_at,
            person_id=task.person_id,
            source_recording_id=task.source_recording_id,
            has_embedding=task.embedding is not None,
        )


class TaskVectorSearchRequest(VectorSearchRequest):
    is_completed: bool | None = None


class TaskVectorHit(BaseModel):
    item: TaskOut
    similarity: float
