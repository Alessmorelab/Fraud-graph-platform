import { useCallback, useEffect, useMemo, useState } from "react";
import { api, reportUrl } from "../../api/client";
import type {
  AccountWorkspace,
  AgentCitation,
  KnowledgeDomain,
  OperationsSummary,
  PathStep,
  SuspiciousPath,
} from "../../api/types";
import { ExternalIcon } from "../../components/icons";
import { useToast } from "../../components/Toast";
import { cx, ErrorNotice, MetricBand, Segmented, Skeleton } from "../../components/ui";
import { useQuery, type QueryState } from "../../hooks/useQuery";
import { formatDateTime, formatInteger, formatScore } from "../../lib/format";
import { accountPath, navigate } from "../../router";
import { AgentPanel } from "./AgentPanel";
import { AssociationsPanel, EvidencePanel, PathsPanel, type Flash } from "./EvidencePanels";
import { FundGraph, type GraphFocus } from "./FundGraph";
import { Inspector, type Inspection } from "./Inspector";
import { Ledger } from "./Ledger";
import { RiskQueue, type QueueParams } from "./RiskQueue";

type PathFilter = "all" | "incoming" | "outgoing";
type DetailTab = "evidence" | "associations" | "paths" | "agent";

export function WorkbenchPage({
  accountId,
  summary,
}: {
  accountId: string | null;
  summary: QueryState<OperationsSummary>;
}) {
  const [params, setParams] = useState<QueueParams>({ query: "", activeOnly: true, offset: 0, limit: 30 });
  const [domain, setDomain] = useState<KnowledgeDomain>("account_investigation");
  const queue = useQuery(`queue:${JSON.stringify(params)}`, (signal) => api.queue(params, signal));
  const firstAccount = queue.data?.items[0]?.account_id;

  // Land on the highest-ranked account; when searching, follow the first match.
  useEffect(() => {
    if (!firstAccount || queue.loading) return;
    const visible = queue.data?.items.some((item) => item.account_id === accountId);
    if (!accountId || (params.query && !visible)) navigate(accountPath(firstAccount), { replace: true });
  }, [accountId, firstAccount, params.query, queue.data, queue.loading]);

  const onParamsChange = useCallback((next: QueueParams) => setParams(next), []);

  return (
    <main className="page workbench-page">
      <SummaryBand summary={summary} />
      <div className="workbench-grid">
        <RiskQueue
          params={params}
          onParamsChange={onParamsChange}
          page={queue}
          selectedId={accountId}
          onSelect={(id) => navigate(accountPath(id))}
        />
        {accountId ? (
          <AccountInvestigation key={accountId} accountId={accountId} domain={domain} onDomainChange={setDomain} />
        ) : (
          <>
            <section className="pane investigation-pane">
              <Skeleton rows={4} />
            </section>
            <aside className="pane detail-pane">
              <Skeleton rows={6} />
            </aside>
          </>
        )}
      </div>
    </main>
  );
}

function SummaryBand({ summary }: { summary: QueryState<OperationsSummary> }) {
  const data = summary.data;
  if (summary.error) {
    return (
      <div className="banner-error">
        <ErrorNotice error={summary.error} onRetry={summary.reload} />
      </div>
    );
  }
  return (
    <MetricBand
      label="运行摘要"
      metrics={[
        { label: "已评分账户", value: data ? formatInteger(data.scored_accounts) : "—" },
        { label: "活跃账户", value: data ? formatInteger(data.active_accounts) : "—" },
        {
          label: "复核容量",
          value: data
            ? `${formatInteger(data.review_capacity_count)} / ${(data.review_capacity_fraction * 100).toFixed(0)}%`
            : "—",
          hint: "按 Top 比例计算的人工复核容量，不是涉诈判定线",
        },
        {
          label: "数据 / 模型版本",
          value: data ? <span className="mono">{`${data.data_version} / ${data.model_version}`}</span> : "—",
          wide: true,
        },
        {
          label: "特征截止时间（UTC+8）",
          value: data ? formatDateTime(data.feature_as_of) : "—",
          wide: true,
        },
      ]}
    />
  );
}

