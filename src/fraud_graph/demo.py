from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, FastAPI
from openpyxl import Workbook
from pydantic import BaseModel

from fraud_graph.agent import AgentService
from fraud_graph.agent.providers.deepseek import DeepSeekConfig
from fraud_graph.api import create_app
from fraud_graph.config import AppConfig, SourceConfig, StorageConfig
from fraud_graph.data.ingest import ingest_xlsx
from fraud_graph.evidence.bundle import build_investigation_bundle
from fraud_graph.evidence.cases import evaluate_case_sample_reports
from fraud_graph.features.builder import build_account_features
from fraud_graph.graph.path_engine import PathSearchConfig
from fraud_graph.graph.snapshots import GraphSnapshotBuildConfig, build_graph_snapshots
from fraud_graph.modeling.evaluation import BinaryMetrics
from fraud_graph.modeling.retrospective import run_retrospective_experiment
from fraud_graph.service.state import ServiceState
from fraud_graph.temporal.samples import TemporalSampleConfig, build_temporal_samples
from fraud_graph.temporal.trainer import train_temporal_model

DEMO_ACCOUNT = "DEMO-001"
DEMO_START = datetime(2025, 1, 1)
GROUP_COUNT = 12
ACCOUNTS_PER_GROUP = 6


class DemoBacktest(BaseModel):
    data_origin: Literal["synthetic"] = "synthetic"
    data_version: str
    sample_version: str
    model_version: str
    anchor_min: datetime
    anchor_max: datetime
    anchor_count: int
    observation_days: int
    prediction_days: int
    label_maturity_days: int
    model_metrics: dict[str, BinaryMetrics]
    rule_metrics: dict[str, BinaryMetrics]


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
    backtest = _build_demo_backtest(directory, source, config)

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
    case = build_investigation_bundle(
        storage.normalized_dir,
        storage.feature_dir,
        storage.artifact_dir,
        experiment.experiment_version,
        path_config=path_config,
    )
    case_dir = storage.artifact_dir / "case_samples" / case.case_sample_version
    reports = evaluate_case_sample_reports(case_dir)
    (case_dir / "report_acceptance.json").write_text(
        reports.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    state = ServiceState(
        storage.normalized_dir,
        storage.feature_dir,
        storage.artifact_dir,
        case.score_version,
        path_config,
        case_sample_version=case.case_sample_version,
        data_origin="synthetic",
    )
    demo_router = APIRouter(prefix="/demo", tags=["demo"])

    @demo_router.get("/backtest", response_model=DemoBacktest)
    def demo_backtest() -> DemoBacktest:
        return backtest

    return create_app(
        state,
        agent_service=AgentService(state, config=DeepSeekConfig(api_key=None)),
        extra_routers=[demo_router],
    )


def _build_demo_backtest(directory: Path, source: Path, config: AppConfig) -> DemoBacktest:
    temporal_source = directory / "temporal-source"
    temporal_source.mkdir()
    for name in (config.source.account_workbook, config.source.transaction_workbook):
        (temporal_source / name).hardlink_to(source / name)
    _write_labels(temporal_source / config.source.label_workbook, include_times=True)

    storage = config.storage
    data = ingest_xlsx(temporal_source, config)
    sample_root = storage.artifact_dir / "temporal_samples"
    samples = build_temporal_samples(
        storage.normalized_dir,
        storage.feature_dir,
        sample_root,
        data.data_version,
        TemporalSampleConfig(),
    )
    model = train_temporal_model(sample_root, storage.artifact_dir, samples.sample_version)
    return DemoBacktest(
        data_version=data.data_version,
        sample_version=samples.sample_version,
        model_version=model.model_version,
        anchor_min=samples.anchor_min,
        anchor_max=samples.anchor_max,
        anchor_count=samples.anchor_count,
        observation_days=samples.observation_days,
        prediction_days=samples.prediction_days,
        label_maturity_days=samples.label_maturity_days,
        model_metrics=model.metrics_by_split,
        rule_metrics=model.rule_metrics_by_split,
    )


def _group_accounts(group: int) -> list[str]:
    first_id = group * ACCOUNTS_PER_GROUP + 1
    return [f"DEMO-{number:03d}" for number in range(first_id, first_id + ACCOUNTS_PER_GROUP)]


def _risk_day(group: int) -> int:
    return 36 + group * 9


def _write_labels(path: Path, *, include_times: bool) -> None:
    workbook = Workbook(write_only=True)
    sheet = workbook.create_sheet()
    headers = ["账户脱敏id", "标签类型", "标签来源类别", "案件脱敏ID"]
    if include_times:
        headers.extend(["风险事件时间", "标签生效时间"])
    sheet.append(headers)
    for group in range(GROUP_COUNT):
        for index, account in enumerate(_group_accounts(group)):
            positive = index == 0
            row: list[str | date | None] = [
                account,
                "嫌疑人" if positive else "其它",
                "SYNTHETIC",
                f"DEMO-CASE-{group + 1:02d}" if positive else None,
            ]
            if include_times:
                event_at = DEMO_START + timedelta(days=_risk_day(group))
                row.extend([
                    event_at.date() if positive else None,
                    (event_at + timedelta(days=2)).date() if positive else DEMO_START.date(),
                ])
            sheet.append(row)
    workbook.save(path)


def _write_workbooks(directory: Path, config: SourceConfig) -> None:
    accounts = Workbook(write_only=True)
    account_sheet = accounts.create_sheet()
    account_sheet.append(["账户脱敏id", "是否风险账户标签", "开户时长", "地区编码", "客户类型"])
    transactions = Workbook(write_only=True)
    transaction_sheet = transactions.create_sheet()
    transaction_sheet.append([
        "付款账户脱敏id", "收款账户脱敏id", "交易时间", "金额",
        "渠道类型", "交易类型", "借贷方向", "是否跨区",
    ])

    for group in range(GROUP_COUNT):
        account_ids = _group_accounts(group)
        root, payer_a, payer_b, relay, recipient, merchant = account_ids
        regions = {account: (group + index) % 3 for index, account in enumerate(account_ids)}
        for index, account in enumerate(account_ids):
            account_sheet.append([
                account, str(int(index == 0)), 12 + group, regions[account], "对私",
            ])

        for day in range(0, 155, 5):
            morning = DEMO_START + timedelta(days=day, hours=10)
            for payer, payee, delay, amount, channel, tx_type in (
                (payer_a, merchant, 0, 70 + group, "手机银行", "消费"),
                (merchant, payer_b, 1, 35, "网上银行", "退款"),
                (relay, recipient, 5, 55, "柜面", "转账"),
            ):
                transaction_sheet.append([
                    payer, payee, morning + timedelta(hours=delay), amount,
                    channel, tx_type, "付款借记", regions[payer] != regions[payee],
                ])

        # Place a traceable pattern in the observation window before each simulated risk event.
        for day in sorted({23, 67, 111, 153, _risk_day(group) - 5}):
            time = DEMO_START + timedelta(days=day, hours=2)
            amount = 1_000 + group * 20
            for minute, payer, payee, value, channel in (
                (0, payer_a, root, amount, "手机银行"),
                (3, payer_b, root, 800, "网上银行"),
                (10, root, relay, amount + 650, "网上银行"),
                (20, relay, recipient, amount + 550, "手机银行"),
            ):
                transaction_sheet.append([
                    payer, payee, time + timedelta(minutes=minute), value,
                    channel, "转账", "付款借记", regions[payer] != regions[payee],
                ])

    accounts.save(directory / config.account_workbook)
    transactions.save(directory / config.transaction_workbook)
    _write_labels(directory / config.label_workbook, include_times=False)
