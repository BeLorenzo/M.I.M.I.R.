import base64
import json
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import settings
from app.models.event import Event
from app.models.push import NotificationLog, PushSubscription
from app.models.recording import Recording
from app.models.task import Task
from app.services.web_push import (
    PushSubscriptionExpiredError,
    dispatch_due_reminders,
    generate_vapid_keypair,
    notify_recording_finished,
    set_push_provider_override,
)


class FakePushProvider:
    """In-memory Web Push double recording payloads and supporting 410 expiry simulation."""

    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []
        self.expired_endpoints: set[str] = set()

    async def send(
        self,
        subscription_info: dict[str, Any],
        payload_json: str,
        vapid_private_key: str,
        vapid_claims: dict[str, str],
    ) -> None:
        endpoint = subscription_info["endpoint"]
        if endpoint in self.expired_endpoints:
            raise PushSubscriptionExpiredError("410 Gone")
        self.sent.append(
            {
                "endpoint": endpoint,
                "payload": json.loads(payload_json),
                "vapid_private_key": vapid_private_key,
                "vapid_claims": vapid_claims,
            }
        )


@pytest.fixture
def fake_push() -> FakePushProvider:
    provider = FakePushProvider()
    set_push_provider_override(provider)
    try:
        yield provider
    finally:
        set_push_provider_override(None)


def _decode_b64url(val: str) -> bytes:
    padding = "=" * ((4 - (len(val) % 4)) % 4)
    return base64.urlsafe_b64decode(val + padding)


def test_generate_vapid_keypair_format() -> None:
    pub, priv = generate_vapid_keypair()
    pub_raw = _decode_b64url(pub)
    priv_raw = _decode_b64url(priv)
    assert len(pub_raw) == 65
    assert pub_raw[0] == 0x04
    assert len(priv_raw) == 32
    assert "=" not in pub
    assert "=" not in priv


@pytest.mark.asyncio
async def test_notifications_status_subscribe_test_unsubscribe_and_410(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    fake_push: FakePushProvider,
) -> None:
    # Unconfigured status first
    set_push_provider_override(None)
    st_off = await auth_client.get("/api/notifications/status")
    assert st_off.status_code == 200
    assert st_off.json()["configured"] is False
    test_off = await auth_client.post("/api/notifications/test")
    assert test_off.status_code == 400

    # Re-enable fake provider
    set_push_provider_override(fake_push)
    st_on = await auth_client.get("/api/notifications/status")
    assert st_on.status_code == 200
    assert st_on.json()["configured"] is True
    assert st_on.json()["active_subscriptions_count"] == 0

    # Test with 0 subscriptions returns 400
    test_empty = await auth_client.post("/api/notifications/test")
    assert test_empty.status_code == 400

    # Subscribe two devices
    sub1 = await auth_client.post(
        "/api/notifications/subscribe",
        json={
            "endpoint": "https://push.example/device-1",
            "keys": {"p256dh": "BTestKeyDevice123456", "auth": "auth1234"},
            "device_label": "Pixel 6a",
        },
    )
    assert sub1.status_code == 201
    sub2 = await auth_client.post(
        "/api/notifications/subscribe",
        json={
            "endpoint": "https://push.example/device-2",
            "keys": {"p256dh": "BTestKeyDevice223456", "auth": "auth5678"},
            "device_label": "Desktop",
        },
    )
    assert sub2.status_code == 201

    # Simulate device-2 returning 410 Gone
    fake_push.expired_endpoints.add("https://push.example/device-2")
    test_resp = await auth_client.post("/api/notifications/test")
    assert test_resp.status_code == 200
    assert test_resp.json() == {"sent": 1, "failed": 1}
    assert len(fake_push.sent) == 1
    assert fake_push.sent[0]["endpoint"] == "https://push.example/device-1"
    assert fake_push.sent[0]["payload"]["title"] == "M.I.M.I.R. — Test Notifica"

    async with test_session_maker() as db:
        rows = (await db.execute(select(PushSubscription))).scalars().all()
        by_ep = {r.endpoint: r for r in rows}
        assert by_ep["https://push.example/device-1"].is_active is True
        assert by_ep["https://push.example/device-2"].is_active is False

    # Unsubscribe device-1
    unsub = await auth_client.post(
        "/api/notifications/unsubscribe",
        json={"endpoint": "https://push.example/device-1"},
    )
    assert unsub.status_code == 204
    st_after = (await auth_client.get("/api/notifications/status")).json()
    assert st_after["active_subscriptions_count"] == 0


