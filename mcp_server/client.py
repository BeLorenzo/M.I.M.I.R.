import asyncio
import os
from datetime import date, datetime, time, tzinfo
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx


class MimirApiError(RuntimeError):
    """Raised when communicating with the M.I.M.I.R. REST API fails."""


def get_zone(tz_name: str = "Europe/Rome") -> tzinfo:
    """Resolve an IANA timezone, falling back to the OS local timezone if tzdata is missing."""
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        local_tz = datetime.now().astimezone().tzinfo
        return local_tz or ZoneInfo("UTC")


def normalize_date_bound(
    value: str | None,
    *,
    is_end: bool,
    tz_name: str = "Europe/Rome",
) -> str | None:
    """Normalize YYYY-MM-DD or ISO-8601 datetime strings into timezone-aware ISO-8601."""
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None

    tz = get_zone(tz_name)
    if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
        parsed_date = date.fromisoformat(cleaned)
        bound_time = time(23, 59, 59) if is_end else time(0, 0, 0)
        return datetime.combine(parsed_date, bound_time, tzinfo=tz).isoformat()

    parsed_dt = datetime.fromisoformat(cleaned)
    if parsed_dt.tzinfo is None:
        parsed_dt = parsed_dt.replace(tzinfo=tz)
    return parsed_dt.isoformat()


def normalize_due_at(value: str | None, tz_name: str = "Europe/Rome") -> str | None:
    """Normalize a task due_at string (bare YYYY-MM-DD defaults to 23:59:00 local)."""
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None

    tz = get_zone(tz_name)
    if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
        parsed_date = date.fromisoformat(cleaned)
        return datetime.combine(parsed_date, time(23, 59, 0), tzinfo=tz).isoformat()

    parsed_dt = datetime.fromisoformat(cleaned)
    if parsed_dt.tzinfo is None:
        parsed_dt = parsed_dt.replace(tzinfo=tz)
    return parsed_dt.isoformat()


class MimirApiClient:
    """Async REST client for M.I.M.I.R. supporting Bearer Token or automatic password login."""

    def __init__(
        self,
        base_url: str | None = None,
        api_token: str | None = None,
        password: str | None = None,
        tz_name: str | None = None,
    ) -> None:
        self.base_url = (
            base_url or os.environ.get("MIMIR_BASE_URL") or "http://127.0.0.1:8000"
        ).rstrip("/")
        self._token = (api_token or os.environ.get("MIMIR_API_TOKEN") or "").strip() or None
        self._password = (password or os.environ.get("MIMIR_PASSWORD") or "").strip() or None
        self.tz_name = (tz_name or os.environ.get("MIMIR_TZ") or "Europe/Rome").strip()
        self._auth_lock = asyncio.Lock()
        self._http = httpx.AsyncClient(base_url=self.base_url, timeout=15.0)

    async def aclose(self) -> None:
        await self._http.aclose()

    async def _login(self) -> str:
        if not self._password:
            raise MimirApiError(
                "Autenticazione Mimir non configurata: imposta MIMIR_API_TOKEN o MIMIR_PASSWORD."
            )
        try:
            resp = await self._http.post("/api/auth/login", json={"password": self._password})
        except httpx.RequestError as exc:
            raise MimirApiError(
                f"Mimir non raggiungibile su {self.base_url}: {exc}"
            ) from exc

        if resp.is_error:
            raise MimirApiError(
                f"Login Mimir fallito (HTTP {resp.status_code}): {resp.text[:300]}"
            )
        data = resp.json()
        token = data.get("access_token")
        if not token:
            raise MimirApiError("Risposta login Mimir priva di access_token")
        self._token = str(token)
        return self._token

    async def _ensure_token(self, force_refresh: bool = False) -> str:
        async with self._auth_lock:
            if self._token and not force_refresh:
                return self._token
            return await self._login()

    async def request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
        auth: bool = True,
    ) -> Any:
        clean_params: dict[str, Any] | None = None
        if params:
            clean_params = {
                k: ("true" if v is True else "false" if v is False else v)
                for k, v in params.items()
                if v is not None
            }

        headers: dict[str, str] = {}
        if auth:
            token = await self._ensure_token()
            headers["Authorization"] = f"Bearer {token}"

        try:
            resp = await self._http.request(
                method,
                path,
                params=clean_params,
                json=json,
                headers=headers,
            )
            if auth and resp.status_code == 401 and self._password:
                token = await self._ensure_token(force_refresh=True)
                headers["Authorization"] = f"Bearer {token}"
                resp = await self._http.request(
                    method,
                    path,
                    params=clean_params,
                    json=json,
                    headers=headers,
                )
        except httpx.RequestError as exc:
            raise MimirApiError(
                f"Mimir non raggiungibile su {self.base_url}: {exc}"
            ) from exc

        if resp.is_error:
            detail = resp.text[:400]
            try:
                err_json = resp.json()
                if isinstance(err_json, dict) and "detail" in err_json:
                    detail = str(err_json["detail"])
            except Exception:
                pass
            raise MimirApiError(f"Errore Mimir API HTTP {resp.status_code}: {detail}")

        if resp.status_code == 204 or not resp.content:
            return None
        return resp.json()
