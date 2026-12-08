"""FastAPI application factory and lifecycle setup for VendraLoop."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import decision, health, notifications, ops
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.limits import BodySizeLimitMiddleware, RateLimitMiddleware
from app.core.logging import RequestContextMiddleware, configure_logging
from app.db.client import SupabaseDatabaseClient
from app.decision_engine.monitoring import DecisionMonitor
from app.decision_engine.predictor import DecisionPredictor
from app.decision_engine.service import DecisionEngineService


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Build and wire the FastAPI application with explicit dependencies.

    Accepting `settings_override` enables clean isolated testing without
    mutating global environment variables.
    """
    settings = settings_override or get_settings()
    configure_logging(settings.log_level)

    db_client = SupabaseDatabaseClient(settings=settings)
    predictor = DecisionPredictor(settings=settings)
    decision_service = DecisionEngineService(settings=settings, predictor=predictor)
    decision_monitor = DecisionMonitor(
        settings=settings,
        predictor=predictor,
        repository=db_client,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        """Load ML artefacts once on boot and release resources on shutdown."""
        application.state.predictor.load_artefacts()
        yield

    # The interactive API pages are for local development only.
    show_api_docs = settings.app_env != "production"
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "VendraLoop REST API for vending machine decision support, "
            "stock replenishment recommendations, and operational workflows."
        ),
        docs_url="/docs" if show_api_docs else None,
        redoc_url="/redoc" if show_api_docs else None,
        openapi_url="/openapi.json" if show_api_docs else None,
        lifespan=lifespan,
    )

    app.state.settings = settings
    app.state.db_client = db_client
    app.state.predictor = predictor
    app.state.decision_service = decision_service
    app.state.decision_monitor = decision_monitor

    app.add_middleware(RequestContextMiddleware)
    # Added before CORS so CORS stays outermost and browsers can read 413/429 replies.
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(BodySizeLimitMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    prefix = settings.api_v1_prefix
    app.include_router(health.router, prefix=prefix)
    app.include_router(decision.router, prefix=prefix)
    app.include_router(ops.router, prefix=prefix)
    app.include_router(notifications.router, prefix=prefix)

    return app


app = create_app()
