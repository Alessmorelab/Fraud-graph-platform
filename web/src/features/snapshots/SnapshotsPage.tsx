import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { SnapshotManifest, SnapshotRecord } from "../../api/types";
import { ChevronLeft, ChevronRight, PauseIcon, PlayIcon } from "../../components/icons";
import { ErrorNotice, IconButton, MetricBand, SectionLabel, Skeleton } from "../../components/ui";
import { useQuery } from "../../hooks/useQuery";
import { formatDate, formatInteger, formatLargeAmount, formatMinute, toNumber } from "../../lib/format";
import { SnapshotGraph } from "./SnapshotGraph";

const PLAY_INTERVAL_MS = 1800;

export function SnapshotsPage() {
  const manifest = useQuery("snapshots", api.snapshots);

  if (manifest.error) {
    return (
      <main className="page page-padded">
        <ErrorNotice error={manifest.error} onRetry={manifest.reload} />
      </main>
    );
  }
  if (!manifest.data) {
    return (
      <main className="page page-padded">
        <Skeleton rows={8} />
      </main>
    );
  }
  if (!manifest.data.snapshots.length) {
    return (
      <main className="page page-padded">
        <p className="empty">快照集中没有观察时点。</p>
      </main>
    );
  }
  return <SnapshotExplorer manifest={manifest.data} />;
}

function SnapshotExplorer({ manifest }: { manifest: SnapshotManifest }) {
  const last = manifest.snapshots.length - 1;
  const [index, setIndex] = useState(last);
  const [playing, setPlaying] = useState(false);
  const current = manifest.snapshots[index] ?? manifest.snapshots[last];
  const detail = useQuery(current ? `snapshot:${current.snapshot_id}` : null, (signal) =>
    api.snapshot(current?.snapshot_id ?? "", signal),
  );

  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % manifest.snapshots.length), PLAY_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [playing, manifest.snapshots.length]);

  if (!current) return null;
  const go = (next: number) => setIndex(Math.max(0, Math.min(last, next)));

  return (
    <main className="page snapshots-page">
      <MetricBand
        label="当前快照摘要"
        metrics={[
          { label: "观察时点", value: `${index + 1} / ${manifest.snapshot_count}` },
          { label: "活跃账户", value: formatInteger(current.active_node_count) },
          { label: "有向资金边", value: formatInteger(current.directed_edge_count) },
          { label: "窗口内交易", value: formatInteger(current.event_count) },
          { label: "交易总额", value: formatLargeAmount(current.total_amount), wide: true },
        ]}
      />

      <section className="timeline" aria-label="快照时间控制">
        <div className="timeline-buttons">
          <IconButton label="上一个观察时点" disabled={index === 0} onClick={() => go(index - 1)}>
            <ChevronLeft />
          </IconButton>
          <IconButton
            label={playing ? "暂停播放" : "播放快照"}
            className="play-button"
            onClick={() => setPlaying((value) => !value)}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </IconButton>
          <IconButton label="下一个观察时点" disabled={index === last} onClick={() => go(index + 1)}>
            <ChevronRight />
          </IconButton>
        </div>
        <div className="timeline-copy">
          <strong>{formatDate(current.anchor_at)} 观察时点</strong>
          <span>
            {formatDate(current.window_start)} 至 {formatDate(current.anchor_at)}（左闭右开）
          </span>
        </div>
        <input
          className="timeline-slider"
          type="range"
          min={0}
          max={last}
          step={1}
          value={index}
          aria-label="选择观察时点"
          onChange={(event) => {
            setPlaying(false);
            go(Number(event.currentTarget.value));
          }}
        />
        <select
          className="timeline-select"
          aria-label="选择快照"
          value={index}
          onChange={(event) => {
            setPlaying(false);
            go(Number(event.currentTarget.value));
          }}
        >
          {manifest.snapshots.map((item, position) => (
            <option key={item.snapshot_id} value={position}>
              {String(position + 1).padStart(2, "0")} · {formatDate(item.anchor_at)}
            </option>
          ))}
        </select>
      </section>

      <div className="snapshot-grid">
        {detail.error ? (
          <section className="pane">
            <ErrorNotice error={detail.error} onRetry={detail.reload} />
          </section>
        ) : detail.data ? (
          <SnapshotGraph key={detail.data.snapshot.snapshot_id} detail={detail.data} />
        ) : (
          <section className="pane">
            <Skeleton rows={8} />
          </section>
        )}
        <SnapshotSidebar manifest={manifest} current={current} index={index} onSelect={go} />
      </div>
    </main>
  );
}

