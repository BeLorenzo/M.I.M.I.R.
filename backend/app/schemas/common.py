from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

EMBEDDING_DIM = 768


def validate_embedding_dim(value: list[float]) -> list[float]:
    """Ensure embeddings have exact Matryoshka dimension 768."""
    if len(value) != EMBEDDING_DIM:
        raise ValueError(f"Embedding must have exactly {EMBEDDING_DIM} dimensions, got {len(value)}")
    return value


Embedding768 = Annotated[list[float], AfterValidator(validate_embedding_dim)]


class VectorSearchRequest(BaseModel):
    """Base vector similarity search request."""

    embedding: Embedding768
    limit: int = Field(default=5, ge=1, le=50)
