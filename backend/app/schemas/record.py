import uuid
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, Field

from app.models.record import Record
from app.schemas.common import Embedding768, VectorSearchRequest


class RecordPersonLink(BaseModel):
    person_id: uuid.UUID
    role: str = Field(default="subject", min_length=1, max_length=64)


class RecordCreate(BaseModel):
    kind: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=500)
    summary: str | None = None
    occurred_on: date | None = None
    attributes: dict[str, Any] = Field(default_factory=dict)
    tags: list[str] = Field(default_factory=list)
    source_recording_id: uuid.UUID | None = None
    embedding: Embedding768 | None = None
    people: list[RecordPersonLink] = Field(default_factory=list)


class RecordUpdate(BaseModel):
    kind: str | None = Field(default=None, min_length=1, max_length=64)
    title: str | None = Field(default=None, min_length=1, max_length=500)
    summary: str | None = None
    occurred_on: date | None = None
    attributes: dict[str, Any] | None = None
    tags: list[str] | None = None
    embedding: Embedding768 | None = None
    people: list[RecordPersonLink] | None = None


class RecordOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    kind: str
    title: str
    summary: str | None
    occurred_on: date | None
    attributes: dict[str, Any]
    tags: list[str]
    source_recording_id: uuid.UUID | None
    has_embedding: bool
    people: list[RecordPersonLink]

    @classmethod
    def from_model(cls, record: Record) -> "RecordOut":
        return cls(
            id=record.id,
            created_at=record.created_at,
            updated_at=record.updated_at,
            kind=record.kind,
            title=record.title,
            summary=record.summary,
            occurred_on=record.occurred_on,
            attributes=dict(record.attributes or {}),
            tags=list(record.tags or []),
            source_recording_id=record.source_recording_id,
            has_embedding=record.embedding is not None,
            people=[
                RecordPersonLink(person_id=link.person_id, role=link.role)
                for link in (record.people_links or [])
            ],
        )


class RecordVectorSearchRequest(VectorSearchRequest):
    person_id: uuid.UUID | None = None
    kind: str | None = None


class RecordVectorHit(BaseModel):
    item: RecordOut
    similarity: float
