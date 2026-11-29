from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path

from fastapi import FastAPI
from openpyxl import Workbook

from fraud_graph.agent import AgentService
from fraud_graph.agent.providers.deepseek import DeepSeekConfig
from fraud_graph.config import AppConfig, SourceConfig, StorageConfig
from fraud_graph.data.ingest import ingest_xlsx
from fraud_graph.evidence.cases import evaluate_case_sample_reports
from fraud_graph.evidence.task3 import build_task3_artifacts
from fraud_graph.features.builder import build_account_features
from fraud_graph.graph.path_engine import PathSearchConfig
from fraud_graph.graph.snapshots import GraphSnapshotBuildConfig, build_graph_snapshots
from fraud_graph.modeling.retrospective import run_retrospective_experiment
from fraud_graph.service.app import ServiceState, create_app

DEMO_ACCOUNT = "DEMO-001"


def create_demo_app(directory: Path) -> FastAPI:
    """Run the standard investigation pipeline on generated transactions."""
    config = AppConfig(
        source=SourceConfig(
            account_workbook="accounts.xlsx",
            label_workbook="labels.xlsx",
            transaction_workbook="transactions.xlsx",
        ),
        storage=StorageConfig(
            normalized_dir=directory / "normalized",
            feature_dir=directory / "features",
            artifact_dir=directory / "artifacts",
        ),
    )
    source = directory / "source"
    source.mkdir()
    _write_workbooks(source, config.source)

    storage = config.storage
    data = ingest_xlsx(source, config)
    snapshots = build_graph_snapshots(
        storage.normalized_dir,
        storage.artifact_dir / "graph_snapshots",
        data.data_version,
        GraphSnapshotBuildConfig(),
    )
    features = build_account_features(
        storage.normalized_dir,
        storage.feature_dir,
        data.data_version,
        lookback_days=config.features.lookback_days,
    )
    experiment = run_retrospective_experiment(
        storage.normalized_dir,
        storage.feature_dir,
        storage.artifact_dir,
        features.feature_version,
        snapshots.snapshot_set_version,
        positive_labels=config.model.positive_labels,
        allow_static_labels=True,
        random_seed=config.model.random_seed,
        validation_fraction=config.model.validation_size,
        test_fraction=config.model.test_size,
        top_fraction=config.model.top_fraction,
    )
    path_config = PathSearchConfig()
    case = build_task3_artifacts(
        storage.normalized_dir,
        storage.feature_dir,
        storage.artifact_dir,
        experiment.experiment_version,
        path_config=path_config,
    )
    case_dir = storage.artifact_dir / "case_samples" / case.case_sample_version
    reports = evaluate_case_sample_reports(case_dir)
    (case_dir / "task4_acceptance.json").write_text(
        reports.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    state = ServiceState(
        storage.normalized_dir,
        storage.feature_dir,
        storage.artifact_dir,
        case.score_version,
        path_config,
        case_sample_version=case.case_sample_version,
    )
    return create_app(state, agent_service=AgentService(state, config=DeepSeekConfig(api_key=None)))


def _write_workbooks(directory: Path, config: SourceConfig) -> None:
    accounts = Workbook(write_only=True)
    account_sheet = accounts.create_sheet()
    account_sheet.append(["账户脱敏id", "是否风险账户标签", "开户时长", "地区编码", "客户类型"])
    labels = Workbook(write_only=True)
    label_sheet = labels.create_sheet()
    label_sheet.append(["账户脱敏id", "标签类型"])
    transactions = Workbook(write_only=True)
    transaction_sheet = transactions.create_sheet()
    transaction_sheet.append(["付款账户脱敏id", "收款账户脱敏id", "交易时间", "金额"])

    start = datetime(2025, 1, 1)
    for group in range(12):
        first_id = group * 6 + 1
        root, payer_a, payer_b, relay, recipient, merchant = (
            f"DEMO-{number:03d}" for number in range(first_id, first_id + 6)
        )
        for index, account in enumerate((root, payer_a, payer_b, relay, recipient, merchant)):
            account_sheet.append([account, str(int(index == 0)), 12 + group, group % 3, "对私"])
            label_sheet.append([account, "嫌疑人" if index == 0 else "其它"])

        for day in range(0, 155, 5):
            morning = start + timedelta(days=day, hours=10)
            transaction_sheet.append([payer_a, merchant, morning, 70 + group])
            transaction_sheet.append([merchant, payer_b, morning + timedelta(hours=1), 35])
            transaction_sheet.append([relay, recipient, morning + timedelta(hours=5), 55])

        # Separate inflows converge on the root, then pass through another account.
        for day in (23, 67, 111, 153):
            time = start + timedelta(days=day, hours=2)
            amount = 1_000 + group * 20
            for minute, payer, payee, value in (
                (0, payer_a, root, amount),
                (3, payer_b, root, 800),
                (10, root, relay, amount + 650),
                (20, relay, recipient, amount + 550),
            ):
                transaction_sheet.append([payer, payee, time + timedelta(minutes=minute), value])

    accounts.save(directory / config.account_workbook)
    labels.save(directory / config.label_workbook)
    transactions.save(directory / config.transaction_workbook)
