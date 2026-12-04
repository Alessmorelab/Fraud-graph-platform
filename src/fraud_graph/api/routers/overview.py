from __future__ import annotations

from fastapi import APIRouter

from fraud_graph.api.deps import State
from fraud_graph.domain import Capability, OperationsSummary

router = APIRouter(tags=["overview"])


@router.get("/operations/summary", response_model=OperationsSummary)
def operations_summary(state: State) -> OperationsSummary:
    return state.operations_summary()


def _optional(key: str, loaded: bool, endpoint: str) -> Capability:
    return Capability(
        key=key,
        status="available" if loaded else "contract_ready",
        endpoint=endpoint if loaded else None,
    )


@router.get("/capabilities", response_model=list[Capability])
def capabilities(state: State) -> list[Capability]:
    """Advertise which optional artifacts this deployment has loaded."""
    return [
        Capability(key="risk_queue", status="available", endpoint="/api/v1/accounts"),
        Capability(
            key="account_workspace",
            status="available",
            endpoint="/api/v1/accounts/{account_id}/workspace",
        ),
        Capability(
            key="report_markdown",
            status="available",
            endpoint="/api/v1/accounts/{account_id}/report",
        ),
        _optional(
            "manual_review",
            getattr(state, "review_workflow", None) is not None,
            "/api/v1/reviews/cases",
        ),
        _optional(
            "graph_snapshots",
            bool(getattr(state, "graph_snapshots_available", False)),
            "/api/v1/graph-snapshots",
        ),
        _optional(
            "investigation_bundle",
            bool(getattr(state, "investigations_available", False)),
            "/api/v1/investigations/manifest",
        ),
        Capability(key="investigation_agent", status="available", endpoint="/api/v1/agent/query"),
        Capability(key="case_feedback", status="contract_ready"),
        Capability(key="iam", status="upstream_required"),
        Capability(key="audit_sink", status="upstream_required"),
    ]
