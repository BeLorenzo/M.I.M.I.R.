from datetime import UTC, datetime

import pytest
from httpx import AsyncClient

from app.models.task import Task
from app.services.google_calendar import build_task_payload
from app.services.web_push import set_push_provider_override
from tests.test_phase4b_push import FakePushProvider


@pytest.mark.asyncio
async def test_settings_defaults_update_and_validation(auth_client: AsyncClient) -> None:
    initial = await auth_client.get("/api/settings")
    assert initial.status_code == 200
    data = initial.json()
    assert data["language"] == "en"
    assert data["supported_languages"] == ["en", "it", "es", "fr", "de", "ja"]
    assert data["appearance"] == {
        "mode": "system",
        "palette": "obsidian",
        "custom_bg": None,
        "custom_accent": None,
        "font_preset": "editorial",
        "font_size": "md",
        "desktop_topbar": False,
        "mobile_dock": False,
        "dock_tabs": ["home", "inbox", "agenda", "tasks", "personalize"],
        "start_tab": "home",
        "quick_rec": False,
        "time_format": "auto",
        "hidden_tabs": [],
    }

    updated = await auth_client.patch(
        "/api/settings",
        json={
            "language": "ja",
            "appearance": {
                "mode": "light",
                "palette": "nordic",
                "custom_bg": "#F4F6F8",
                "custom_accent": "#2563EB",
                "font_preset": "geometric",
                "font_size": "lg",
                "desktop_topbar": True,
                "mobile_dock": True,
                "dock_tabs": ["home", "tasks", "ideas", "personalize"],
                "start_tab": "tasks",
                "quick_rec": True,
                "time_format": "24h",
                "hidden_tabs": ["diary", "people"],
            },
        },
    )
    assert updated.status_code == 200, updated.text
    upd_data = updated.json()
    assert upd_data["language"] == "ja"
    assert upd_data["appearance"]["mode"] == "light"
    assert upd_data["appearance"]["palette"] == "nordic"
    assert upd_data["appearance"]["custom_bg"] == "#f4f6f8"
    assert upd_data["appearance"]["custom_accent"] == "#2563eb"
    assert upd_data["appearance"]["font_preset"] == "geometric"
    assert upd_data["appearance"]["font_size"] == "lg"
    assert upd_data["appearance"]["desktop_topbar"] is True
    assert upd_data["appearance"]["mobile_dock"] is True
    assert upd_data["appearance"]["dock_tabs"] == ["home", "tasks", "ideas", "personalize"]
    assert upd_data["appearance"]["start_tab"] == "tasks"
    assert upd_data["appearance"]["quick_rec"] is True
    assert upd_data["appearance"]["time_format"] == "24h"
    assert upd_data["appearance"]["hidden_tabs"] == ["diary", "people"]

    reloaded = await auth_client.get("/api/settings")
    assert reloaded.status_code == 200
    assert reloaded.json() == upd_data

    # Invalid language rejected
    bad_lang = await auth_client.patch("/api/settings", json={"language": "zz"})
    assert bad_lang.status_code == 422

    # Invalid hex color rejected
    bad_hex = await auth_client.patch(
        "/api/settings",
        json={
            "appearance": {
                "mode": "dark",
                "palette": "obsidian",
                "custom_bg": "not-a-hex",
                "custom_accent": None,
                "font_preset": "editorial",
                "font_size": "md",
            }
        },
    )
    assert bad_hex.status_code == 422


@pytest.mark.asyncio
async def test_legacy_italian_list_group_normalizes_to_english(auth_client: AsyncClient) -> None:
    resp = await auth_client.post(
        "/api/tasks",
        json={"title": "Buy coffee beans", "list_group": "spesa"},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["list_group"] == "groceries"

    filtered_legacy = await auth_client.get("/api/tasks", params={"list_group": "spesa"})
    assert filtered_legacy.status_code == 200
    assert len(filtered_legacy.json()) == 1
    assert filtered_legacy.json()[0]["list_group"] == "groceries"


@pytest.mark.asyncio
async def test_language_preference_drives_push_and_calendar_labels(
    auth_client: AsyncClient,
) -> None:
    provider = FakePushProvider()
    set_push_provider_override(provider)
    try:
        sub_resp = await auth_client.post(
            "/api/notifications/subscribe",
            json={
                "endpoint": "https://push.example/i18n-device",
                "keys": {"p256dh": "BTestKeyI18n123456", "auth": "authi18n"},
            },
        )
        assert sub_resp.status_code == 201

        # Default English push
        push_en = await auth_client.post("/api/notifications/test")
        assert push_en.status_code == 200
        assert provider.sent[-1]["payload"]["title"] == "M.I.M.I.R. — Test Notification"

        # Switch to Italian
        pref_it = await auth_client.patch("/api/settings", json={"language": "it"})
        assert pref_it.status_code == 200

        push_it = await auth_client.post("/api/notifications/test")
        assert push_it.status_code == 200
        assert provider.sent[-1]["payload"]["title"] == "M.I.M.I.R. — Test Notifica"
    finally:
        set_push_provider_override(None)

    task = Task(
        title="Quarterly review",
        list_group="work",
        due_at=datetime(2026, 12, 14, 10, 0, tzinfo=UTC),
    )
    en_payload = build_task_payload(task, language="en")
    assert en_payload["summary"] == "[Work] Quarterly review"
    assert "Due: 11:00" in en_payload["description"]

    it_payload = build_task_payload(task, language="it")
    assert it_payload["summary"] == "[Lavoro] Quarterly review"
    assert "Scadenza: 11:00" in it_payload["description"]


@pytest.mark.asyncio
async def test_simple_fts_matches_multilingual_ideas_and_records(
    auth_client: AsyncClient,
) -> None:
    idea_en = await auth_client.post(
        "/api/ideas",
        json={
            "title": "Offline whisper transcription bridge",
            "summary": "Fast local audio queue processor",
        },
    )
    assert idea_en.status_code == 201

    rec_it = await auth_client.post(
        "/api/records",
        json={
            "kind": "fact",
            "title": "Preferisce espresso amaro",
            "summary": "Niente zucchero dopo pranzo",
        },
    )
    assert rec_it.status_code == 201

    search_en = await auth_client.get("/api/ideas", params={"q": "transcription"})
    assert len(search_en.json()) == 1

    search_it = await auth_client.get("/api/records", params={"q": "espresso"})
    assert len(search_it.json()) == 1

    global_en = await auth_client.get("/api/dashboard/search", params={"q": "whisper"})
    assert len(global_en.json()["ideas"]) == 1
