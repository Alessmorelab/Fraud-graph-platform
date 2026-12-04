import { useEffect, useRef } from "react";
import type { AssociatedAccount, EvidencePacket, SuspiciousPath } from "../../api/types";
import { cx, Empty, ScoreBar, SectionLabel } from "../../components/ui";
import { formatInteger, formatScore, shortId } from "../../lib/format";
import {
  directionLabel,
  factDescription,
  factLabel,
  factValue,
  localizeNarrative,
  patternLabel,
  trainingModeLabel,
} from "../../lib/labels";

export interface Flash {
  kind: "fact" | "pattern";
  id: string;
  nonce: number;
}

/** Scroll a cited item into view and pulse it briefly. */
function useFlash(active: boolean, nonce: number | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) return undefined;
    element.scrollIntoView({ behavior: "smooth", block: "nearest" });
    element.classList.add("flash");
    const timer = window.setTimeout(() => element.classList.remove("flash"), 1800);
    return () => window.clearTimeout(timer);
  }, [active, nonce]);
  return ref;
}

export function RiskSummary({ packet }: { packet: EvidencePacket }) {
  const { score } = packet;
  const cells: Array<[string, string]> = [
    ["风险分数", formatScore(score.risk_score)],
    ["证据分数", formatScore(score.evidence_score)],
    ["异常分数", formatScore(score.anomaly_score)],
    ["风险排序", `#${formatInteger(score.risk_rank)}`],
    ["证据等级", packet.grade],
    ["训练模式", trainingModeLabel(score.model_training_mode)],
  ];
  return (
    <div className="summary-grid">
      {cells.map(([label, value]) => (
        <div key={label} className="summary-cell">
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}

export function EvidencePanel({ packet, flash }: { packet: EvidencePacket; flash: Flash | null }) {
  return (
    <div className="panel-stack">
      <SectionLabel>风险摘要</SectionLabel>
      <RiskSummary packet={packet} />

      <SectionLabel aside={`${packet.facts.length} 项`}>结构化证据</SectionLabel>
      {packet.facts.length ? (
        <div className="card-list">
          {packet.facts.map((fact) => (
            <FactCard key={fact.code} fact={fact} flash={flash?.kind === "fact" && flash.id === fact.code ? flash : null} />
          ))}
        </div>
      ) : (
        <Empty>当前没有可展示的结构化证据。</Empty>
      )}

      <SectionLabel aside={`${packet.patterns.length} 个`}>资金流向模式</SectionLabel>
      {packet.patterns.length ? (
        <div className="card-list">
          {packet.patterns.map((pattern) => (
            <PatternCard
              key={pattern.pattern_id}
              pattern={pattern}
              flash={flash?.kind === "pattern" && flash.id === pattern.pattern_id ? flash : null}
            />
          ))}
        </div>
      ) : (
        <Empty>未发现满足阈值的汇聚、分散、中转或互转模式。</Empty>
      )}

      <SectionLabel>局限性</SectionLabel>
      <ul className="plain-list">
        {packet.limitations.map((item) => (
          <li key={item}>{localizeNarrative(item)}</li>
        ))}
      </ul>
    </div>
  );
}

function FactCard({ fact, flash }: { fact: EvidencePacket["facts"][number]; flash: Flash | null }) {
  const ref = useFlash(flash !== null, flash?.nonce);
  return (
    <div ref={ref} className="card">
      <div className="card-head">
        <strong>{factLabel(fact.code)}</strong>
        <span className="card-value">{factValue(fact)}</span>
      </div>
      <p>{factDescription(fact)}</p>
      <small className="mono">{fact.code}</small>
    </div>
  );
}

function PatternCard({ pattern, flash }: { pattern: EvidencePacket["patterns"][number]; flash: Flash | null }) {
  const ref = useFlash(flash !== null, flash?.nonce);
  return (
    <div ref={ref} className="card">
      <div className="card-head">
        <strong>{patternLabel(pattern.pattern_type)}</strong>
        <span className="card-value">{formatScore(pattern.score)}</span>
      </div>
      <p>{pattern.description}</p>
      <small>
        {pattern.transaction_ids.length} 笔交易 · {pattern.related_account_ids.length} 个关联账户
      </small>
    </div>
  );
}

export function AssociationsPanel({
  associations,
  selectedId,
  onSelect,
}: {
  associations: AssociatedAccount[];
  selectedId: string | null;
  onSelect: (accountId: string) => void;
}) {
  if (!associations.length) return <Empty>未发现满足约束的关联账户。</Empty>;
  return (
    <div className="panel-stack">
      <SectionLabel aside="按关联分数排序">Top {associations.length} 关联账户</SectionLabel>
      <div className="card-list">
        {associations.map((item) => (
          <button
            key={item.account_id}
            type="button"
            className={cx("card card-button", selectedId === item.account_id && "selected")}
            onClick={() => onSelect(item.account_id)}
          >
            <div className="card-head">
              <strong className="mono">{item.account_id}</strong>
              <span className="card-value">{formatScore(item.association_score)}</span>
            </div>
            <ScoreBar value={item.association_score} />
            <p>
              {directionLabel(item.direction)} · {item.min_hops} 跳 · {item.transaction_ids.length} 笔证据 · 支撑{" "}
              {item.supporting_path_count} 条路径
            </p>
            <small>
              风险 {formatScore(item.associated_risk_score)} · 证据 {formatScore(item.associated_evidence_score)}
              {item.pattern_types.length ? ` · ${item.pattern_types.map(patternLabel).join(" / ")}` : ""}
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function PathsPanel({
  paths,
  activePathId,
  onSelect,
}: {
  paths: SuspiciousPath[];
  activePathId: string | null;
  onSelect: (path: SuspiciousPath) => void;
}) {
  if (!paths.length) return <Empty>未发现满足约束的资金链路。</Empty>;
  return (
    <div className="panel-stack">
      <SectionLabel aside="点击在图中聚焦">可疑资金链路</SectionLabel>
      <div className="card-list">
        {paths.map((path, index) => {
          const chain = [path.steps[0]?.payer_account_id, ...path.steps.map((step) => step.payee_account_id)].filter(
            (value): value is string => Boolean(value),
          );
          return (
            <button
              key={path.path_id}
              type="button"
              className={cx("card card-button", activePathId === path.path_id && "selected")}
              onClick={() => onSelect(path)}
            >
              <div className="card-head">
                <strong>
                  路径 {index + 1} <span className={`direction-tag direction-${path.direction}`}>{directionLabel(path.direction)}</span>
                </strong>
                <span className="card-value">{formatScore(path.score)}</span>
              </div>
              <p className="path-chain mono">
                {chain.map((id, position) => (
                  <span key={`${id}-${position}`}>
                    {position ? <i aria-hidden="true">→</i> : null}
                    {shortId(id, 10)}
                  </span>
                ))}
              </p>
              <small>
                {path.steps.length} 跳 · {path.evidence_codes.join(" / ")}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
