import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.models.person import Person
from app.schemas.common import Embedding768


class PersonCreate(BaseModel):
    display_name: str = Field(min_length=1, max_length=255)
    aliases: list[str] = Field(default_factory=list)
    relation: str | None = None
    sentiment: int | None = Field(default=None, ge=-2, le=2)
    sentiment_note: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = None
    embedding: Embedding768 | None = None


class PersonUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=255)
    aliases: list[str] | None = None
    relation: str | None = None
    sentiment: int | None = Field(default=None, ge=-2, le=2)
    sentiment_note: str | None = None
    metadata: dict[str, Any] | None = None
    notes: str | None = None
    embedding: Embedding768 | None = None
    archived_at: datetime | None = None


class PersonOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    display_name: str
    aliases: list[str]
    relation: str | None
    sentiment: int | None
    sentiment_note: str | None
    metadata: dict[str, Any]
    notes: str | None
    has_embedding: bool
    archived_at: datetime | None

    @classmethod
    def from_model(cls, person: Person) -> "PersonOut":
        return cls(
            id=person.id,
            created_at=person.created_at,
            updated_at=person.updated_at,
            display_name=person.display_name,
            aliases=list(person.aliases or []),
            relation=person.relation,
            sentiment=person.sentiment,
            sentiment_note=person.sentiment_note,
            metadata=dict(person.extra_metadata or {}),
            notes=person.notes,
            has_embedding=person.embedding is not None,
            archived_at=person.archived_at,
        )


class PersonVectorHit(BaseModel):
    item: PersonOut
    similarity: float
