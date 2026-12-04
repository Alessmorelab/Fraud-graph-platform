import type { OperationsSummary } from "../api/types";
import { trainingModeLabel } from "../lib/labels";
import { Link, type Route } from "../router";
import { GithubIcon, ShieldIcon } from "./icons";

const NAV: Array<{ to: string; label: string; route: Route["name"] }> = [
  { to: "/", label: "风险工作台", route: "workbench" },
  { to: "/snapshots", label: "动态图快照", route: "snapshots" },
  { to: "/reviews", label: "案例复核", route: "reviews" },
];

export const REPOSITORY_URL = "https://github.com/Alessmorelab/fraud-graph-platform";

export function Header({
  route,
  summary,
  onOpenBacktest,
}: {
  route: Route["name"];
  summary: OperationsSummary | undefined;
  onOpenBacktest: () => void;
}) {
  const synthetic = summary?.data_origin === "synthetic";
  return (
    <header className="app-header">
      <Link to="/" className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="30" height="30">
            <circle cx="9" cy="10" r="3" />
            <circle cx="23" cy="10" r="3" />
            <circle cx="16" cy="22" r="4" className="brand-mark-root" />
            <path d="M9 10 L16 22 L23 10" />
          </svg>
        </span>
        <span className="brand-copy">
          <strong>TraceGraph</strong>
          <small>反诈资金链路研判</small>
        </span>
      </Link>

      <nav className="primary-nav" aria-label="主导航">
        {NAV.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={route === item.route ? "active" : undefined}
            aria-current={route === item.route ? "page" : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="header-status">
        {synthetic && route === "workbench" ? (
          <button type="button" className="chip chip-button" onClick={onOpenBacktest}>
            时序回测
          </button>
        ) : null}
        <span
          className="chip"
          title={summary ? trainingModeLabel(summary.model_training_mode) : undefined}
        >
          <span className={`status-dot ${summary ? "ready" : ""}`} />
          {summary ? (synthetic ? "合成数据" : "源数据") : "连接中"}
        </span>
        <span className="chip chip-guard">
          <ShieldIcon size={13} />
          仅辅助研判
        </span>
        <a className="header-link" href={REPOSITORY_URL} target="_blank" rel="noreferrer" aria-label="GitHub 仓库">
          <GithubIcon size={17} />
        </a>
      </div>
    </header>
  );
}
