from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_auth
from app.database import get_db
from app.models.settings import AppSetting
from app.services.i18n import SUPPORTED_LANGUAGES, LanguageCode, normalize_language

router = APIRouter(
    prefix="/api/settings",
    tags=["settings"],
    dependencies=[Depends(require_auth)],
)

PREFERENCES_KEY = "preferences"


NavTabId = Literal[
    "home",
    "inbox",
    "agenda",
    "tasks",
    "ideas",
    "people",
    "diary",
    "settings",
    "personalize",
]
StartTabId = Literal[
    "home",
    "inbox",
    "agenda",
    "tasks",
    "ideas",
    "people",
    "diary",
    "settings",
]
HideableTabId = Literal[
    "inbox",
    "agenda",
    "tasks",
    "ideas",
    "people",
    "diary",
    "settings",
]
DEFAULT_DOCK_TABS: list[NavTabId] = ["home", "inbox", "agenda", "tasks", "personalize"]


class AppearanceSettings(BaseModel):
    mode: Literal["system", "dark", "light"] = "system"
    palette: Literal["obsidian", "nordic", "forest", "ember", "mono"] = "obsidian"
    custom_bg: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    custom_accent: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    font_preset: Literal["editorial", "modern", "geometric", "mono", "system"] = "editorial"
    font_size: Literal["sm", "md", "lg", "xl"] = "md"
    desktop_topbar: bool = False
    mobile_dock: bool = False
    dock_tabs: list[NavTabId] = Field(default_factory=lambda: list(DEFAULT_DOCK_TABS))
    start_tab: StartTabId = "home"
    quick_rec: bool = False
    time_format: Literal["auto", "24h", "12h"] = "auto"
    hidden_tabs: list[HideableTabId] = Field(default_factory=list)

    @field_validator("custom_bg", "custom_accent", mode="before")
    @classmethod
    def _empty_hex_to_none(cls, val: Any) -> Any:
        if isinstance(val, str) and not val.strip():
            return None
        return val.strip().lower() if isinstance(val, str) else val

    @field_validator("dock_tabs", mode="after")
    @classmethod
    def _normalize_dock_tabs(cls, val: list[NavTabId]) -> list[NavTabId]:
        deduped = list(dict.fromkeys(val))
        if len(deduped) < 2:
            return list(DEFAULT_DOCK_TABS)
        return deduped[:5]

    @field_validator("hidden_tabs", mode="after")
    @classmethod
    def _dedupe_hidden_tabs(cls, val: list[HideableTabId]) -> list[HideableTabId]:
        return list(dict.fromkeys(val))


class PreferencesOut(BaseModel):
    language: LanguageCode
    appearance: AppearanceSettings
    supported_languages: list[str] = list(SUPPORTED_LANGUAGES)


class PreferencesUpdate(BaseModel):
    language: LanguageCode | None = None
    appearance: AppearanceSettings | None = None


def _build_preferences_out(raw: dict[str, Any] | None) -> PreferencesOut:
    data = raw if isinstance(raw, dict) else {}
    lang = normalize_language(data.get("language"))
    raw_appearance = data.get("appearance")
    try:
        appearance = (
            AppearanceSettings.model_validate(raw_appearance)
            if isinstance(raw_appearance, dict)
            else AppearanceSettings()
        )
    except Exception:
        appearance = AppearanceSettings()
    return PreferencesOut(
        language=lang,  # type: ignore[arg-type]
        appearance=appearance,
        supported_languages=list(SUPPORTED_LANGUAGES),
    )


@router.get("", response_model=PreferencesOut)
async def get_preferences(db: AsyncSession = Depends(get_db)) -> PreferencesOut:
    """Return user language and visual appearance preferences."""
    row = (
        await db.execute(select(AppSetting).where(AppSetting.key == PREFERENCES_KEY))
    ).scalar_one_or_none()
    return _build_preferences_out(row.value if row else None)


@router.patch("", response_model=PreferencesOut)
async def update_preferences(
    payload: PreferencesUpdate,
    db: AsyncSession = Depends(get_db),
) -> PreferencesOut:
    """Update user language and/or visual appearance preferences."""
    row = (
        await db.execute(select(AppSetting).where(AppSetting.key == PREFERENCES_KEY))
    ).scalar_one_or_none()
    current = dict(row.value) if (row is not None and isinstance(row.value, dict)) else {}

    if payload.language is not None:
        current["language"] = payload.language
    if payload.appearance is not None:
        current["appearance"] = payload.appearance.model_dump(mode="json")

    if row is None:
        row = AppSetting(key=PREFERENCES_KEY, value=current)
        db.add(row)
    else:
        row.value = current

    await db.commit()
    await db.refresh(row)
    return _build_preferences_out(row.value)
