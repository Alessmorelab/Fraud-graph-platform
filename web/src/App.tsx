import { useState } from "react";
import { api } from "./api/client";
import { Header } from "./components/Header";
import { ToastProvider } from "./components/Toast";
import { Empty } from "./components/ui";
import { ReviewsPage } from "./features/reviews/ReviewsPage";
import { SnapshotsPage } from "./features/snapshots/SnapshotsPage";
import { BacktestDialog } from "./features/workbench/BacktestDialog";
import { WorkbenchPage } from "./features/workbench/WorkbenchPage";
import { useQuery } from "./hooks/useQuery";
import { Link, matchRoute, usePathname } from "./router";

export function App() {
  const route = matchRoute(usePathname());
  const summary = useQuery("summary", api.summary);
  const [backtestOpen, setBacktestOpen] = useState(false);

  return (
    <ToastProvider>
      <div className="app">
        <Header route={route.name} summary={summary.data} onOpenBacktest={() => setBacktestOpen(true)} />
        {route.name === "workbench" ? (
          <WorkbenchPage accountId={route.accountId} summary={summary} />
        ) : route.name === "snapshots" ? (
          <SnapshotsPage />
        ) : route.name === "reviews" ? (
          <ReviewsPage caseId={route.caseId} />
        ) : (
          <main className="page-centered">
            <h1>页面不存在</h1>
            <Empty>
              <Link to="/">返回风险工作台</Link>
            </Empty>
          </main>
        )}
        <BacktestDialog open={backtestOpen} onClose={() => setBacktestOpen(false)} />
      </div>
    </ToastProvider>
  );
}
