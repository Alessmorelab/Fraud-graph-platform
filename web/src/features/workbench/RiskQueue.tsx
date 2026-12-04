import { useEffect, useState } from "react";
import type { Page, RiskQueueItem } from "../../api/types";
import { RefreshIcon, SearchIcon } from "../../components/icons";
import { cx, Empty, ErrorNotice, IconButton, Pager, ScoreBar, Skeleton } from "../../components/ui";
import type { QueryState } from "../../hooks/useQuery";
import { formatInteger, formatScore } from "../../lib/format";

export interface QueueParams {
  query: string;
  activeOnly: boolean;
  offset: number;
  limit: number;
}

export function RiskQueue({
  params,
  onParamsChange,
  page,
  selectedId,
  onSelect,
}: {
  params: QueueParams;
  onParamsChange: (params: QueueParams) => void;
  page: QueryState<Page<RiskQueueItem>>;
  selectedId: string | null;
  onSelect: (accountId: string) => void;
}) {
  // Debounce typing so every keystroke does not hit the API.
  const [draft, setDraft] = useState(params.query);
  useEffect(() => {
    if (draft === params.query) return undefined;
    const timer = window.setTimeout(() => onParamsChange({ ...params, query: draft, offset: 0 }), 220);
    return () => window.clearTimeout(timer);
  }, [draft, params, onParamsChange]);

  const data = page.data;
  return (
    <aside className="pane queue-pane" aria-label="风险账户队列">
      <div className="pane-heading">
        <div>
          <h2>风险账户</h2>
          <span className="muted">{data ? `${formatInteger(data.total)} 个账户` : "加载中"}</span>
        </div>
        <IconButton label="刷新队列" onClick={page.reload}>
          <RefreshIcon />
        </IconButton>
      </div>

      <label className="search-box">
        <SearchIcon />
        <input
          type="search"
          placeholder="检索账户 ID"
          autoComplete="off"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
      </label>
      <label className="switch-row">
        <span>仅显示有交易账户</span>
        <input
          type="checkbox"
          role="switch"
          checked={params.activeOnly}
          onChange={(event) => onParamsChange({ ...params, activeOnly: event.currentTarget.checked, offset: 0 })}
        />
      </label>

      <div className="queue-head" aria-hidden="true">
        <span>排序</span>
        <span>账户</span>
        <span>风险分数</span>
      </div>
      <div className={cx("queue-list", page.loading && data && "is-loading")}>
        {page.error ? (
          <ErrorNotice error={page.error} onRetry={page.reload} />
        ) : !data ? (
          <Skeleton rows={10} />
        ) : data.items.length === 0 ? (
          <Empty>未找到匹配账户</Empty>
        ) : (
          data.items.map((item) => (
            <button
              key={item.account_id}
              type="button"
              className={cx("queue-row", item.account_id === selectedId && "active")}
              aria-current={item.account_id === selectedId ? "true" : undefined}
              onClick={() => onSelect(item.account_id)}
            >
              <span className="queue-rank">#{formatInteger(item.risk_rank)}</span>
              <span className="queue-id mono">{item.account_id}</span>
              <span className="queue-score">
                <span>{formatScore(item.risk_score)}</span>
                <ScoreBar value={item.risk_score} />
              </span>
            </button>
          ))
        )}
      </div>
      {data ? (
        <Pager
          label="风险队列"
          offset={params.offset}
          limit={params.limit}
          total={data.total}
          count={data.items.length}
          onChange={(offset) => onParamsChange({ ...params, offset })}
        />
      ) : null}
    </aside>
  );
}
