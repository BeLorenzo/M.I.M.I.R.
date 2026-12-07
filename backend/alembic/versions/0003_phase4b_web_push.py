"""Add push_subscriptions and notification_logs tables for Fase 4B Web Push.

Revision ID: 0003_phase4b_web_push
Revises: 0002_phase4a_calendar_sync
Create Date: 2026-12-07 13:42:00.000000

"""
from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003_phase4b_web_push"
down_revision: str | None = "0002_phase4a_calendar_sync"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE push_subscriptions (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            endpoint        TEXT NOT NULL UNIQUE,
            p256dh          TEXT NOT NULL,
            auth            TEXT NOT NULL,
            device_label    TEXT,
            user_agent      TEXT,
            is_active       BOOLEAN NOT NULL DEFAULT true,
            last_sent_at    TIMESTAMPTZ,
            last_error      TEXT
        );
        """
    )
    op.execute(
        """
        CREATE TRIGGER trg_push_subscriptions_set_updated_at
        BEFORE UPDATE ON push_subscriptions
        FOR EACH ROW
        EXECUTE FUNCTION set_updated_at();
        """
    )

    op.execute(
        """
        CREATE TABLE notification_logs (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            dedup_key       TEXT NOT NULL UNIQUE,
            category        TEXT NOT NULL,
            title           TEXT NOT NULL,
            body            TEXT,
            target_url      TEXT NOT NULL DEFAULT '/',
            sent_count      INTEGER NOT NULL DEFAULT 0,
            failed_count    INTEGER NOT NULL DEFAULT 0
        );
        """
    )
    op.execute(
        "CREATE INDEX idx_notification_logs_created ON notification_logs(created_at DESC);"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_notification_logs_created;")
    op.execute("DROP TABLE IF EXISTS notification_logs;")
    op.execute("DROP TRIGGER IF EXISTS trg_push_subscriptions_set_updated_at ON push_subscriptions;")
    op.execute("DROP TABLE IF EXISTS push_subscriptions;")