function AccountInvestigation({
  accountId,
  domain,
  onDomainChange,
}: {
  accountId: string;
  domain: KnowledgeDomain;
  onDomainChange: (domain: KnowledgeDomain) => void;
}) {
  const workspace = useQuery(`workspace:${accountId}`, (signal) => api.workspace(accountId, signal));
  if (workspace.data) {
    return <LoadedInvestigation data={workspace.data} domain={domain} onDomainChange={onDomainChange} />;
  }
  return (
    <>
      <section className="pane investigation-pane" aria-label="账户交易研判">
        <div className="pane-body">
          <AccountTitle accountId={accountId} badge={workspace.error ? "加载失败" : "加载中"} />
          {workspace.error ? (
            <ErrorNotice error={workspace.error} onRetry={workspace.reload} />
          ) : (
            <Skeleton rows={5} />
          )}
        </div>
      </section>
      <aside className="pane detail-pane">
        <Skeleton rows={6} />
      </aside>
    </>
  );
}

function AccountTitle({ accountId, badge, tone }: { accountId: string; badge: string; tone?: string }) {
  return (
    <div className="account-title">
      <span className="eyebrow">当前账户</span>
      <strong className="mono">{accountId}</strong>
      <span className={cx("badge", tone)}>{badge}</span>
    </div>
  );
}

