import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_ideas_crud_fts_and_vector_search(auth_client: AsyncClient) -> None:
    vec = [0.0] * 768
    vec[12] = 1.0

    created = await auth_client.post(
        "/api/ideas",
        json={
            "title": "App per tracciare le spese condivise",
            "summary": "Split automatico scontrini con foto",
            "details": "Scansione OCR locale e sync su Raspberry",
            "ai_critique": "Mercato saturo (Splitwise), ma utile per uso privato zero-cloud.",
            "next_steps": ["Testare OCR su 5 scontrini reali", "Definire schema JSON"],
            "tags": ["app", "fintech"],
            "embedding": vec,
        },
    )
    assert created.status_code == 201
    idea = created.json()
    assert idea["tags"] == ["app", "fintech"]
    assert len(idea["next_steps"]) == 2

    # Tag filter + Italian FTS
    by_tag = await auth_client.get("/api/ideas", params={"tag": "fintech"})
    assert len(by_tag.json()) == 1

    fts = await auth_client.get("/api/ideas", params={"q": "scontrini"})
    assert [i["id"] for i in fts.json()] == [idea["id"]]

    # Vector search
    vec_resp = await auth_client.post(
        "/api/ideas/search/vector",
        json={"embedding": vec, "limit": 5},
    )
    assert vec_resp.status_code == 200
    assert vec_resp.json()[0]["item"]["id"] == idea["id"]

    # Patch & soft-delete
    patched = await auth_client.patch(f"/api/ideas/{idea['id']}", json={"status": "parked"})
    assert patched.status_code == 200
    assert patched.json()["status"] == "parked"

    assert (await auth_client.delete(f"/api/ideas/{idea['id']}")).status_code == 204
    assert (await auth_client.get(f"/api/ideas/{idea['id']}")).status_code == 404
