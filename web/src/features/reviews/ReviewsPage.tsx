import { useEffect } from "react";
import { api, caseReportUrl, reviewTemplateUrl } from "../../api/client";
import type { EvidencePacket, ReviewCaseDetail, ReviewCaseQueue } from "../../api/types";
import { CopyIcon, DownloadIcon, ExternalIcon, RefreshIcon } from "../../components/icons";
import { useToast } from "../../components/Toast";
import { cx, Empty, ErrorNotice, IconButton, MetricBand, SectionLabel, Skeleton } from "../../components/ui";
import { useQuery } from "../../hooks/useQuery";
import { formatAmount, formatDateTime, formatInteger, formatPercent, formatScore, shortHash } from "../../lib/format";
import {
  directionLabel,
  factDescription,
  factLabel,
  factValue,
  localizeNarrative,
  patternLabel,
  REVIEW_STATUS_LABELS,
} from "../../lib/labels";
import { casePath, navigate } from "../../router";
import { RiskSummary } from "../workbench/EvidencePanels";

const TEMPLATES = [
  ["primary-reviewer-1.json", "主审模板 1"],
  ["primary-reviewer-2.json", "主审模板 2"],
  ["adjudicator.json", "仲裁模板"],
] as const;

export function ReviewsPage({ caseId }: { caseId: string | null }) {
  const queue = useQuery("review-cases", api.reviewCases);
  const status = useQuery("review-status", api.reviewStatus);
  const firstCase = queue.data?.items[0]?.case_id;

  useEffect(() => {
    if (!caseId && firstCase) navigate(casePath(firstCase), { replace: true });
  }, [caseId, firstCase]);

  if (queue.error) {
    return (
      <main className="page page-padded">
        <ErrorNotice error={queue.error} onRetry={queue.reload} />
        <p className="muted">
          使用 <code>fraud-graph serve --case-sample-version …</code> 加载案例包后，复核工作台才会出现案例。
        </p>
      </main>
    );
  }

  const acceptance = status.data;
  return (
    <main className="page reviews-page">
      <MetricBand
        label="复核摘要"
        metrics={[
          {
            label: "案例包版本",
            value: queue.data ? <span className="mono">{queue.data.case_sample_version}</span> : "—",
            wide: true,
          },
          { label: "人工复核", value: acceptance ? formatInteger(acceptance.human_reviews) : "—" },
          {
            label: "已解决案例",
            value: acceptance ? `${acceptance.resolved_cases} / ${acceptance.required_case_count}` : "—",
          },
          {
            label: "严格通过率",
            value: acceptance ? (acceptance.case_pass_rate === null ? "待复核" : formatPercent(acceptance.case_pass_rate)) : "—",
          },
          { label: "提交通道", value: queue.data ? (queue.data.write_enabled ? "受控开放" : "只读") : "—" },
        ]}
      />
      <div className="reviews-grid">
        <CaseQueue
          queue={queue.data}
          selected={caseId}
          onRefresh={() => {
            queue.reload();
            status.reload();
          }}
        />
        {caseId ? (
          <CaseWorkspace key={caseId} caseId={caseId} />
        ) : (
          <section className="pane span-2">
            <Skeleton rows={6} />
          </section>
        )}
      </div>
    </main>
  );
}

function CaseQueue({
  queue,
  selected,
  onRefresh,
}: {
  queue: ReviewCaseQueue | undefined;
  selected: string | null;
  onRefresh: () => void;
}) {
  return (
    <aside className="pane queue-pane" aria-label="待复核案例">
      <div className="pane-heading">
        <div>
          <h2>验收案例</h2>
          <span className="muted">{queue ? `${queue.items.length} 个` : "加载中"}</span>
        </div>
        <IconButton label="刷新" onClick={onRefresh}>
          <RefreshIcon />
        </IconButton>
      </div>
      <div className="queue-list">
        {!queue ? (
          <Skeleton rows={5} />
        ) : (
          queue.items.map((item) => (
            <button
              key={item.case_id}
              type="button"
              className={cx("case-row", item.case_id === selected && "active")}
              onClick={() => navigate(casePath(item.case_id))}
            >
              <span>
                <strong>{item.case_id}</strong>
                <small className="mono">
                  {item.account_id} · 风险 {formatScore(item.risk_score)} · {item.path_count} 条路径
                </small>
              </span>
              <span className={`status-tag status-${item.status}`}>{REVIEW_STATUS_LABELS[item.status]}</span>
            </button>
          ))
        )}
      </div>
    </aside>
  );
}

function CaseWorkspace({ caseId }: { caseId: string }) {
  const detail = useQuery(`review-case:${caseId}`, (signal) => api.reviewCase(caseId, signal));
  if (detail.error) {
    return (
      <section className="pane span-2">
        <ErrorNotice error={detail.error} onRetry={detail.reload} />
      </section>
    );
  }
  if (!detail.data) {
    return (
      <section className="pane span-2">
        <Skeleton rows={8} />
      </section>
    );
  }
  return (
    <>
      <CaseEvidence detail={detail.data} />
      <CaseControl detail={detail.data} />
    </>
  );
}

