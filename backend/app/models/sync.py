import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ExternalSync(Base):
    """Bidirectional synchronization metadata (e.g., Google Calendar) for events and tasks."""

    __tablename__ = "external_syncs"
    __table_args__ = (
        UniqueConstraint("provider", "external_id", name="uq_external_syncs_provider_external_id"),
        CheckConstraint(
            "(entity_type = 'event' AND event_id IS NOT NULL AND task_id IS NULL) "
            "OR (entity_type = 'task' AND task_id IS NOT NULL AND event_id IS NULL)",
            name="ck_external_syncs_entity_target",
        ),
        Index(
            "uq_external_syncs_provider_event",
            "provider",
            "event_id",
            unique=True,
            postgresql_where=text("event_id IS NOT NULL"),
        ),
        Index(
            "uq_external_syncs_provider_task",
            "provider",
            "task_id",
            unique=True,
            postgresql_where=text("task_id IS NOT NULL"),
        ),
        Index("idx_external_syncs_status", "provider", "sync_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    event_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("events.id", ondelete="CASCADE"),
        nullable=True,
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=True,
    )
    entity_type: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("'event'"),
    )
    provider: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("'google_calendar'"),
    )
    external_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    calendar_id: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("'primary'"),
    )
    etag: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    sync_status: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        server_default=text("'synced'"),
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


class SyncState(Base):
    """Incremental sync cursor and pull metadata per external calendar."""

    __tablename__ = "sync_states"

    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    calendar_id: Mapped[str] = mapped_column(Text, primary_key=True)
    sync_token: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_pull_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
