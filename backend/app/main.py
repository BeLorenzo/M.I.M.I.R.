import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import engine
from app.routers import (
    auth,
    calendar,
    dashboard,
    events,
    health,
    ideas,
    notifications,
    people,
    recordings,
    records,
    settings as settings_router,
    staging,
    tasks,
)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Manage application startup and shutdown lifecycle."""
    yield
    await engine.dispose()


app = FastAPI(
    title="M.I.M.I.R. API",
    description="Memory, Ideas, Meetings & Interpersonal Records",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(people.router)
app.include_router(events.router)
app.include_router(tasks.router)
app.include_router(ideas.router)
app.include_router(records.router)
app.include_router(recordings.router)
app.include_router(staging.router)
app.include_router(dashboard.router)
app.include_router(calendar.router)
app.include_router(notifications.router)
app.include_router(settings_router.router)

_static_dir = Path(
    os.environ.get("STATIC_DIR") or Path(__file__).resolve().parent.parent / "static"
)

if _static_dir.is_dir() and (_static_dir / "index.html").is_file():
    if (_static_dir / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=_static_dir / "assets"), name="pwa-assets")
    if (_static_dir / "icons").is_dir():
        app.mount("/icons", StaticFiles(directory=_static_dir / "icons"), name="pwa-icons")

    @app.get("/manifest.webmanifest", include_in_schema=False)
    async def pwa_manifest() -> FileResponse:
        return FileResponse(
            _static_dir / "manifest.webmanifest",
            media_type="application/manifest+json",
            headers={"Cache-Control": "no-cache"},
        )

    @app.get("/sw.js", include_in_schema=False)
    async def pwa_service_worker() -> FileResponse:
        return FileResponse(
            _static_dir / "sw.js",
            media_type="application/javascript",
            headers={"Cache-Control": "no-cache"},
        )

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str) -> FileResponse:
        if (
            full_path == "health"
            or full_path.startswith("api/")
            or full_path in {"api", "docs", "redoc", "openapi.json"}
        ):
            raise HTTPException(status_code=404, detail="Not Found")
        return FileResponse(
            _static_dir / "index.html",
            headers={"Cache-Control": "no-cache"},
        )
