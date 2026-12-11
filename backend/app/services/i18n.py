from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.settings import AppSetting

SUPPORTED_LANGUAGES: tuple[str, ...] = ("en", "it", "es", "fr", "de", "ja")
LanguageCode = Literal["en", "it", "es", "fr", "de", "ja"]

LANGUAGE_NAMES: dict[str, str] = {
    "en": "English",
    "it": "Italian",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "ja": "Japanese",
}

LEGACY_LIST_GROUP_MAP: dict[str, str] = {
    "spesa": "groceries",
    "casa": "home",
    "lavoro": "work",
    "generale": "general",
}

_CALENDAR_GROUP_PREFIXES: dict[str, dict[str, str]] = {
    "en": {
        "groceries": "[Groceries]",
        "home": "[Home]",
        "work": "[Work]",
        "general": "[Task]",
    },
    "it": {
        "groceries": "[Spesa]",
        "home": "[Casa]",
        "work": "[Lavoro]",
        "general": "[Task]",
    },
    "es": {
        "groceries": "[Compras]",
        "home": "[Hogar]",
        "work": "[Trabajo]",
        "general": "[Tarea]",
    },
    "fr": {
        "groceries": "[Courses]",
        "home": "[Maison]",
        "work": "[Travail]",
        "general": "[Tâche]",
    },
    "de": {
        "groceries": "[Einkauf]",
        "home": "[Zuhause]",
        "work": "[Arbeit]",
        "general": "[Aufgabe]",
    },
    "ja": {
        "groceries": "[買い物]",
        "home": "[自宅]",
        "work": "[仕事]",
        "general": "[タスク]",
    },
}

_TASK_GROUP_LABELS: dict[str, dict[str, str]] = {
    "en": {"groceries": "Groceries", "home": "Home", "work": "Work", "general": "General"},
    "it": {"groceries": "Spesa", "home": "Casa", "work": "Lavoro", "general": "Generale"},
    "es": {"groceries": "Compras", "home": "Hogar", "work": "Trabajo", "general": "General"},
    "fr": {"groceries": "Courses", "home": "Maison", "work": "Travail", "general": "Général"},
    "de": {"groceries": "Einkauf", "home": "Zuhause", "work": "Arbeit", "general": "Allgemein"},
    "ja": {"groceries": "買い物", "home": "自宅", "work": "仕事", "general": "一般"},
}

_CALENDAR_STRINGS: dict[str, dict[str, str]] = {
    "en": {
        "due": "Due: {time}",
        "synced_footer": "[Synced from M.I.M.I.R.]",
        "untitled": "(Untitled)",
    },
    "it": {
        "due": "Scadenza: {time}",
        "synced_footer": "[Sincronizzato da M.I.M.I.R.]",
        "untitled": "(Senza titolo)",
    },
    "es": {
        "due": "Vence: {time}",
        "synced_footer": "[Sincronizado desde M.I.M.I.R.]",
        "untitled": "(Sin título)",
    },
    "fr": {
        "due": "Échéance : {time}",
        "synced_footer": "[Synchronisé depuis M.I.M.I.R.]",
        "untitled": "(Sans titre)",
    },
    "de": {
        "due": "Fällig: {time}",
        "synced_footer": "[Von M.I.M.I.R. synchronisiert]",
        "untitled": "(Ohne Titel)",
    },
    "ja": {
        "due": "期限: {time}",
        "synced_footer": "[M.I.M.I.R. から同期]",
        "untitled": "(無題)",
    },
}

