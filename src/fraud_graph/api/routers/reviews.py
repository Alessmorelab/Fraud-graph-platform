"""Hash-bound manual case review: read case packages, download templates, submit decisions."""

from __future__ import annotations

import logging
from typing import Annotated, Any, Literal
from urllib.parse import quote

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, Response

from fraud_graph.api.deps import State, lookup
from fraud_graph.observability import opaque_log_id
from fraud_graph.service.report_view import render_evidence_report_html
from fraud_graph.service.review_workflow import (
    ReviewCaseDetail,
    ReviewCaseQueue,
    ReviewDecisionInput,
    ReviewerPrincipal,
    ReviewSubmissionReceipt,
    ReviewWorkflow,
)
from fraud_graph.service.state import ServiceState

LOGGER = logging.getLogger(__name__)
router = APIRouter(prefix="/reviews", tags=["reviews"])

ReviewerHeader = Annotated[str | None, Header(max_length=256)]


def _workflow(state: ServiceState) -> ReviewWorkflow:
    workflow: ReviewWorkflow | None = getattr(state, "review_workflow", None)
    if workflow is None:
        raise HTTPException(status_code=503, detail="review case package is not configured")
    return workflow


@router.get("/cases", response_model=ReviewCaseQueue)
def list_cases(state: State) -> ReviewCaseQueue:
    return _workflow(state).list_cases()


@router.get("/cases/{case_id}", response_model=ReviewCaseDetail)
def get_case(state: State, case_id: str) -> ReviewCaseDetail:
    return lookup("review case", _workflow(state).case_detail, case_id)


@router.get("/status")
def get_status(state: State) -> dict[str, Any]:
    return _workflow(state).acceptance_status().model_dump(mode="json")


@router.get("/cases/{case_id}/report", response_model=None)
def get_case_report(
    state: State,
    case_id: str,
    view: Literal["markdown", "html"] = "markdown",
) -> Response:
    workflow = _workflow(state)
    detail = lookup("review case", workflow.case_detail, case_id)
    if view == "html":
        return HTMLResponse(
            render_evidence_report_html(
                detail.packet,
                markdown_url=f"/api/v1/reviews/cases/{quote(case_id, safe='')}/report",
                case_id=detail.case_id,
                packet_sha256=detail.packet_sha256,
            )
        )
    content = workflow.report_path(case_id).read_text(encoding="utf-8")
    return PlainTextResponse(content, media_type="text/markdown")


@router.get("/templates/{template_name}", response_class=FileResponse)
def get_template(state: State, template_name: str) -> FileResponse:
    path = lookup("review template", _workflow(state).template_path, template_name)
    return FileResponse(path, media_type="application/json", filename=path.name)


@router.post("/submissions", response_model=ReviewSubmissionReceipt, status_code=201)
def submit_review(
    state: State,
    decision: ReviewDecisionInput,
    x_verified_reviewer_id: ReviewerHeader = None,
    x_verified_reviewer_role: ReviewerHeader = None,
) -> ReviewSubmissionReceipt:
    """Accept a reviewer decision.

    Reviewer identity is never taken from the request body. It must be injected by a
    trusted gateway through ``X-Verified-Reviewer-*`` headers, and the service only
    honours those headers when started with ``--trust-review-identity-headers``.
    """
    workflow = _workflow(state)
    if not state.trust_review_identity_headers:
        raise HTTPException(status_code=503, detail="trusted reviewer identity is not configured")
    if not x_verified_reviewer_id or not x_verified_reviewer_role:
        raise HTTPException(status_code=401, detail="verified reviewer identity is required")
    receipt = lookup(
        "review case",
        workflow.submit,
        decision,
        ReviewerPrincipal(
            reviewer_id=x_verified_reviewer_id,
            reviewer_role=x_verified_reviewer_role,
        ),
    )
    LOGGER.info(
        "manual review accepted",
        extra={
            "case_id": decision.case_id,
            "reviewer_ref": opaque_log_id(x_verified_reviewer_id),
            "review_type": decision.review_type,
            "submission_id": receipt.submission_id,
        },
    )
    return receipt
