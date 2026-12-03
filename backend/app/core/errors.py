"""Centralised application exceptions and user-safe FastAPI error handlers."""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("vendraloop.errors")

ErrorDetailValue = str | int | float | bool | None
ErrorDetail = dict[str, ErrorDetailValue]


class AppError(Exception):
    """Base application exception carrying bilingual user-friendly messages.

    Internal diagnostic details remain in server logs and are never returned to
    clients directly.
    """

    def __init__(
        self,
        *,
        code: str,
        message: str,
        message_ms: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: list[ErrorDetail] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.message_ms = message_ms
        self.status_code = status_code
        self.details: list[ErrorDetail] = details or []


def _get_request_id(request: Request) -> str:
    """Return the request ID attached by RequestContextMiddleware."""
    return str(getattr(request.state, "request_id", "unknown"))


def _error_response(
    *,
    request: Request,
    status_code: int,
    code: str,
    message: str,
    message_ms: str,
    details: list[ErrorDetail] | None = None,
) -> JSONResponse:
    """Build a consistent JSON error envelope safe for end-user display."""
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "message_ms": message_ms,
                "request_id": _get_request_id(request),
                "details": details or [],
            }
        },
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers so all API errors share one contract."""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return _error_response(
            request=request,
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            message_ms=exc.message_ms,
            details=exc.details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        safe_details = [
            {
                "field": ".".join(str(part) for part in err.get("loc", []) if part != "body"),
                "issue": err.get("msg", "Invalid value"),
            }
            for err in exc.errors()
        ]
        return _error_response(
            request=request,
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            code="VALIDATION_ERROR",
            message="Some details are missing or incorrect. Check the form and try again.",
            message_ms="Beberapa maklumat tidak lengkap atau tidak tepat. Sila semak borang dan cuba lagi.",
            details=safe_details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        if exc.status_code == status.HTTP_404_NOT_FOUND:
            return _error_response(
                request=request,
                status_code=status.HTTP_404_NOT_FOUND,
                code="NOT_FOUND",
                message="We couldn't find what you requested.",
                message_ms="Kami tidak dapat mencari maklumat yang diminta.",
            )
        return _error_response(
            request=request,
            status_code=exc.status_code,
            code="HTTP_ERROR",
            message="We couldn't complete that request right now. Please try again.",
            message_ms="Kami tidak dapat menyelesaikan permintaan itu sekarang. Sila cuba lagi.",
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "unhandled_server_error",
            extra={
                "extra_fields": {
                    "request_id": _get_request_id(request),
                    "path": request.url.path,
                    "exception_type": type(exc).__name__,
                }
            },
        )
        return _error_response(
            request=request,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="INTERNAL_ERROR",
            message="Something interrupted this action on our side. Please try again shortly.",
            message_ms="Tindakan ini terganggu di pihak kami. Sila cuba sebentar lagi.",
        )
