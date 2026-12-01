import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_recordings_crud_and_on_delete_set_null(auth_client: AsyncClient) -> None:
    rec_resp = await auth_client.post(
        "/api/recordings",
        json={
            "duration_sec": 42,
            "audio_path": "/data/audio/2026-12/test.opus",
            "source_device": "pixel_share",
            "status": "queued",
        },
    )
    assert rec_resp.status_code == 201
    rec_id = rec_resp.json()["id"]

    # Link a task to this recording
    task_resp = await auth_client.post(
        "/api/tasks",
        json={"title": "Chiamare dentista", "source_recording_id": rec_id},
    )
    assert task_resp.status_code == 201
    task_id = task_resp.json()["id"]

    # Update recording status
    upd = await auth_client.patch(
        f"/api/recordings/{rec_id}",
        json={
            "status": "completed",
            "transcript": "Ricordami di chiamare il dentista",
            "token_usage": {"input_tokens": 120, "output_tokens": 35, "cost_usd_est": 0.0002},
        },
    )
    assert upd.status_code == 200
    assert upd.json()["status"] == "completed"

    # Filter by status
    filtered = await auth_client.get("/api/recordings", params={"status": "completed"})
    assert [r["id"] for r in filtered.json()] == [rec_id]

    # Deleting recording sets task.source_recording_id to NULL without deleting task
    assert (await auth_client.delete(f"/api/recordings/{rec_id}")).status_code == 204
    assert (await auth_client.get(f"/api/recordings/{rec_id}")).status_code == 404
    task_after = await auth_client.get(f"/api/tasks/{task_id}")
    assert task_after.status_code == 200
    assert task_after.json()["source_recording_id"] is None
