"""Initial M.I.M.I.R. database schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-01 00:00:00.000000

"""
from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector;")
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")

    op.execute(
        """
        CREATE OR REPLACE FUNCTION set_updated_at()
        RETURNS TRIGGER AS $$
        BEGIN
            NEW.updated_at = now();
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )

    op.execute(
        """
        CREATE TABLE recordings (
            id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
            recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
            duration_sec       INTEGER,
            audio_path         TEXT,
            source_device      TEXT,
            status             TEXT NOT NULL DEFAULT 'queued',
            error_message      TEXT,
            transcript         TEXT,
            summary            TEXT,
            raw_extraction     JSONB,
            auto_applied_refs  JSONB NOT NULL DEFAULT '[]'::jsonb,
            token_usage        JSONB
        );
        """
    )

    op.execute(
        """
        CREATE TABLE people (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            display_name    TEXT NOT NULL,
            aliases         TEXT[] NOT NULL DEFAULT '{}'::text[],
            relation        TEXT,
            sentiment       SMALLINT CHECK (sentiment BETWEEN -2 AND 2),
            sentiment_note  TEXT,
            metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
            notes           TEXT,
            embedding       vector(768),
            archived_at     TIMESTAMPTZ
        );
        """
    )
    op.execute("CREATE INDEX idx_people_aliases ON people USING GIN(aliases);")
    op.execute("CREATE INDEX idx_people_embedding ON people USING hnsw (embedding vector_cosine_ops);")

    op.execute(
        """
        CREATE TABLE events (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            title               TEXT NOT NULL,
            description         TEXT,
            start_at            TIMESTAMPTZ NOT NULL,
            end_at              TIMESTAMPTZ NOT NULL,
            all_day             BOOLEAN NOT NULL DEFAULT false,
            location            TEXT,
            status              TEXT NOT NULL DEFAULT 'confirmed',
            source              TEXT NOT NULL DEFAULT 'app',
            source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
            deleted_at          TIMESTAMPTZ
        );
        """
    )
    op.execute(
        "CREATE INDEX idx_events_range ON events(start_at, end_at) WHERE deleted_at IS NULL;"
    )

    op.execute(
        """
        CREATE TABLE event_people (
            event_id    UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
            person_id   UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
            role        TEXT NOT NULL DEFAULT 'participant',
            PRIMARY KEY (event_id, person_id)
        );
        """
    )

    op.execute(
        """
        CREATE TABLE tasks (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            title               TEXT NOT NULL,
            notes               TEXT,
            list_group          TEXT NOT NULL DEFAULT 'generale',
            due_at              TIMESTAMPTZ,
            priority            SMALLINT NOT NULL DEFAULT 0,
            is_completed        BOOLEAN NOT NULL DEFAULT false,
            completed_at        TIMESTAMPTZ,
            person_id           UUID REFERENCES people(id) ON DELETE SET NULL,
            source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
            embedding           vector(768),
            deleted_at          TIMESTAMPTZ
        );
        """
    )
    op.execute(
        "CREATE INDEX idx_tasks_open ON tasks(list_group, is_completed, due_at) WHERE deleted_at IS NULL;"
    )
    op.execute("CREATE INDEX idx_tasks_embedding ON tasks USING hnsw (embedding vector_cosine_ops);")

    op.execute(
        """
        CREATE TABLE ideas (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            title               TEXT NOT NULL,
            summary             TEXT,
            details             TEXT,
            ai_critique         TEXT,
            next_steps          JSONB NOT NULL DEFAULT '[]'::jsonb,
            tags                TEXT[] NOT NULL DEFAULT '{}'::text[],
            status              TEXT NOT NULL DEFAULT 'active',
            source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
            embedding           vector(768),
            deleted_at          TIMESTAMPTZ
        );
        """
    )
    op.execute("CREATE INDEX idx_ideas_tags ON ideas USING GIN(tags);")
    op.execute("CREATE INDEX idx_ideas_embedding ON ideas USING hnsw (embedding vector_cosine_ops);")
    op.execute(
        """
        CREATE INDEX idx_ideas_fts ON ideas USING GIN(
            to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(details, ''))
        );
        """
    )

    op.execute(
        """
        CREATE TABLE records (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
            kind                TEXT NOT NULL,
            title               TEXT NOT NULL,
            summary             TEXT,
            occurred_on         DATE,
            attributes          JSONB NOT NULL DEFAULT '{}'::jsonb,
            tags                TEXT[] NOT NULL DEFAULT '{}'::text[],
            source_recording_id UUID REFERENCES recordings(id) ON DELETE SET NULL,
            embedding           vector(768),
            deleted_at          TIMESTAMPTZ
        );
        """
    )
    op.execute(
        "CREATE INDEX idx_records_kind ON records(kind, occurred_on DESC) WHERE deleted_at IS NULL;"
    )
    op.execute("CREATE INDEX idx_records_attributes ON records USING GIN(attributes);")
    op.execute(
        "CREATE INDEX idx_records_embedding ON records USING hnsw (embedding vector_cosine_ops);"
    )
    op.execute(
        """
        CREATE INDEX idx_records_fts ON records USING GIN(
            to_tsvector('italian', coalesce(title, '') || ' ' || coalesce(summary, ''))
        );
        """
    )

    op.execute(
        """
        CREATE TABLE record_people (
            record_id   UUID NOT NULL REFERENCES records(id) ON DELETE CASCADE,
            person_id   UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
            role        TEXT NOT NULL DEFAULT 'subject',
            PRIMARY KEY (record_id, person_id, role)
        );
        """
    )
    op.execute("CREATE INDEX idx_record_people_person ON record_people(person_id);")

    op.execute(
        """
        CREATE TABLE staging_proposals (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
            recording_id    UUID NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
            target_table    TEXT NOT NULL,
            action          TEXT NOT NULL,
            target_id       UUID,
            proposed_data   JSONB NOT NULL,
            alerts          JSONB NOT NULL DEFAULT '[]'::jsonb,
            status          TEXT NOT NULL DEFAULT 'pending'
        );
        """
    )
    op.execute("CREATE INDEX idx_staging_pending ON staging_proposals(recording_id, status);")

    op.execute(
        """
        CREATE TABLE external_syncs (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            event_id        UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
            provider        TEXT NOT NULL DEFAULT 'google_calendar',
            external_id     TEXT NOT NULL,
            calendar_id     TEXT NOT NULL DEFAULT 'primary',
            etag            TEXT,
            last_synced_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            sync_status     TEXT NOT NULL DEFAULT 'synced',
            UNIQUE (provider, external_id)
        );
        """
    )

    for table in ("people", "events", "tasks", "ideas", "records"):
        op.execute(
            f"""
            CREATE TRIGGER trg_{table}_set_updated_at
            BEFORE UPDATE ON {table}
            FOR EACH ROW
            EXECUTE FUNCTION set_updated_at();
            """
        )


def downgrade() -> None:
    for table in ("records", "ideas", "tasks", "events", "people"):
        op.execute(f"DROP TRIGGER IF EXISTS trg_{table}_set_updated_at ON {table};")

    op.execute("DROP TABLE IF EXISTS external_syncs;")
    op.execute("DROP TABLE IF EXISTS staging_proposals;")
    op.execute("DROP TABLE IF EXISTS record_people;")
    op.execute("DROP TABLE IF EXISTS records;")
    op.execute("DROP TABLE IF EXISTS ideas;")
    op.execute("DROP TABLE IF EXISTS tasks;")
    op.execute("DROP TABLE IF EXISTS event_people;")
    op.execute("DROP TABLE IF EXISTS events;")
    op.execute("DROP TABLE IF EXISTS people;")
    op.execute("DROP TABLE IF EXISTS recordings;")
    op.execute("DROP FUNCTION IF EXISTS set_updated_at();")
