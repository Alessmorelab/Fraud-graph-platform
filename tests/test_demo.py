from pathlib import Path

from fastapi.testclient import TestClient

from fraud_graph.demo import DEMO_ACCOUNT, create_demo_app


def test_synthetic_demo_supports_the_investigation_workflow(tmp_path: Path) -> None:
    with TestClient(create_demo_app(tmp_path)) as client:
        home = client.get("/")
        assert home.status_code == 200
        assert 'id="ledger-panel"' in home.text
        assert 'id="backtest-dialog"' in home.text
        assert client.get("/assets/investigation.js").status_code == 200
        assert client.get("/assets/investigation.css").status_code == 200
        assert client.get("/health/ready").json()["production_eligible"] is False

        queue = client.get("/v1/accounts", params={"query": DEMO_ACCOUNT}).json()
        assert queue["total"] == 1
        assert queue["items"][0]["account_id"] == DEMO_ACCOUNT
        account_url = f"/v1/accounts/{DEMO_ACCOUNT}"
        summary = client.get("/v1/operations/summary").json()
        assert summary["data_origin"] == "synthetic"
        transaction_url = f"{account_url}/transactions"
        transactions = client.get(transaction_url, params={"limit": 2}).json()
        assert transactions["data_origin"] == "synthetic"
        assert transactions["total"] > len(transactions["items"]) == 2
        assert "手机银行" in transactions["channels"]
        filters = {"direction": "incoming", "channel": "手机银行", "limit": 1}
        first = client.get(transaction_url, params=filters).json()
        second = client.get(transaction_url, params={**filters, "offset": 1}).json()
        assert second["total"] == first["total"] > 1
        tx = first["items"][0]
        assert tx["direction"] == "incoming"
        assert tx["payee_account_id"] == DEMO_ACCOUNT
        assert tx["channel_type"] == "手机银行"
        assert tx["transaction_type"] == "转账"
        assert tx["is_cross_region"] is True
        assert second["items"][0]["transaction_id"] != tx["transaction_id"]
        assert client.get("/v1/accounts/unknown/transactions").status_code == 404
        assert client.get(transaction_url, params={"direction": "unexpected"}).status_code == 422

        backtest = client.get("/v1/demo/backtest").json()
        assert backtest["data_origin"] == "synthetic"
        assert backtest["data_version"] != summary["data_version"]
        assert backtest["anchor_count"] > 3
        assert all(backtest["model_metrics"][split]["positives"] for split in (
            "train", "validation", "test",
        ))
        assert backtest["rule_metrics"]["test"]["rows"] == backtest["model_metrics"]["test"]["rows"]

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
