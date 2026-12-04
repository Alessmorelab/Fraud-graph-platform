import type { AccountTransaction, AssociatedAccount, PathStep } from "../../api/types";
import { Empty } from "../../components/ui";
import { formatAmount, formatDateTime, formatDuration, formatInteger, formatScore } from "../../lib/format";
import { directionLabel, patternLabel } from "../../lib/labels";
import type { FundEdge } from "./fundGraphLayout";

export type Inspection =
  | { kind: "transaction"; transaction: AccountTransaction | PathStep }
  | { kind: "pair"; edge: FundEdge }
  | { kind: "node"; accountId: string; association: AssociatedAccount | undefined; isRoot: boolean }
  | null;

function isLedgerItem(value: AccountTransaction | PathStep): value is AccountTransaction {
  return "direction" in value;
}

export function Inspector({
  inspection,
  onInspectStep,
  onOpenAccount,
}: {
  inspection: Inspection;
  onInspectStep: (step: PathStep) => void;
  onOpenAccount: (accountId: string) => void;
}) {
  if (!inspection) {
    return (
      <aside className="inspector" aria-live="polite">
        <Empty>点击图中的账户或资金边、或流水中的一笔交易，查看明细。</Empty>
      </aside>
    );
  }

  if (inspection.kind === "transaction") {
    const item = inspection.transaction;
    const meta: string[] = [];
    if (isLedgerItem(item)) {
      if (item.channel_type) meta.push(item.channel_type);
      if (item.transaction_type) meta.push(item.transaction_type);
      if (item.debit_credit_direction) meta.push(item.debit_credit_direction);
      if (item.is_cross_region !== null) meta.push(item.is_cross_region ? "跨区" : "同区");
    } else {
      if (item.gap_seconds !== null) meta.push(`距上一跳 ${formatDuration(item.gap_seconds)}`);
      if (item.amount_ratio_to_previous !== null)
        meta.push(`金额为上一跳的 ${(item.amount_ratio_to_previous * 100).toFixed(0)}%`);
    }
    return (
      <aside className="inspector" aria-live="polite">
        <div className="inspector-main">
          <span className="inspector-flow mono">
            {item.payer_account_id} → {item.payee_account_id}
          </span>
          <strong className="inspector-amount">¥{formatAmount(item.amount)}</strong>
          <span>{formatDateTime(item.event_time_utc)}</span>
        </div>
        <div className="inspector-meta">
          <code>{item.transaction_id}</code>
          {meta.length ? <span>{meta.join(" · ")}</span> : null}
        </div>
      </aside>
    );
  }

  if (inspection.kind === "pair") {
    const { edge } = inspection;
    return (
      <aside className="inspector" aria-live="polite">
        <div className="inspector-main">
          <span className="inspector-flow mono">
            {edge.payer} → {edge.payee}
          </span>
          <strong className="inspector-amount">¥{formatAmount(edge.totalAmount)}</strong>
          <span>
            {edge.steps.length} 笔交易 · 支撑 {edge.pathIds.length} 条路径 · {directionLabel(edge.direction)}
          </span>
        </div>
        <ul className="inspector-steps">
          {edge.steps.slice(0, 6).map((step) => (
            <li key={step.transaction_id}>
              <button type="button" className="link-button" onClick={() => onInspectStep(step)}>
                {formatDateTime(step.event_time_utc)}
              </button>
              <span className="numeric">¥{formatAmount(step.amount)}</span>
              <code>{step.transaction_id}</code>
            </li>
          ))}
          {edge.steps.length > 6 ? <li className="muted">另有 {edge.steps.length - 6} 笔，见交易流水</li> : null}
        </ul>
      </aside>
    );
  }

  const { accountId, association, isRoot } = inspection;
  return (
    <aside className="inspector" aria-live="polite">
      <div className="inspector-main">
        <span className="inspector-flow mono">{accountId}</span>
        {association ? (
          <span>
            关联分数 <strong>{formatScore(association.association_score)}</strong> · {directionLabel(association.direction)} ·{" "}
            {association.min_hops} 跳 · {formatInteger(association.transaction_ids.length)} 笔证据
            {association.pattern_types.length
              ? ` · ${association.pattern_types.map(patternLabel).join(" / ")}`
              : ""}
          </span>
        ) : (
          <span>{isRoot ? "当前研判账户" : "链路中的中间账户"}</span>
        )}
        {!isRoot ? (
          <button type="button" className="command-button command-small" onClick={() => onOpenAccount(accountId)}>
            以该账户为中心研判
          </button>
        ) : null}
      </div>
    </aside>
  );
}
