"""Run the real Fase 2 pipeline (FFmpeg + Gemini API) on one or more local audio files.

Usage inside the api container:
    docker compose exec api python scripts/test_live_pipeline.py /data/audio/sample1.m4a [...]
"""

import asyncio
import json
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select

from app.config import settings
from app.database import async_session_maker, engine
from app.models.recording import Recording
from app.models.staging import StagingProposal
from app.services.gemini_client import RealGeminiProvider
from app.services.pipeline import process_recording


async def _run(files: list[Path]) -> None:
    provider = RealGeminiProvider()
    storage_root = Path(settings.audio_storage_path)

    try:
        for src_path in files:
            if not src_path.is_file():
                print(f"[SKIP] File non trovato: {src_path}")
                continue

            rec_id = uuid.uuid4()
            incoming_dir = storage_root / "incoming"
            incoming_dir.mkdir(parents=True, exist_ok=True)
            copied = incoming_dir / f"{rec_id}{src_path.suffix.lower() or '.bin'}"
            copied.write_bytes(src_path.read_bytes())

            async with async_session_maker() as db:
                rec = Recording(
                    id=rec_id,
                    recorded_at=datetime.now(UTC),
                    audio_path=str(copied),
                    source_device="live_cli_test",
                    status="processing",
                )
                db.add(rec)
                await db.commit()

                processed = await process_recording(db, rec_id, provider, storage_root)
                proposals = (
                    await db.execute(
                        select(StagingProposal).where(StagingProposal.recording_id == rec_id)
                    )
                ).scalars().all()

            print("\n" + "=" * 70)
            print(f"FILE: {src_path.name} -> {processed.audio_path} ({processed.duration_sec}s)")
            print(f"STATUS: {processed.status}")
            print(f"TRANSCRIPT: {processed.transcript}")
            print(f"SUMMARY: {processed.summary}")
            print(f"AUTO-COMMITS ({len(processed.auto_applied_refs)}):")
            print(json.dumps(processed.auto_applied_refs, indent=2, ensure_ascii=False))
            print(f"INBOX PROPOSALS ({len(proposals)}):")
            for prop in proposals:
                clean_data = {k: v for k, v in (prop.proposed_data or {}).items() if k != "embedding"}
                print(
                    json.dumps(
                        {
                            "id": str(prop.id),
                            "table": prop.target_table,
                            "action": prop.action,
                            "alerts": prop.alerts,
                            "data": clean_data,
                        },
                        indent=2,
                        ensure_ascii=False,
                    )
                )
            print("TOKEN USAGE:", json.dumps(processed.token_usage, indent=2))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python scripts/test_live_pipeline.py <audio_file_1> [audio_file_2 ...]")
        sys.exit(1)
    asyncio.run(_run([Path(arg) for arg in sys.argv[1:]]))
