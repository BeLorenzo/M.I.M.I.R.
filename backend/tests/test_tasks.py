from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_tasks_crud_completion_and_vector_search(auth_client: AsyncClient) -> None:
    vec = [0.0] * 768
    vec[5] = 1.0

    created = await auth_client.post(
        "/api/tasks",
        json={
            "title": "Comprare il latte",
            "list_group": "groceries",
            "priority": 1,
            "embedding": vec,
        },
    )
    assert created.status_code == 201
    task = created.json()
    assert task["list_group"] == "groceries"
    assert task["is_completed"] is False
    assert task["completed_at"] is None

    # Filter by list_group
    listed = await auth_client.get("/api/tasks", params={"list_group": "groceries"})
    assert len(listed.json()) == 1

    # Complete task sets completed_at
    completed = await auth_client.patch(
        f"/api/tasks/{task['id']}",
        json={"is_completed": True},
    )
    assert completed.status_code == 200
    assert completed.json()["is_completed"] is True
    assert completed.json()["completed_at"] is not None

    # Reopen task clears completed_at
    reopened = await auth_client.patch(
        f"/api/tasks/{task['id']}",
        json={"is_completed": False},
    )
    assert reopened.status_code == 200
    assert reopened.json()["completed_at"] is None

    # Vector search
    vec_resp = await auth_client.post(
        "/api/tasks/search/vector",
        json={"embedding": vec, "is_completed": False, "limit": 3},
    )
    assert vec_resp.status_code == 200
    assert vec_resp.json()[0]["item"]["id"] == task["id"]

    # Soft delete
    assert (await auth_client.delete(f"/api/tasks/{task['id']}")).status_code == 204
    assert (await auth_client.get(f"/api/tasks/{task['id']}")).status_code == 404


@pytest.mark.asyncio
async def test_tasks_due_at_crud_and_ordering(auth_client: AsyncClient) -> None:
    now = datetime.now(UTC).replace(microsecond=0)
    yesterday = now - timedelta(days=1)
    tomorrow = now + timedelta(days=1)
    in_five_days = now + timedelta(days=5)

    for payload in (
        {"title": "Senza scadenza", "list_group": "general", "priority": 2},
        {"title": "Completato ieri", "list_group": "home", "due_at": yesterday.isoformat(), "is_completed": True},
        {"title": "Entro 5 giorni", "list_group": "work", "due_at": in_five_days.isoformat()},
        {"title": "Entro domani", "list_group": "home", "due_at": tomorrow.isoformat()},
    ):
        resp = await auth_client.post("/api/tasks", json=payload)
        assert resp.status_code == 201, resp.text

    listed = await auth_client.get("/api/tasks")
    assert listed.status_code == 200
    titles = [item["title"] for item in listed.json()]
    assert titles == [
        "Entro domani",
        "Entro 5 giorni",
        "Senza scadenza",
        "Completato ieri",
    ]

    # Update due_at and then clear it back to null
    target_id = listed.json()[2]["id"]  # Senza scadenza
    updated = await auth_client.patch(
        f"/api/tasks/{target_id}",
        json={"due_at": (now + timedelta(hours=6)).isoformat()},
    )
    assert updated.status_code == 200
    assert updated.json()["due_at"] is not None

    cleared = await auth_client.patch(f"/api/tasks/{target_id}", json={"due_at": None})
    assert cleared.status_code == 200
    assert cleared.json()["due_at"] is None


@pytest.mark.asyncio
async def test_tasks_due_filters(auth_client: AsyncClient) -> None:
    now = datetime.now(UTC).replace(microsecond=0)
    due_in_2d = now + timedelta(days=2)
    due_in_10d = now + timedelta(days=10)

    for payload in (
        {"title": "Senza data", "list_group": "general"},
        {"title": "Tra 2 giorni", "list_group": "work", "due_at": due_in_2d.isoformat()},
        {"title": "Tra 10 giorni", "list_group": "home", "due_at": due_in_10d.isoformat()},
    ):
        resp = await auth_client.post("/api/tasks", json=payload)
        assert resp.status_code == 201, resp.text

    only_due = await auth_client.get("/api/tasks", params={"has_due": "true"})
    assert [t["title"] for t in only_due.json()] == ["Tra 2 giorni", "Tra 10 giorni"]

    no_due = await auth_client.get("/api/tasks", params={"has_due": "false"})
    assert [t["title"] for t in no_due.json()] == ["Senza data"]

    within_5d = await auth_client.get(
        "/api/tasks",
        params={
            "due_after": now.isoformat(),
            "due_before": (now + timedelta(days=5)).isoformat(),
        },
    )
    assert [t["title"] for t in within_5d.json()] == ["Tra 2 giorni"]
