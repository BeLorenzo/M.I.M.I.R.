import uuid
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.person import Person


async def ensure_people_exist(db: AsyncSession, person_ids: list[uuid.UUID]) -> None:
    """Verify all referenced person IDs exist and are not archived."""
    unique_ids = set(person_ids)
    if not unique_ids:
        return

    stmt = select(Person.id).where(Person.id.in_(unique_ids), Person.archived_at.is_(None))
    found_ids = set((await db.execute(stmt)).scalars().all())
    missing = unique_ids - found_ids
    if missing:
        missing_str = ", ".join(str(pid) for pid in sorted(missing))
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Referenced person(s) not found: {missing_str}",
        )


def apply_updates(instance: Any, updates: dict[str, Any]) -> None:
    """Apply non-relationship dictionary updates onto a SQLAlchemy model instance."""
    for field, value in updates.items():
        setattr(instance, field, value)
