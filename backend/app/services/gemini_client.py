import asyncio
import json
import math
import time
from pathlib import Path
from typing import Any, Protocol

from google import genai
from google.genai import types

from app.config import settings
from app.schemas.pipeline import Step1Extraction, Step2Decision, TokenUsageStep
from app.services.i18n import LANGUAGE_NAMES, normalize_language

# Paid Tier rates in USD per 1M tokens (Gemini API 2026)
_MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "gemini-3.8-flash": (0.75, 3.75),
    "gemini-4-hydrogen": (1.50, 7.50),
    "gemini-4-argon": (1.50, 7.50),
    "gemini-embedding-2": (0.20, 0.0),
}


def build_step1_system_prompt(language: str = "en") -> str:
    """Build Step 1 audio understanding prompt targeting the active user language."""
    lang = normalize_language(language)
    target_lang = LANGUAGE_NAMES.get(lang, "English")
    return f"""You are M.I.M.I.R., the user's personal voice assistant. You speak and write in natural, direct, no-fluff {target_lang} (language code: {lang}).
Listen directly to the original audio (capturing words, sarcasm, emotional tone, and frustration/anger level) and extract strict structured JSON.

Core rules:
1. `transcript`: faithful, complete transcription of what is spoken in the audio, rendered in {target_lang} (if the audio is already in {target_lang}, keep it verbatim; if spoken in another language, provide a faithful rendering in {target_lang} preserving nuance and intent).
2. `summary`: concise 2-3 sentence summary in {target_lang} strictly faithful to the facts and roles mentioned in the audio (never swap or distort specific roles, e.g. do not turn "bosses" into "colleagues").
3. Timestamps, dates, and `events` vs `tasks`: always resolve relative references ("today", "tomorrow", "next Friday", "in two hours", "by Sunday", "by next week", "by end of month", and equivalents in any language) using `recorded_at` in the provided `timezone`.
   - `events`: calendar appointments or meetings with a day and time slot (e.g., "dentist Thursday at 3pm", "dinner with Marco on Friday"). Always provide ISO-8601 `start_at` and `end_at` with timezone offset (default duration 1 hour if unspecified).
   - `tasks` with deadlines (`due_at`): action items or errands even when they have a time constraint (e.g., "need to book haircut by next week", "fix the sink by Sunday", "move the car tomorrow"). Never turn a deadline task into an `event`; always fill `due_at` ISO-8601 with timezone offset.
4. People directory (`people_directory`): match every mentioned person against the provided directory.
   - If you find an unambiguous match by name or alias/relation ("mom" -> Maria Rossi), set `matched_person_id` and `is_new_person=false`.
   - If multiple homonyms match (e.g., two "Marco"), leave `matched_person_id=null`, list candidate IDs in `candidate_person_ids`, and set `is_new_person=false`.
   - If the person does not exist in the directory, set `matched_person_id=null`, `is_new_person=true`.
5. `tasks`: write `title` and `notes` in {target_lang}. Classify `list_group` strictly using the canonical keys `groceries`, `home`, `work`, or `general`. Use `priority` 0 (normal), 1 (medium), 2 (high). Resolve `due_at` as:
   - if a specific time is given (e.g., "by tomorrow at 6pm"), use that exact time;
   - if only a day or window is given without a time, set `23:59:00` of the boundary day ("today" -> today 23:59:00; "tomorrow" -> tomorrow 23:59:00; "this Sunday"/"end of week" -> this Sunday 23:59:00; "next week" -> next week's Sunday 23:59:00; "end of month" -> last day of current month 23:59:00);
   - if there is no time reference, leave `due_at=null`.
6. `ideas` (Anti-Fluff Filter) — write all fields in {target_lang}:
   - In `ai_critique`, give a blunt, practical assessment with zero flattery (real strengths, obvious flaws, technical/financial/time feasibility).
   - In `next_steps`, propose 2-3 concrete, verifiable micro-actions.
7. `records` — write `title`, `summary`, `tags`, `gift_details`, and `rant_details` in {target_lang}:
   - `gift_given` / `gift_idea`: fill `gift_details` (`item`, `occasion`, `price_eur`, `notes`) and link the recipient in `mentioned_people` with `role="recipient"`.
   - `rant` (Vent Mode — Lucid Log): distill vents, insults, or frustration into an objective, clear 1-2 sentence factual log in `summary`. Estimate `anger_level` (1-5) from BOTH content AND vocal tone, set `is_recurring_hint` if past episodes are referenced, and propose a concrete `cool_down_action`.
   - `fact` / `preference` / `note`: durable facts about people or contexts.
8. Use unique `temp_id` values for each item (`ev_1`, `task_1`, `idea_1`, `rec_1`, ...)."""


