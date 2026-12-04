"""System knowledge the investigation agent may cite when explaining the platform.

Everything here is derived from versioned artifacts (model metadata, feature
manifest, experiment metadata, report acceptance) so that "system explanation"
answers stay bound to the exact model the analyst is looking at.
"""

from __future__ import annotations

from typing import Any

from fraud_graph.evidence.presentation import blocker_label
from fraud_graph.features.builder import FeatureManifest
from fraud_graph.modeling.risk_model import ModelMetadata

FEATURE_GROUP_LABELS = {
    "behavior": "交易行为特征",
    "graph": "图结构特征",
    "temporal_change": "快照变化特征",
    "unsupervised": "多粒度无监督异常分数",
    "profile_static_only": "账户画像字段",
}

BLOCKER_EXPLANATIONS = {
    "LABEL_TIME_MISSING": "风险标签没有发生时间，无法按标签发生前后构造严格时序训练集。",
    "RETROSPECTIVE_STATIC_TARGET": "当前目标是全观察期静态回溯标签，只适合离线比较。",
    "TRANSDUCTIVE_GRAPH_EVALUATION": "图特征由完整观察图构造，测试节点的连接关系可能参与图统计。",
    "MODEL_APPROVAL_REQUIRED": "模型尚未经过内部模型风险管理和上线审批。",
    "ACTIVE_POSITIVES_TOO_FEW": "有交易行为的确认风险账户过少，资金证据能力评估不稳定。",
    "PROFILE_SHORTCUT_DEPENDENCY": "静态画像字段区分度较强，主模型可能部分依赖画像捷径。",
    "NON_TEMPORAL_DIAGNOSTIC_EVALUATION": "当前评估不是严格的按时间外推验证。",
    "REFERENCE_MODEL_NOT_APPROVED": "参考模型尚未经过生产审批。",
}

BASELINE_KEYS = frozenset(
    {
        "evidence_model",
        "behavior_baseline",
        "profile_baseline",
        "behavior_profile_baseline",
        "rule_baseline",
        "unsupervised_ensemble",
    }
)

SCORING_RULES = [
    "没有一个固定风险分数阈值可以自动确认涉诈。",
    "risk_score 是主模型输出，用于全量账户风险排序。",
    "evidence_score 来自不含画像字段的资金证据模型，用于观察资金与图特征支持度。",
    "anomaly_score 是无监督异常程度，不使用风险标签，不等于涉诈概率。",
    "Top 5% 是人工复核容量口径，不是涉诈判定线。",
    "active_only 仅筛选观察窗口内有交易的账户，不改变模型分数。",
    "历史风险标签是已确认结果，模型风险分数是预测，两者不能混同。",
]

REPORT_REQUIREMENTS = [
    "输出风险摘要。",
    "至少呈现两类证据。",
    "解释关键交易边或可疑路径。",
    "提供可核验的证据清单、局限性和辅助处置建议。",
    "保留报告生成模板及证据字段定义。",
    "评估报告可读性和结构化结果一致性。",
]


def _citation(identifier: str, label: str) -> dict[str, str]:
    return {"kind": "system", "id": identifier, "label": label}


def build_system_context(
    *,
    model_metadata: ModelMetadata,
    feature_manifest: FeatureManifest,
    experiment: dict[str, Any],
    report_acceptance: dict[str, Any],
) -> dict[str, Any]:
    feature_groups = experiment.get("feature_groups")
    if not isinstance(feature_groups, dict):
        feature_groups = {
            "behavior": feature_manifest.behavior_features,
            "profile_static_only": feature_manifest.profile_features,
        }
    feature_group_summary = [
        {
            "code": code,
            "name": FEATURE_GROUP_LABELS.get(code, code),
            "count": len(columns),
            "features": columns,
        }
        for code, columns in feature_groups.items()
        if isinstance(columns, list)
    ]

    online_blockers = [
        {
            "code": code,
            "name": blocker_label(code),
            "meaning": BLOCKER_EXPLANATIONS.get(code, "当前版本记录的生产资格限制。"),
        }
        for code in model_metadata.eligibility_blockers
    ]

    test_metrics = experiment.get("test_metrics", {})
    if not isinstance(test_metrics, dict):
        test_metrics = {}
    selected_metrics = test_metrics.get("selected_model")
    if not isinstance(selected_metrics, dict):
        selected_metrics = model_metadata.metrics.model_dump(mode="json")
    baseline_metrics = {
        key: value
        for key, value in test_metrics.items()
        if key in BASELINE_KEYS and isinstance(value, dict)
    }
    diagnostics = experiment.get("population_diagnostics", {})
    active_positive_rows = (
        diagnostics.get("active_positive_rows") if isinstance(diagnostics, dict) else None
    )

    acceptance: dict[str, Any] = {}
    if report_acceptance:
        structured = report_acceptance.get("structured_evaluation", {})
        if not isinstance(structured, dict):
            structured = {}
        acceptance = {
            "passed": report_acceptance.get("acceptance_passed", False),
            "report_count": report_acceptance.get("expected_report_count", 0),
            "consistency_rate": structured.get("consistency_rate"),
            "evidence_requirement_rate": structured.get("evidence_requirement_rate"),
            "completeness_rate": structured.get("completeness_rate"),
            "exact_render_match_rate": report_acceptance.get("exact_render_match_rate"),
            "case_sample_version": report_acceptance.get("case_sample_version"),
        }

    return {
        "model_methodology": {
            "citation": _citation("MODEL_CARD", "模型卡与特征清单"),
            "model_version": model_metadata.model_version,
            "feature_version": feature_manifest.feature_version,
            "data_version": model_metadata.data_version,
            "selected_model": experiment.get("selected_candidate", "hybrid_profile_logistic"),
            "evidence_model": experiment.get(
                "evidence_candidate", "hybrid_hist_gradient_boosting"
            ),
            "training_mode": model_metadata.training_mode,
            "class_balance": (
                "带类别平衡的逻辑回归：通过提高少数风险样本在损失函数中的权重，"
                "减轻类别极不平衡造成的多数类偏置。"
            ),
            "feature_count": sum(item["count"] for item in feature_group_summary),
            "feature_groups": feature_group_summary,
            "combination_method": (
                "各特征作为独立输入列，经预处理后由模型学习权重；不是先在组内直接相加。"
            ),
        },
        "risk_scoring_policy": {
            "citation": _citation("RISK_SCORING_POLICY", "风险评分与上线边界"),
            "summary": (
                "上线阻断项记录当前模型进入生产审批前需要解决的条件。"
                "当前模型用于离线分析和辅助人工复核。"
            ),
            "rules": SCORING_RULES,
            "online_blockers": online_blockers,
            "production_eligible": model_metadata.production_eligible,
        },
        "model_evaluation": {
            "citation": _citation("MODEL_EVALUATION", "模型评估结果"),
            "evaluation_scheme": model_metadata.evaluation_scheme,
            "test_metrics": selected_metrics,
            "baseline_metrics": baseline_metrics,
            "test_positive_count": selected_metrics.get("positives"),
            "active_positive_count": active_positive_rows,
            "production_eligible": model_metadata.production_eligible,
            "online_blockers": online_blockers,
        },
        "report_requirements": {
            "citation": _citation("REPORT_REQUIREMENTS", "研判报告与证据校验"),
            "requirements": REPORT_REQUIREMENTS,
            "acceptance": acceptance,
            "agent_role": "Agent 依据证据包辅助解读，正式复核以确定性报告和源交易记录为准。",
        },
    }
