import getpass
import hmac
import sys
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings

_password_hasher = PasswordHasher()
_bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a plaintext password/PIN with Argon2id."""
    return _password_hasher.hash(password)


def verify_password(plain_password: str) -> bool:
    """Verify plaintext password against configured Argon2 hash or dev fallback."""
    if not plain_password:
        return False

    if settings.auth_password_hash:
        try:
            return _password_hasher.verify(settings.auth_password_hash, plain_password)
        except (VerifyMismatchError, InvalidHashError):
            return False

    if settings.auth_password:
        return hmac.compare_digest(plain_password, settings.auth_password)

    return False


def create_access_token(subject: str = "owner") -> tuple[str, int]:
    """Create a signed HS256 JWT token and return (token, expires_in_seconds)."""
    expires_delta = timedelta(hours=settings.auth_token_expire_hours)
    now = datetime.now(UTC)
    payload = {
        "sub": subject,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    token = jwt.encode(payload, settings.auth_secret_key, algorithm="HS256")
    return token, int(expires_delta.total_seconds())


def decode_access_token(token: str) -> dict:
    """Decode and validate an HS256 JWT token."""
    try:
        return jwt.decode(token, settings.auth_secret_key, algorithms=["HS256"])
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        ) from exc


def require_auth(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> str:
    """Authenticate request via Authorization Bearer header or HttpOnly session cookie."""
    token: str | None = None
    if credentials and credentials.scheme.lower() == "bearer":
        token = credentials.credentials
    else:
        token = request.cookies.get(settings.auth_cookie_name)

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    payload = decode_access_token(token)
    subject = payload.get("sub")
    if not subject:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
        )
    return str(subject)


def _cli() -> None:
    if len(sys.argv) >= 2 and sys.argv[1] == "hash-password":
        password = sys.argv[2] if len(sys.argv) >= 3 else getpass.getpass("Password/PIN: ")
        if not password:
            print("Error: password cannot be empty", file=sys.stderr)
            sys.exit(1)
        print(hash_password(password))
        return
    print("Usage: python -m app.auth hash-password [password]", file=sys.stderr)
    sys.exit(1)


if __name__ == "__main__":
    _cli()
