import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../../api/client";
import type { AgentCitation, AgentModel, AgentResponse, AgentSessionStatus, KnowledgeDomain } from "../../api/types";
import { useToast } from "../../components/Toast";
import { cx, Empty, Segmented } from "../../components/ui";
import { formatClock } from "../../lib/format";
import {
  ASSESSMENT_LABELS,
  CITATION_KIND_LABELS,
  citationMarker,
  fallbackReasonLabel,
} from "../../lib/labels";

const PRESETS: Record<KnowledgeDomain, string[]> = {
  account_investigation: [
    "为什么该账户值得优先复核？",
    "当前最关键的资金链路是什么？",
    "资金流向呈现什么模式？",
    "当前证据有哪些局限？",
  ],
  system_explanation: [
    "我们判断风险账户的标准是什么？",
    "风险分数、证据分数和异常分数有什么区别？",
    "模型使用了哪些特征？",
    "当前模型的离线评估结果如何？",
    "研判报告如何核验证据？",
  ],
};

const DOMAINS: Array<{ value: KnowledgeDomain; label: string }> = [
  { value: "account_investigation", label: "账户研判" },
  { value: "system_explanation", label: "系统解释" },
];

export function AgentPanel({
  accountId,
  domain,
  onDomainChange,
  onCite,
}: {
  accountId: string;
  domain: KnowledgeDomain;
  onDomainChange: (domain: KnowledgeDomain) => void;
  onCite: (citation: AgentCitation) => void;
}) {
  const toast = useToast();
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [response, setResponse] = useState<AgentResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const submit = async () => {
    const text = question.trim();
    if (text.length < 2) {
      toast("请先输入研判问题");
      return;
    }
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setPending(true);
    setError(null);
    try {
      setResponse(await api.askAgent(accountId, text, domain, current.signal));
    } catch (reason) {
      if (!current.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (!current.signal.aborted) setPending(false);
    }
  };

  return (
    <div className="panel-stack agent">
      <div className="agent-intro">
        <div>
          <span className="eyebrow">证据研判助手</span>
          <h3>围绕当前账户提问</h3>
        </div>
        <span className="chip chip-guard">仅辅助人工研判</span>
      </div>

      <ProviderCard />

      <div className="field">
        <span className="field-label">知识域</span>
        <Segmented
          label="研判助手知识域"
          options={DOMAINS}
          value={domain}
          onChange={(value) => {
            onDomainChange(value);
            setQuestion("");
          }}
        />
      </div>

      <form
        className="field"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="field-label" htmlFor="agent-question">
          问题
        </label>
        <textarea
          id="agent-question"
          className="agent-question"
          rows={3}
          maxLength={2000}
          value={question}
          placeholder={PRESETS[domain][0]}
          onChange={(event) => setQuestion(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void submit();
            }
          }}
        />
        <div className="agent-suggestions" aria-label="推荐问题">
          {PRESETS[domain].map((preset) => (
            <button key={preset} type="button" className="suggestion" onClick={() => setQuestion(preset)}>
              {preset}
            </button>
          ))}
        </div>
        <div className="agent-submit-row">
          <small>Ctrl / ⌘ + Enter 发送</small>
          <button type="submit" className="command-button" disabled={pending}>
            {pending ? "研判中…" : "发送研判"}
          </button>
        </div>
      </form>

      <div aria-live="polite">
        {pending ? (
          <div className="agent-loading" aria-label="正在生成">
            <span />
            <span />
            <span />
          </div>
        ) : error ? (
          <p className="error-notice">{error}</p>
        ) : response ? (
          <AgentResult response={response} onCite={onCite} />
        ) : (
          <Empty>回答会绑定当前账户的证据包，并附带可点击的证据引用。</Empty>
        )}
      </div>
    </div>
  );
}

