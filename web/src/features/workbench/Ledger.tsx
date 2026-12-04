import { useState } from "react";
import { api } from "../../api/client";
import type { AccountTransaction, TransactionDirectionFilter } from "../../api/types";
import { cx, Empty, ErrorNotice, Pager, Skeleton } from "../../components/ui";
import { useQuery } from "../../hooks/useQuery";
import { formatAmount, formatDateTime } from "../../lib/format";
import { DIRECTION_LABELS } from "../../lib/labels";

const PAGE_SIZE = 15;

export function Ledger({
  accountId,
  selectedId,
  onInspect,
}: {
  accountId: string;
  selectedId: string | null;
  onInspect: (transaction: AccountTransaction) => void;
}) {
  const [direction, setDirection] = useState<TransactionDirectionFilter>("all");
  const [channel, setChannel] = useState("");
  const [offset, setOffset] = useState(0);
  const params = { direction, channel, offset, limit: PAGE_SIZE };
  const page = useQuery(`ledger:${accountId}:${JSON.stringify(params)}`, (signal) =>
    api.transactions(accountId, params, signal),
  );
  const data = page.data;

  return (
    <section className="ledger" aria-label="观察窗口交易流水">
      <div className="ledger-toolbar">
        <div>
          <h3>观察窗口交易</h3>
          <p>{data ? `${formatDateTime(data.window_start)} 至 ${formatDateTime(data.window_end)}` : "　"}</p>
        </div>
        <div className="ledger-filters">
          <label>
            资金方向
            <select
              value={direction}
              onChange={(event) => {
                setDirection(event.currentTarget.value as TransactionDirectionFilter);
                setChannel("");
                setOffset(0);
              }}
            >
              <option value="all">全部方向</option>
              <option value="incoming">流入</option>
              <option value="outgoing">流出</option>
              <option value="self">自转</option>
            </select>
          </label>
          <label>
            交易渠道
            <select
              value={channel}
              disabled={!data?.channels.length}
              onChange={(event) => {
                setChannel(event.currentTarget.value);
                setOffset(0);
              }}
            >
              <option value="">全部渠道</option>
              {data?.channels.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {page.error ? (
        <ErrorNotice error={page.error} onRetry={page.reload} />
      ) : !data ? (
        <Skeleton rows={6} />
      ) : data.items.length === 0 ? (
        <Empty>当前筛选条件下没有交易。</Empty>
      ) : (
        <div className={cx("table-wrap", page.loading && "is-loading")} tabIndex={0} role="region" aria-label="交易明细表">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">发生时间</th>
                <th scope="col">对手账户</th>
                <th scope="col">方向</th>
                <th scope="col" className="numeric">
                  金额（元）
                </th>
                <th scope="col">渠道</th>
                <th scope="col">类型</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr
                  key={item.transaction_id}
                  className={cx("clickable-row", item.transaction_id === selectedId && "selected")}
                  onClick={() => onInspect(item)}
                >
                  <td>
                    <button
                      type="button"
                      className="row-button"
                      aria-pressed={item.transaction_id === selectedId}
                      onClick={(event) => {
                        event.stopPropagation();
                        onInspect(item);
                      }}
                    >
                      {formatDateTime(item.event_time_utc)}
                    </button>
                  </td>
                  <td className="mono">{item.counterparty_id}</td>
                  <td>
                    <span className={`direction-tag direction-${item.direction}`}>
                      {DIRECTION_LABELS[item.direction]}
                    </span>
                  </td>
                  <td className="numeric">{formatAmount(item.amount)}</td>
                  <td>{item.channel_type ?? "—"}</td>
                  <td>{item.transaction_type ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data ? (
        <Pager
          label="交易流水"
          offset={data.offset}
          limit={data.limit}
          total={data.total}
          count={data.items.length}
          unit=" 笔"
          onChange={setOffset}
        />
      ) : null}
    </section>
  );
}
