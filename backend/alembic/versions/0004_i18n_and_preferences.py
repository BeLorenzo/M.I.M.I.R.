"""Add app_settings, English list_group defaults, and language-neutral FTS indexes.

Revision ID: 0004_i18n_and_preferences
Revises: 0003_phase4b_web_push
Create Date: 2026-12-11 13:30:00.000000

"""
from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0004_i18n_and_preferences"
down_revision: str | None = "0003_phase4b_web_push"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE app_settings (
            key         TEXT PRIMARY KEY,
            value       JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        """
    )
    op.execute(
        """
        CREATE TRIGGER trg_app_settings_set_updated_at
        BEFORE UPDATE ON app_settings
        FOR EACH ROW
        EXECUTE FUNCTION set_updated_at();
        """
    )

    op.execute(
        """
        UPDATE tasks
        SET list_group = CASE list_group
            WHEN 'spesa' THEN 'groceries'
            WHEN 'casa' THEN 'home'
            WHEN 'lavoro' THEN 'work'
            WHEN 'generale' THEN 'general'
            ELSE list_group
        END
        WHERE list_group IN ('spesa', 'casa', 'lavoro', 'generale');
        """
    )
    op.execute("ALTER TABLE tasks ALTER COLUMN list_group SET DEFAULT 'general';")

    op.execute(
        """
        UPDATE staging_proposals
        SET proposed_data = jsonb_set(
            proposed_data,
            '{list_group}',
            to_jsonb(
                (CASE proposed_data->>'list_group'
                    WHEN 'spesa' THEN 'groceries'
                    WHEN 'casa' THEN 'home'
                    WHEN 'lavoro' THEN 'work'
                    WHEN 'generale' THEN 'general'
                END)::text
            )
        )
        WHERE target_table = 'tasks'
          AND proposed_data->>'list_group' IN ('spesa', 'casa', 'lavoro', 'generale');
        """
    )

    op.execute("DROP INDEX IF EXISTS idx_ideas_fts;")
    op.execute(
        """
        CREATE INDEX idx_ideas_fts ON ideas USING GIN(
            to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(details, ''))
        );
        """
    )

    op.execute("DROP INDEX IF EXISTS idx_records_fts;")
    op.execute(
        """
        CREATE INDEX idx_records_fts ON records USING GIN(
            to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary, ''))
        );
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_records_fts;")
    op.execute(
        """
        CREATE INDEX idx_records_fts ON records USING GIN(
            to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, ''))
        );
        """
    )

    op.execute("DROP INDEX IF EXISTS idx_ideas_fts;")
    op.execute(
        """
        CREATE INDEX idx_ideas_fts ON ideas USING GIN(
            to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(details, ''))
        );
        """
    )

    op.execute(
        """
        UPDATE staging_proposals
        SET proposed_data = jsonb_set(
            proposed_data,
            '{list_group}',
            to_jsonb(
                (CASE proposed_data->>'list_group'
                    WHEN 'groceries' THEN 'spesa'
                    WHEN 'home' THEN 'casa'
                    WHEN 'work' THEN 'lavoro'
                    WHEN 'general' THEN 'generale'
                END)::text
            )
        )
        WHERE target_table = 'tasks'
          AND proposed_data->>'list_group' IN ('groceries', 'home', 'work', 'general');
        """
    )

    op.execute("ALTER TABLE tasks ALTER COLUMN list_group SET DEFAULT 'generale';")
    op.execute(
        """
        UPDATE tasks
        SET list_group = CASE list_group
            WHEN 'groceries' THEN 'spesa'
            WHEN 'home' THEN 'casa'
            WHEN 'work' THEN 'lavoro'
            WHEN 'general' THEN 'generale'
            ELSE list_group
        END
        WHERE list_group IN ('groceries', 'home', 'work', 'general');
        """
    )

    op.execute("DROP TRIGGER IF EXISTS trg_app_settings_set_updated_at ON app_settings;")
    op.execute("DROP TABLE IF EXISTS app_settings;")