def build_step2_system_prompt(language: str = "en") -> str:
    """Build Step 2 cross-check & routing prompt targeting the active user language."""
    lang = normalize_language(language)
    target_lang = LANGUAGE_NAMES.get(lang, "English")
    return f"""You are M.I.M.I.R.'s Cross-Check and Smart Routing module. Write all natural-language messages (`alerts.message`, `aliases`, `notes`, `sentiment_note`, updated titles/summaries) in {target_lang} (language code: {lang}).
You receive the raw extraction (Step 1) and real context from the local Postgres database (`local_context`: people profiles, last 15 records per person, semantically similar records, past rants, calendar events in the +-3h window, `open_tasks` with all open and pending Inbox tasks complete with title/notes/due_at, `similar_tasks`, `similar_ideas`).

Your job is to produce `Step2Decision`:
1. Verify every mentioned person:
   - If `is_new_person=true` -> add to `people` with `action="create"`. If mentioned by a family role, include natural spoken aliases in `aliases` in {target_lang}. Leave `sentiment=null` unless the user expressed a clear emotional judgment (do not default to `0`).
   - If ambiguous (`candidate_person_ids` > 1 or ambiguous name in context) -> add to `people` with `action="update"` or `"merge_person"` and alert `ambiguous_person`.
   - If clear sentiment shifts or important new notes emerge for an existing person -> propose `action="update"` with `target_person_id` and alert `sentiment_update`.
   - If a `task` involves a new or unresolved person, always fill `person_name` (with `person_id=null`) so it links automatically upon approval.
2. Cross-check and generate explicit `alerts` (with `message` in {target_lang}):
   - `duplicate_gift`: if the user plans a gift (e.g., perfume) and `local_context` shows that person already received or has a matching/same-category gift (e.g., "Chanel N°5"). Cite the previous record in `message` and set `related_id`.
   - `calendar_conflict`: if an extracted event overlaps or sits too close to a different event in `local_context.overlapping_events` (including Google Calendar or pending Inbox items). If it is clearly the same appointment already logged (even worded differently), use `duplicate_item` citing the existing event and setting `related_id`.
   - `recurring_rant`: if a `rant` targets a person who already has recent `rant` records in `local_context`.
   - `duplicate_item`: compare every extracted `task` against both `local_context.open_tasks` and `local_context.similar_tasks` (reading `title`, `notes`, and `due_at`): emit `duplicate_item` (`severity="warning"`, citing the existing task and setting `related_id`) whenever it represents the same concrete action or goal already open, even if phrased completely differently. Do the same for semantically equivalent ideas in `local_context.similar_ideas` and duplicate events in `local_context.overlapping_events`.
   - `ambiguous_person`: whenever the referenced existing person is unclear.
3. Strict routing rules:
   - `events`: ALWAYS set `routing="needs_review"`.
   - `tasks`, `ideas`, `records`:
     - `routing="auto_commit"` ONLY IF `alerts == []` AND every linked person is unambiguously resolved with a valid `person_id` (or no person is linked).
     - `routing="needs_review"` if there is at least one alert OR a new/ambiguous/unresolved person.
   - Always keep `tasks.list_group` strictly as one of `groceries`, `home`, `work`, `general`.
4. Copy `source_temp_id` verbatim from Step 1 for every event, task, idea, and record, and always preserve `due_at` extracted by Step 1 on every `task` (never clear it to `null`)."""


