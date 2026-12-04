import type {
  AgentCitation,
  Assessment,
  AssociationDirection,
  CitationKind,
  EvidenceFact,
  PatternType,
  ReviewCaseStatus,
  TrainingMode,
  TransactionDirection,
} from "../api/types";

// The evidence pipeline emits stable English codes and narratives so reports stay
// diffable; the UI localises them here in one place.

const FACT_LABELS: Record<string, [label: string, description: string]> = {
  MODEL_RISK_SCORE: ["主模型风险分数", "主模型输出的账户风险排序分数"],
  TXN_COUNT_TOTAL: ["观察窗口交易笔数", "观察窗口内发生的交易总笔数"],
  COUNTERPARTY_COUNT_TOTAL: ["交易对手数量", "观察窗口内有资金往来的不同账户数"],
  SAME_DAY_IN_OUT_DAYS: ["同日收付活跃天数", "同一天内同时发生资金流入和流出的天数"],
  SAME_DAY_TURNOVER_RATIO_AVG: ["同日资金周转比例", "同日流入资金被流出资金覆盖的平均比例"],
  CITED_DIRECT_TRANSACTIONS: ["直接交易关系", "由源交易记录支持的一跳账户关系"],
  SUPPORTED_MULTI_HOP_PATHS: ["多跳时序资金链", "由源交易支持且时间顺序连续的多跳路径"],
  FLOW_PATTERNS: ["异常资金流向模式", "识别出的资金汇聚、分散、快速中转或双向互转模式"],
};

const NARRATIVES: Record<string, string> = {
  "Only direct transaction relationships were found; no qualifying multi-hop temporal path was established.":
    "仅发现直接交易关系，尚未形成满足约束的多跳时序资金链。",
  "No qualifying multi-hop temporal path was found in the configured window.":
    "当前观察窗口内未发现满足约束的多跳时序资金链。",
  "No transaction was observed in the configured window; no funding path can be asserted.":
    "当前观察窗口内未发现交易，因此不能认定存在资金链路。",
  "Model output is decision support and does not authorize automatic freezing.":
    "模型结果仅用于辅助研判，不构成自动止付或冻结的依据。",
  "The referenced model is not production-eligible and must not drive an operational decision.":
    "当前模型尚不具备生产决策资格，不得直接驱动业务处置。",
  "No transaction evidence.": "当前没有可核验的交易证据。",
  "No transactions.": "当前观察窗口内未发现交易。",
  "Prioritize manual case review.": "优先进入人工案例复核队列。",
  "Verify the cited transactions and related accounts against authorized internal data.":
    "结合已授权的内部数据，核验报告引用的交易和关联账户。",
  "Escalate through the bank's existing approval workflow when corroborated.":
    "取得其他证据印证后，按既有审批流程升级处置。",
  "Review behavioral anomalies and expand the observation window.":
    "复核行为异常，并视需要扩大交易观察窗口。",
  "Check additional authorized channels before escalation.": "升级处置前，通过其他已授权渠道补充核验。",
  "Treat the score as unsupported by observed transaction evidence.":
    "当前风险分数缺少已观察交易证据支持，应谨慎使用。",
  "Obtain additional transaction or channel evidence before case escalation.":
    "升级为案件前，应补充交易或其他渠道证据。",
  "Human review only.": "仅供人工复核。",
  "Review.": "建议进行人工复核。",
};

export function localizeNarrative(value: string): string {
  if (value.startsWith("Model eligibility blockers:")) return "当前模型用于离线分析和辅助人工复核。";
  return NARRATIVES[value] ?? value;
}

export const factLabel = (code: string): string => FACT_LABELS[code]?.[0] ?? code;
export const factDescription = (fact: EvidenceFact): string =>
  FACT_LABELS[fact.code]?.[1] ?? fact.description;

export function factValue(fact: EvidenceFact): string {
  if (fact.value === null || fact.value === undefined) return "—";
  const numeric = Number(fact.value);
  if (!Number.isFinite(numeric)) return String(fact.value);
  if (Number.isInteger(numeric)) return String(numeric);
  return numeric.toFixed(fact.code === "MODEL_RISK_SCORE" ? 6 : 3);
}

export const PATTERN_LABELS: Record<PatternType, string> = {
  FAN_IN: "资金汇聚",
  FAN_OUT: "资金分散",
  PASS_THROUGH: "快速中转",
  RECIPROCAL: "双向互转",
};
export const patternLabel = (type: string): string => PATTERN_LABELS[type as PatternType] ?? type;

export const DIRECTION_LABELS: Record<AssociationDirection | TransactionDirection, string> = {
  incoming: "流入",
  outgoing: "流出",
  both: "双向",
  self: "自转",
};
export const directionLabel = (value: string): string =>
  DIRECTION_LABELS[value as AssociationDirection] ?? value;

export const trainingModeLabel = (mode: TrainingMode): string =>
  ({ temporal: "时序建模", retrospective_static: "静态回溯建模", unknown: "未知" })[mode] ?? mode;

export const ASSESSMENT_LABELS: Record<Assessment, string> = {
  manual_review_recommended: "建议人工复核",
  insufficient_transaction_evidence: "交易证据不足",
  information_only: "仅供信息参考",
};

export const CITATION_KIND_LABELS: Record<CitationKind, string> = {
  fact: "事实",
  path: "路径",
  transaction: "交易",
  pattern: "模式",
  system: "系统",
};

/** The marker the agent embeds in its narrative, e.g. `[路径:P-1]`. */
export const citationMarker = (citation: AgentCitation): string =>
  `[${CITATION_KIND_LABELS[citation.kind]}:${citation.id}]`;

export function fallbackReasonLabel(reason: string | null): string {
  if (!reason || reason.includes("未启用") || reason.includes("未配置")) return "DeepSeek 当前未启用";
  if (reason.includes("引用") || reason.includes("证据")) return "AI 回答未通过证据校验";
  if (reason.includes("JSON") || reason.includes("协议") || reason.includes("格式"))
    return "AI 回答格式未通过校验";
  if (reason.includes("工具")) return "AI 工具调用未通过校验";
  return "AI 回答未通过安全校验";
}

export const REVIEW_STATUS_LABELS: Record<ReviewCaseStatus, string> = {
  awaiting_primary_reviews: "待双人主审",
  adjudication_required: "待独立仲裁",
  passed: "已通过",
  failed: "未通过",
};

export type LabelTone = "suspect" | "victim" | "other";

export function labelTone(labelType: string): LabelTone {
  if (["嫌疑人", "嫌疑账户", "涉诈账户"].includes(labelType)) return "suspect";
  if (["受害人", "受害账户"].includes(labelType)) return "victim";
  return "other";
}

export const LABEL_TONE_NAMES: Record<LabelTone, string> = {
  suspect: "涉诈账户",
  victim: "受害账户",
  other: "其他账户",
};
