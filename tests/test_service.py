from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient

from fraud_graph.api import create_app
from fraud_graph.domain import (
    AccountWorkspace,
    EvidenceGrade,
    EvidencePacket,
    OperationsSummary,
    RiskQueueItem,
    RiskQueuePage,
    RiskScore,
)


class FakeMetadata:
    model_version = "m1"
    production_eligible = False
    eligibility_blockers = ["NOT_APPROVED"]


class FakeManifest:
    data_version = "d1"
    feature_version = "f1"


class FakeState:
    model_metadata = FakeMetadata()
    score_manifest = FakeManifest()
    graph_snapshots_available = True

    def risk_score(self, account_id: str) -> RiskScore:
        if account_id != "1":
            raise KeyError(account_id)
        return RiskScore(
            account_id="1",
            risk_score=0.8,
            risk_rank=2,
            model_version="m1",
            data_version="d1",
            feature_as_of=datetime(2025, 1, 1, tzinfo=UTC),
            has_transactions=False,
        )

    def evidence(self, account_id: str) -> EvidencePacket:
        score = self.risk_score(account_id)
        return EvidencePacket(
            account_id=account_id,
            generated_at=datetime.now(UTC),
            score=score,
            grade=EvidenceGrade.C,
            facts=[],
            paths=[],
            limitations=["No transactions."],
            recommended_actions=["Review."],
        )

    def operations_summary(self) -> OperationsSummary:
        return OperationsSummary(
            scored_accounts=1,
            active_accounts=0,
            review_capacity_count=1,
            review_capacity_fraction=0.05,
            model_version="m1",
            data_version="d1",
            feature_version="f1",
            feature_as_of=datetime(2025, 1, 1, tzinfo=UTC),
            model_training_mode="retrospective_static",
            production_eligible=False,
            eligibility_blockers=["NOT_APPROVED"],
        )

    def risk_queue(
        self,
        *,
        query: str = "",
        active_only: bool = True,
        offset: int = 0,
        limit: int = 50,
    ) -> RiskQueuePage:
        item = RiskQueueItem(
            account_id="1",
            risk_score=0.8,
            risk_rank=2,
            has_transactions=False,
            model_training_mode="retrospective_static",
            production_eligible=False,
        )
        items = [] if active_only or (query and query not in "1") else [item]
        return RiskQueuePage(total=len(items), offset=offset, limit=limit, items=items)

    def workspace(self, account_id: str, association_limit: int = 20) -> AccountWorkspace:
        return AccountWorkspace(
            account_id=account_id,
            evidence=self.evidence(account_id),
            associations=[],
        )

    def graph_snapshot_list(self) -> dict[str, object]:
        return {
            "snapshot_set_version": "gs1",
            "snapshot_count": 1,
            "observation_days": 28,
            "anchor_step_days": 7,
            "snapshots": [
                {
                    "snapshot_id": "s001",
                    "anchor_at": "2025-01-29T00:00:00Z",
                    "window_start": "2025-01-01T00:00:00Z",
                    "active_node_count": 2,
                    "directed_edge_count": 1,
                    "event_count": 1,
                    "total_amount": "100.00",
                }
            ],
        }

    def graph_snapshot_detail(
        self,
        snapshot_id: str,
        node_limit: int = 70,
        edge_limit: int = 150,
    ) -> dict[str, object]:
        if snapshot_id != "s001":
            raise KeyError(snapshot_id)
        return {
            "snapshot_set_version": "gs1",
            "snapshot": {"snapshot_id": snapshot_id},
            "sample": {
                "node_limit": node_limit,
                "edge_limit": edge_limit,
                "node_count": 2,
                "edge_count": 1,
            },
            "nodes": [{"account_id": "1"}, {"account_id": "2"}],
            "edges": [{"payer_account_id": "1", "payee_account_id": "2"}],
        }


def test_risk_endpoint_and_request_id(tmp_path: Path) -> None:
    client = _client(tmp_path)
    response = client.get("/api/v1/accounts/1/risk", headers={"x-request-id": "request-1"})

    assert response.status_code == 200
    assert response.json()["risk_score"] == 0.8
    assert response.headers["x-request-id"] == "request-1"
    assert client.get("/api/v1/accounts/missing/risk").status_code == 404


def _client(web_dist: Path | None = None) -> TestClient:
    return TestClient(create_app(FakeState(), web_dist=web_dist))  # type: ignore[arg-type]


