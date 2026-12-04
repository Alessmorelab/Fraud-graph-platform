import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

// A deliberately tiny history router: the workbench has four route shapes and does
// not need nested layouts, loaders or code splitting.

const NAVIGATE_EVENT = "tracegraph:navigate";

function subscribe(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  window.addEventListener(NAVIGATE_EVENT, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(NAVIGATE_EVENT, callback);
  };
}

const getPathname = () => window.location.pathname;

export function usePathname(): string {
  return useSyncExternalStore(subscribe, getPathname, () => "/");
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (to === window.location.pathname) return;
  if (options.replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

export type Route =
  | { name: "workbench"; accountId: string | null }
  | { name: "snapshots" }
  | { name: "reviews"; caseId: string | null }
  | { name: "not-found" };

export function matchRoute(pathname: string): Route {
  let segments: string[];
  try {
    segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: "not-found" };
  }
  const [first, second, ...rest] = segments;
  if (rest.length) return { name: "not-found" };
  if (first === undefined) return { name: "workbench", accountId: null };
  if (first === "accounts" && second !== undefined) return { name: "workbench", accountId: second };
  if (first === "snapshots" && second === undefined) return { name: "snapshots" };
  if (first === "reviews") return { name: "reviews", caseId: second ?? null };
  return { name: "not-found" };
}

export const accountPath = (accountId: string) => `/accounts/${encodeURIComponent(accountId)}`;
export const casePath = (caseId: string) => `/reviews/${encodeURIComponent(caseId)}`;

interface LinkProps {
  to: string;
  className?: string;
  children: ReactNode;
  "aria-current"?: "page" | undefined;
}

export function Link({ to, className, children, ...rest }: LinkProps) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} className={className} onClick={onClick} {...rest}>
      {children}
    </a>
  );
}
