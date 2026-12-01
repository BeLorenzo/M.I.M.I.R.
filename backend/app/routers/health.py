from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check(response: Response, db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    """Public health endpoint for Casa Online/Offline indicator and container probes."""
    try:
        await db.execute(text("SELECT 1"))
        return {"status": "ok", "db": "ok", "version": "0.1.0"}
    except Exception:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "degraded", "db": "error", "version": "0.1.0"}
