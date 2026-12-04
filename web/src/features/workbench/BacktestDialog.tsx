import { api } from "../../api/client";
import type { BinaryMetrics, Split } from "../../api/types";
import { Dialog, ErrorNotice, Skeleton } from "../../components/ui";
import { useQuery } from "../../hooks/useQuery";
import { formatDate, formatPercent } from "../../lib/format";

const SPLITS: Array<[Split, string]> = [
  ["train", "训练"],
  ["validation", "验证"],
  ["test", "测试"],
];

const metric = (value: number | null) => (value === null ? "—" : value.toFixed(3));

export function BacktestDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="合成数据时序回测"
      subtitle="按观察时点预测未来窗口，并在标签成熟后评估"
    >
      <BacktestContent />
    </Dialog>
  );
}

function BacktestContent() {
  const result = useQuery("backtest", api.backtest);
  if (result.error) return <ErrorNotice error={result.error} onRetry={result.reload} />;
  const data = result.data;
  if (!data) return <Skeleton rows={5} />;

  const rows: Array<[string, string, BinaryMetrics]> = SPLITS.flatMap(([split, label]) => [
    [label, "时序模型", data.model_metrics[split]] as [string, string, BinaryMetrics],
    [label, "规则基线", data.rule_metrics[split]] as [string, string, BinaryMetrics],
  ]);

  return (
    <div className="backtest">
      <div className="backtest-windows">
        <span>
          观察窗口 <strong>{data.observation_days} 天</strong>
        </span>
        <span>
          预测窗口 <strong>{data.prediction_days} 天</strong>
        </span>
        <span>
          标签成熟 <strong>{data.label_maturity_days} 天</strong>
        </span>
      </div>
      <p className="muted">
        {formatDate(data.anchor_min)} 至 {formatDate(data.anchor_max)} · {data.anchor_count} 个观察时点
      </p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">分区</th>
              <th scope="col">方法</th>
              <th scope="col" className="numeric">
                样本
              </th>
              <th scope="col" className="numeric">
                正样本
              </th>
              <th scope="col" className="numeric">
                PR-AUC
              </th>
              <th scope="col" className="numeric">
                Recall@Top5%
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([split, method, value]) => (
              <tr key={`${split}-${method}`}>
                <th scope="row">{split}</th>
                <td>{method}</td>
                <td className="numeric">{value.rows}</td>
                <td className="numeric">{value.positives}</td>
                <td className="numeric">{metric(value.pr_auc)}</td>
                <td className="numeric">{formatPercent(value.recall_at_top_fraction)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        使用合成的风险事件时间和标签可得时间。工作台的风险队列使用同一批模拟交易的静态回溯模型。
      </p>
      <p className="mono muted small">
        数据 {data.data_version} · 样本 {data.sample_version} · 模型 {data.model_version}
      </p>
    </div>
  );
}
