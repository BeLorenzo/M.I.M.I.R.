import io
import math
import struct
import uuid
import wave
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings, settings
from app.models.recording import Recording
from app.schemas.pipeline import (
    EventRoutingDecision,
    ExtractedEvent,
    ExtractedIdea,
    ExtractedPersonMention,
    ExtractedPersonRole,
    ExtractedRecord,
    ExtractedTask,
    GiftDetails,
    IdeaRoutingDecision,
    PersonProposalDecision,
    ProposalAlert,
    RantDetails,
    RecordRoutingDecision,
    ResolvedPersonRole,
    Step1Extraction,
    Step2Decision,
    TaskRoutingDecision,
    TokenUsageStep,
)
from app.services.audio import transcode_to_opus
from app.services.context_lookup import build_local_context
from app.services.gemini_client import RealGeminiProvider
from app.services.pipeline import process_recording
from app.worker import claim_next_recording, process_one_tick


def _make_wav_bytes(duration_sec: float = 1.5, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    n_frames = int(duration_sec * sample_rate)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n_frames):
            sample = int(16000 * math.sin(2 * math.pi * 440.0 * i / sample_rate))
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def _unit_vec(idx: int) -> list[float]:
    vec = [0.0] * 768
    vec[idx] = 1.0
    return vec