function ProviderCard() {
  const toast = useToast();
  const [session, setSession] = useState<AgentSessionStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState<AgentModel>("deepseek-v4-flash");
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .agentSession(controller.signal)
      .then(setSession)
      .catch(() => {
        if (!controller.signal.aborted) setSession(null);
      });
    return () => controller.abort();
  }, []);

  const active = Boolean(session?.active);

  const connect = async () => {
    if (apiKey.trim().length < 8) {
      toast("请输入有效的 DeepSeek API Key");
      return;
    }
    if (!authorized) {
      toast("请先确认已取得脱敏证据外发授权");
      return;
    }
    setBusy(true);
    try {
      setSession(await api.startAgentSession(apiKey.trim(), model));
      setApiKey("");
      setAuthorized(false);
      setExpanded(false);
      toast("DeepSeek 已连接");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : String(reason), "error");
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      setSession(await api.endAgentSession());
      toast("DeepSeek 临时会话已停用");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : String(reason), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={cx("provider-card", active && "connected")} aria-label="DeepSeek 连接">
      <div className="provider-head">
        <span className="provider-state">
          <span className={cx("status-dot", active && "ready")} />
          {active ? `DeepSeek ${session?.model ?? ""} 已连接` : "DeepSeek 未连接 · 使用确定性摘要"}
        </span>
        {active ? (
          <button type="button" className="link-button" disabled={busy} onClick={() => void disconnect()}>
            停用
          </button>
        ) : (
          <button type="button" className="link-button" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "收起" : "连接"}
          </button>
        )}
      </div>
      {active && session?.expires_at ? (
        <small className="muted">临时凭据将在 {formatClock(session.expires_at)} 失效，仅保存在服务端内存。</small>
      ) : null}
      {!active && expanded ? (
        <div className="provider-form">
          <div className="provider-row">
            <input
              type="password"
              maxLength={512}
              autoComplete="new-password"
              spellCheck={false}
              placeholder="DeepSeek API Key"
              aria-label="DeepSeek API Key"
              value={apiKey}
              onChange={(event) => setApiKey(event.currentTarget.value)}
            />
            <select
              aria-label="DeepSeek 模型"
              value={model}
              onChange={(event) => setModel(event.currentTarget.value as AgentModel)}
            >
              <option value="deepseek-v4-flash">V4 Flash</option>
              <option value="deepseek-v4-pro">V4 Pro</option>
            </select>
          </div>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={authorized}
              onChange={(event) => setAuthorized(event.currentTarget.checked)}
            />
            <span>我确认已获授权向 DeepSeek 发送当前脱敏证据</span>
          </label>
          <div className="provider-row">
            <small className="muted">Key 仅在服务端内存保留 30 分钟，不写入磁盘。</small>
            <button type="button" className="command-button command-small" disabled={busy} onClick={() => void connect()}>
              {busy ? "正在验证" : "验证并启用"}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function AgentResult({ response, onCite }: { response: AgentResponse; onCite: (citation: AgentCitation) => void }) {
  const isAi = response.generation_mode === "deepseek";
  const isSystem = response.knowledge_domain === "system_explanation";
  const status = isAi
    ? `DeepSeek ${response.provider_model ?? ""} · ${response.citation_repair_applied ? "引用已自动校正" : "已通过证据校验"}`
    : `确定性证据摘要 · ${fallbackReasonLabel(response.fallback_reason)}`;

  return (
    <article className="agent-result">
      <div className={cx("agent-notice", isAi ? "ai" : "fallback")} title={response.fallback_reason ?? undefined}>
        <strong>{status}</strong>
        <span>
          {isAi
            ? "AI 辅助研判结果仅供人工审核参考，不构成涉诈认定或处置依据。"
            : "以下摘要由系统依据已验证证据确定性生成。"}
        </span>
      </div>

      <div className="agent-assessment">
        <span>{isSystem ? "解释状态" : "研判状态"}</span>
        <strong>{ASSESSMENT_LABELS[response.assessment] ?? response.assessment}</strong>
      </div>

      <section>
        <h4>{isSystem ? "系统说明" : "研判结论"}</h4>
        <p className="agent-answer">
          <Narrative text={response.answer} citations={response.citations} onCite={onCite} />
        </p>
      </section>

      {response.key_findings.length ? (
        <section>
          <h4>关键依据</h4>
          <ol className="agent-findings">
            {response.key_findings.map((finding, index) => (
              <li key={index}>
                <Narrative text={finding} citations={response.citations} onCite={onCite} />
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section>
        <h4>{isSystem ? "版本依据" : "证据引用"}</h4>
        {response.citations.length ? (
          <div className="citation-list">
            {response.citations.map((citation, index) => (
              <button
                key={`${citation.kind}:${citation.id}`}
                type="button"
                className="citation"
                onClick={() => onCite(citation)}
              >
                <span className="citation-index">{String(index + 1).padStart(2, "0")}</span>
                <span>
                  <strong>{citation.label}</strong>
                  <small className="mono">
                    {CITATION_KIND_LABELS[citation.kind]} · {citation.id}
                  </small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <Empty>无可用引用</Empty>
        )}
      </section>

      <div className="agent-split">
        <section>
          <h4>局限性</h4>
          <BulletList items={response.limitations} empty="当前未补充其他局限性。" />
        </section>
        <section>
          <h4>{isSystem ? "参考建议" : "辅助处置建议"}</h4>
          <BulletList items={response.recommended_actions} empty="当前没有其他建议。" />
        </section>
      </div>

      <footer className="agent-meta">
        <span>模型 {response.model_version}</span>
        <span>数据 {response.data_version}</span>
        <span title={response.evidence_packet_sha256}>证据哈希 {response.evidence_packet_sha256.slice(0, 12)}…</span>
      </footer>
      {response.tool_trace.length ? (
        <div className="tool-trace" aria-label="工具调用轨迹">
          {response.tool_trace.map((trace, index) => (
            <span key={index} className={`trace trace-${trace.status}`} title={trace.detail ?? undefined}>
              {trace.tool}
            </span>
          ))}
        </div>
      ) : null}
    </article>
  );
}

function BulletList({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="plain-list">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** Replace `[路径:P-1]`-style markers in agent prose with numbered citation buttons. */
function Narrative({
  text,
  citations,
  onCite,
}: {
  text: string;
  citations: AgentCitation[];
  onCite: (citation: AgentCitation) => void;
}) {
  const index = new Map(citations.map((citation, position) => [citationMarker(citation), position]));
  const parts: ReactNode[] = [];
  const pattern = /\[(?:事实|路径|交易|模式|系统):[^\]]+\]/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const position = index.get(match[0]);
    if (start > cursor) parts.push(text.slice(cursor, start));
    if (position === undefined) {
      parts.push(match[0]);
    } else {
      const citation = citations[position];
      if (citation)
        parts.push(
          <button
            key={`${start}-${position}`}
            type="button"
            className="inline-citation"
            aria-label={`查看引用 ${position + 1}：${citation.label}`}
            onClick={() => onCite(citation)}
          >
            {position + 1}
          </button>,
        );
    }
    cursor = start + match[0].length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}
