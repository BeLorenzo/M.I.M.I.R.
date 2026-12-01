import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_events_crud_validation_overlap_and_people(auth_client: AsyncClient) -> None:
    person_resp = await auth_client.post("/api/people", json={"display_name": "Marco Verdi"})
    person_id = person_resp.json()["id"]

    # Invalid date range -> 422
    bad = await auth_client.post(
        "/api/events",
        json={
            "title": "Invalido",
            "start_at": "2026-12-10T15:00:00+01:00",
            "end_at": "2026-12-10T14:00:00+01:00",
        },
    )
    assert bad.status_code == 422

    # Valid event with participant
    created = await auth_client.post(
        "/api/events",
        json={
            "title": "Pranzo progetto",
            "start_at": "2026-12-10T12:30:00+01:00",
            "end_at": "2026-12-10T14:00:00+01:00",
            "location": "Milano",
            "people": [{"person_id": person_id, "role": "participant"}],
        },
    )
    assert created.status_code == 201
    event_id = created.json()["id"]
    assert created.json()["people"] == [{"person_id": person_id, "role": "participant"}]

    # Overlap window query finds it
    overlap = await auth_client.get(
        "/api/events",
        params={
            "from_at": "2026-12-10T13:30:00+01:00",
            "to_at": "2026-12-10T15:00:00+01:00",
            "person_id": person_id,
        },
    )
    assert overlap.status_code == 200
    assert [e["id"] for e in overlap.json()] == [event_id]

    # Outside window query does not find it
    outside = await auth_client.get(
        "/api/events",
        params={
            "from_at": "2026-12-10T16:00:00+01:00",
            "to_at": "2026-12-10T18:00:00+01:00",
        },
    )
    assert outside.json() == []

    # Patch people & title
    patched = await auth_client.patch(
        f"/api/events/{event_id}",
        json={"title": "Pranzo spostato", "people": []},
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "Pranzo spostato"
    assert patched.json()["people"] == []

    # Soft delete
    deleted = await auth_client.delete(f"/api/events/{event_id}")
    assert deleted.status_code == 204
    assert (await auth_client.get(f"/api/events/{event_id}")).status_code == 404