class FakeGeminiProvider:
    """Deterministic stub verifying real Postgres/pgvector local_context passed to Step 2."""

    def __init__(self, mamma_id: str, tomorrow_iso_start: str, tomorrow_iso_end: str) -> None:
        self.mamma_id = mamma_id
        self.tomorrow_start = datetime.fromisoformat(tomorrow_iso_start)
        self.tomorrow_end = datetime.fromisoformat(tomorrow_iso_end)
        self.captured_context: dict[str, Any] | None = None

    async def extract_audio(
        self,
        audio_path: Path,
        mime_type: str,
        recorded_at_iso: str,
        people_directory: list[dict[str, Any]],
        language: str = "en",
    ) -> tuple[Step1Extraction, TokenUsageStep]:
        assert audio_path.exists()
        assert mime_type == "audio/ogg"
        extraction = Step1Extraction(
            transcript=(
                "Compra il pane, poi devo fissare il dentista domani alle 15:30, "
                "voglio regalare un profumo a mia madre, ho un'idea per un'app tracciamento regali, "
                "e il nuovo collega Andrea oggi ha fatto mezz'ora di ritardo che palle!"
            ),
            summary="Spesa pane, dentista domani, regalo profumo mamma, idea app regali, sfogo su Andrea.",
            people_mentions=[
                ExtractedPersonMention(
                    spoken_name="mia madre",
                    matched_person_id=self.mamma_id,
                    is_new_person=False,
                ),
                ExtractedPersonMention(
                    spoken_name="Andrea",
                    matched_person_id=None,
                    is_new_person=True,
                    relation_hint="collega",
                    sentiment_hint=-1,
                ),
            ],
            events=[
                ExtractedEvent(
                    temp_id="ev_1",
                    title="Dentista",
                    start_at=self.tomorrow_start,
                    end_at=self.tomorrow_end,
                    location="Studio Rossi",
                    mentioned_people=[],
                )
            ],
            tasks=[
                ExtractedTask(
                    temp_id="task_1",
                    title="Compra il pane",
                    list_group="groceries",
                    priority=0,
                )
            ],
            ideas=[
                ExtractedIdea(
                    temp_id="idea_1",
                    title="App tracciamento regali",
                    summary="Tenere storico regali fatti a familiari",
                    details="Evita regali doppi con alert automatici",
                    ai_critique="Idea semplice e utile, ma non farne un prodotto commerciale: usala solo per te.",
                    next_steps=["Creare tabella records", "Collegare ricerca vettoriale"],
                    tags=["app", "regali"],
                )
            ],
            records=[
                ExtractedRecord(
                    temp_id="rec_1",
                    kind="gift_idea",
                    title="Regalare profumo a mia madre",
                    summary="Idea regalo profumo per la mamma",
                    mentioned_people=[
                        ExtractedPersonRole(
                            spoken_name="mia madre",
                            matched_person_id=self.mamma_id,
                            role="recipient",
                        )
                    ],
                    tags=["regalo", "profumo"],
                    gift_details=GiftDetails(item="Profumo", occasion="Compleanno"),
                ),
                ExtractedRecord(
                    temp_id="rec_2",
                    kind="rant",
                    title="Ritardo collega Andrea",
                    summary="Andrea è arrivato con mezz'ora di ritardo senza avvisare.",
                    mentioned_people=[
                        ExtractedPersonRole(
                            spoken_name="Andrea",
                            matched_person_id=None,
                            role="subject",
                        )
                    ],
                    rant_details=RantDetails(
                        anger_level=3,
                        is_recurring_hint=False,
                        cool_down_action="Mandargli un messaggio breve chiedendo preavviso",
                        tone_notes="Tono irritato ma lucido",
                    ),
                ),
            ],
        )
        return extraction, TokenUsageStep(
            model="gemini-3.8-flash",
            input_tokens=800,
            output_tokens=220,
            cost_usd_est=0.001425,
        )

    async def embed_texts(self, texts: list[str]) -> tuple[list[list[float]], TokenUsageStep]:
        vectors: list[list[float]] = []
        for text in texts:
            if "profumo" in text.lower():
                vectors.append(_unit_vec(0))  # Matches seeded Chanel N5 vector
            elif "pane" in text.lower():
                vectors.append(_unit_vec(1))
            elif "regali" in text.lower():
                vectors.append(_unit_vec(2))
            else:
                vectors.append(_unit_vec(3))
        return vectors, TokenUsageStep(
            model="gemini-embedding-2",
            input_tokens=60,
            cost_usd_est=0.000012,
        )

    async def cross_check_and_route(
        self,
        extraction: Step1Extraction,
        local_context: dict[str, Any],
        language: str = "en",
    ) -> tuple[Step2Decision, TokenUsageStep]:
        self.captured_context = local_context

        # Assert local Postgres + pgvector lookup actually found Chanel N5 & calendar conflict
        mamma_ctx = next(
            p for p in local_context["people_contexts"] if p["id"] == self.mamma_id
        )
        sem_matches = mamma_ctx["semantic_record_matches"]["rec_1"]
        assert any("Chanel" in item["title"] for item in sem_matches)
        existing_id = sem_matches[0]["id"]

        ev_overlaps = local_context["overlapping_events"][0]["existing_events"]
        assert any("Call lavoro" in ev["title"] for ev in ev_overlaps)

        decision = Step2Decision(
            people=[
                PersonProposalDecision(
                    action="create",
                    display_name="Andrea",
                    relation="collega",
                    sentiment=-1,
                    sentiment_note="Ritardo di mezz'ora",
                )
            ],
            events=[
                EventRoutingDecision(
                    source_temp_id="ev_1",
                    # Deliberately set auto_commit to verify Python guardrail forces needs_review
                    routing="auto_commit",
                    title="Dentista",
                    start_at=self.tomorrow_start,
                    end_at=self.tomorrow_end,
                    location="Studio Rossi",
                    alerts=[
                        ProposalAlert(
                            severity="warning",
                            type="calendar_conflict",
                            message="Sovrapposizione con 'Call lavoro' da Google Calendar",
                            related_id=ev_overlaps[0]["id"],
                        )
                    ],
                )
            ],
            tasks=[
                TaskRoutingDecision(
                    source_temp_id="task_1",
                    routing="auto_commit",
                    title="Compra il pane",
                    list_group="groceries",
                    priority=0,
                )
            ],
            ideas=[
                IdeaRoutingDecision(
                    source_temp_id="idea_1",
                    routing="auto_commit",
                    title="App tracciamento regali",
                    summary="Tenere storico regali fatti a familiari",
                    details="Evita regali doppi con alert automatici",
                    ai_critique="Idea semplice e utile, ma non farne un prodotto commerciale: usala solo per te.",
                    next_steps=["Creare tabella records", "Collegare ricerca vettoriale"],
                    tags=["app", "regali"],
                )
            ],
            records=[
                RecordRoutingDecision(
                    source_temp_id="rec_1",
                    routing="needs_review",
                    kind="gift_idea",
                    title="Regalare profumo a mia madre",
                    summary="Idea regalo profumo per la mamma",
                    tags=["regalo", "profumo"],
                    gift_details=GiftDetails(item="Profumo", occasion="Compleanno"),
                    people=[ResolvedPersonRole(person_id=self.mamma_id, role="recipient")],
                    alerts=[
                        ProposalAlert(
                            severity="warning",
                            type="duplicate_gift",
                            message="Hai già regalato 'Chanel N°5' a Maria Rossi",
                            related_id=existing_id,
                        )
                    ],
                ),
                RecordRoutingDecision(
                    source_temp_id="rec_2",
                    # Deliberately set auto_commit even though Andrea has person_id=None -> guardrail catches it
                    routing="auto_commit",
                    kind="rant",
                    title="Ritardo collega Andrea",
                    summary="Andrea è arrivato con mezz'ora di ritardo senza avvisare.",
                    rant_details=RantDetails(
                        anger_level=3,
                        is_recurring_hint=False,
                        cool_down_action="Mandargli un messaggio breve chiedendo preavviso",
                    ),
                    people=[ResolvedPersonRole(person_id=None, person_name="Andrea", role="subject")],
                ),
            ],
        )
        return decision, TokenUsageStep(
            model="gemini-4-hydrogen",
            input_tokens=1100,
            output_tokens=340,
            cost_usd_est=0.0042,
        )


