from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Request, Response

from fraud_graph.agent import (
    AgentCapabilities,
    AgentQuery,
    AgentResponse,
    AgentSessionCreate,
    AgentSessionStatus,
)
from fraud_graph.agent.providers.deepseek import DeepSeekError
from fraud_graph.api.deps import Agent, AgentSessions

LOGGER = logging.getLogger(__name__)
router = APIRouter(prefix="/agent", tags=["agent"])

SESSION_COOKIE = "fraud_graph_agent_session"
SESSION_COOKIE_PATH = "/api/v1/agent"
SessionCookie = Annotated[str | None, Cookie(alias=SESSION_COOKIE)]


@router.get("/capabilities", response_model=AgentCapabilities)
def get_capabilities(agent: Agent) -> AgentCapabilities:
    return agent.capabilities()


@router.get("/session", response_model=AgentSessionStatus)
def get_session(sessions: AgentSessions, session_id: SessionCookie = None) -> AgentSessionStatus:
    return sessions.status(session_id)


@router.post("/session", response_model=AgentSessionStatus)
async def create_session(
    payload: AgentSessionCreate,
    request: Request,
    response: Response,
    sessions: AgentSessions,
) -> AgentSessionStatus:
    if not payload.data_export_authorized:
        raise HTTPException(
            status_code=400,
            detail="必须确认已获授权向 DeepSeek 发送当前脱敏证据",
        )
    try:
        session_id, status = await sessions.create(payload.api_key, payload.model)
    except DeepSeekError as exc:
        LOGGER.warning("DeepSeek credential validation failed")
        raise HTTPException(
            status_code=502,
            detail="DeepSeek API Key 验证失败，请检查密钥、模型和网络连接",
        ) from exc
    response.set_cookie(
        SESSION_COOKIE,
        session_id,
        max_age=sessions.ttl_seconds,
        httponly=True,
        secure=request.url.scheme == "https",
        samesite="strict",
        path=SESSION_COOKIE_PATH,
    )
    return status


@router.delete("/session", response_model=AgentSessionStatus)
def delete_session(
    response: Response,
    sessions: AgentSessions,
    session_id: SessionCookie = None,
) -> AgentSessionStatus:
    sessions.remove(session_id)
    response.delete_cookie(SESSION_COOKIE, path=SESSION_COOKIE_PATH)
    return AgentSessionStatus(active=False)


@router.post("/query", response_model=AgentResponse)
async def query(
    payload: AgentQuery,
    agent: Agent,
    sessions: AgentSessions,
    session_id: SessionCookie = None,
) -> AgentResponse:
    try:
        return await agent.query(payload, provider_client=sessions.client(session_id))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="account not found") from exc
