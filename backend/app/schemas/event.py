import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.models.event import Event


class EventPersonLink(BaseModel):
    person_id: uuid.UUID
    role: str = Field(default="participant", min_length=1, max_length=64)


class EventCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    description: str | None = None
    start_at: datetime
    end_at: datetime
    all_day: bool = False
    location: str | None = None
    status: Literal["confirmed", "cancelled"] = "confirmed"
    source: Literal["app", "google_calendar"] = "app"
    source_recording_id: uuid.UUID | None = None
    people: list[EventPersonLink] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dates(self) -> "EventCreate":
        if self.end_at < self.start_at:
            raise ValueError("end_at must be greater than or equal to start_at")
        return self


class EventUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
    description: str | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    all_day: bool | None = None
    location: str | None = None
    status: Literal["confirmed", "cancelled"] | None = None
    source: Literal["app", "google_calendar"] | None = None
    people: list[EventPersonLink] | None = None


class EventOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    title: str
    description: str | None
    start_at: datetime
    end_at: datetime
    all_day: bool
    location: str | None
    status: str
    source: str
    source_recording_id: uuid.UUID | None
    people: list[EventPersonLink]
    sync_status: str | None = None

    @classmethod
    def from_model(cls, event: Event, sync_status: str | None = None) -> "EventOut":
        return cls(
            id=event.id,
            created_at=event.created_at,
            updated_at=event.updated_at,
            title=event.title,
            description=event.description,
            start_at=event.start_at,
            end_at=event.end_at,
            all_day=event.all_day,
            location=event.location,
            status=event.status,
            source=event.source,
            source_recording_id=event.source_recording_id,
            people=[
                EventPersonLink(person_id=link.person_id, role=link.role)
                for link in (event.people_links or [])
            ],
            sync_status=sync_status,
        )