@pytest.mark.asyncio
async def test_audio_upload_ffmpeg_opus_and_playback(
    auth_client: AsyncClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "audio_storage_path", str(tmp_path))
    wav_bytes = _make_wav_bytes(duration_sec=1.5)

    upload_resp = await auth_client.post(
        "/api/recordings/upload",
        files={"file": ("nota_pixel.wav", wav_bytes, "audio/wav")},
        data={"source_device": "pixel_share"},
    )
    assert upload_resp.status_code == 201, upload_resp.text
    rec = upload_resp.json()
    assert rec["status"] == "queued"
    assert rec["source_device"] == "pixel_share"

    incoming_path = Path(rec["audio_path"])
    assert incoming_path.exists()

    opus_path, duration_sec = await transcode_to_opus(
        input_path=incoming_path,
        storage_root=tmp_path,
        recording_id=uuid.UUID(rec["id"]),
        recorded_at=datetime.fromisoformat(rec["recorded_at"]),
    )
    assert opus_path.exists()
    assert opus_path.suffix == ".ogg"
    assert opus_path.stat().st_size > 0
    assert duration_sec >= 1
    assert not incoming_path.exists()

    patch_resp = await auth_client.patch(
        f"/api/recordings/{rec['id']}",
        json={"audio_path": str(opus_path), "duration_sec": duration_sec},
    )
    assert patch_resp.status_code == 200

    stream_resp = await auth_client.get(f"/api/recordings/{rec['id']}/audio")
    assert stream_resp.status_code == 200
    assert stream_resp.headers["content-type"].startswith("audio/ogg")
    assert len(stream_resp.content) == opus_path.stat().st_size


