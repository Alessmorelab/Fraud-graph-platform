"""FastAPI application factory."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI
from fastapi.staticfiles import StaticFiles

from fraud_graph import __version__
from fraud_graph.agent import AgentService, AgentSessionStore
from fraud_graph.api.middleware import install_error_handlers, install_middleware
from fraud_graph.api.routers import (
    accounts,
    agent,
    health,
    investigations,
    overview,
    reviews,
    snapshots,
)
from fraud_graph.api.spa import mount_spa, resolve_web_dist

API_PREFIX = "/api/v1"
STATIC_DIR = Path(__file__).with_name("static")


def create_app(
    state: Any,
    agent_service: AgentService | None = None,
    agent_session_store: AgentSessionStore | None = None,
    *,
    extra_routers: Sequence[APIRouter] = (),
    web_dist: Path | None = None,
) -> FastAPI:
    """Build the service around an artifact-backed ``ServiceState``.

    ``extra_routers`` are mounted under ``/api/v1`` before the frontend catch-all
    route, so callers such as the demo can add endpoints without being shadowed.
    """
    agent_service = agent_service or AgentService(state)
    agent_session_store = agent_session_store or AgentSessionStore(agent_service.config)

    app = FastAPI(
        title="TraceGraph API",
        summary="Auditable account-risk scoring and fund-flow evidence for fraud investigation.",
        version=__version__,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.state.service = state
    app.state.agent_service = agent_service
    app.state.agent_sessions = agent_session_store

    install_middleware(app)
    install_error_handlers(app)

    api = APIRouter(prefix=API_PREFIX)
    for module in (overview, accounts, agent, snapshots, investigations, reviews):
        api.include_router(module.router)
    for router in extra_routers:
        api.include_router(router)

    app.include_router(health.router)
    app.include_router(api)
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
    mount_spa(app, resolve_web_dist(web_dist))
    return app