STEP1_SYSTEM_PROMPT = build_step1_system_prompt("en")
STEP2_SYSTEM_PROMPT = build_step2_system_prompt("en")


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vec))
    if norm <= 0.0:
        return vec
    return [x / norm for x in vec]


def _thinking_generation_config(level: str) -> dict[str, str] | None:
    """Build Interactions generation_config with thinking_level when configured."""
    cleaned = level.strip().lower()
    if not cleaned:
        return None
    return {"thinking_level": cleaned}


def _estimate_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    in_rate, out_rate = _MODEL_PRICING_PER_1M.get(model, (1.50, 7.50))
    return round((input_tokens / 1_000_000.0) * in_rate + (output_tokens / 1_000_000.0) * out_rate, 6)


def _extract_usage(model: str, usage: Any) -> TokenUsageStep:
    if usage is None:
        return TokenUsageStep(model=model)
    in_tok = int(getattr(usage, "total_input_tokens", None) or 0)
    out_tok = int(getattr(usage, "total_output_tokens", None) or 0)
    thought_tok = int(getattr(usage, "total_thought_tokens", None) or 0)
    return TokenUsageStep(
        model=model,
        input_tokens=in_tok,
        output_tokens=out_tok,
        thought_tokens=thought_tok,
        cost_usd_est=_estimate_cost(model, in_tok, out_tok + thought_tok),
    )


class GeminiProvider(Protocol):
    """Abstraction over Gemini API calls to allow deterministic offline testing."""

    async def extract_audio(
        self,
        audio_path: Path,
        mime_type: str,
        recorded_at_iso: str,
        people_directory: list[dict[str, Any]],
        language: str = "en",
    ) -> tuple[Step1Extraction, TokenUsageStep]: ...

    async def embed_texts(self, texts: list[str]) -> tuple[list[list[float]], TokenUsageStep]: ...

    async def cross_check_and_route(
        self,
        extraction: Step1Extraction,
        local_context: dict[str, Any],
        language: str = "en",
    ) -> tuple[Step2Decision, TokenUsageStep]: ...