@pytest.mark.asyncio
async def test_pipeline_e2e_smart_routing_undo_and_inbox(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "audio_storage_path", str(tmp_path))

    # 1. Seed Mamma + Chanel N5 + overlapping Google Calendar event
    mamma_resp = await auth_client.post(
        "/api/people",
        json={
            "display_name": "Maria Rossi",
            "aliases": ["Mamma", "Mia madre"],
            "relation": "madre",
            "sentiment": 2,
        },
    )
    assert mamma_resp.status_code == 201
    mamma_id = mamma_resp.json()["id"]

    gift_resp = await auth_client.post(
        "/api/records",
        json={
            "kind": "gift_given",
            "title": "Chanel N°5",
            "summary": "Regalato profumo Chanel N°5",
            "occurred_on": "2025-05-12",
            "attributes": {"item": "Chanel N°5", "occasion": "Compleanno"},
            "embedding": _unit_vec(0),
            "people": [{"person_id": mamma_id, "role": "recipient"}],
        },
    )
    assert gift_resp.status_code == 201

    tomorrow = (datetime.now(UTC) + timedelta(days=1)).replace(hour=15, minute=0, second=0, microsecond=0)
    gcal_resp = await auth_client.post(
        "/api/events",
        json={
            "title": "Call lavoro",
            "start_at": tomorrow.isoformat(),
            "end_at": (tomorrow + timedelta(hours=1)).isoformat(),
            "source": "google_calendar",
        },
    )
    assert gcal_resp.status_code == 201

    # 2. Upload real WAV audio
    upload_resp = await auth_client.post(
        "/api/recordings/upload",
        files={"file": ("prova_regina.wav", _make_wav_bytes(1.2), "audio/wav")},
        data={"source_device": "pixel_share"},
    )
    assert upload_resp.status_code == 201
    rec_id = uuid.UUID(upload_resp.json()["id"])

    # 3. Run pipeline with FakeGeminiProvider
    provider = FakeGeminiProvider(
        mamma_id=mamma_id,
        tomorrow_iso_start=(tomorrow + timedelta(minutes=30)).isoformat(),
        tomorrow_iso_end=(tomorrow + timedelta(minutes=90)).isoformat(),
    )
    async with test_session_maker() as db:
        processed = await process_recording(db, rec_id, provider, tmp_path)
        assert processed.status == "partial_auto"
        assert processed.duration_sec is not None and processed.duration_sec >= 1
        assert Path(processed.audio_path).suffix == ".ogg"
        assert processed.token_usage is not None
        assert processed.token_usage["cost_usd_est"] > 0

    # 4. Verify auto-commits (pane + idea) and guardrailed Inbox items
    tasks = (await auth_client.get("/api/tasks", params={"list_group": "groceries"})).json()
    assert len(tasks) == 1
    assert tasks[0]["title"] == "Compra il pane"
    assert tasks[0]["has_embedding"] is True

    ideas = (await auth_client.get("/api/ideas")).json()
    assert len(ideas) == 1
    assert ideas[0]["title"] == "App tracciamento regali"
    assert ideas[0]["ai_critique"]

    proposals = (await auth_client.get("/api/staging", params={"status": "pending"})).json()
    # Expect 4 pending proposals: Andrea (person), Dentista (event), profumo (record), Andrea rant (guardrailed)
    assert len(proposals) == 4
    by_table = {p["target_table"]: p for p in proposals}
    assert "people" in by_table
    assert "events" in by_table
    assert any(p["alerts"] and p["alerts"][0]["type"] == "duplicate_gift" for p in proposals)
    assert "embedding" not in proposals[0]["proposed_data"]

    # 5. Test 1-tap partial Undo (only the task), then full Undo (the idea)
    undo_task = await auth_client.post(
        f"/api/recordings/{rec_id}/undo",
        json={"target_table": "tasks", "target_id": tasks[0]["id"]},
    )
    assert undo_task.status_code == 200
    assert undo_task.json()["undone_count"] == 1
    assert (await auth_client.get("/api/tasks")).json() == []
    assert len((await auth_client.get("/api/ideas")).json()) == 1

    undo_rest = await auth_client.post(f"/api/recordings/{rec_id}/undo")
    assert undo_rest.status_code == 200
    assert undo_rest.json()["undone_count"] == 1
    assert (await auth_client.get("/api/ideas")).json() == []

    # 6. Test Inbox Approve (with inline edit), Reject, and Recording completion transition
    event_prop = next(p for p in proposals if p["target_table"] == "events")
    approve_ev = await auth_client.post(
        f"/api/staging/{event_prop['id']}/approve",
        json={"overrides": {"title": "Dentista (posticipato)"}},
    )
    assert approve_ev.status_code == 200
    assert approve_ev.json()["proposal"]["status"] == "edited"
    ev_fetched = await auth_client.get(f"/api/events/{approve_ev.json()['applied_id']}")
    assert ev_fetched.json()["title"] == "Dentista (posticipato)"

    gift_prop = next(
        p for p in proposals if p["alerts"] and p["alerts"][0]["type"] == "duplicate_gift"
    )
    rej = await auth_client.post(f"/api/staging/{gift_prop['id']}/reject")
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"

    # Approve remaining pending proposals via approve-all
    bulk = await auth_client.post("/api/staging/approve-all", params={"recording_id": str(rec_id)})
    assert bulk.status_code == 200
    assert len(bulk.json()) == 2

    rec_after = (await auth_client.get(f"/api/recordings/{rec_id}")).json()
    assert rec_after["status"] == "completed"