function SnapshotSidebar({
  manifest,
  current,
  index,
  onSelect,
}: {
  manifest: SnapshotManifest;
  current: SnapshotRecord;
  index: number;
  onSelect: (index: number) => void;
}) {
  const facts: Array<[string, string]> = [
    ["起始时间", formatMinute(current.window_start)],
    ["截止时间", `${formatMinute(current.anchor_at)} 前`],
    ["窗口长度", `${manifest.observation_days} 天`],
    ["观察步长", `${manifest.anchor_step_days} 天`],
  ];
  const structure: Array<[string, string]> = [
    ["弱连通分量", formatInteger(current.weak_component_count)],
    ["最大分量", formatInteger(current.largest_component_size)],
    ["活跃涉诈账户", formatInteger(current.active_suspect_count)],
    ["活跃受害账户", formatInteger(current.active_victim_count)],
  ];
  const trends: Array<{ label: string; value: string; series: number[] }> = [
    {
      label: "活跃账户",
      value: formatInteger(current.active_node_count),
      series: manifest.snapshots.map((item) => item.active_node_count),
    },
    {
      label: "交易笔数",
      value: formatInteger(current.event_count),
      series: manifest.snapshots.map((item) => item.event_count),
    },
    {
      label: "交易总额",
      value: formatLargeAmount(current.total_amount),
      series: manifest.snapshots.map((item) => toNumber(item.total_amount)),
    },
  ];

  return (
    <aside className="pane detail-pane snapshot-sidebar" aria-label="快照结构与趋势">
      <div className="panel-stack">
        <SectionLabel>观察窗口</SectionLabel>
        <dl className="fact-grid">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <SectionLabel>图结构</SectionLabel>
        <dl className="fact-grid">
          {structure.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <SectionLabel aside="点击曲线跳转">{manifest.snapshot_count} 个观察时点趋势</SectionLabel>
        {trends.map((trend) => (
          <div key={trend.label} className="trend-row">
            <div>
              <span>{trend.label}</span>
              <strong>{trend.value}</strong>
            </div>
            <Sparkline values={trend.series} selected={index} label={`${trend.label}趋势`} onSelect={onSelect} />
          </div>
        ))}

        <SectionLabel>样本边界</SectionLabel>
        <ul className="plain-list muted">
          <li>画布只呈现高活跃、高金额账户子图；上方指标来自完整快照。</li>
          <li>涉诈与受害标签缺少发生时间，只用于回溯解释，不能作为时点特征。</li>
        </ul>
      </div>
    </aside>
  );
}

function Sparkline({
  values,
  selected,
  label,
  onSelect,
}: {
  values: number[];
  selected: number;
  label: string;
  onSelect: (index: number) => void;
}) {
  const width = 280;
  const height = 54;
  const pad = { x: 4, y: 7 };
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const points = values.map((value, index) => ({
    x: pad.x + (index / Math.max(1, values.length - 1)) * (width - pad.x * 2),
    y: height - pad.y - ((value - min) / span) * (height - pad.y * 2),
  }));
  const first = points[0];
  const lastPoint = points[points.length - 1];
  const point = points[selected];
  if (!first || !lastPoint || !point) return null;
  const line = points.map((item) => `${item.x.toFixed(1)},${item.y.toFixed(1)}`).join(" ");
  const area = [
    `M ${first.x} ${height - pad.y}`,
    ...points.map((item) => `L ${item.x.toFixed(1)} ${item.y.toFixed(1)}`),
    `L ${lastPoint.x} ${height - pad.y} Z`,
  ].join(" ");

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientX - box.left) / Math.max(1, box.width);
        onSelect(Math.round(ratio * (values.length - 1)));
      }}
    >
      <path className="sparkline-area" d={area} />
      <polyline className="sparkline-line" points={line} />
      <line className="sparkline-guide" x1={point.x} x2={point.x} y1={4} y2={height - 4} />
      <circle className="sparkline-point" cx={point.x} cy={point.y} r={3.6} />
    </svg>
  );
}
