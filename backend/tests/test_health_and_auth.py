import pytest
from httpx import AsyncClient

from app.auth import hash_password, verify_password
from app.config import settings


@pytest.mark.asyncio
async def test_health_is_public_and_ok(client: AsyncClient) -> None:
    resp = await client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["db"] == "ok"


@pytest.mark.asyncio
async def test_protected_routes_require_auth(client: AsyncClient) -> None:
    for path in (
        "/api/auth/me",
        "/api/people",
        "/api/events",
        "/api/tasks",
        "/api/ideas",
        "/api/records",
        "/api/recordings",
    ):
        resp = await client.get(path)
        assert resp.status_code == 401, f"Expected 401 for {path}, got {resp.status_code}"


@pytest.mark.asyncio
async def test_login_cookie_bearer_and_logout_flow(client: AsyncClient) -> None:
    bad = await client.post("/api/auth/login", json={"password": "wrong-password"})
    assert bad.status_code == 401

    good = await client.post(
        "/api/auth/login",
        json={"password": settings.auth_password or "dev-mimir-pass"},
    )
    assert good.status_code == 200
    body = good.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert settings.auth_cookie_name in good.cookies

    # Cookie auth works automatically on the same AsyncClient
    me_cookie = await client.get("/api/auth/me")
    assert me_cookie.status_code == 200
    assert me_cookie.json() == {"authenticated": True, "user": "owner"}

    # Logout clears cookie
    out = await client.post("/api/auth/logout")
    assert out.status_code == 200
    me_after = await client.get("/api/auth/me")
    assert me_after.status_code == 401

    # Bearer header still works independently
    me_bearer = await client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me_bearer.status_code == 200


def test_argon2_hash_verification(monkeypatch: pytest.MonkeyPatch) -> None:
    hashed = hash_password("super-secret-pin-1234")
    monkeypatch.setattr(settings, "auth_password_hash", hashed)
    assert verify_password("super-secret-pin-1234") is True
    assert verify_password("wrong") is False
