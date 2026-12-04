from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query

from fraud_graph.api.deps import State, lookup

router = APIRouter(prefix="/graph-snapshots", tags=["graph snapshots"])


@router.get("")
def list_snapshots(state: State) -> dict[str, Any]:
    return state.graph_snapshot_list()


@router.get("/{snapshot_id}")
def get_snapshot(
    state: State,
    snapshot_id: str,
    node_limit: Annotated[int, Query(ge=20, le=100)] = 70,
    edge_limit: Annotated[int, Query(ge=20, le=300)] = 150,
) -> dict[str, Any]:
    return lookup(
        "graph snapshot", state.graph_snapshot_detail, snapshot_id, node_limit, edge_limit
    )