_PUSH_STRINGS: dict[str, dict[str, str]] = {
    "en": {
        "test_title": "M.I.M.I.R. — Test Notification",
        "test_body": "Web Push notifications are working on this device.",
        "event_soon": "Soon: {title}",
        "task_due_title": "Task due: {title}",
        "task_due_today": "[{group}] Due today",
        "task_due_at": "[{group}] Due at {time}",
        "rec_error_title": "M.I.M.I.R. — Voice analysis error",
        "rec_error_body": "Processing failed",
        "rec_inbox_title": "M.I.M.I.R. — {count} pending in Inbox",
        "rec_auto_prefix": "{count} auto-saved · ",
        "rec_inbox_fallback": "Open Inbox to review.",
        "rec_done_title": "M.I.M.I.R. — Voice note processed ({count} saved)",
        "rec_done_fallback": "Analysis complete.",
    },
    "it": {
        "test_title": "M.I.M.I.R. — Test Notifica",
        "test_body": "Le notifiche Web Push funzionano su questo dispositivo.",
        "event_soon": "Tra poco: {title}",
        "task_due_title": "Scadenza task: {title}",
        "task_due_today": "[{group}] Scade oggi",
        "task_due_at": "[{group}] Scade alle {time}",
        "rec_error_title": "M.I.M.I.R. — Errore analisi vocale",
        "rec_error_body": "Elaborazione non riuscita",
        "rec_inbox_title": "M.I.M.I.R. — {count} conferme in Inbox",
        "rec_auto_prefix": "{count} auto-salvati · ",
        "rec_inbox_fallback": "Apri Inbox per confermare.",
        "rec_done_title": "M.I.M.I.R. — Vocale elaborato ({count} salvati)",
        "rec_done_fallback": "Analisi completata.",
    },
    "es": {
        "test_title": "M.I.M.I.R. — Notificación de prueba",
        "test_body": "Las notificaciones Web Push funcionan en este dispositivo.",
        "event_soon": "Pronto: {title}",
        "task_due_title": "Tarea próxima: {title}",
        "task_due_today": "[{group}] Vence hoy",
        "task_due_at": "[{group}] Vence a las {time}",
        "rec_error_title": "M.I.M.I.R. — Error de análisis de voz",
        "rec_error_body": "Error al procesar la nota",
        "rec_inbox_title": "M.I.M.I.R. — {count} pendientes en Inbox",
        "rec_auto_prefix": "{count} autoguardados · ",
        "rec_inbox_fallback": "Abre Inbox para confirmar.",
        "rec_done_title": "M.I.M.I.R. — Nota de voz procesada ({count} guardados)",
        "rec_done_fallback": "Análisis completado.",
    },
    "fr": {
        "test_title": "M.I.M.I.R. — Notification test",
        "test_body": "Les notifications Web Push fonctionnent sur cet appareil.",
        "event_soon": "Bientôt : {title}",
        "task_due_title": "Tâche à échéance : {title}",
        "task_due_today": "[{group}] Échéance aujourd'hui",
        "task_due_at": "[{group}] Échéance à {time}",
        "rec_error_title": "M.I.M.I.R. — Erreur d'analyse vocale",
        "rec_error_body": "Échec du traitement",
        "rec_inbox_title": "M.I.M.I.R. — {count} validations en Inbox",
        "rec_auto_prefix": "{count} enregistrés auto · ",
        "rec_inbox_fallback": "Ouvrez Inbox pour confirmer.",
        "rec_done_title": "M.I.M.I.R. — Note vocale traitée ({count} enregistrés)",
        "rec_done_fallback": "Analyse terminée.",
    },
    "de": {
        "test_title": "M.I.M.I.R. — Testbenachrichtigung",
        "test_body": "Web-Push-Benachrichtigungen funktionieren auf diesem Gerät.",
        "event_soon": "Gleich: {title}",
        "task_due_title": "Aufgabe fällig: {title}",
        "task_due_today": "[{group}] Heute fällig",
        "task_due_at": "[{group}] Fällig um {time}",
        "rec_error_title": "M.I.M.I.R. — Fehler bei Sprachanalyse",
        "rec_error_body": "Verarbeitung fehlgeschlagen",
        "rec_inbox_title": "M.I.M.I.R. — {count} offen im Posteingang",
        "rec_auto_prefix": "{count} automatisch gespeichert · ",
        "rec_inbox_fallback": "Posteingang zum Bestätigen öffnen.",
        "rec_done_title": "M.I.M.I.R. — Sprachnotiz verarbeitet ({count} gespeichert)",
        "rec_done_fallback": "Analyse abgeschlossen.",
    },
    "ja": {
        "test_title": "M.I.M.I.R. — テスト通知",
        "test_body": "このデバイスで Web Push 通知が正常に動作しています。",
        "event_soon": "まもなく: {title}",
        "task_due_title": "タスク期限: {title}",
        "task_due_today": "[{group}] 本日期限",
        "task_due_at": "[{group}] 期限 {time}",
        "rec_error_title": "M.I.M.I.R. — 音声解析エラー",
        "rec_error_body": "処理に失敗しました",
        "rec_inbox_title": "M.I.M.I.R. — 受信箱に {count} 件の確認待ち",
        "rec_auto_prefix": "{count} 件自動保存 · ",
        "rec_inbox_fallback": "受信箱を開いて確認してください。",
        "rec_done_title": "M.I.M.I.R. — 音声メモを処理しました（{count} 件保存）",
        "rec_done_fallback": "解析が完了しました。",
    },
}


