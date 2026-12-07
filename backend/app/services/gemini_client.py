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

# Paid Tier rates in USD per 1M tokens (Gemini API 2026)
_MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "gemini-3.8-flash": (0.75, 3.75),
    "gemini-4-hydrogen": (1.50, 7.50),
    "gemini-4-argon": (1.50, 7.50),
    "gemini-embedding-2": (0.20, 0.0),
}

STEP1_SYSTEM_PROMPT = """Sei M.I.M.I.R., l'assistente personale vocale dell'utente. Parli e scrivi in italiano naturale, diretto e senza fronzoli.
Ascolta direttamente l'audio originale (cogliendo parole, sarcasmo, tono emotivo e livello di frustrazione/rabbia) ed estrai JSON strutturato rigoroso.

Regole fondamentali:
1. `transcript`: trascrizione fedele e integrale di ciò che viene detto nell'audio (in italiano).
2. `summary`: riassunto sintetico di 2-3 frasi rigorosamente fedele ai fatti e ai ruoli detti nell'audio (non parafrasare o cambiare parole specifiche, ad esempio non sostituire "capi" con "colleghi").
3. Timestamp, date e differenza `events` vs `tasks`: risolvi sempre i riferimenti relativi ("oggi", "domani", "venerdì prossimo", "tra due ore", "entro questa domenica", "entro settimana prossima", "entro fine mese") usando `recorded_at` nel fuso orario `Europe/Rome` (+01:00/+02:00).
   - `events`: appuntamenti o impegni con giorno e slot orario in agenda (es. "dentista giovedì alle 15", "cena con Marco venerdì"). Fornisci sempre `start_at` e `end_at` ISO-8601 con offset (se non è specificata la durata, assumi 1 ora).
   - `tasks` con scadenza (`due_at`): cose da fare o commissioni anche quando hanno un vincolo temporale (es. "devo prenotare il parrucchiere entro settimana prossima", "entro questa domenica devo riparare il lavandino", "domani devo spostare la macchina"). Non trasformare un task con scadenza in un `event`, ma compila SEMPRE `due_at` ISO-8601 con offset `Europe/Rome`.
4. Rubrica persone (`people_directory`): confronta ogni persona citata con la rubrica fornita.
   - Se trovi una corrispondenza univoca per nome o alias/relazione ("mamma" -> Maria Rossi), imposta `matched_person_id` e `is_new_person=false`.
   - Se ci sono più omonimi possibili (es. due "Marco"), lascia `matched_person_id=null`, elenca gli ID candidati in `candidate_person_ids` e `is_new_person=false`.
   - Se la persona non esiste in rubrica, imposta `matched_person_id=null`, `is_new_person=true`.
5. `tasks`: classifica in `list_group` tra `spesa`, `casa`, `lavoro`, `generale`. Usa `priority` 0 (normale), 1 (media), 2 (alta). Risolvi `due_at` così:
   - se è specificata un'ora precisa (es. "entro domani alle 18"), usa quell'ora;
   - se è indicato solo un giorno o una finestra senza ora, imposta `23:59:00` del giorno limite (es. "oggi"/"entro oggi" -> oggi 23:59:00; "domani"/"entro domani" -> domani 23:59:00; "entro questa domenica"/"entro fine settimana" -> domenica della settimana corrente 23:59:00; "entro settimana prossima"/"settimana prossima" -> domenica della prossima settimana 23:59:00; "entro fine mese" -> ultimo giorno del mese corrente 23:59:00);
   - se non c'è alcun riferimento temporale, lascia `due_at=null`.
6. `ideas` (Filtro Anti-Fuffa):
   - In `ai_critique` dai una valutazione schietta, concreta e senza adulazione (punti di forza reali, falle evidenti, fattibilità tecnica/economica/temporale).
   - In `next_steps` proponi 2-3 micro-azioni pratiche e verificabili.
7. `records`:
   - `gift_given` / `gift_idea`: compila `gift_details` (`item`, `occasion`, `price_eur`, `notes`) e collega il destinatario in `mentioned_people` con `role="recipient"`.
   - `rant` (Modalità Sfogo — Verbale Lucido): trasforma sfoghi, insulti o frustrazione in un verbale oggettivo e lucido di 1-2 frasi in `summary` (es. "Accumulo ripetuto di ritardi non avvisati da parte di..."). Stima `anger_level` (1-5) valutando SIA il contenuto SIA il tono della voce, imposta `is_recurring_hint` se emergono episodi passati e proponi un `cool_down_action` concreto a mente fredda.
   - `fact` / `preference` / `note`: informazioni durevoli su persone o contesti.
8. Usa `temp_id` univoci per ogni item (`ev_1`, `task_1`, `idea_1`, `rec_1`, ...)."""