@pytest.mark.asyncio
async def test_dispatch_due_reminders_and_deduplication(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    fake_push: FakePushProvider,
) -> None:
    await auth_client.post(
        "/api/notifications/subscribe",
        json={
            "endpoint": "https://push.example/pixel",
            "keys": {"p256dh": "BTestKeyPixel123456", "auth": "authpixel"},
        },
    )

    tz = ZoneInfo(settings.tz)
    base_local = datetime(2026, 12, 15, 8, 30, tzinfo=tz)

    async with test_session_maker() as db:
        # Timed event starting in 20 min (within 30 min lead window)
        ev_soon = Event(
            title="Dentista",
            location="Via Roma 1",
            start_at=(base_local + timedelta(minutes=20)).astimezone(UTC),
            end_at=(base_local + timedelta(minutes=80)).astimezone(UTC),
            all_day=False,
            status="confirmed",
        )
        # All-day event should NOT trigger timed reminder
        ev_allday = Event(
            title="Compleanno",
            start_at=datetime(2026, 12, 15, 0, 0, tzinfo=tz).astimezone(UTC),
            end_at=datetime(2026, 12, 15, 23, 59, tzinfo=tz).astimezone(UTC),
            all_day=True,
            status="confirmed",
        )
        # Daily EOD task (23:59 local) should wait until reminder_task_hour_local (09:00)
        task_eod = Task(
            title="Pagare bolletta",
            list_group="casa",
            due_at=datetime(2026, 12, 15, 23, 59, tzinfo=tz).astimezone(UTC),
        )
        # Timed task due in 15 min
        task_timed = Task(
            title="Chiamare commercialista",
            list_group="lavoro",
            due_at=(base_local + timedelta(minutes=15)).astimezone(UTC),
        )
        # Completed task should NEVER notify
        task_done = Task(
            title="Già fatto",
            list_group="generale",
            due_at=(base_local + timedelta(minutes=10)).astimezone(UTC),
            is_completed=True,
        )
        db.add_all([ev_soon, ev_allday, task_eod, task_timed, task_done])
        await db.commit()

        # Pass 1 at 08:30 local -> notifies ev_soon + task_timed, NOT task_eod
        res1 = await dispatch_due_reminders(db, now=base_local.astimezone(UTC))
        assert res1 == {"events_notified": 1, "tasks_notified": 1}
        titles1 = {item["payload"]["title"] for item in fake_push.sent}
        assert titles1 == {"Tra poco: Dentista", "Scadenza task: Chiamare commercialista"}

        # Pass 2 at 08:35 local -> deduplicated (0 sent)
        res2 = await dispatch_due_reminders(
            db, now=(base_local + timedelta(minutes=5)).astimezone(UTC)
        )
        assert res2 == {"events_notified": 0, "tasks_notified": 0}

        # Pass 3 at 09:05 local -> now notifies task_eod
        res3 = await dispatch_due_reminders(
            db, now=datetime(2026, 12, 15, 9, 5, tzinfo=tz).astimezone(UTC)
        )
        assert res3 == {"events_notified": 0, "tasks_notified": 1}
        assert fake_push.sent[-1]["payload"]["title"] == "Scadenza task: Pagare bolletta"
        assert fake_push.sent[-1]["payload"]["url"] == "/?tab=tasks"

        # Pass 4 at 09:30 local -> task_eod also deduplicated
        res4 = await dispatch_due_reminders(
            db, now=datetime(2026, 12, 15, 9, 30, tzinfo=tz).astimezone(UTC)
        )
        assert res4 == {"events_notified": 0, "tasks_notified": 0}


@pytest.mark.asyncio
async def test_notify_recording_finished_variants(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    fake_push: FakePushProvider,
) -> None:
    await auth_client.post(
        "/api/notifications/subscribe",
        json={
            "endpoint": "https://push.example/pixel-rec",
            "keys": {"p256dh": "BTestKeyPixelRec123", "auth": "authrec"},
        },
    )

    async with test_session_maker() as db:
        rec_inbox = Recording(
            status="partial_auto",
            summary="Dentista domani e latte in spesa",
            source_device="pixel_share",
        )
        rec_done = Recording(
            status="completed",
            summary="Solo lista della spesa",
            source_device="pixel_share",
        )
        rec_fail = Recording(
            status="failed",
            error_message="Gemini timeout",
            source_device="pixel_share",
        )
        db.add_all([rec_inbox, rec_done, rec_fail])
        await db.commit()

        await notify_recording_finished(db, rec_inbox, staged_count=2, auto_count=1)
        await notify_recording_finished(db, rec_done, staged_count=0, auto_count=3)
        await notify_recording_finished(db, rec_fail, staged_count=0, auto_count=0)

        # Duplicate call should be skipped
        dup = await notify_recording_finished(db, rec_inbox, staged_count=2, auto_count=1)
        assert dup["skipped"] == 1

        logs = (await db.execute(select(NotificationLog))).scalars().all()
        assert len(logs) == 3

    assert len(fake_push.sent) == 3
    assert fake_push.sent[0]["payload"]["url"] == "/?tab=inbox"
    assert "2 conferme in Inbox" in fake_push.sent[0]["payload"]["title"]
    assert fake_push.sent[1]["payload"]["url"] == "/?tab=home"
    assert fake_push.sent[2]["payload"]["title"] == "M.I.M.I.R. — Errore analisi vocale"
