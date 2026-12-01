from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import engine
from app.routers import auth, events, health, ideas, people, recordings, records, staging, tasks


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
