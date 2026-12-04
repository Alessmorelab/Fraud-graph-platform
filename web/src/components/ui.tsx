import { useEffect, useRef, type ReactNode } from "react";
import { formatInteger } from "../lib/format";
import { ChevronLeft, ChevronRight, CloseIcon, FitIcon, MinusIcon, PlusIcon } from "./icons";

export function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).join(" ");
}

export interface Metric {
  label: string;
  value: ReactNode;
  hint?: string;
  wide?: boolean;
}

export function MetricBand({ metrics, label }: { metrics: Metric[]; label: string }) {
  return (
    <section className="metric-band" aria-label={label}>
      {metrics.map((metric) => (
        <div key={metric.label} className={cx("metric", metric.wide && "metric-wide")} title={metric.hint}>
          <span>{metric.label}</span>
          <strong>{metric.value}</strong>
        </div>
      ))}
    </section>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className={cx(option.value === value && "active")}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Pager({
  offset,
  limit,
  total,
  count,
  unit = "",
  onChange,
  label,
}: {
  offset: number;
  limit: number;
  total: number;
  count: number;
  unit?: string;
  onChange: (offset: number) => void;
  label: string;
}) {
  const from = total ? offset + 1 : 0;
  const to = Math.min(offset + count, total);
  return (
    <div className="pager">
      <span className="pager-range">
        {formatInteger(from)}–{formatInteger(to)} / {formatInteger(total)}
        {unit}
      </span>
      <div className="pager-buttons">
        <IconButton
          label={`${label}上一页`}
          disabled={offset === 0}
          onClick={() => onChange(Math.max(0, offset - limit))}
        >
          <ChevronLeft />
        </IconButton>
        <IconButton
          label={`${label}下一页`}
          disabled={offset + limit >= total}
          onClick={() => onChange(offset + limit)}
        >
          <ChevronRight />
        </IconButton>
      </div>
    </div>
  );
}

export function IconButton({
  label,
  onClick,
  disabled,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={cx("icon-button", className)}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function ZoomControls({
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  return (
    <div className="zoom-controls">
      <IconButton label="缩小" onClick={onZoomOut}>
        <MinusIcon />
      </IconButton>
      <IconButton label="复位视图" onClick={onReset}>
        <FitIcon />
      </IconButton>
      <IconButton label="放大" onClick={onZoomIn}>
        <PlusIcon />
      </IconButton>
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-stack" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton" />
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function ErrorNotice({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div className="error-notice" role="alert">
      <span>{error.message}</span>
      {onRetry ? (
        <button type="button" className="link-button" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}

export function SectionLabel({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-label">
      <span>{children}</span>
      {aside ? <span className="section-label-aside">{aside}</span> : null}
    </div>
  );
}

export function ScoreBar({ value, tone = "risk" }: { value: number; tone?: "risk" | "neutral" }) {
  const width = `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
  return (
    <span className={cx("score-bar", `score-bar-${tone}`)} aria-hidden="true">
      <span style={{ width }} />
    </span>
  );
}

/** Native <dialog> with focus handling and Escape support from the browser. */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-label={title}>
      <header className="dialog-header">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        <IconButton label="关闭" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="dialog-body">{open ? children : null}</div>
    </dialog>
  );
}
