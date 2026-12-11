from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.services.i18n import normalize_list_group

RecordKind = Literal["gift_given", "gift_idea", "rant", "fact", "preference", "note"]
ListGroup = Literal["groceries", "home", "work", "general"]
AlertSeverity = Literal["info", "warning", "critical"]
AlertType = Literal[
    "duplicate_gift",
    "calendar_conflict",
    "recurring_rant",
    "duplicate_item",
    "ambiguous_person",
    "sentiment_update",
]


class GiftDetails(BaseModel):
    item: str | None = None
    occasion: str | None = None
    price_eur: float | None = None
    notes: str | None = None


class RantDetails(BaseModel):
    anger_level: int = Field(ge=1, le=5, description="Estimated anger level 1..5 from text and voice tone")
    is_recurring_hint: bool = False
    cool_down_action: str | None = None
    tone_notes: str | None = None


class ExtractedPersonMention(BaseModel):
    spoken_name: str
    matched_person_id: str | None = None
    candidate_person_ids: list[str] = Field(default_factory=list)
    is_new_person: bool = False
    relation_hint: str | None = None
    sentiment_hint: int | None = Field(default=None, ge=-2, le=2)
    notes_hint: str | None = None


class ExtractedPersonRole(BaseModel):
    spoken_name: str
    matched_person_id: str | None = None
    role: str = "subject"


class ExtractedEvent(BaseModel):
    temp_id: str
    title: str
    description: str | None = None
    start_at: datetime
    end_at: datetime
    all_day: bool = False
    location: str | None = None
    mentioned_people: list[str] = Field(default_factory=list)


class ExtractedTask(BaseModel):
    temp_id: str
    title: str
    notes: str | None = None
    list_group: ListGroup = "general"
    due_at: datetime | None = None
    priority: int = Field(default=0, ge=0, le=2)
    mentioned_person: str | None = None

    @field_validator("list_group", mode="before")
    @classmethod
    def _normalize_list_group(cls, value: Any) -> Any:
        return normalize_list_group(value)


class ExtractedIdea(BaseModel):
    temp_id: str
    title: str
    summary: str | None = None
    details: str | None = None
    ai_critique: str = Field(description="Direct, honest anti-fluff critique: strengths, flaws, feasibility")
    next_steps: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)


class ExtractedRecord(BaseModel):
    temp_id: str
    kind: RecordKind
    title: str
    summary: str
    occurred_on: date | None = None
    mentioned_people: list[ExtractedPersonRole] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    gift_details: GiftDetails | None = None
    rant_details: RantDetails | None = None


class Step1Extraction(BaseModel):
    """Structured extraction returned by Step 1 audio understanding."""

    transcript: str
    summary: str
    people_mentions: list[ExtractedPersonMention] = Field(default_factory=list)
    events: list[ExtractedEvent] = Field(default_factory=list)
    tasks: list[ExtractedTask] = Field(default_factory=list)
    ideas: list[ExtractedIdea] = Field(default_factory=list)
    records: list[ExtractedRecord] = Field(default_factory=list)


class ProposalAlert(BaseModel):
    severity: AlertSeverity
    type: AlertType
    message: str
    related_id: str | None = None


class ResolvedPersonRole(BaseModel):
    person_id: str | None = None
    person_name: str | None = None
    role: str = "subject"


class PersonProposalDecision(BaseModel):
    action: Literal["create", "update", "merge_person"]
    target_person_id: str | None = None
    display_name: str
    aliases: list[str] = Field(default_factory=list)
    relation: str | None = None
    sentiment: int | None = Field(default=None, ge=-2, le=2)
    sentiment_note: str | None = None
    notes: str | None = None
    alerts: list[ProposalAlert] = Field(default_factory=list)


class EventRoutingDecision(BaseModel):
    source_temp_id: str
    routing: Literal["auto_commit", "needs_review"] = "needs_review"
    title: str
    description: str | None = None
    start_at: datetime
    end_at: datetime
    all_day: bool = False
    location: str | None = None
    people: list[ResolvedPersonRole] = Field(default_factory=list)
    alerts: list[ProposalAlert] = Field(default_factory=list)


class TaskRoutingDecision(BaseModel):
    source_temp_id: str
    routing: Literal["auto_commit", "needs_review"] = "auto_commit"
    title: str
    notes: str | None = None
    list_group: ListGroup = "general"
    due_at: datetime | None = None
    priority: int = Field(default=0, ge=0, le=2)
    person_id: str | None = None
    person_name: str | None = None
    alerts: list[ProposalAlert] = Field(default_factory=list)

    @field_validator("list_group", mode="before")
    @classmethod
    def _normalize_list_group(cls, value: Any) -> Any:
        return normalize_list_group(value)


class IdeaRoutingDecision(BaseModel):
    source_temp_id: str
    routing: Literal["auto_commit", "needs_review"] = "auto_commit"
    title: str
    summary: str | None = None
    details: str | None = None
    ai_critique: str
    next_steps: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    alerts: list[ProposalAlert] = Field(default_factory=list)


class RecordRoutingDecision(BaseModel):
    source_temp_id: str
    routing: Literal["auto_commit", "needs_review"] = "auto_commit"
    kind: RecordKind
    title: str
    summary: str
    occurred_on: date | None = None
    tags: list[str] = Field(default_factory=list)
    gift_details: GiftDetails | None = None
    rant_details: RantDetails | None = None
    people: list[ResolvedPersonRole] = Field(default_factory=list)
    alerts: list[ProposalAlert] = Field(default_factory=list)


class Step2Decision(BaseModel):
    """Cross-check, alert, and routing output returned by Step 2."""

    people: list[PersonProposalDecision] = Field(default_factory=list)
    events: list[EventRoutingDecision] = Field(default_factory=list)
    tasks: list[TaskRoutingDecision] = Field(default_factory=list)
    ideas: list[IdeaRoutingDecision] = Field(default_factory=list)
    records: list[RecordRoutingDecision] = Field(default_factory=list)


class TokenUsageStep(BaseModel):
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    thought_tokens: int = 0
    cost_usd_est: float = 0.0
