"""Request-scoped dependencies and small helpers shared by the routers."""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any, TypeVar

from fastapi import Depends, HTTPException, Request

from fraud_graph.agent import AgentService, AgentSessionStore
from fraud_graph.service.state import ServiceState

T = TypeVar("T")


def get_state(request: Request) -> ServiceState:
    return request.app.state.service  # type: ignore[no-any-return]


def get_agent_service(request: Request) -> AgentService:
    return request.app.state.agent_service  # type: ignore[no-any-return]


def get_agent_sessions(request: Request) -> AgentSessionStore:
    return request.app.state.agent_sessions  # type: ignore[no-any-return]


State = Annotated[ServiceState, Depends(get_state)]
Agent = Annotated[AgentService, Depends(get_agent_service)]
AgentSessions = Annotated[AgentSessionStore, Depends(get_agent_sessions)]


def lookup(missing: str, function: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    """Call a state accessor, translating a missing key into ``404 Not Found``.

    State accessors raise ``KeyError`` for unknown accounts, cases or snapshots.
    Translating it here, rather than with a global ``KeyError`` handler, means a
    genuine programming error elsewhere still surfaces as a 500.
    """
    try:
        return function(*args, **kwargs)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"{missing} not found") from exc