def test_operations_endpoints_and_reports(tmp_path: Path) -> None:
    client = _client(tmp_path / "missing-build")

    summary = client.get("/api/v1/operations/summary")
    assert summary.status_code == 200
    assert summary.json()["production_eligible"] is False

    queue = client.get("/api/v1/accounts", params={"active_only": False})
    assert queue.status_code == 200
    assert queue.json()["items"][0]["account_id"] == "1"

    workspace = client.get("/api/v1/accounts/1/workspace")
    assert workspace.status_code == 200
    assert workspace.json()["evidence"]["score"]["risk_score"] == 0.8
    assert client.get("/api/v1/accounts/missing/workspace").status_code == 404

    markdown_report = client.get("/api/v1/accounts/1/report")
    assert markdown_report.status_code == 200
    assert markdown_report.headers["content-type"].startswith("text/markdown")
    assert "No transactions." in markdown_report.text
    assert "Review." in markdown_report.text
    html_report = client.get("/api/v1/accounts/1/report", params={"view": "html"})
    assert html_report.status_code == 200
    assert html_report.headers["content-type"].startswith("text/html")
    assert 'class="report-page"' in html_report.text
    assert "账户 1 研判报告" in html_report.text
    assert "当前观察窗口内未发现交易。" in html_report.text
    assert "建议进行人工复核。" in html_report.text
    assert "/static/report.css?v=report-reader-2" in html_report.text
    assert client.get("/static/report.css").status_code == 200

    capabilities = client.get("/api/v1/capabilities")
    assert capabilities.status_code == 200
    statuses = {item["key"]: item["status"] for item in capabilities.json()}
    assert statuses["risk_queue"] == "available"
    assert statuses["manual_review"] == "contract_ready"
    assert statuses["graph_snapshots"] == "available"
    assert statuses["investigation_bundle"] == "contract_ready"
    assert statuses["iam"] == "upstream_required"

    assert client.get("/api/docs").status_code == 200
    assert client.get("/api/openapi.json").json()["info"]["title"] == "TraceGraph API"


def test_unconfigured_artifacts_return_service_unavailable(tmp_path: Path) -> None:
    client = _client(tmp_path)
    reviews = client.get("/api/v1/reviews/cases")
    assert reviews.status_code == 503
    assert reviews.json()["detail"] == "review case package is not configured"


def test_security_headers_and_untrusted_request_ids(tmp_path: Path) -> None:
    client = _client(tmp_path)
    untrusted = "<script>alert(1)</script>"
    response = client.get("/api/v1/accounts/1/risk", headers={"x-request-id": untrusted})
    assert response.status_code == 200
    assert response.headers["x-request-id"] != untrusted
    assert len(response.headers["x-request-id"]) == 32
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["server-timing"].startswith("app;dur=")


def test_frontend_build_is_served_with_client_side_routing(tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>TraceGraph</title>", encoding="utf-8")
    (dist / "assets" / "index-abc123.js").write_text("console.log(1)", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg/>", encoding="utf-8")
    client = _client(dist)

    for route in ("/", "/snapshots", "/reviews", "/accounts/DEMO-001"):
        page = client.get(route)
        assert page.status_code == 200, route
        assert "<title>TraceGraph</title>" in page.text
        assert page.headers["cache-control"] == "no-cache"

    bundle = client.get("/assets/index-abc123.js")
    assert bundle.status_code == 200
    assert "immutable" in bundle.headers["cache-control"]
    assert client.get("/favicon.svg").status_code == 200
    assert client.get("/assets/index-old.js").status_code == 404
    assert client.get("/../pyproject.toml").status_code == 404
    assert client.get("/api/v1/unknown").status_code == 404
    assert client.get("/api/v1/unknown").headers["content-type"].startswith("application/json")


def test_missing_frontend_build_explains_how_to_build(tmp_path: Path) -> None:
    page = _client(tmp_path / "missing").get("/")
    assert page.status_code == 200
    assert "npm run build" in page.text
    assert 'href="/api/docs"' in page.text


def test_graph_snapshot_endpoints(tmp_path: Path) -> None:
    client = _client(tmp_path)

    listing = client.get("/api/v1/graph-snapshots")
    assert listing.status_code == 200
    assert listing.json()["snapshot_count"] == 1
    assert listing.json()["snapshots"][0]["snapshot_id"] == "s001"

    detail = client.get(
        "/api/v1/graph-snapshots/s001",
        params={"node_limit": 40, "edge_limit": 80},
    )
    assert detail.status_code == 200
    assert detail.json()["sample"]["node_limit"] == 40
    assert detail.json()["sample"]["edge_limit"] == 80
    assert client.get("/api/v1/graph-snapshots/missing").status_code == 404
