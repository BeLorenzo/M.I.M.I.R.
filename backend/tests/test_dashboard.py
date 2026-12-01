import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_dashboard_usage_and_global_search(auth_client: AsyncClient) -> None:
    p_resp = await auth_client.post(
        "/api/people",
        json={"display_name": "Elena Ferri", "aliases": ["Eli"], "relation": "amica"},
    )
    assert p_resp.status_code == 201

    t_resp = await auth_client.post(
        "/api/tasks",
        json={"title": "Prenotare tavolo da Elena", "list_group": "generale"},
    )
    assert t_resp.status_code == 201

    i_resp = await auth_client.post(
        "/api/ideas",
        json={"title": "Regalo per Elena", "summary": "Weekend alle terme"},
    )
    assert i_resp.status_code == 201

    rec_resp = await auth_client.post(
        "/api/recordings",
        json={
            "status": "completed",
            "duration_sec": 60,
            "summary": "Nota prova costi",
            "token_usage": {
                "total_input_tokens": 1000,
                "total_output_tokens": 250,
                "total_thought_tokens": 100,
                "cost_usd_est": 0.0125,
            },
        },
    )
    assert rec_resp.status_code == 201

    usage_resp = await auth_client.get("/api/dashboard/usage")
    assert usage_resp.status_code == 200
    usage = usage_resp.json()
    assert usage["current_month"]["recordings_count"] == 1
    assert usage["current_month"]["cost_usd_est"] == pytest.approx(0.0125)
    assert usage["current_month"]["input_tokens"] == 1000
    assert usage["status_counts"]["completed"] == 1
    assert len(usage["recent_costs"]) == 1

    search_resp = await auth_client.get("/api/dashboard/search", params={"q": "Elena"})
    assert search_resp.status_code == 200
    results = search_resp.json()
    assert len(results["people"]) == 1
    assert len(results["tasks"]) == 1
    assert len(results["ideas"]) == 1