function LoadedInvestigation({
  data,
  domain,
  onDomainChange,
}: {
  data: AccountWorkspace;
  domain: KnowledgeDomain;
  onDomainChange: (domain: KnowledgeDomain) => void;
}) {
  const toast = useToast();
  const { evidence, associations, account_id: accountId } = data;
  const [view, setView] = useState<"graph" | "ledger">("graph");
  const [pathFilter, setPathFilter] = useState<PathFilter>("all");
  const [activePathId, setActivePathId] = useState<string | null>(null);
  const [inspection, setInspection] = useState<Inspection>(null);
  const [tab, setTab] = useState<DetailTab>("evidence");
  const [flash, setFlash] = useState<Flash | null>(null);

  const associationScores = useMemo(
    () => new Map(associations.map((item) => [item.account_id, item.association_score])),
    [associations],
  );
  const visiblePaths = useMemo(
    () =>
      evidence.paths.filter(
        (path) =>
          (!activePathId || path.path_id === activePathId) &&
          (pathFilter === "all" || path.direction === pathFilter),
      ),
    [evidence.paths, activePathId, pathFilter],
  );

  const focus: GraphFocus =
    inspection?.kind === "pair"
      ? { kind: "pair", key: inspection.edge.key }
      : inspection?.kind === "node"
        ? { kind: "node", id: inspection.accountId }
        : inspection?.kind === "transaction"
          ? { kind: "transaction", id: inspection.transaction.transaction_id }
          : null;

  const inspectNode = (id: string) => {
    setInspection({
      kind: "node",
      accountId: id,
      association: associations.find((item) => item.account_id === id),
      isRoot: id === accountId,
    });
  };

  const focusPath = (path: SuspiciousPath) => {
    setActivePathId(path.path_id);
    setPathFilter("all");
    setView("graph");
    const first = path.steps[0];
    setInspection(first ? { kind: "transaction", transaction: first } : null);
  };

  const findStep = (transactionId: string): PathStep | undefined =>
    evidence.paths.flatMap((path) => path.steps).find((step) => step.transaction_id === transactionId);

  const onCite = (citation: AgentCitation) => {
    if (citation.kind === "path") {
      const path = evidence.paths.find((item) => item.path_id === citation.id);
      if (path) {
        focusPath(path);
        setTab("paths");
      }
    } else if (citation.kind === "transaction") {
      const step = findStep(citation.id);
      if (step) {
        setActivePathId(null);
        setView("graph");
        setInspection({ kind: "transaction", transaction: step });
      } else {
        toast(`交易 ${citation.id} 不在当前链路中，可在交易流水中检索`);
      }
    } else if (citation.kind === "fact" || citation.kind === "pattern") {
      setTab("evidence");
      setFlash({ kind: citation.kind, id: citation.id, nonce: Date.now() });
    } else {
      toast("该说明绑定当前版本的模型卡与系统资料");
    }
  };

  const score = evidence.score;
  return (
    <>
      <section className="pane investigation-pane" aria-label="账户交易研判">
        <div className="investigation-toolbar">
          <AccountTitle
            accountId={accountId}
            badge={`风险 ${formatScore(score.risk_score)} · #${formatInteger(score.risk_rank)}`}
            tone={score.risk_score >= 0.5 ? "badge-risk" : undefined}
          />
          <Segmented
            label="账户交易视图"
            options={[
              { value: "graph", label: "资金图谱" },
              { value: "ledger", label: "交易流水" },
            ]}
            value={view}
            onChange={setView}
          />
        </div>

        {view === "graph" ? (
          <>
            <div className="graph-filters">
              <Segmented
                label="链路方向"
                options={[
                  { value: "all", label: "全部" },
                  { value: "incoming", label: "流入" },
                  { value: "outgoing", label: "流出" },
                ]}
                value={pathFilter}
                onChange={(value) => {
                  setPathFilter(value);
                  setActivePathId(null);
                }}
              />
              <span className="muted">
                {visiblePaths.length} / {evidence.paths.length} 条链路
              </span>
              {activePathId ? (
                <button type="button" className="link-button" onClick={() => setActivePathId(null)}>
                  恢复全部链路
                </button>
              ) : null}
            </div>
            <FundGraph
              key={`${pathFilter}:${activePathId ?? ""}`}
              rootId={accountId}
              rootScore={score.risk_score}
              paths={visiblePaths}
              associationScores={associationScores}
              focus={focus}
              onSelectEdge={(edge) => setInspection({ kind: "pair", edge })}
              onSelectNode={inspectNode}
            />
          </>
        ) : (
          <Ledger
            accountId={accountId}
            selectedId={inspection?.kind === "transaction" ? inspection.transaction.transaction_id : null}
            onInspect={(transaction) => setInspection({ kind: "transaction", transaction })}
          />
        )}

        <Inspector
          inspection={inspection}
          onInspectStep={(step) => setInspection({ kind: "transaction", transaction: step })}
          onOpenAccount={(id) => navigate(accountPath(id))}
        />
      </section>

      <aside className="pane detail-pane" aria-label="研判证据">
        <div className="tabs" role="tablist">
          {(
            [
              ["evidence", "证据"],
              ["associations", `关联账户 ${associations.length}`],
              ["paths", `链路 ${evidence.paths.length}`],
              ["agent", "研判助手"],
            ] as Array<[DetailTab, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={cx(tab === value && "active")}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="tab-panel" role="tabpanel">
          {tab === "evidence" ? (
            <EvidencePanel packet={evidence} flash={flash} />
          ) : tab === "associations" ? (
            <AssociationsPanel
              associations={associations}
              selectedId={inspection?.kind === "node" ? inspection.accountId : null}
              onSelect={(id) => {
                setView("graph");
                inspectNode(id);
              }}
            />
          ) : tab === "paths" ? (
            <PathsPanel paths={evidence.paths} activePathId={activePathId} onSelect={focusPath} />
          ) : null}
          {/* Kept mounted so an answer survives switching tabs to follow its citations. */}
          <div hidden={tab !== "agent"}>
            <AgentPanel accountId={accountId} domain={domain} onDomainChange={onDomainChange} onCite={onCite} />
          </div>
        </div>
        <div className="detail-actions">
          <a className="command-button" href={reportUrl(accountId)} target="_blank" rel="noopener">
            查看研判报告
            <ExternalIcon size={14} />
          </a>
        </div>
      </aside>
    </>
  );
}
