"""Extend external_syncs for tasks and add sync_states for incremental calendar pull.

Revision ID: 0002_phase4a_calendar_sync
Revises: 0001_initial_schema
Create Date: 2026-12-07 12:40:00.000000

"""
from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002_phase4a_calendar_sync"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE external_syncs ALTER COLUMN event_id DROP NOT NULL;")
    op.execute("ALTER TABLE external_syncs ALTER COLUMN external_id DROP NOT NULL;")
    op.execute("ALTER TABLE external_syncs ADD COLUMN task_id UUID REFERENCES tasks(id) ON DELETE CASCADE;")
    op.execute("ALTER TABLE external_syncs ADD COLUMN entity_type TEXT NOT NULL DEFAULT 'event';")
    op.execute("ALTER TABLE external_syncs ADD COLUMN last_error TEXT;")
    op.execute(
        """
        ALTER TABLE external_syncs
        ADD CONSTRAINT ck_external_syncs_entity_target CHECK (
            (entity_type = 'event' AND event_id IS NOT NULL AND task_id IS NULL)
            OR (entity_type = 'task' AND task_id IS NOT NULL AND event_id IS NULL)
        );
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX uq_external_syncs_provider_event
        ON external_syncs(provider, event_id)
        WHERE event_id IS NOT NULL;
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX uq_external_syncs_provider_task
        ON external_syncs(provider, task_id)
        WHERE task_id IS NOT NULL;
        """
    )
    op.execute("CREATE INDEX idx_external_syncs_status ON external_syncs(provider, sync_status);")

    op.execute(
        """
        CREATE TABLE sync_states (
            provider        TEXT NOT NULL,
            calendar_id     TEXT NOT NULL,
            sync_token      TEXT,
            last_pull_at    TIMESTAMPTZ,
            last_error      TEXT,
            updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (provider, calendar_id)
        );
        """
    )
    op.execute(
        """
        CREATE TRIGGER trg_sync_states_set_updated_at
        BEFORE UPDATE ON sync_states
        FOR EACH ROW
        EXECUTE FUNCTION set_updated_at();
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_sync_states_set_updated_at ON sync_states;")
    op.execute("DROP TABLE IF EXISTS sync_states;")

    op.execute("DROP INDEX IF EXISTS idx_external_syncs_status;")
    op.execute("DROP INDEX IF EXISTS uq_external_syncs_provider_task;")
    op.execute("DROP INDEX IF EXISTS uq_external_syncs_provider_event;")
    op.execute("ALTER TABLE external_syncs DROP CONSTRAINT IF EXISTS ck_external_syncs_entity_target;")
    op.execute("ALTER TABLE external_syncs DROP COLUMN IF EXISTS last_error;")
    op.execute("ALTER TABLE external_syncs DROP COLUMN IF EXISTS entity_type;")
    op.execute("ALTER TABLE external_syncs DROP COLUMN IF EXISTS task_id;")
    op.execute("DELETE FROM external_syncs WHERE event_id IS NULL OR external_id IS NULL;")
    op.execute("ALTER TABLE external_syncs ALTER COLUMN external_id SET NOT NULL;")
    op.execute("ALTER TABLE external_syncs ALTER COLUMN event_id SET NOT NULL;")
