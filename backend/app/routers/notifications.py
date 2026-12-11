import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.config import settings
from app.database import get_db
from app.models.push import PushSubscription
from app.services.i18n import get_active_language, get_push_text
from app.services.web_push import get_web_push_config_status, send_push_notification

router = APIRouter(
    prefix="/api/notifications",
    tags=["notifications"],
    dependencies=[Depends(require_auth)],
)


class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=8)
    auth: str = Field(min_length=4)


class SubscribePushRequest(BaseModel):
    endpoint: str = Field(min_length=8, max_length=2048)
    keys: PushSubscriptionKeys
    device_label: str | None = Field(default=None, max_length=200)


class UnsubscribePushRequest(BaseModel):
    endpoint: str = Field(min_length=8, max_length=2048)


class PushSubscriptionOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    endpoint: str
    device_label: str | None
    is_active: bool
    last_sent_at: datetime | None
    last_error: str | None

    @classmethod
    def from_model(cls, sub: PushSubscription) -> "PushSubscriptionOut":
        return cls(
            id=sub.id,
            created_at=sub.created_at,
            endpoint=sub.endpoint,
            device_label=sub.device_label,
            is_active=sub.is_active,
            last_sent_at=sub.last_sent_at,
            last_error=sub.last_error,
        )


class PushStatusOut(BaseModel):
    enabled: bool
    configured: bool
    reason: str | None
    vapid_public_key: str | None
    active_subscriptions_count: int
    subscriptions: list[PushSubscriptionOut]
    reminder_lead_minutes: int
    reminder_task_hour_local: int


class PushTestResponse(BaseModel):
    sent: int
    failed: int


@router.get("/status", response_model=PushStatusOut)
async def get_notifications_status(db: AsyncSession = Depends(get_db)) -> PushStatusOut:
    """Return Web Push configuration, VAPID public key, and registered devices."""
    configured, reason = get_web_push_config_status()
    subs = (
        await db.execute(select(PushSubscription).order_by(PushSubscription.created_at.desc()))
    ).scalars().all()
    active_count = sum(1 for sub in subs if sub.is_active)

    return PushStatusOut(
        enabled=settings.web_push_enabled or configured,
        configured=configured,
        reason=reason,
        vapid_public_key=settings.vapid_public_key.strip() or None,
        active_subscriptions_count=active_count,
        subscriptions=[PushSubscriptionOut.from_model(sub) for sub in subs],
        reminder_lead_minutes=settings.reminder_lead_minutes,
        reminder_task_hour_local=settings.reminder_task_hour_local,
    )


@router.post("/subscribe", response_model=PushSubscriptionOut, status_code=status.HTTP_201_CREATED)
async def subscribe_push(
    payload: SubscribePushRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> PushSubscriptionOut:
    """Register or reactivate a browser Web Push subscription."""
    existing = (
        await db.execute(
            select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint)
        )
    ).scalar_one_or_none()

    user_agent = request.headers.get("user-agent")
    if existing is not None:
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        if payload.device_label is not None:
            existing.device_label = payload.device_label
        if user_agent:
            existing.user_agent = user_agent[:300]
        existing.is_active = True
        existing.last_error = None
        await db.commit()
        await db.refresh(existing)
        return PushSubscriptionOut.from_model(existing)

    sub = PushSubscription(
        endpoint=payload.endpoint,
        p256dh=payload.keys.p256dh,
        auth=payload.keys.auth,
        device_label=payload.device_label,
        user_agent=user_agent[:300] if user_agent else None,
        is_active=True,
    )
    db.add(sub)
    await db.commit()
    await db.refresh(sub)
    return PushSubscriptionOut.from_model(sub)


@router.post("/unsubscribe", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe_push(
    payload: UnsubscribePushRequest,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Deactivate a browser Web Push subscription by endpoint."""
    existing = (
        await db.execute(
            select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint)
        )
    ).scalar_one_or_none()
    if existing is not None:
        existing.is_active = False
        await db.commit()


@router.post("/test", response_model=PushTestResponse)
async def send_test_notification(db: AsyncSession = Depends(get_db)) -> PushTestResponse:
    """Send an immediate test Web Push notification to all active subscriptions."""
    configured, reason = get_web_push_config_status()
    if not configured:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=reason or "Web Push is not configured",
        )

    active_sub = (
        await db.execute(
            select(PushSubscription.id).where(PushSubscription.is_active.is_(True)).limit(1)
        )
    ).scalar_one_or_none()
    if active_sub is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No devices subscribed to push notifications",
        )

    lang = await get_active_language(db)
    result = await send_push_notification(
        db,
        title=get_push_text("test_title", lang),
        body=get_push_text("test_body", lang),
        category="test",
        target_url="/?tab=settings",
        dedup_key=None,
    )
    return PushTestResponse(sent=result["sent"], failed=result["failed"])
