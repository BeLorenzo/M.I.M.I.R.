from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+asyncpg://mimir:mimir_local_dev_pw@db:5432/mimir"
    auth_secret_key: str = "dev-insecure-secret-key-change-in-production"
    auth_password_hash: str = ""
    auth_password: str = ""
    auth_token_expire_hours: int = 720
    auth_cookie_name: str = "mimir_session"
    auth_cookie_secure: bool = False
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    audio_storage_path: str = "/data/audio"
    tz: str = "Europe/Rome"
    app_language: str = "en"

    # Gemini API
    gemini_api_key: str = ""
    gemini_step1_model: str = "gemini-3.8-flash"
    gemini_step1_thinking_level: str = "low"
    gemini_step2_model: str = "gemini-4-hydrogen"
    gemini_step2_thinking_level: str = "low"
    gemini_embedding_model: str = "gemini-embedding-2"

    # Worker & Upload
    worker_poll_interval_sec: float = 3.0
    max_upload_mb: int = 150

    # Google Calendar (Service Account)
    google_calendar_enabled: bool = False
    google_calendar_credentials_path: str = "/run/secrets/google-calendar-sa.json"
    google_calendar_id: str = ""
    google_calendar_sync_interval_min: int = 15
    google_calendar_pull_past_days: int = 30
    google_calendar_pull_future_days: int = 365

    # Web Push (VAPID)
    web_push_enabled: bool = False
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:mimir@localhost"
    reminder_lead_minutes: int = 30
    reminder_task_hour_local: int = 9
    reminder_poll_interval_sec: int = 300

    @property
    def cors_origins_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