class RealGeminiProvider:
    """Official google-genai SDK implementation using Interactions API + Files API."""

    def __init__(self, api_key: str | None = None) -> None:
        key = (api_key if api_key is not None else settings.gemini_api_key).strip()
        if not key:
            raise RuntimeError("GEMINI_API_KEY not configured")
        self._client = genai.Client(api_key=key)

    def _wait_file_active(self, file_name: str, timeout_sec: float = 60.0) -> Any:
        deadline = time.monotonic() + timeout_sec
        current = self._client.files.get(name=file_name)
        while True:
            state_val = getattr(current.state, "name", current.state)
            if state_val != "PROCESSING":
                return current
            if time.monotonic() >= deadline:
                raise TimeoutError(f"Gemini file processing timed out for {file_name}")
            time.sleep(1.5)
            current = self._client.files.get(name=file_name)

    def _extract_audio_sync(
        self,
        audio_path: Path,
        mime_type: str,
        recorded_at_iso: str,
        people_directory: list[dict[str, Any]],
        language: str = "en",
    ) -> tuple[Step1Extraction, TokenUsageStep]:
        uploaded = self._client.files.upload(
            file=str(audio_path),
            config={"mime_type": mime_type},
        )
        try:
            uploaded = self._wait_file_active(uploaded.name)
            state_val = getattr(uploaded.state, "name", uploaded.state)
            if state_val == "FAILED":
                raise RuntimeError(f"Gemini Files API failed processing {uploaded.name}")

            lang = normalize_language(language)
            context_payload = {
                "recorded_at": recorded_at_iso,
                "timezone": settings.tz,
                "target_language": lang,
                "people_directory": people_directory,
            }
            user_prompt = (
                "Analyze the following voice recording and extract everything as JSON matching the schema.\n"
                f"Temporal context and people directory:\n{json.dumps(context_payload, ensure_ascii=False)}"
            )
            create_kwargs: dict[str, Any] = {
                "model": settings.gemini_step1_model,
                "system_instruction": build_step1_system_prompt(lang),
                "input": [
                    {"type": "text", "text": user_prompt},
                    {
                        "type": "audio",
                        "uri": uploaded.uri,
                        "mime_type": uploaded.mime_type or mime_type,
                    },
                ],
                "store": False,
                "response_format": {
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": Step1Extraction.model_json_schema(),
                },
            }
            gen_cfg = _thinking_generation_config(settings.gemini_step1_thinking_level)
            if gen_cfg is not None:
                create_kwargs["generation_config"] = gen_cfg
            interaction = self._client.interactions.create(**create_kwargs)
            if not interaction.output_text:
                raise RuntimeError("Empty output_text from Gemini Step 1 interaction")
            extraction = Step1Extraction.model_validate_json(interaction.output_text)
            usage = _extract_usage(settings.gemini_step1_model, interaction.usage)
            return extraction, usage
        finally:
            if getattr(uploaded, "name", None):
                try:
                    self._client.files.delete(name=uploaded.name)
                except Exception:
                    pass

    async def extract_audio(
        self,
        audio_path: Path,
        mime_type: str,
        recorded_at_iso: str,
        people_directory: list[dict[str, Any]],
        language: str = "en",
    ) -> tuple[Step1Extraction, TokenUsageStep]:
        return await asyncio.to_thread(
            self._extract_audio_sync,
            audio_path,
            mime_type,
            recorded_at_iso,
            people_directory,
            language,
        )

    def _embed_texts_sync(self, texts: list[str]) -> tuple[list[list[float]], TokenUsageStep]:
        if not texts:
            return [], TokenUsageStep(model=settings.gemini_embedding_model)

        response = self._client.models.embed_content(
            model=settings.gemini_embedding_model,
            contents=texts,
            config=types.EmbedContentConfig(output_dimensionality=768),
        )
        vectors = [_l2_normalize(list(item.values)) for item in (response.embeddings or [])]
        est_tokens = max(1, sum(len(t) for t in texts) // 4)
        usage = TokenUsageStep(
            model=settings.gemini_embedding_model,
            input_tokens=est_tokens,
            cost_usd_est=_estimate_cost(settings.gemini_embedding_model, est_tokens, 0),
        )
        return vectors, usage

    async def embed_texts(self, texts: list[str]) -> tuple[list[list[float]], TokenUsageStep]:
        return await asyncio.to_thread(self._embed_texts_sync, texts)

    def _cross_check_sync(
        self,
        extraction: Step1Extraction,
        local_context: dict[str, Any],
        language: str = "en",
    ) -> tuple[Step2Decision, TokenUsageStep]:
        lang = normalize_language(language)
        payload = {
            "target_language": lang,
            "step1_extraction": extraction.model_dump(mode="json", exclude={"transcript"}),
            "local_context": local_context,
        }
        create_kwargs: dict[str, Any] = {
            "model": settings.gemini_step2_model,
            "system_instruction": build_step2_system_prompt(lang),
            "input": (
                "Cross-check the voice extraction against the local historical database "
                "and return routing decisions and alerts.\n"
                f"{json.dumps(payload, ensure_ascii=False)}"
            ),
            "store": False,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": Step2Decision.model_json_schema(),
            },
        }
        gen_cfg = _thinking_generation_config(settings.gemini_step2_thinking_level)
        if gen_cfg is not None:
            create_kwargs["generation_config"] = gen_cfg
        interaction = self._client.interactions.create(**create_kwargs)
        if not interaction.output_text:
            raise RuntimeError("Empty output_text from Gemini Step 2 interaction")
        decision = Step2Decision.model_validate_json(interaction.output_text)
        usage = _extract_usage(settings.gemini_step2_model, interaction.usage)
        return decision, usage

    async def cross_check_and_route(
        self,
        extraction: Step1Extraction,
        local_context: dict[str, Any],
        language: str = "en",
    ) -> tuple[Step2Decision, TokenUsageStep]:
        return await asyncio.to_thread(
            self._cross_check_sync, extraction, local_context, language
        )
