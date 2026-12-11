import os
import subprocess
from collections.abc import AsyncGenerator

import asyncpg
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings
from app.database import get_db
from app.main import app
from app.services.google_calendar import set_calendar_provider_override
from app.services.web_push import set_push_provider_override

TEST_DB_NAME = "mimir_test"


def _build_test_urls() -> tuple[str, str]:
    url = make_url(settings.database_url)
    admin_url = url.set(drivername="postgresql", database="postgres").render_as_string(
        hide_password=False
    )
    test_async_url = url.set(database=TEST_DB_NAME).render_as_string(hide_password=False)
    return admin_url, test_async_url


@pytest_asyncio.fixture(scope="session")
async def test_session_maker() -> AsyncGenerator[async_sessionmaker[AsyncSession], None]:
    admin_url, test_async_url = _build_test_urls()

    conn = await asyncpg.connect(admin_url)
    try:
        exists = await conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            TEST_DB_NAME,
        )
        if not exists:
            await conn.execute(f'CREATE DATABASE "{TEST_DB_NAME}"')
    finally:
        await conn.close()

    env = os.environ.copy()
    env["DATABASE_URL"] = test_async_url
    subprocess.run(["alembic", "upgrade", "head"], check=True, env=env)

    test_engine = create_async_engine(test_async_url, pool_pre_ping=True)
    session_maker = async_sessionmaker(test_engine, expire_on_commit=False, class_=AsyncSession)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_maker() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield session_maker
    finally:
        app.dependency_overrides.clear()
        await test_engine.dispose()


@pytest_asyncio.fixture(autouse=True)
async def clean_db(test_session_maker: async_sessionmaker[AsyncSession]) -> None:
    async with test_session_maker() as session:
        await session.execute(
            text(
                "TRUNCATE TABLE "
                "app_settings, notification_logs, push_subscriptions, sync_states, external_syncs, "
                "staging_proposals, record_people, records, "
                "ideas, tasks, event_people, events, people, recordings "
                "RESTART IDENTITY CASCADE"
            )
        )
        await session.commit()


@pytest.fixture(autouse=True)
def disable_external_integrations(monkeypatch: pytest.MonkeyPatch) -> None:
    """Prevent tests from hitting real Google Calendar or Web Push endpoints configured in .env."""
    monkeypatch.setattr(settings, "google_calendar_enabled", False)
    monkeypatch.setattr(settings, "google_calendar_id", "")
    monkeypatch.setattr(settings, "web_push_enabled", False)
    monkeypatch.setattr(settings, "vapid_public_key", "")
    monkeypatch.setattr(settings, "vapid_private_key", "")
    set_calendar_provider_override(None)
    set_push_provider_override(None)


@pytest_asyncio.fixture
async def client(test_session_maker: async_sessionmaker[AsyncSession]) -> AsyncGenerator[AsyncClient, None]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def auth_client(
    test_session_maker: async_sessionmaker[AsyncSession],
) -> AsyncGenerator[AsyncClient, None]:
    password = settings.auth_password or "dev-mimir-pass"
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as ac:
        resp = await ac.post("/api/auth/login", json={"password": password})
        assert resp.status_code == 200, resp.text
        token = resp.json()["access_token"]
        ac.headers.update({"Authorization": f"Bearer {token}"})
        yield ac