function CaseEvidence({ detail }: { detail: ReviewCaseDetail }) {
  const { packet } = detail;
  return (
    <section className="pane case-evidence" aria-label="案例证据">
      <div className="investigation-toolbar">
        <div className="account-title">
          <span className="eyebrow">当前案例</span>
          <strong>{detail.case_id}</strong>
          <span className="badge mono">账户 {detail.account_id}</span>
          <span className="badge">证据 {packet.grade} 级</span>
        </div>
      </div>
      <div className="pane-body panel-stack">
        <RiskSummary packet={packet} />

        <SectionLabel aside={`${packet.facts.length} 项`}>结构化证据</SectionLabel>
        <div className="card-grid">
          {packet.facts.map((fact) => (
            <div key={fact.code} className="card">
              <div className="card-head">
                <strong>{factLabel(fact.code)}</strong>
                <span className="card-value">{factValue(fact)}</span>
              </div>
              <p>{factDescription(fact)}</p>
              <small className="mono">
                {fact.code}
                {fact.transaction_ids.length ? ` · ${fact.transaction_ids.join(" · ")}` : ""}
              </small>
            </div>
          ))}
        </div>

        <SectionLabel aside={`${packet.paths.length} 条`}>资金链路</SectionLabel>
        <CasePaths packet={packet} />

        <SectionLabel aside={`${packet.patterns.length} 个`}>资金流向模式</SectionLabel>
        {packet.patterns.length ? (
          <div className="card-grid">
            {packet.patterns.map((pattern) => (
              <div key={pattern.pattern_id} className="card">
                <div className="card-head">
                  <strong>{patternLabel(pattern.pattern_type)}</strong>
                  <span className="card-value">{formatScore(pattern.score)}</span>
                </div>
                <p>{pattern.description}</p>
                <small>
                  {pattern.transaction_ids.length} 笔交易 · {pattern.related_account_ids.length} 个关联账户
                </small>
              </div>
            ))}
          </div>
        ) : (
          <Empty>未发现满足阈值的结构模式。</Empty>
        )}

        <div className="two-column">
          <section>
            <SectionLabel>局限性</SectionLabel>
            <ul className="plain-list">
              {packet.limitations.map((item) => (
                <li key={item}>{localizeNarrative(item)}</li>
              ))}
            </ul>
          </section>
          <section>
            <SectionLabel>辅助建议</SectionLabel>
            <ul className="plain-list">
              {packet.recommended_actions.map((item) => (
                <li key={item}>{localizeNarrative(item)}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </section>
  );
}

function CasePaths({ packet }: { packet: EvidencePacket }) {
  if (!packet.paths.length) return <Empty>当前案例没有合格资金链路。</Empty>;
  return (
    <div className="case-paths">
      {packet.paths.map((path, index) => (
        <section key={path.path_id} className="case-path">
          <header>
            <strong>路径 {index + 1}</strong>
            <span>
              {path.steps.length} 跳 · {directionLabel(path.direction)} · {formatScore(path.score)}
            </span>
          </header>
          <ol>
            {path.steps.map((step) => (
              <li key={step.transaction_id}>
                <span className="mono">
                  {step.payer_account_id} <i aria-hidden="true">→</i> {step.payee_account_id}
                </span>
                <span>
                  ¥{formatAmount(step.amount)} · {formatDateTime(step.event_time_utc)}
                </span>
                <code>{step.transaction_id}</code>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function CaseControl({ detail }: { detail: ReviewCaseDetail }) {
  const toast = useToast();
  const copyHash = async () => {
    try {
      await navigator.clipboard.writeText(detail.packet_sha256);
      toast("证据哈希已复制");
    } catch {
      toast("无法访问剪贴板，请手动复制", "error");
    }
  };
  return (
    <aside className="pane detail-pane" aria-label="复核控制">
      <div className="panel-stack">
        <SectionLabel>复核状态</SectionLabel>
        <div className={`status-block status-${detail.status}`}>{REVIEW_STATUS_LABELS[detail.status]}</div>
        <dl className="fact-grid fact-grid-single">
          <div>
            <dt>主审人数</dt>
            <dd>{detail.primary_reviewer_count} / 2</dd>
          </div>
          <div>
            <dt>证据哈希</dt>
            <dd className="hash-row">
              <code title={detail.packet_sha256}>{shortHash(detail.packet_sha256)}</code>
              <IconButton label="复制证据哈希" onClick={() => void copyHash()}>
                <CopyIcon size={14} />
              </IconButton>
            </dd>
          </div>
        </dl>

        <SectionLabel>独立复核模板</SectionLabel>
        <div className="download-list">
          {TEMPLATES.map(([file, label]) => (
            <a key={file} href={reviewTemplateUrl(file)} download>
              <DownloadIcon size={14} />
              {label}
            </a>
          ))}
        </div>

        <SectionLabel>验收边界</SectionLabel>
        <ul className="plain-list muted">
          <li>人工签名和结论不得由模型生成。</li>
          <li>复核结果不授权自动止付、冻结或客户处置。</li>
          <li>提交需经可信网关注入复核人身份。</li>
        </ul>
      </div>
      <div className="detail-actions">
        <a className="command-button" href={caseReportUrl(detail.case_id)} target="_blank" rel="noopener">
          查看案例报告
          <ExternalIcon size={14} />
        </a>
      </div>
    </aside>
  );
}
