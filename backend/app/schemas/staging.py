import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.models.staging import StagingProposal


class StagingProposalOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    recording_id: uuid.UUID
    target_table: str
    action: str
    target_id: uuid.UUID | None
    proposed_data: dict[str, Any]
    alerts: list[dict[str, Any]]
    status: str

    @classmethod
    def from_model(cls, proposal: StagingProposal) -> "StagingProposalOut":
        clean_data = {
            k: v for k, v in (proposal.proposed_data or {}).items() if k != "embedding"
        }
        return cls(
            id=proposal.id,
            created_at=proposal.created_at,
            recording_id=proposal.recording_id,
            target_table=proposal.target_table,
            action=proposal.action,
            target_id=proposal.target_id,
            proposed_data=clean_data,
            alerts=list(proposal.alerts or []),
            status=proposal.status,
        )


class ApproveProposalRequest(BaseModel):
    overrides: dict[str, Any] | None = Field(default=None)


class ApproveProposalResponse(BaseModel):
    proposal: StagingProposalOut
    applied_table: str
    applied_id: uuid.UUID


class ApproveAllRequest(BaseModel):
    recording_id: uuid.UUID | None = None
