import asyncio
import base64
import json
import logging
import sys
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pywebpush import WebPushException, webpush
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.event import Event
from app.models.push import NotificationLog, PushSubscription
from app.models.recording import Recording
from app.models.task import Task
from app.services.i18n import get_active_language, get_push_text, get_task_group_label

logger = logging.getLogger("mimir.web_push")


class PushSubscriptionExpiredError(Exception):
    """Raised when the browser push service returns HTTP 404 or 410 Gone."""


class PushProvider(Protocol):
    """Async abstraction over Web Push delivery for deterministic testing."""

    async def send(
        self,
        subscription_info: dict[str, Any],
        payload_json: str,
        vapid_private_key: str,
        vapid_claims: dict[str, str],
    ) -> None: ...


_push_provider_override: PushProvider | None = None


def set_push_provider_override(provider: PushProvider | None) -> None:
    """Override the Web Push provider (intended for offline unit/integration tests)."""
    global _push_provider_override
    _push_provider_override = provider


def get_web_push_config_status() -> tuple[bool, str | None]:
    """Return (configured, reason) describing whether Web Push can send notifications."""
    if _push_provider_override is not None:
        return True, None
    if not settings.web_push_enabled:
        return False, "Web Push notifications disabled (WEB_PUSH_ENABLED=false)"
    if not settings.vapid_public_key.strip() or not settings.vapid_private_key.strip():
        return False, "VAPID keys not configured (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)"
    return True, None