STEP2_SYSTEM_PROMPT = """Sei il modulo di Cross-Check e Smart Routing di M.I.M.I.R.
Ricevi l'estrazione grezza (Step 1) e il contesto reale dal database locale Postgres (`local_context`: schede persone, ultimi 15 record per persona, record semanticamente simili, sfoghi passati, eventi calendario nella finestra +-3h, `open_tasks` con tutti i task aperti e pending in Inbox completi di titolo/note/scadenza, `similar_tasks`, `similar_ideas`).

Il tuo compito è produrre `Step2Decision`:
1. Verifica ogni persona citata:
   - Se `is_new_person=true` -> aggiungi in `people` con `action="create"`. Se viene citata con un ruolo familiare (es. `relation="madre"`, `"padre"`, `"nonna"`, `"zia"`), inserisci in `aliases` i termini naturali usati parlando (es. `["Mamma", "Mia madre"]` per `madre`). Lascia `sentiment=null` se l'utente non esprime un giudizio emotivo chiaro (non mettere `0` di default).
   - Se ambigua (`candidate_person_ids` > 1 o nome ambiguo rispetto al contesto) -> aggiungi in `people` con `action="update"` o `"merge_person"` e alert `ambiguous_person`.
   - Se emergono cambi evidenti di sentiment o note importanti su una persona esistente -> puoi proporre `action="update"` con `target_person_id` e alert `sentiment_update`.
   - Se un `task` riguarda una persona nuova o non ancora risolta in rubrica, compila sempre `person_name` (con `person_id=null`) così verrà collegato automaticamente all'approvazione.
2. Cross-check e generazione `alerts` espliciti:
   - `duplicate_gift`: se l'utente vuole regalare qualcosa (es. profumo) e in `local_context` quella persona ha già ricevuto o ha in lista un regalo uguale o della stessa categoria (es. "Chanel N°5"). Cita il record precedente nel messaggio e imposta `related_id`.
   - `calendar_conflict`: se un evento estratto si sovrappone o è troppo vicino a un evento diverso già presente in `local_context.overlapping_events` (inclusi quelli da Google Calendar o pending in Inbox). Se invece è chiaramente lo stesso appuntamento già segnato (anche descritto con parole diverse), usa `duplicate_item` citando l'evento esistente e impostando `related_id`.
   - `recurring_rant`: se un `rant` riguarda una persona che ha già altri `rant` recenti in `local_context`.
   - `duplicate_item`: confronta ogni `task` estratto sia con `local_context.open_tasks` sia con `local_context.similar_tasks` (leggendo `title`, `notes` e `due_at`): genera `duplicate_item` (con `severity="warning"`, citando il task esistente e impostando `related_id`) ogniqualvolta rappresenta la stessa azione o obiettivo concreto già aperto, anche se espresso con parole completamente diverse (es. "portar via la macchina parcheggiata fuori" vs "mettere la macchina in garage"). Fai lo stesso per idee semanticamente equivalenti in `local_context.similar_ideas` e per eventi ripetuti in `local_context.overlapping_events`.
   - `ambiguous_person`: se non è chiaro a quale persona esistente si riferisca un elemento.
3. Regole ferree di routing:
   - `events`: imposta SEMPRE `routing="needs_review"`.
   - `tasks`, `ideas`, `records`:
     - `routing="auto_commit"` SOLO SE non ci sono alert (`alerts == []`) E ogni eventuale persona collegata è risolta in modo univoco con `person_id` certo (oppure nessuna persona è collegata).
     - `routing="needs_review"` se c'è almeno un alert OPPURE una persona nuova/ambigua/non risolta.
4. Copia `source_temp_id` esattamente da Step 1 per ogni evento, task, idea e record, e preserva sempre `due_at` estratto da Step 1 su ogni `task` (non azzerarlo a `null`)."""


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
    ) -> tuple[Step1Extraction, TokenUsageStep]: ...

    async def embed_texts(self, texts: list[str]) -> tuple[list[list[float]], TokenUsageStep]: ...

    async def cross_check_and_route(
        self,
        extraction: Step1Extraction,
        local_context: dict[str, Any],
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

            context_payload = {
                "recorded_at": recorded_at_iso,
                "timezone": settings.tz,
                "people_directory": people_directory,
            }
            user_prompt = (
                "Analizza il seguente messaggio vocale ed estrai tutto in JSON secondo lo schema.\n"
                f"Contesto temporale e rubrica:\n{json.dumps(context_payload, ensure_ascii=False)}"
            )
            create_kwargs: dict[str, Any] = {
                "model": settings.gemini_step1_model,
                "system_instruction": STEP1_SYSTEM_PROMPT,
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
    ) -> tuple[Step1Extraction, TokenUsageStep]:
        return await asyncio.to_thread(
            self._extract_audio_sync,
            audio_path,
            mime_type,
            recorded_at_iso,
            people_directory,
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
    ) -> tuple[Step2Decision, TokenUsageStep]:
        payload = {
            "step1_extraction": extraction.model_dump(mode="json", exclude={"transcript"}),
            "local_context": local_context,
        }
        create_kwargs: dict[str, Any] = {
            "model": settings.gemini_step2_model,
            "system_instruction": STEP2_SYSTEM_PROMPT,
            "input": (
                "Esegui il cross-check tra l'estrazione vocale e il database storico locale "
                "e restituisci le decisioni di routing e gli alert.\n"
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
    ) -> tuple[Step2Decision, TokenUsageStep]:
        return await asyncio.to_thread(self._cross_check_sync, extraction, local_context)
