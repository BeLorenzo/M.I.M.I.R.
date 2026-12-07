import asyncio
import logging
import signal
import time
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import async_session_maker, engine
from app.models.recording import Recording
from app.services.gemini_client import GeminiProvider, RealGeminiProvider
from app.services.google_calendar import (
    CalendarProvider,
    get_calendar_config_status,
    run_calendar_sync_cycle,
)
from app.services.pipeline import process_recording
from app.services.web_push import (
    PushProvider,
    dispatch_due_reminders,
    get_web_push_config_status,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("mimir.worker")


async def claim_next_recording(db: AsyncSession) -> uuid.UUID | None:
    """Atomically claim the oldest queued recording using FOR UPDATE SKIP LOCKED."""
    stmt = (
        select(Recording)
        .where(Recording.status == "queued")
        .order_by(Recording.created_at.asc())
        .with_for_update(skip_locked=True)
        .limit(1)
    )
    recording = (await db.execute(stmt)).scalar_one_or_none()
    if recording is None:
        return None

    recording.status = "processing"
    recording.error_message = None
    await db.commit()
    return recording.id


async def process_one_tick(
    session_maker=async_session_maker,
    provider: GeminiProvider | None = None,
    storage_root: Path | None = None,
) -> bool:
    """Claim and process a single queued recording; return True if work was found."""
    async with session_maker() as db:
        recording_id = await claim_next_recording(db)

    if recording_id is None:
        return False

    logger.info("Claimed recording %s for processing", recording_id)
    root = storage_root or Path(settings.audio_storage_path)

    try:
        active_provider = provider if provider is not None else RealGeminiProvider()
        async with session_maker() as db:
            await process_recording(db, recording_id, active_provider, root)
        logger.info("Finished processing recording %s", recording_id)
    except Exception as exc:
        logger.exception("Failed processing recording %s: %s", recording_id, exc)
        # Ensure recording is marked failed if provider instantiation failed before process_recording
        async with session_maker() as db:
            rec = (
                await db.execute(select(Recording).where(Recording.id == recording_id))
            ).scalar_one_or_none()
            if rec is not None and rec.status == "processing":
                rec.status = "failed"
                rec.error_message = str(exc)[:1000]
                await db.commit()

    return True


async def run_calendar_sync_tick(
    session_maker=async_session_maker,
    provider: CalendarProvider | None = None,
) -> bool:
    """Run one bidirectional Google Calendar sync cycle when configured."""
    if provider is None:
        configured, _ = get_calendar_config_status()
        if not configured:
            return False

    async with session_maker() as db:
        result = await run_calendar_sync_cycle(db, provider=provider)
    logger.info("Google Calendar sync completed: %s", result)
    return True


async def run_reminder_tick(
    session_maker=async_session_maker,
    provider: PushProvider | None = None,
) -> bool:
    """Dispatch Web Push reminders for upcoming events and due tasks when configured."""
    if provider is None:
        configured, _ = get_web_push_config_status()
        if not configured:
            return False

    async with session_maker() as db:
        result = await dispatch_due_reminders(db, provider=provider)
    if result["events_notified"] > 0 or result["tasks_notified"] > 0:
        logger.info("Dispatched Web Push reminders: %s", result)
    return True


async def run_worker() -> None:
    """Poll the recordings table until shutdown signal arrives."""
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    logger.info("M.I.M.I.R. async worker started (poll interval=%.1fs)", settings.worker_poll_interval_sec)

    calendar_interval_sec = max(60, settings.google_calendar_sync_interval_min * 60)
    last_calendar_sync_at: float | None = None
    reminder_interval_sec = max(30, settings.reminder_poll_interval_sec)
    last_reminder_at: float | None = None

    try:
        while not stop_event.is_set():
            now_mono = time.monotonic()
            if last_calendar_sync_at is None or (now_mono - last_calendar_sync_at) >= calendar_interval_sec:
                last_calendar_sync_at = now_mono
                try:
                    await run_calendar_sync_tick()
                except Exception as cal_exc:
                    logger.warning("Periodic Google Calendar sync failed: %s", cal_exc)

            if last_reminder_at is None or (now_mono - last_reminder_at) >= reminder_interval_sec:
                last_reminder_at = now_mono
                try:
                    await run_reminder_tick()
                except Exception as push_exc:
                    logger.warning("Periodic Web Push reminder check failed: %s", push_exc)

            did_work = False
            try:
                did_work = await process_one_tick()
            except Exception as exc:
                logger.exception("Worker loop error: %s", exc)

            if not did_work:
                try:
                    await asyncio.wait_for(
                        stop_event.wait(),
                        timeout=settings.worker_poll_interval_sec,
                    )
                except TimeoutError:
                    pass
    finally:
        await engine.dispose()
        logger.info("M.I.M.I.R. async worker stopped cleanly")


if __name__ == "__main__":
    asyncio.run(run_worker())