@pytest.mark.asyncio
async def test_staging_merge_person_and_worker_claim_reprocess(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "audio_storage_path", str(tmp_path))

    # Create person and a merge_person staging proposal
    p_resp = await auth_client.post("/api/people", json={"display_name": "Marco Bianchi"})
    marco_id = uuid.UUID(p_resp.json()["id"])

    rec_resp = await auth_client.post("/api/recordings", json={"status": "pending_review"})
    rec_id = uuid.UUID(rec_resp.json()["id"])

    async with test_session_maker() as db:
        from app.models.staging import StagingProposal

        prop = StagingProposal(
            recording_id=rec_id,
            target_table="people",
            action="merge_person",
            target_id=marco_id,
            proposed_data={
                "display_name": "Marchetto",
                "aliases": ["Marco palestra"],
                "notes": "Incontrato in palestra",
            },
            alerts=[{"severity": "info", "type": "ambiguous_person", "message": "Verifica omonimo"}],
            status="pending",
        )
        db.add(prop)
        await db.commit()
        prop_id = prop.id

    merged = await auth_client.post(f"/api/staging/{prop_id}/approve")
    assert merged.status_code == 200
    marco_after = (await auth_client.get(f"/api/people/{marco_id}")).json()
    assert "Marco palestra" in marco_after["aliases"]
    assert "Marchetto" in marco_after["aliases"]

    # Test worker claim + failed marking when audio missing + /reprocess
    upload_resp = await auth_client.post(
        "/api/recordings/upload",
        files={"file": ("broken.wav", _make_wav_bytes(1.0), "audio/wav")},
    )
    bad_rec_id = uuid.UUID(upload_resp.json()["id"])
    Path(upload_resp.json()["audio_path"]).unlink()  # remove file to trigger failure

    # Ensure earlier queued recording doesn't interfere: claim and process
    did_work = await process_one_tick(
        session_maker=test_session_maker,
        provider=FakeGeminiProvider(
            mamma_id=str(marco_id),
            tomorrow_iso_start=datetime.now(UTC).isoformat(),
            tomorrow_iso_end=(datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        ),
        storage_root=tmp_path,
    )
    assert did_work is True

    failed_rec = (await auth_client.get(f"/api/recordings/{bad_rec_id}")).json()
    assert failed_rec["status"] == "failed"
    assert "not found" in failed_rec["error_message"].lower()

    requeued = await auth_client.post(f"/api/recordings/{bad_rec_id}/reprocess")
    assert requeued.status_code == 200
    assert requeued.json()["status"] == "queued"

    async with test_session_maker() as db:
        claimed = await claim_next_recording(db)
        assert claimed == bad_rec_id
        rec_row = await db.get(Recording, bad_rec_id)
        assert rec_row is not None and rec_row.status == "processing"


@pytest.mark.asyncio
async def test_approve_all_resolves_newly_created_people_links(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
) -> None:
    rec_resp = await auth_client.post("/api/recordings", json={"status": "pending_review"})
    rec_id = uuid.UUID(rec_resp.json()["id"])

    async with test_session_maker() as db:
        from app.models.staging import StagingProposal

        start = datetime.now(UTC) + timedelta(days=2)
        end = start + timedelta(hours=2)
        db.add_all(
            [
                StagingProposal(
                    recording_id=rec_id,
                    target_table="records",
                    action="create",
                    proposed_data={
                        "kind": "fact",
                        "title": "Telefono rotto",
                        "summary": "Schermo rotto",
                        "people": [{"person_id": None, "person_name": "Sonia", "role": "madre"}],
                    },
                    status="pending",
                ),
                StagingProposal(
                    recording_id=rec_id,
                    target_table="tasks",
                    action="create",
                    proposed_data={
                        "title": "Estrarre SIM di Sonia",
                        "list_group": "home",
                        "priority": 1,
                        "person_id": None,
                        "person_name": "Sonia",
                    },
                    status="pending",
                ),
                StagingProposal(
                    recording_id=rec_id,
                    target_table="events",
                    action="create",
                    proposed_data={
                        "title": "Pranzo con Sonia",
                        "start_at": start.isoformat(),
                        "end_at": end.isoformat(),
                        "people": [{"person_id": None, "person_name": "Sonia", "role": "madre"}],
                    },
                    status="pending",
                ),
                StagingProposal(
                    recording_id=rec_id,
                    target_table="people",
                    action="create",
                    proposed_data={
                        "display_name": "Sonia",
                        "aliases": ["Mamma"],
                        "relation": "madre",
                    },
                    status="pending",
                ),
            ]
        )
        await db.commit()

    bulk = await auth_client.post("/api/staging/approve-all", params={"recording_id": str(rec_id)})
    assert bulk.status_code == 200, bulk.text
    assert len(bulk.json()) == 4

    people = (await auth_client.get("/api/people", params={"q": "Sonia"})).json()
    assert len(people) == 1
    sonia_id = people[0]["id"]

    records = (await auth_client.get("/api/records", params={"person_id": sonia_id})).json()
    assert len(records) == 1
    assert records[0]["title"] == "Telefono rotto"

    tasks = (await auth_client.get("/api/tasks", params={"person_id": sonia_id})).json()
    assert len(tasks) == 1
    assert tasks[0]["person_id"] == sonia_id

    events = (await auth_client.get("/api/events", params={"person_id": sonia_id})).json()
    assert len(events) == 1
    assert events[0]["title"] == "Pranzo con Sonia"


@pytest.mark.asyncio
async def test_local_context_includes_open_manual_and_pending_tasks_and_pending_events(
    auth_client: AsyncClient,
    test_session_maker: async_sessionmaker[AsyncSession],
) -> None:
    tomorrow = (datetime.now(UTC) + timedelta(days=1)).replace(
        hour=14, minute=0, second=0, microsecond=0
    )

    manual_task_resp = await auth_client.post(
        "/api/tasks",
        json={
            "title": "Spostare la macchina in garage",
            "notes": "Parcheggiata fuori stamattina",
            "list_group": "home",
            "due_at": tomorrow.isoformat(),
        },
    )
    assert manual_task_resp.status_code == 201

    done_task_resp = await auth_client.post(
        "/api/tasks",
        json={
            "title": "Task gia completato",
            "list_group": "home",
            "is_completed": True,
        },
    )
    assert done_task_resp.status_code == 201

    rec_resp = await auth_client.post("/api/recordings", json={"status": "pending_review"})
    assert rec_resp.status_code == 201
    rec_id = uuid.UUID(rec_resp.json()["id"])

    async with test_session_maker() as db:
        from app.models.staging import StagingProposal

        db.add_all(
            [
                StagingProposal(
                    recording_id=rec_id,
                    target_table="tasks",
                    action="create",
                    proposed_data={
                        "title": "Comprare pile",
                        "notes": "Stilo AA",
                        "list_group": "groceries",
                        "due_at": None,
                    },
                    status="pending",
                ),
                StagingProposal(
                    recording_id=rec_id,
                    target_table="events",
                    action="create",
                    proposed_data={
                        "title": "Visita oculistica",
                        "description": "Controllo annuale",
                        "start_at": tomorrow.isoformat(),
                        "end_at": (tomorrow + timedelta(hours=1)).isoformat(),
                        "location": "Centro medico",
                    },
                    status="pending",
                ),
            ]
        )
        await db.commit()

    extraction = Step1Extraction(
        transcript="Devo portar via la macchina da fuori e poi oculista domani",
        summary="Portar via la macchina e visita oculistica domani.",
        tasks=[
            ExtractedTask(
                temp_id="task_1",
                title="Portar via la macchina da fuori",
                list_group="home",
            )
        ],
        events=[
            ExtractedEvent(
                temp_id="ev_1",
                title="Oculista",
                start_at=tomorrow + timedelta(minutes=15),
                end_at=tomorrow + timedelta(minutes=75),
            )
        ],
    )

    async with test_session_maker() as db:
        ctx = await build_local_context(db, extraction, item_embeddings={})

    open_by_title = {item["title"]: item for item in ctx["open_tasks"]}
    assert "Spostare la macchina in garage" in open_by_title
    assert open_by_title["Spostare la macchina in garage"]["notes"] == "Parcheggiata fuori stamattina"
    assert open_by_title["Spostare la macchina in garage"]["due_at"] is not None
    assert open_by_title["Spostare la macchina in garage"]["source"] == "open_task"
    assert "Comprare pile" in open_by_title
    assert open_by_title["Comprare pile"]["source"] == "pending_inbox"
    assert "Task gia completato" not in open_by_title

    ev_existing = ctx["overlapping_events"][0]["existing_events"]
    assert any(
        ev["title"] == "Visita oculistica"
        and ev["source"] == "pending_inbox"
        and ev["description"] == "Controllo annuale"
        for ev in ev_existing
    )


def test_step2_payload_excludes_transcript_and_uses_low_thinking() -> None:
    assert Settings().gemini_step2_thinking_level == "low"
    assert settings.gemini_step2_thinking_level == "low"

    captured_kwargs: dict[str, Any] = {}

    class _FakeInteractions:
        def create(self, **kwargs: Any) -> Any:
            captured_kwargs.update(kwargs)
            return SimpleNamespace(
                output_text=Step2Decision().model_dump_json(),
                usage=SimpleNamespace(
                    total_input_tokens=100,
                    total_output_tokens=20,
                    total_thought_tokens=5,
                ),
            )

    provider = object.__new__(RealGeminiProvider)
    provider._client = SimpleNamespace(interactions=_FakeInteractions())

    extraction = Step1Extraction(
        transcript="TRANSCRIPT_SEGRETO_UNIVOCO devo mettere la macchina in garage",
        summary="Riassunto fedele spostamento macchina.",
        tasks=[
            ExtractedTask(
                temp_id="task_1",
                title="Spostare la macchina",
                list_group="home",
            )
        ],
    )

    decision, _usage = provider._cross_check_sync(extraction, {"open_tasks": []})
    assert isinstance(decision, Step2Decision)
    assert captured_kwargs["generation_config"] == {"thinking_level": "low"}
    assert "TRANSCRIPT_SEGRETO_UNIVOCO" not in captured_kwargs["input"]
    assert '"transcript"' not in captured_kwargs["input"]
    assert "Riassunto fedele spostamento macchina." in captured_kwargs["input"]
    assert "Spostare la macchina" in captured_kwargs["input"]
