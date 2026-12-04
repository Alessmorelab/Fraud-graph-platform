"""Precomputed investigation bundle: root accounts, association maps and paths."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query

from fraud_graph.api.deps import State, lookup

router = APIRouter(prefix="/investigations", tags=["investigations"])


@router.get("/manifest")
def get_manifest(state: State) -> dict[str, Any]:
    return state.investigation_manifest()


@router.get("/roots")
def list_roots(
    state: State,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> dict[str, Any]:
    return state.investigation_roots(offset=offset, limit=limit)


@router.get("/{account_id}/graph")
def get_graph(state: State, account_id: str) -> dict[str, Any]:
    return lookup("investigation root account", state.investigation_graph, account_id)
