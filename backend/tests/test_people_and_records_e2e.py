import pytest
from httpx import AsyncClient


def _unit_vec(primary_idx: int, secondary_idx: int | None = None, secondary_weight: float = 0.0) -> list[float]:
    vec = [0.0] * 768
    vec[primary_idx] = 1.0
    if secondary_idx is not None:
        vec[secondary_idx] = secondary_weight
    return vec


@pytest.mark.asyncio
async def test_people_crud_and_archive(auth_client: AsyncClient) -> None:
    create_resp = await auth_client.post(
        "/api/people",
        json={
            "display_name": "Luca Bianchi",
            "aliases": ["Luchetto", "Luca lavoro"],
            "relation": "collega",
            "sentiment": -2,
            "sentiment_note": "Sempre in ritardo",
            "metadata": {"phone": "+393331234567"},
            "notes": "Team backend",
            "embedding": _unit_vec(1),
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    person = create_resp.json()
    assert person["display_name"] == "Luca Bianchi"
    assert person["metadata"] == {"phone": "+393331234567"}
    assert person["has_embedding"] is True

    # Filter by sentiment_max ("chi mi sta sul cazzo")
    filtered = await auth_client.get("/api/people", params={"sentiment_max": -1})
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1

    # Patch metadata & sentiment
    patch_resp = await auth_client.patch(
        f"/api/people/{person['id']}",
        json={"sentiment": 0, "notes": "Ha iniziato a rispettare gli orari"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["sentiment"] == 0

    # Vector search
    vec_resp = await auth_client.post(
        "/api/people/search/vector",
        json={"embedding": _unit_vec(1), "limit": 5},
    )
    assert vec_resp.status_code == 200
    hits = vec_resp.json()
    assert len(hits) == 1
    assert hits[0]["item"]["id"] == person["id"]
    assert hits[0]["similarity"] > 0.99

    # Soft archive
    del_resp = await auth_client.delete(f"/api/people/{person['id']}")
    assert del_resp.status_code == 204
    assert (await auth_client.get(f"/api/people/{person['id']}")).status_code == 404
    assert len((await auth_client.get("/api/people")).json()) == 0
    assert len((await auth_client.get("/api/people", params={"include_archived": True})).json()) == 1


@pytest.mark.asyncio
async def test_spec_scenario_mamma_chanel_no5(auth_client: AsyncClient) -> None:
    """Spec verification: create Mamma + Chanel N5 gift + search by alias, FTS and vector."""
    mamma_resp = await auth_client.post(
        "/api/people",
        json={
            "display_name": "Maria Rossi",
            "aliases": ["Mamma", "Mia madre"],
            "relation": "madre",
            "sentiment": 2,
            "metadata": {"birthday": "1964-05-12"},
        },
    )
    assert mamma_resp.status_code == 201
    mamma_id = mamma_resp.json()["id"]

    # Search by alias "Mamma"
    alias_search = await auth_client.get("/api/people", params={"q": "Mamma"})
    assert alias_search.status_code == 200
    assert len(alias_search.json()) == 1
    assert alias_search.json()[0]["id"] == mamma_id

    # Create Chanel N°5 gift record linked to Mamma
    gift_resp = await auth_client.post(
        "/api/records",
        json={
            "kind": "gift_given",
            "title": "Chanel N°5",
            "summary": "Regalato profumo Chanel N°5 per il compleanno della mamma",
            "occurred_on": "2025-05-12",
            "attributes": {"item": "Chanel N°5", "occasion": "Compleanno", "price": 90},
            "tags": ["regalo", "profumo"],
            "embedding": _unit_vec(0),
            "people": [{"person_id": mamma_id, "role": "recipient"}],
        },
    )
    assert gift_resp.status_code == 201, gift_resp.text
    gift = gift_resp.json()
    assert gift["people"] == [{"person_id": mamma_id, "role": "recipient"}]

    # Create an unrelated second record to verify ranking
    other_resp = await auth_client.post(
        "/api/records",
        json={
            "kind": "fact",
            "title": "Preferisce il tè verde",
            "summary": "Non beve caffè dopo pranzo",
            "embedding": _unit_vec(10),
            "people": [{"person_id": mamma_id, "role": "subject"}],
        },
    )
    assert other_resp.status_code == 201

    # Filter by person_id & kind
    by_person = await auth_client.get(
        "/api/records",
        params={"person_id": mamma_id, "kind": "gift_given"},
    )
    assert by_person.status_code == 200
    assert [r["id"] for r in by_person.json()] == [gift["id"]]

    # Italian FTS search
    fts_resp = await auth_client.get("/api/records", params={"q": "Chanel"})
    assert fts_resp.status_code == 200
    assert [r["id"] for r in fts_resp.json()] == [gift["id"]]

    # Vector search ranks Chanel N°5 #1
    vec_resp = await auth_client.post(
        "/api/records/search/vector",
        json={"embedding": _unit_vec(0, 10, 0.05), "person_id": mamma_id, "limit": 5},
    )
    assert vec_resp.status_code == 200
    hits = vec_resp.json()
    assert len(hits) == 2
    assert hits[0]["item"]["id"] == gift["id"]
    assert hits[0]["similarity"] > 0.99

    # Soft delete hides the record
    del_resp = await auth_client.delete(f"/api/records/{gift['id']}")
    assert del_resp.status_code == 204
    assert (await auth_client.get(f"/api/records/{gift['id']}")).status_code == 404
    remaining = await auth_client.get("/api/records", params={"kind": "gift_given"})
    assert remaining.json() == []


@pytest.mark.asyncio
async def test_invalid_embedding_dimension_rejected(auth_client: AsyncClient) -> None:
    resp = await auth_client.post(
        "/api/records",
        json={"kind": "note", "title": "Test", "embedding": [0.1, 0.2]},
    )
    assert resp.status_code == 422
