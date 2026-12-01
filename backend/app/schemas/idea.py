import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.idea import Idea
from app.schemas.common import Embedding768

IdeaStatus = Literal["active", "parked", "done", "dropped"]


class IdeaCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    summary: str | None = None
    details: str | None = None
    ai_critique: str | None = None
    next_steps: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    status: IdeaStatus = "active"
    source_recording_id: uuid.UUID | None = None
    embedding: Embedding768 | None = None


class IdeaUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    summary: str | None = None
    details: str | None = None
    ai_critique: str | None = None
    next_steps: list[str] | None = None
    tags: list[str] | None = None
    status: IdeaStatus | None = None
    embedding: Embedding768 | None = None


class IdeaOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    title: str
    summary: str | None
    details: str | None
    ai_critique: str | None
    next_steps: list[str]
    tags: list[str]
    status: str
    source_recording_id: uuid.UUID | None
    has_embedding: bool

    @classmethod
    def from_model(cls, idea: Idea) -> "IdeaOut":
        return cls(
            id=idea.id,
            created_at=idea.created_at,
            updated_at=idea.updated_at,
            title=idea.title,
            summary=idea.summary,
            details=idea.details,
            ai_critique=idea.ai_critique,
            next_steps=list(idea.next_steps or []),
            tags=list(idea.tags or []),
            status=idea.status,
            source_recording_id=idea.source_recording_id,
            has_embedding=idea.embedding is not None,
        )


class IdeaVectorHit(BaseModel):
    item: IdeaOut
    similarity: float
