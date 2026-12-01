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

    @property
    def cors_origins_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