def _b64url_nopad(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def generate_vapid_keypair() -> tuple[str, str]:
    """Generate a P-256 VAPID keypair as (public_key_b64url, private_key_b64url)."""
    private_key = ec.generate_private_key(ec.SECP256R1())
    priv_bytes = private_key.private_numbers().private_value.to_bytes(32, "big")
    pub_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    return _b64url_nopad(pub_bytes), _b64url_nopad(priv_bytes)


class RealWebPushProvider:
    """Official pywebpush delivery executed off the asyncio event loop."""

    async def send(
        self,
        subscription_info: dict[str, Any],
        payload_json: str,
        vapid_private_key: str,
        vapid_claims: dict[str, str],
    ) -> None:
        def _send_sync() -> None:
            try:
                webpush(
                    subscription_info=subscription_info,
                    data=payload_json,
                    vapid_private_key=vapid_private_key,
                    vapid_claims=vapid_claims,
                    ttl=3600,
                )
            except WebPushException as exc:
                resp_status = getattr(getattr(exc, "response", None), "status_code", None)
                if resp_status in (404, 410):
                    raise PushSubscriptionExpiredError(
                        f"Push subscription expired ({resp_status})"
                    ) from exc
                raise

        await asyncio.to_thread(_send_sync)


def _resolve_push_provider(provider: PushProvider | None) -> PushProvider | None:
    if provider is not None:
        return provider
    if _push_provider_override is not None:
        return _push_provider_override
    configured, _ = get_web_push_config_status()
    if not configured:
        return None
    return RealWebPushProvider()


async def send_push_notification(
    db: AsyncSession,
    *,
    title: str,
    body: str,
    category: str,
    target_url: str = "/",
    dedup_key: str | None = None,
    provider: PushProvider | None = None,
) -> dict[str, int]:
    """Send a Web Push payload to all active subscriptions with optional deduplication."""
    if dedup_key is not None:
        existing = (
            await db.execute(
                select(NotificationLog.id).where(NotificationLog.dedup_key == dedup_key)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return {"sent": 0, "failed": 0, "skipped": 1}

    active_provider = _resolve_push_provider(provider)
    if active_provider is None:
        return {"sent": 0, "failed": 0, "skipped": 1}

    subs = (
        await db.execute(
            select(PushSubscription).where(PushSubscription.is_active.is_(True))
        )
    ).scalars().all()
    if not subs:
        return {"sent": 0, "failed": 0, "skipped": 1}

    vapid_private = settings.vapid_private_key.strip() or "test-vapid-private-key"
    vapid_claims = {"sub": settings.vapid_subject.strip() or "mailto:mimir@localhost"}
    payload_json = json.dumps(
        {
            "title": title,
            "body": body,
            "url": target_url,
            "category": category,
            "tag": dedup_key or category,
        },
        ensure_ascii=False,
    )

    now = datetime.now(UTC)
    sent_count = 0
    failed_count = 0

    for sub in subs:
        sub_info = {
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        }
        try:
            await active_provider.send(
                sub_info,
                payload_json,
                vapid_private,
                dict(vapid_claims),
            )
            sub.last_sent_at = now
            sub.last_error = None
            sent_count += 1
        except PushSubscriptionExpiredError as exc:
            sub.is_active = False
            sub.last_error = str(exc)[:500]
            failed_count += 1
        except Exception as exc:
            logger.warning("Web Push send failed for %s: %s", sub.id, exc)
            sub.last_error = str(exc)[:500]
            failed_count += 1

    log_row = NotificationLog(
        dedup_key=dedup_key or f"adhoc:{uuid.uuid4()}",
        category=category,
        title=title,
        body=body,
        target_url=target_url,
        sent_count=sent_count,
        failed_count=failed_count,
    )
    db.add(log_row)
    await db.commit()

    return {"sent": sent_count, "failed": failed_count, "skipped": 0}


async def dispatch_due_reminders(
    db: AsyncSession,
    now: datetime | None = None,
    provider: PushProvider | None = None,
) -> dict[str, int]:
    """Send deduplicated Web Push reminders for upcoming events and due tasks."""
    if provider is None and _push_provider_override is None:
        configured, _ = get_web_push_config_status()
        if not configured:
            return {"events_notified": 0, "tasks_notified": 0}

    tz = ZoneInfo(settings.tz)
    now_utc = (now or datetime.now(UTC)).astimezone(UTC)
    now_local = now_utc.astimezone(tz)
    lead_delta = timedelta(minutes=max(1, settings.reminder_lead_minutes))
    window_end_utc = now_utc + lead_delta

    active_lang = await get_active_language(db)
    events_notified = 0
    tasks_notified = 0

    # 1. Timed upcoming events within reminder_lead_minutes
    upcoming_events = (
        await db.execute(
            select(Event).where(
                Event.deleted_at.is_(None),
                Event.status == "confirmed",
                Event.all_day.is_(False),
                Event.start_at >= now_utc,
                Event.start_at <= window_end_utc,
            )
        )
    ).scalars().all()

    for ev in upcoming_events:
        ev_local = ev.start_at.astimezone(tz)
        body_parts = [ev_local.strftime("%H:%M")]
        if ev.location:
            body_parts.append(ev.location)
        res = await send_push_notification(
            db,
            title=get_push_text("event_soon", active_lang, title=ev.title),
            body=" · ".join(body_parts),
            category="event_due",
            target_url="/?tab=agenda",
            dedup_key=f"event_due:{ev.id}:{ev.start_at.isoformat()}",
            provider=provider,
        )
        if res["sent"] > 0:
            events_notified += 1

    # 2. Open tasks with due_at
    open_due_tasks = (
        await db.execute(
            select(Task).where(
                Task.deleted_at.is_(None),
                Task.is_completed.is_(False),
                Task.due_at.is_not(None),
            )
        )
    ).scalars().all()

    for task in open_due_tasks:
        if task.due_at is None:
            continue
        due_utc = task.due_at.astimezone(UTC)
        due_local = due_utc.astimezone(tz)
        is_eod_day_task = due_local.hour == 23 and due_local.minute == 59

        should_notify = False
        if is_eod_day_task:
            if (
                due_local.date() == now_local.date()
                and now_local.hour >= settings.reminder_task_hour_local
            ):
                should_notify = True
        else:
            if now_utc <= due_utc <= window_end_utc:
                should_notify = True

        if not should_notify:
            continue

        group_label = get_task_group_label(task.list_group, active_lang)
        body_text = (
            get_push_text("task_due_today", active_lang, group=group_label)
            if is_eod_day_task
            else get_push_text(
                "task_due_at",
                active_lang,
                group=group_label,
                time=due_local.strftime("%H:%M"),
            )
        )
        res = await send_push_notification(
            db,
            title=get_push_text("task_due_title", active_lang, title=task.title),
            body=body_text,
            category="task_due",
            target_url="/?tab=tasks",
            dedup_key=f"task_due:{task.id}:{task.due_at.isoformat()}",
            provider=provider,
        )
        if res["sent"] > 0:
            tasks_notified += 1

    return {"events_notified": events_notified, "tasks_notified": tasks_notified}


async def notify_recording_finished(
    db: AsyncSession,
    recording: Recording,
    staged_count: int,
    auto_count: int,
    provider: PushProvider | None = None,
    language: str | None = None,
) -> dict[str, int]:
    """Send Web Push notification when a voice recording finishes processing (or fails)."""
    if provider is None and _push_provider_override is None:
        configured, _ = get_web_push_config_status()
        if not configured:
            return {"sent": 0, "failed": 0, "skipped": 1}

    active_lang = language or await get_active_language(db)
    if recording.status == "failed":
        title = get_push_text("rec_error_title", active_lang)
        body = (recording.error_message or get_push_text("rec_error_body", active_lang))[:180]
        target_url = "/?tab=home"
    elif staged_count > 0:
        title = get_push_text("rec_inbox_title", active_lang, count=staged_count)
        summary_snippet = (recording.summary or "").strip()
        prefix = (
            get_push_text("rec_auto_prefix", active_lang, count=auto_count)
            if auto_count > 0
            else ""
        )
        body = f"{prefix}{summary_snippet}"[:180] or get_push_text(
            "rec_inbox_fallback", active_lang
        )
        target_url = "/?tab=inbox"
    else:
        title = get_push_text("rec_done_title", active_lang, count=auto_count)
        body = ((recording.summary or "").strip() or get_push_text("rec_done_fallback", active_lang))[:180]
        target_url = "/?tab=home"

    return await send_push_notification(
        db,
        title=title,
        body=body,
        category="recording_done",
        target_url=target_url,
        dedup_key=f"recording_done:{recording.id}:{recording.status}",
        provider=provider,
    )


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "generate-vapid":
        pub, priv = generate_vapid_keypair()
        print("WEB_PUSH_ENABLED=true")
        print(f"VAPID_PUBLIC_KEY={pub}")
        print(f"VAPID_PRIVATE_KEY={priv}")
    else:
        print("Usage: python -m app.services.web_push generate-vapid", file=sys.stderr)
        sys.exit(1)
