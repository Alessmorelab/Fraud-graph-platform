"""Read-only application state backed by versioned pipeline artifacts.

``ServiceState`` loads one score version together with the model, feature and data
versions it was produced from, verifies that the manifest chain is consistent, and
exposes the queries the HTTP layer needs. It never mutates artifacts.
"""

from __future__ import annotations

import json
import math
import threading
from collections import OrderedDict
from datetime import timedelta
from pathlib import Path
from typing import Any, Literal

import pyarrow.parquet as pq

from fraud_graph.agent.knowledge import build_system_context
from fraud_graph.domain import (
    AccountTransactionPage,
    AccountWorkspace,
    AssociatedAccount,
    EvidencePacket,
    OperationsSummary,
    RiskQueueItem,
    RiskQueuePage,
    RiskScore,
    TransactionDirectionFilter,
)
from fraud_graph.errors import ArtifactNotReadyError
from fraud_graph.evidence.associations import rank_associated_accounts
from fraud_graph.evidence.builder import build_evidence_packet
from fraud_graph.evidence.bundle import InvestigationBundleManifest
from fraud_graph.features.builder import FeatureManifest
from fraud_graph.graph.path_engine import PathSearchConfig, TemporalPathEngine
from fraud_graph.graph.repository import DuckDbParquetEventRepository
from fraud_graph.modeling.risk_model import ModelMetadata, ScoreManifest
from fraud_graph.service.review_workflow import ReviewWorkflow
from fraud_graph.service.snapshot_view import GraphSnapshotView

DataOrigin = Literal["source", "synthetic"]
BUNDLE_DIR_NAME = "investigation_bundles"


class _EvidenceCache:
    """Small thread-safe LRU cache for computed evidence packets.

    Path search is the most expensive read in the service and the workbench asks for
    the same account several times (workspace, report, agent). Caching also keeps the
    packet hash stable across those calls.
    """

    def __init__(self, capacity: int) -> None:
        self._capacity = capacity
        self._items: OrderedDict[str, EvidencePacket] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> EvidencePacket | None:
        with self._lock:
            packet = self._items.get(key)
            if packet is not None:
                self._items.move_to_end(key)
            return packet

    def put(self, key: str, packet: EvidencePacket) -> None:
        if self._capacity <= 0:
            return
        with self._lock:
            self._items[key] = packet
            self._items.move_to_end(key)
            while len(self._items) > self._capacity:
                self._items.popitem(last=False)