def normalize_list_group(value: Any) -> Any:
    """Normalize legacy Italian list_group values into canonical English keys."""
    if not isinstance(value, str):
        return value
    cleaned = value.strip().lower()
    return LEGACY_LIST_GROUP_MAP.get(cleaned, cleaned)


def normalize_language(lang: str | None) -> str:
    """Validate language code against SUPPORTED_LANGUAGES, falling back to config or 'en'."""
    if isinstance(lang, str):
        candidate = lang.strip().lower()
        if candidate in SUPPORTED_LANGUAGES:
            return candidate
    env_lang = (settings.app_language or "en").strip().lower()
    if env_lang in SUPPORTED_LANGUAGES:
        return env_lang
    return "en"


async def get_active_language(db: AsyncSession) -> str:
    """Read persisted preferred language from app_settings, falling back to config."""
    row = (
        await db.execute(select(AppSetting).where(AppSetting.key == "preferences"))
    ).scalar_one_or_none()
    if row is not None and isinstance(row.value, dict):
        stored = row.value.get("language")
        if isinstance(stored, str) and stored.strip().lower() in SUPPORTED_LANGUAGES:
            return stored.strip().lower()
    return normalize_language(None)


def get_task_group_prefix(list_group: str, language: str = "en") -> str:
    lang = normalize_language(language)
    canonical = normalize_list_group(list_group)
    table = _CALENDAR_GROUP_PREFIXES.get(lang, _CALENDAR_GROUP_PREFIXES["en"])
    return table.get(str(canonical), table["general"])


def get_task_group_label(list_group: str, language: str = "en") -> str:
    lang = normalize_language(language)
    canonical = normalize_list_group(list_group)
    table = _TASK_GROUP_LABELS.get(lang, _TASK_GROUP_LABELS["en"])
    return table.get(str(canonical), table["general"])


def get_calendar_due_label(time_str: str, language: str = "en") -> str:
    lang = normalize_language(language)
    tpl = _CALENDAR_STRINGS.get(lang, _CALENDAR_STRINGS["en"])["due"]
    return tpl.format(time=time_str)


def get_calendar_sync_footer(language: str = "en") -> str:
    lang = normalize_language(language)
    return _CALENDAR_STRINGS.get(lang, _CALENDAR_STRINGS["en"])["synced_footer"]


def get_calendar_untitled(language: str = "en") -> str:
    lang = normalize_language(language)
    return _CALENDAR_STRINGS.get(lang, _CALENDAR_STRINGS["en"])["untitled"]


def get_push_text(key: str, language: str = "en", **kwargs: Any) -> str:
    lang = normalize_language(language)
    bundle = _PUSH_STRINGS.get(lang, _PUSH_STRINGS["en"])
    tpl = bundle.get(key) or _PUSH_STRINGS["en"][key]
    return tpl.format(**kwargs) if kwargs else tpl
