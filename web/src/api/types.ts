// Mirrors the Pydantic models in src/fraud_graph/domain.py and the router payloads.

export type DataOrigin = "source" | "synthetic";
export type TrainingMode = "temporal" | "retrospective_static" | "unknown";
export type PathDirection = "incoming" | "outgoing";
export type AssociationDirection = "incoming" | "outgoing" | "both";
export type TransactionDirection = "incoming" | "outgoing" | "self";
export type TransactionDirectionFilter = "all" | TransactionDirection;
export type PatternType = "FAN_IN" | "FAN_OUT" | "PASS_THROUGH" | "RECIPROCAL";
export type EvidenceGrade = "A" | "B" | "C";
/** Decimal fields are serialised as strings by Pydantic. */
export type DecimalValue = string | number;

export interface OperationsSummary {
  data_origin: DataOrigin;
  scored_accounts: number;
  active_accounts: number;
  review_capacity_count: number;
  review_capacity_fraction: number;
  model_version: string;
  data_version: string;
  feature_version: string;
  feature_as_of: string;
  model_training_mode: TrainingMode;
  production_eligible: boolean;
  eligibility_blockers: string[];
}

export interface RiskQueueItem {
  account_id: string;
  risk_score: number;
  risk_rank: number;
  has_transactions: boolean;
  model_training_mode: TrainingMode;
  production_eligible: boolean;
}

export interface Page<T> {
  total: number;
  offset: number;
  limit: number;
  items: T[];
}

export interface RiskScore {
  account_id: string;
  risk_score: number;
  risk_rank: number;
  model_version: string;
  data_version: string;
  feature_as_of: string;
  has_transactions: boolean;
  model_training_mode: TrainingMode;
  model_feature_set: string;
  production_eligible: boolean;
  eligibility_blockers: string[];
  evidence_score: number | null;
  anomaly_score: number | null;
}

export interface EvidenceFact {
  code: string;
  description: string;
  value: number | string | null;
  transaction_ids: string[];
}

export interface PathStep {
  transaction_id: string;
  payer_account_id: string;
  payee_account_id: string;
  event_time_utc: string;
  amount: DecimalValue;
  gap_seconds: number | null;
  amount_ratio_to_previous: number | null;
}

export interface SuspiciousPath {
  path_id: string;
  root_account_id: string;
  direction: PathDirection;
  score: number;
  steps: PathStep[];
  evidence_codes: string[];
}

export interface FlowPattern {
  pattern_id: string;
  pattern_type: PatternType;
  root_account_id: string;
  score: number;
  transaction_ids: string[];
  related_account_ids: string[];
  event_time_start: string;
  event_time_end: string;
  description: string;
}

export interface EvidencePacket {
  account_id: string;
  generated_at: string;
  score: RiskScore;
  grade: EvidenceGrade;
  facts: EvidenceFact[];
  paths: SuspiciousPath[];
  patterns: FlowPattern[];
  limitations: string[];
  recommended_actions: string[];
}

export interface AssociatedAccount {
  root_account_id: string;
  account_id: string;
  association_score: number;
  direction: AssociationDirection;
  min_hops: number;
  transaction_ids: string[];
  path_ids: string[];
  evidence_codes: string[];
  supporting_path_count: number;
  associated_risk_score: number | null;
  associated_evidence_score: number | null;
  pattern_types: PatternType[];
}

export interface AccountWorkspace {
  account_id: string;
  evidence: EvidencePacket;
  associations: AssociatedAccount[];
}

export interface AccountTransaction {
  transaction_id: string;
  payer_account_id: string;
  payee_account_id: string;
  event_time_utc: string;
  amount: DecimalValue;
  direction: TransactionDirection;
  counterparty_id: string;
  channel_type: string | null;
  transaction_type: string | null;
  debit_credit_direction: string | null;
  is_cross_region: boolean | null;
}

export interface AccountTransactionPage extends Page<AccountTransaction> {
  account_id: string;
  data_origin: DataOrigin;
  channels: string[];
  window_start: string;
  window_end: string;
}

// ------------------------------------------------------------------ agent

export type KnowledgeDomain = "account_investigation" | "system_explanation";
export type CitationKind = "fact" | "path" | "transaction" | "pattern" | "system";
export type Assessment =
  | "manual_review_recommended"
  | "insufficient_transaction_evidence"
  | "information_only";