class ServiceState:
    def __init__(
        self,
        normalized_root: Path,
        feature_root: Path,
        artifact_root: Path,
        score_version: str,
        path_config: PathSearchConfig,
        *,
        case_sample_version: str | None = None,
        data_origin: DataOrigin = "source",
        review_submission_dir: Path | None = None,
        review_write_enabled: bool = False,
        trust_review_identity_headers: bool = False,
        evidence_cache_size: int = 256,
    ) -> None:
        self.data_origin: DataOrigin = data_origin
        self.artifact_root = artifact_root.resolve()

        score_dir = artifact_root / "scores" / score_version
        self.score_manifest = ScoreManifest.load(score_dir / "manifest.json")
        model_dir = artifact_root / "models" / self.score_manifest.model_version
        self.model_metadata = ModelMetadata.load(model_dir / "metadata.json")
        feature_dir = feature_root / self.score_manifest.feature_version
        self.feature_manifest = FeatureManifest.load(feature_dir / "manifest.json")
        self._validate_manifest_chain()

        scores = pq.read_table(score_dir / self.score_manifest.file).to_pylist()
        features = pq.read_table(feature_dir / self.feature_manifest.file).to_pylist()
        self.scores = {str(row["account_id"]): row for row in scores}
        self.features = {str(row["account_id"]): row for row in features}
        if len(scores) != self.score_manifest.row_count or len(self.scores) != len(scores):
            raise ArtifactNotReadyError("score row count or account uniqueness check failed")
        if len(features) != self.feature_manifest.row_count or len(self.features) != len(features):
            raise ArtifactNotReadyError("feature row count or account uniqueness check failed")
        if self.scores.keys() != self.features.keys():
            raise ArtifactNotReadyError("score and feature account coverage differs")

        # The queue is read far more often than artifacts change, so rank once.
        self._ranked_rows = sorted(self.scores.values(), key=lambda row: int(row["risk_rank"]))
        self._active_ranked_rows = [row for row in self._ranked_rows if row["has_transactions"]]

        self.bundle_manifest: InvestigationBundleManifest | None = None
        self.bundle_dir: Path | None = None
        self.bundle_packets: dict[str, EvidencePacket] = {}
        self.bundle_associations: dict[str, list[AssociatedAccount]] = {}
        self.bundle_roots: list[dict[str, Any]] = []
        self._bundle_roots_by_id: dict[str, dict[str, Any]] = {}
        self._load_investigation_bundle(artifact_root, score_version)

        transaction_glob = (
            normalized_root
            / self.score_manifest.data_version
            / "transactions"
            / "year=*"
            / "month=*"
            / "*.parquet"
        )
        self.transaction_repository = DuckDbParquetEventRepository(transaction_glob)
        self.path_engine = TemporalPathEngine(self.transaction_repository, path_config)
        self._evidence_cache = _EvidenceCache(evidence_cache_size)

        self.review_workflow = (
            ReviewWorkflow(
                artifact_root / "case_samples" / case_sample_version,
                submission_dir=review_submission_dir,
                write_enabled=review_write_enabled,
            )
            if case_sample_version is not None
            else None
        )
        self.trust_review_identity_headers = trust_review_identity_headers
        self.graph_snapshot_view = GraphSnapshotView.discover(
            artifact_root / "graph_snapshots",
            self.score_manifest.data_version,
        )

    # ------------------------------------------------------------------ loading

    def _validate_manifest_chain(self) -> None:
        if self.model_metadata.model_version != self.score_manifest.model_version:
            raise ArtifactNotReadyError("score and model versions are incompatible")
        if self.model_metadata.feature_version != self.score_manifest.feature_version:
            raise ArtifactNotReadyError("score and model feature versions are incompatible")
        if self.feature_manifest.feature_version != self.score_manifest.feature_version:
            raise ArtifactNotReadyError("score and feature manifests are incompatible")
        data_versions = {
            self.score_manifest.data_version,
            self.model_metadata.data_version,
            self.feature_manifest.data_version,
        }
        if len(data_versions) != 1:
            raise ArtifactNotReadyError("score, model, and feature data versions are incompatible")

    def _load_investigation_bundle(self, artifact_root: Path, score_version: str) -> None:
        """Load the newest precomputed investigation bundle built for this score version."""
        candidates: list[tuple[InvestigationBundleManifest, Path]] = []
        for manifest_path in sorted((artifact_root / BUNDLE_DIR_NAME).glob("*/manifest.json")):
            manifest = InvestigationBundleManifest.load(manifest_path)
            if manifest.score_version == score_version:
                candidates.append((manifest, manifest_path.parent))
        if not candidates:
            return
        manifest, bundle_dir = max(candidates, key=lambda item: item[0].created_at)
        packets = _read_json(bundle_dir / manifest.files["evidence_packets"])
        associations = _read_json(bundle_dir / manifest.files["association_map"])
        self.bundle_manifest = manifest
        self.bundle_dir = bundle_dir
        self.bundle_packets = {
            str(account_id): EvidencePacket.model_validate(packet)
            for account_id, packet in packets.items()
        }
        self.bundle_associations = {
            str(account_id): [AssociatedAccount.model_validate(item) for item in items]
            for account_id, items in associations.items()
        }
        self.bundle_roots = pq.read_table(
            bundle_dir / manifest.files["root_accounts"]
        ).to_pylist()
        self._bundle_roots_by_id = {str(row["account_id"]): row for row in self.bundle_roots}

    # ---------------------------------------------------------------- accounts

    def risk_score(self, account_id: str) -> RiskScore:
        row = self.scores.get(account_id)
        if row is None:
            raise KeyError(account_id)
        values = dict(row)
        values["eligibility_blockers"] = self.model_metadata.eligibility_blockers
        return RiskScore.model_validate(values)

    def risk_queue(
        self,
        *,
        query: str = "",
        active_only: bool = True,
        offset: int = 0,
        limit: int = 50,
    ) -> RiskQueuePage:
        rows = self._active_ranked_rows if active_only else self._ranked_rows
        needle = query.strip().casefold()
        if needle:
            rows = [row for row in rows if needle in str(row["account_id"]).casefold()]
        items = [
            RiskQueueItem(
                account_id=str(row["account_id"]),
                risk_score=row["risk_score"],
                risk_rank=row["risk_rank"],
                has_transactions=row["has_transactions"],
                model_training_mode=row.get("model_training_mode", "unknown"),
                production_eligible=row.get("production_eligible", False),
            )
            for row in rows[offset : offset + limit]
        ]
        return RiskQueuePage(total=len(rows), offset=offset, limit=limit, items=items)

    def operations_summary(self) -> OperationsSummary:
        scored_accounts = len(self.scores)
        review_fraction = self.model_metadata.metrics.top_fraction
        return OperationsSummary(
            data_origin=self.data_origin,
            scored_accounts=scored_accounts,
            active_accounts=len(self._active_ranked_rows),
            review_capacity_count=math.ceil(scored_accounts * review_fraction),
            review_capacity_fraction=review_fraction,
            model_version=self.model_metadata.model_version,
            data_version=self.score_manifest.data_version,
            feature_version=self.score_manifest.feature_version,
            feature_as_of=self.score_manifest.feature_as_of,
            model_training_mode=self.model_metadata.training_mode,
            production_eligible=self.model_metadata.production_eligible,
            eligibility_blockers=self.model_metadata.eligibility_blockers,
        )

    def evidence(self, account_id: str) -> EvidencePacket:
        bundled = self.bundle_packets.get(account_id)
        if bundled is not None:
            return bundled
        cached = self._evidence_cache.get(account_id)
        if cached is not None:
            return cached
        score = self.risk_score(account_id)
        start_time, end_time = self._observation_window()
        paths = sorted(
            [
                *self.path_engine.find_paths(
                    account_id, start_time, end_time, direction="outgoing"
                ),
                *self.path_engine.find_paths(
                    account_id, start_time, end_time, direction="incoming"
                ),
            ],
            key=lambda item: item.score,
            reverse=True,
        )
        packet = build_evidence_packet(
            score, paths[: self.path_engine.max_paths], self.features.get(account_id)
        )
        self._evidence_cache.put(account_id, packet)
        return packet

    def associations(self, account_id: str, limit: int = 20) -> list[AssociatedAccount]:
        bundled = self.bundle_associations.get(account_id)
        if bundled is not None:
            return bundled[:limit]
        packet = self.evidence(account_id)
        return rank_associated_accounts(account_id, packet.paths, limit=limit)

    def workspace(self, account_id: str, association_limit: int = 20) -> AccountWorkspace:
        return AccountWorkspace(
            account_id=account_id,
            evidence=self.evidence(account_id),
            associations=self.associations(account_id, association_limit),
        )

    def transactions(
        self,
        account_id: str,
        *,
        direction: TransactionDirectionFilter,
        channel: str | None,
        offset: int,
        limit: int,
    ) -> AccountTransactionPage:
        if account_id not in self.scores:
            raise KeyError(account_id)
        start_time, end_time = self._observation_window()
        total, channels, items = self.transaction_repository.account_transactions(
            account_id,
            start_time,
            end_time,
            direction=direction,
            channel=channel,
            offset=offset,
            limit=limit,
        )
        return AccountTransactionPage(
            account_id=account_id,
            data_origin=self.data_origin,
            total=total,
            offset=offset,
            limit=limit,
            channels=channels,
            window_start=start_time,
            window_end=end_time,
            items=items,
        )

    def _observation_window(self) -> tuple[Any, Any]:
        end_time = self.feature_manifest.as_of
        return end_time - timedelta(days=self.feature_manifest.lookback_days), end_time

    # ------------------------------------------------------------------- agent

    def agent_system_context(self) -> dict[str, Any]:
        """Version-bound, read-only knowledge packet for system explanations."""
        experiment = _read_json_object(
            self.artifact_root
            / "retrospective_experiments"
            / self.model_metadata.model_version
            / "metadata.json"
        )
        acceptance: dict[str, Any] = {}
        if self.review_workflow is not None:
            acceptance = _read_json_object(
                self.review_workflow.case_sample_dir / "report_acceptance.json"
            )
        return build_system_context(
            model_metadata=self.model_metadata,
            feature_manifest=self.feature_manifest,
            experiment=experiment,
            report_acceptance=acceptance,
        )

    # --------------------------------------------------------------- snapshots

    @property
    def graph_snapshots_available(self) -> bool:
        return self.graph_snapshot_view is not None

    def graph_snapshot_list(self) -> dict[str, Any]:
        if self.graph_snapshot_view is None:
            raise ArtifactNotReadyError("graph snapshot artifact is not configured")
        return self.graph_snapshot_view.list_payload()

    def graph_snapshot_detail(
        self,
        snapshot_id: str,
        node_limit: int = 70,
        edge_limit: int = 150,
    ) -> dict[str, Any]:
        if self.graph_snapshot_view is None:
            raise ArtifactNotReadyError("graph snapshot artifact is not configured")
        return self.graph_snapshot_view.detail_payload(
            snapshot_id, node_limit=node_limit, edge_limit=edge_limit
        )

    # ---------------------------------------------------- investigation bundle

    @property
    def investigations_available(self) -> bool:
        return self.bundle_manifest is not None

    def _require_bundle(self) -> InvestigationBundleManifest:
        if self.bundle_manifest is None:
            raise ArtifactNotReadyError("investigation bundle is not configured")
        return self.bundle_manifest

    def investigation_manifest(self) -> dict[str, Any]:
        return self._require_bundle().model_dump(mode="json")

    def investigation_roots(self, *, offset: int = 0, limit: int = 50) -> dict[str, Any]:
        manifest = self._require_bundle()
        return {
            "bundle_version": manifest.bundle_version,
            "total": len(self.bundle_roots),
            "offset": offset,
            "limit": limit,
            "items": self.bundle_roots[offset : offset + limit],
        }

    def investigation_graph(self, account_id: str) -> dict[str, Any]:
        manifest = self._require_bundle()
        packet = self.bundle_packets.get(account_id)
        root = self._bundle_roots_by_id.get(account_id)
        if packet is None or root is None:
            raise KeyError(account_id)
        return {
            "bundle_version": manifest.bundle_version,
            "account_id": account_id,
            "root": root,
            "associations": [
                item.model_dump(mode="json") for item in self.associations(account_id)
            ],
            "paths": [item.model_dump(mode="json") for item in packet.paths],
            "patterns": [item.model_dump(mode="json") for item in packet.patterns],
        }


def _read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ArtifactNotReadyError(f"expected a JSON object in {path.name}")
    return payload


def _read_json_object(path: Path) -> dict[str, Any]:
    """Read an optional JSON object; missing or malformed files yield an empty dict."""
    if not path.is_file():
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return payload if isinstance(payload, dict) else {}
