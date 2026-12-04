from __future__ import annotations

from fastapi import APIRouter

from fraud_graph.api.deps import State

router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
def live() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/ready")
def ready(state: State) -> dict[str, str | bool]:
    return {
        "status": "ready",
        "score_version": state.score_manifest.score_version,
        "model_version": state.model_metadata.model_version,
        "feature_version": state.feature_manifest.feature_version,
        "data_version": state.score_manifest.data_version,
        "production_eligible": state.model_metadata.production_eligible,
    }