export interface AgentCitation {
  kind: CitationKind;
  id: string;
  label: string;
}

export interface AgentToolTrace {
  tool: string;
  status: "ok" | "rejected" | "error";
  result_count: number;
  detail: string | null;
}

export interface AgentResponse {
  account_id: string;
  knowledge_domain: KnowledgeDomain;
  answer: string;
  assessment: Assessment;
  key_findings: string[];
  citations: AgentCitation[];
  tool_trace: AgentToolTrace[];
  limitations: string[];
  recommended_actions: string[];
  evidence_packet_sha256: string;
  model_version: string;
  data_version: string;
  production_eligible: boolean;
  verifier_passed: boolean;
  generation_mode: "deepseek" | "deterministic_fallback";
  provider_model: string | null;
  citation_repair_applied: boolean;
  generated_at: string;
  fallback_reason: string | null;
}

export type AgentModel = "deepseek-v4-flash" | "deepseek-v4-pro";

export interface AgentSessionStatus {
  active: boolean;
  model: string | null;
  expires_at: string | null;
  storage: "server_memory";
}

// -------------------------------------------------------------- snapshots

export interface SnapshotRecord {
  snapshot_id: string;
  anchor_at: string;
  window_start: string;
  event_count: number;
  active_node_count: number;
  directed_edge_count: number;
  total_amount: DecimalValue;
  weak_component_count: number;
  largest_component_size: number;
  active_suspect_count: number;
  active_victim_count: number;
}

export interface SnapshotManifest {
  snapshot_set_version: string;
  snapshot_count: number;
  observation_days: number;
  anchor_step_days: number;
  snapshots: SnapshotRecord[];
}

export interface SnapshotNode {
  account_id: string;
  label_type: string;
  in_transaction_count: number;
  out_transaction_count: number;
  in_amount_abs_sum: DecimalValue;
  out_amount_abs_sum: DecimalValue;
  net_flow_amount: DecimalValue;
}

export interface SnapshotEdge {
  payer_account_id: string;
  payee_account_id: string;
  transaction_count: number;
  amount_abs_sum: DecimalValue;
  first_event_utc: string;
  last_event_utc: string;
}

export interface SnapshotDetail {
  snapshot_set_version: string;
  snapshot: SnapshotRecord;
  sample: { node_limit: number; edge_limit: number; node_count: number; edge_count: number };
  nodes: SnapshotNode[];
  edges: SnapshotEdge[];
}

// ---------------------------------------------------------------- reviews

export type ReviewCaseStatus =
  | "awaiting_primary_reviews"
  | "adjudication_required"
  | "passed"
  | "failed";

export interface ReviewCaseSummary {
  case_id: string;
  account_id: string;
  packet_sha256: string;
  grade: EvidenceGrade;
  risk_score: number;
  risk_rank: number;
  path_count: number;
  max_hops: number;
  status: ReviewCaseStatus;
  primary_reviewer_count: number;
}

export interface ReviewCaseQueue {
  case_sample_version: string;
  write_enabled: boolean;
  items: ReviewCaseSummary[];
}

export interface ReviewCaseDetail {
  case_sample_version: string;
  case_id: string;
  account_id: string;
  packet_sha256: string;
  status: ReviewCaseStatus;
  primary_reviewer_count: number;
  packet: EvidencePacket;
}

export interface ReviewAcceptance {
  human_reviews: number;
  resolved_cases: number;
  required_case_count: number;
  case_pass_rate: number | null;
}

// ------------------------------------------------------------------- demo

export interface BinaryMetrics {
  rows: number;
  positives: number;
  pr_auc: number | null;
  recall_at_top_fraction: number | null;
}

export type Split = "train" | "validation" | "test";

export interface DemoBacktest {
  data_origin: "synthetic";
  data_version: string;
  sample_version: string;
  model_version: string;
  anchor_min: string;
  anchor_max: string;
  anchor_count: number;
  observation_days: number;
  prediction_days: number;
  label_maturity_days: number;
  model_metrics: Record<Split, BinaryMetrics>;
  rule_metrics: Record<Split, BinaryMetrics>;
}
