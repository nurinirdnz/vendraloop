"""Supabase JWT verification dependencies for server-side FastAPI endpoints."""

from __future__ import annotations

import logging
from uuid import UUID

import httpx
from fastapi import Header, Request, status

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger("vendraloop.auth")

SUPABASE_AUTH_TIMEOUT_SECONDS: float = 3.0


async def _require_current_legal_access(
    client: httpx.AsyncClient, supabase_url: str, headers: dict[str, str],
) -> None:
    """Require the database's decision for this caller before using service privileges."""
    try:
        response = await client.post(
            f"{supabase_url}/rest/v1/rpc/has_current_legal_access",
            headers=headers,
            json={},
            timeout=SUPABASE_AUTH_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        allowed = response.json()
        if not isinstance(allowed, bool):
            raise ValueError("Invalid legal access response")
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("supabase_legal_check_unavailable")
        raise AppError(
            code="LEGAL_STATUS_UNAVAILABLE",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="We couldn't check your acceptance. Please try again.",
            message_ms="Kami tidak dapat menyemak persetujuan anda. Sila cuba lagi.",
        ) from exc

    if not allowed:
        raise AppError(
            code="LEGAL_ACCEPTANCE_REQUIRED",
            status_code=status.HTTP_403_FORBIDDEN,
            message="Review and accept the current documents to continue.",
            message_ms="Sila semak dan setujui dokumen semasa untuk meneruskan.",
        )


def _unauthorized_error(
    *,
    message: str = "Please sign in again to continue.",
    message_ms: str = "Sila log masuk semula untuk meneruskan.",
) -> AppError:
    """Build a standard bilingual 401 AppError without leaking token details."""
    return AppError(
        code="UNAUTHORIZED",
        status_code=status.HTTP_401_UNAUTHORIZED,
        message=message,
        message_ms=message_ms,
    )


def _extract_bearer_token(authorization: str | None) -> str | None:
    """Parse and validate the Authorization header format (`Bearer <jwt>`).

    Returns None when the header is absent, and raises 401 AppError when the
    header is malformed or empty.
    """
    if authorization is None:
        return None

    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise _unauthorized_error(
            message="Invalid sign-in header format. Please sign in again.",
            message_ms="Format pengesahan log masuk tidak sah. Sila log masuk semula.",
        )

    token = parts[1].strip()
    if not token:
        raise _unauthorized_error(
            message="Missing sign-in token. Please sign in again.",
            message_ms="Token log masuk tiada. Sila log masuk semula.",
        )
    return token


async def _verify_supabase_jwt(
    *,
    token: str,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> str:
    """Verify a Supabase JWT and current legal access before returning the owner UUID.

    Never logs the bearer token or credentials. Each upstream request has a short timeout.
    """
    supabase_url = settings.supabase_url.strip().rstrip("/")
    api_key = settings.supabase_service_role_key.strip()

    if not supabase_url or not api_key:
        logger.warning("supabase_auth_not_configured")
        raise AppError(
            code="AUTH_SERVICE_UNAVAILABLE",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Sign-in verification is temporarily unavailable. Please try again shortly.",
            message_ms="Pengesahan log masuk tidak tersedia buat sementara waktu. Sila cuba sebentar lagi.",
        )

    auth_endpoint = f"{supabase_url}/auth/v1/user"
    headers = {
        "Authorization": f"Bearer {token}",
        "apikey": api_key,
    }

    try:
        if http_client is not None:
            response = await http_client.get(
                auth_endpoint,
                headers=headers,
                timeout=SUPABASE_AUTH_TIMEOUT_SECONDS,
            )
        else:
            async with httpx.AsyncClient(timeout=SUPABASE_AUTH_TIMEOUT_SECONDS) as client:
                response = await client.get(auth_endpoint, headers=headers)
    except httpx.TimeoutException as exc:
        logger.warning("supabase_auth_timeout")
        raise _unauthorized_error(
            message="Sign-in verification timed out. Please try again.",
            message_ms="Pengesahan log masuk tamat masa. Sila cuba lagi.",
        ) from exc
    except httpx.HTTPError as exc:
        logger.warning(
            "supabase_auth_network_error",
            extra={"extra_fields": {"error_type": type(exc).__name__}},
        )
        raise _unauthorized_error() from exc

    if response.status_code != status.HTTP_200_OK:
        logger.info(
            "supabase_auth_rejected",
            extra={"extra_fields": {"upstream_status": response.status_code}},
        )
        raise _unauthorized_error(
            message="Your session has expired or is invalid. Please sign in again.",
            message_ms="Sesi anda telah tamat tempoh atau tidak sah. Sila log masuk semula.",
        )

    try:
        payload = response.json()
        raw_user_id = str(payload.get("id", "")).strip()
        validated_uuid = str(UUID(raw_user_id))
    except (ValueError, TypeError, AttributeError) as exc:
        logger.warning("supabase_auth_invalid_user_payload")
        raise _unauthorized_error() from exc

    if http_client is not None:
        await _require_current_legal_access(http_client, supabase_url, headers)
    else:
        async with httpx.AsyncClient(timeout=SUPABASE_AUTH_TIMEOUT_SECONDS) as client:
            await _require_current_legal_access(client, supabase_url, headers)
    return validated_uuid


async def get_current_owner_id(
    request: Request,
    authorization: str | None = Header(default=None),
) -> str:
    """FastAPI dependency requiring a valid Supabase JWT and returning owner UUID."""
    token = _extract_bearer_token(authorization)
    if token is None:
        raise _unauthorized_error(
            message="Sign-in is required to perform this action.",
            message_ms="Log masuk diperlukan untuk melakukan tindakan ini.",
        )

    settings: Settings = request.app.state.settings
    custom_client: httpx.AsyncClient | None = getattr(request.app.state, "auth_http_client", None)
    return await _verify_supabase_jwt(
        token=token,
        settings=settings,
        http_client=custom_client,
    )


async def get_optional_owner_id(
    request: Request,
    authorization: str | None = Header(default=None),
) -> str | None:
    """FastAPI dependency returning owner UUID if Bearer token is sent, else None.

    Allows stateless demo/preview requests without an Authorization header while
    still rejecting malformed or expired tokens with 401.
    """
    token = _extract_bearer_token(authorization)
    if token is None:
        return None

    settings: Settings = request.app.state.settings
    custom_client: httpx.AsyncClient | None = getattr(request.app.state, "auth_http_client", None)
    return await _verify_supabase_jwt(
        token=token,
        settings=settings,
        http_client=custom_client,
    )
