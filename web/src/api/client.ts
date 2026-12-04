import type {
  AccountTransactionPage,
  AccountWorkspace,
  AgentModel,
  AgentResponse,
  AgentSessionStatus,
  DemoBacktest,
  KnowledgeDomain,
  OperationsSummary,
  Page,
  ReviewAcceptance,
  ReviewCaseDetail,
  ReviewCaseQueue,
  RiskQueueItem,
  SnapshotDetail,
  SnapshotManifest,
  TransactionDirectionFilter,
} from "./types";

export const API_BASE = "/api/v1";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: Query): string {
  const url = `${API_BASE}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

function describe(status: number, payload: unknown): string {
  if (payload && typeof payload === "object" && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) return "请求参数无效";
  }
  if (status === 404) return "未找到请求的资源";
  if (status === 503) return "所需产物尚未加载";
  return `请求失败（${status}）`;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", query, body, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(buildUrl(path, query), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    credentials: "same-origin",
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    throw new ApiError(response.status, describe(response.status, payload));
  }
  return (await response.json()) as T;
}

const enc = encodeURIComponent;

export const reportUrl = (accountId: string) => `${API_BASE}/accounts/${enc(accountId)}/report?view=html`;
export const caseReportUrl = (caseId: string) => `${API_BASE}/reviews/cases/${enc(caseId)}/report?view=html`;
export const reviewTemplateUrl = (name: string) => `${API_BASE}/reviews/templates/${enc(name)}`;

export const api = {
  summary: (signal?: AbortSignal) => request<OperationsSummary>("/operations/summary", { signal }),

  queue: (
    params: { query: string; activeOnly: boolean; offset: number; limit: number },
    signal?: AbortSignal,
  ) =>
    request<Page<RiskQueueItem>>("/accounts", {
      signal,
      query: {
        query: params.query.trim(),
        active_only: params.activeOnly,
        offset: params.offset,
        limit: params.limit,
      },
    }),

  workspace: (accountId: string, signal?: AbortSignal) =>
    request<AccountWorkspace>(`/accounts/${enc(accountId)}/workspace`, {
      signal,
      query: { association_limit: 20 },
    }),

  transactions: (
    accountId: string,
    params: { direction: TransactionDirectionFilter; channel: string; offset: number; limit: number },
    signal?: AbortSignal,
  ) =>
    request<AccountTransactionPage>(`/accounts/${enc(accountId)}/transactions`, {
      signal,
      query: { ...params, channel: params.channel || undefined },
    }),

  agentSession: (signal?: AbortSignal) => request<AgentSessionStatus>("/agent/session", { signal }),

  startAgentSession: (apiKey: string, model: AgentModel) =>
    request<AgentSessionStatus>("/agent/session", {
      method: "POST",
      body: { api_key: apiKey, model, data_export_authorized: true },
    }),

  endAgentSession: () => request<AgentSessionStatus>("/agent/session", { method: "DELETE" }),

  askAgent: (accountId: string, question: string, domain: KnowledgeDomain, signal?: AbortSignal) =>
    request<AgentResponse>("/agent/query", {
      method: "POST",
      signal,
      body: { account_id: accountId, question, knowledge_domain: domain },
    }),

  snapshots: (signal?: AbortSignal) => request<SnapshotManifest>("/graph-snapshots", { signal }),

  snapshot: (snapshotId: string, signal?: AbortSignal) =>
    request<SnapshotDetail>(`/graph-snapshots/${enc(snapshotId)}`, {
      signal,
      query: { node_limit: 70, edge_limit: 150 },
    }),

  reviewCases: (signal?: AbortSignal) => request<ReviewCaseQueue>("/reviews/cases", { signal }),

  reviewStatus: (signal?: AbortSignal) => request<ReviewAcceptance>("/reviews/status", { signal }),

  reviewCase: (caseId: string, signal?: AbortSignal) =>
    request<ReviewCaseDetail>(`/reviews/cases/${enc(caseId)}`, { signal }),

  backtest: (signal?: AbortSignal) => request<DemoBacktest>("/demo/backtest", { signal }),
};
