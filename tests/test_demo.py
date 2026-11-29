from pathlib import Path

from fastapi.testclient import TestClient

from fraud_graph.demo import DEMO_ACCOUNT, create_demo_app


def test_synthetic_demo_supports_the_investigation_workflow(tmp_path: Path) -> None:
    with TestClient(create_demo_app(tmp_path)) as client:
        assert client.get("/").status_code == 200
        assert client.get("/health/ready").json()["production_eligible"] is False

        queue = client.get("/v1/accounts", params={"query": DEMO_ACCOUNT}).json()
        assert queue["total"] == 1
        assert queue["items"][0]["account_id"] == DEMO_ACCOUNT
        account_url = f"/v1/accounts/{DEMO_ACCOUNT}"
        workspace = client.get(f"{account_url}/workspace").json()
        paths = workspace["evidence"]["paths"]
        assert any(len(path["steps"]) >= 2 for path in paths)
        assert all(step["transaction_id"] for path in paths for step in path["steps"])
        assert workspace["associations"]
        report = client.get(f"{account_url}/report", params={"view": "html"})
        assert report.status_code == 200
        assert DEMO_ACCOUNT in report.text

        reply = client.post(
            "/v1/agent/query",
            json={"account_id": DEMO_ACCOUNT, "question": "为什么该账户值得优先复核？"},
        ).json()
        assert reply["generation_mode"] == "deterministic_fallback"
        assert reply["verifier_passed"] is True
        path_ids = {path["path_id"] for path in paths}
        assert any(
            citation["id"] in path_ids
            for citation in reply["citations"]
            if citation["kind"] == "path"
        )

        metrics = client.post(
            "/v1/agent/query",
            json={"account_id": DEMO_ACCOUNT, "question": "当前模型的离线评估结果如何？"},
        ).json()
        assert metrics["knowledge_domain"] == "system_explanation"
        assert metrics["citations"][0]["id"] == "MODEL_EVALUATION"

        assert client.get("/v1/graph-snapshots").json()["snapshot_count"] > 1
        cases = client.get("/v1/reviews/cases").json()
        assert cases["write_enabled"] is False
        assert len(cases["items"]) == 5
