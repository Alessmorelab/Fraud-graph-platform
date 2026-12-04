from __future__ import annotations

import logging
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Query
from fastapi.responses import HTMLResponse, PlainTextResponse, Response

from fraud_graph.api.deps import State, lookup
from fraud_graph.domain import (
    AccountTransactionPage,
    AccountWorkspace,
    AssociatedAccount,
    EvidencePacket,
    RiskQueuePage,
    RiskScore,
    TransactionDirectionFilter,
)
from fraud_graph.evidence.render import render_markdown
from fraud_graph.observability import opaque_log_id
from fraud_graph.service.report_view import render_evidence_report_html

LOGGER = logging.getLogger(__name__)
router = APIRouter(prefix="/accounts", tags=["accounts"])

Offset = Annotated[int, Query(ge=0)]


@router.get("", response_model=RiskQueuePage)
def list_accounts(
    state: State,
    query: Annotated[str, Query(max_length=128)] = "",
    active_only: bool = True,
    offset: Offset = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> RiskQueuePage:
    return state.risk_queue(query=query, active_only=active_only, offset=offset, limit=limit)


@router.get("/{account_id}/risk", response_model=RiskScore)
def get_risk(state: State, account_id: str) -> RiskScore:
    return lookup("account", state.risk_score, account_id)


@router.get("/{account_id}/workspace", response_model=AccountWorkspace)
def get_workspace(
    state: State,
    account_id: str,
    association_limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> AccountWorkspace:
    return lookup("account", state.workspace, account_id, association_limit)


@router.get("/{account_id}/evidence", response_model=EvidencePacket)
def get_evidence(state: State, account_id: str) -> EvidencePacket:
    packet = lookup("account", state.evidence, account_id)
    LOGGER.info(
        "evidence generated",
        extra={
            "account_ref": opaque_log_id(account_id),
            "model_version": packet.score.model_version,
            "data_version": packet.score.data_version,
        },
    )
    return packet


@router.get("/{account_id}/associations", response_model=list[AssociatedAccount])
def get_associations(
    state: State,
    account_id: str,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[AssociatedAccount]:
    return lookup("account", state.associations, account_id, limit)


@router.get("/{account_id}/transactions", response_model=AccountTransactionPage)
def get_transactions(
    state: State,
    account_id: str,
    direction: TransactionDirectionFilter = "all",
    channel: Annotated[str | None, Query(min_length=1, max_length=128)] = None,
    offset: Offset = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> AccountTransactionPage:
    return lookup(
        "account",
        state.transactions,
        account_id,
        direction=direction,
        channel=channel,
        offset=offset,
        limit=limit,
    )


@router.get("/{account_id}/report", response_model=None)
def get_report(
    state: State,
    account_id: str,
    view: Literal["markdown", "html"] = "markdown",
) -> Response:
    packet = lookup("account", state.evidence, account_id)
    if view == "html":
        markdown_url = f"/api/v1/accounts/{quote(account_id, safe='')}/report"
        return HTMLResponse(render_evidence_report_html(packet, markdown_url=markdown_url))
    return PlainTextResponse(
        render_markdown(packet),
        media_type="text/markdown",
        headers={"Content-Disposition": f'inline; filename="report-{quote(account_id)}.md"'},
    )
