from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel

from app.auth import create_access_token, require_auth, verify_password
from app.config import settings

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class AuthMeResponse(BaseModel):
    authenticated: bool
    user: str


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, response: Response) -> TokenResponse:
    """Authenticate owner and issue both HttpOnly session cookie and Bearer token."""
    if not verify_password(payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
        )

    token, expires_in = create_access_token(subject="owner")
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        max_age=expires_in,
        path="/",
    )
    return TokenResponse(access_token=token, expires_in=expires_in)


@router.post("/logout")
async def logout(response: Response) -> dict[str, str]:
    """Clear the HttpOnly session cookie."""
    response.delete_cookie(
        key=settings.auth_cookie_name,
        path="/",
        samesite="lax",
        secure=settings.auth_cookie_secure,
    )
    return {"detail": "Logged out"}


@router.get("/me", response_model=AuthMeResponse)
async def me(user: str = Depends(require_auth)) -> AuthMeResponse:
    """Return current authenticated user."""
    return AuthMeResponse(authenticated=True, user=user)
