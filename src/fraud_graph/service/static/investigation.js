"use strict";

function createTransactionLedger({ api, escapeHtml, formatEventTime, formatAmount, onInspect }) {
  const element = (id) => document.getElementById(id);
  const panel = element("ledger-panel");
  const direction = element("ledger-direction");
  const channel = element("ledger-channel");
  const table = element("ledger-table");
  const rows = element("ledger-rows");
  const status = element("ledger-status");
  const previous = element("ledger-prev");
  const next = element("ledger-next");
  const range = element("ledger-range");
  const windowLabel = element("ledger-window");
  const directions = { incoming: "流入", outgoing: "流出", self: "自转" };
  const limit = 14;
  let accountId = null;
  let offset = 0;
  let request = 0;
  let page = [];
  let loaded = false;

  function reset(message) {
    page = [];
    rows.replaceChildren();
    table.hidden = true;
    previous.disabled = true;
    next.disabled = true;
    range.textContent = "";
    status.textContent = message;
    status.hidden = !message;
  }

  async function refresh() {
    if (panel.hidden || !accountId) return;
    const current = ++request;
    reset("正在读取交易流水…");
    const params = new URLSearchParams({ direction: direction.value, offset, limit });
    if (channel.value) params.set("channel", channel.value);
    try {
      const result = await api(`/v1/accounts/${encodeURIComponent(accountId)}/transactions?${params}`);
      if (current !== request) return;
      page = result.items;
      loaded = true;
      windowLabel.textContent = `${formatEventTime(result.window_start)} 至 ${formatEventTime(result.window_end)}`;
      const selectedChannel = channel.value;
      channel.replaceChildren(new Option("全部渠道", ""), ...result.channels.map((name) => new Option(name, name)));
      channel.value = result.channels.includes(selectedChannel) ? selectedChannel : "";
      channel.disabled = !result.channels.length;
      status.textContent = page.length ? "" : "当前筛选条件下没有交易。";
      status.hidden = Boolean(page.length);
      table.hidden = !page.length;
      rows.innerHTML = page.map((item, index) => `
        <tr>
          <td><button type="button" class="ledger-open" data-ledger-index="${index}" aria-pressed="false" title="查看交易明细">${formatEventTime(item.event_time_utc)}</button></td>
          <td class="ledger-account">${escapeHtml(item.counterparty_id)}</td>
          <td><span class="trade-direction trade-${item.direction}">${directions[item.direction]}</span></td>
          <td class="numeric">${formatAmount.format(item.amount)}</td>
          <td>${escapeHtml(item.channel_type ?? "—")}</td>
        </tr>`).join("");
      const number = new Intl.NumberFormat("zh-CN");
      range.textContent = result.total
        ? `${number.format(result.offset + 1)}–${number.format(result.offset + page.length)} / ${number.format(result.total)} 笔`
        : "0 笔";
      previous.disabled = result.offset === 0;
      next.disabled = result.offset + result.limit >= result.total;
    } catch (error) {
      if (current !== request) return;
      reset(`流水加载失败。 ${error.message}`);
    }
  }

  direction.addEventListener("change", () => {
    offset = 0;
    channel.value = "";
    refresh();
  });
  channel.addEventListener("change", () => {
    offset = 0;
    refresh();
  });
  previous.addEventListener("click", () => {
    offset = Math.max(0, offset - limit);
    refresh();
  });
  next.addEventListener("click", () => {
    offset += limit;
    refresh();
  });
  rows.addEventListener("click", (event) => {
    const button = event.target.closest("[data-ledger-index]");
    if (!button) return;
    rows.querySelectorAll("button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    onInspect(page[Number(button.dataset.ledgerIndex)]);
  });

  return {
    selectAccount(account) {
      request += 1;
      accountId = account;
      offset = 0;
      loaded = false;
      channel.replaceChildren(new Option("全部渠道", ""));
      channel.disabled = true;
      windowLabel.textContent = "";
      reset("请选择账户。");
      refresh();
    },
    show() {
      panel.hidden = false;
      if (!loaded) refresh();
    },
    hide() {
      panel.hidden = true;
    },
  };
}

function bindDemoBacktest(api, escapeHtml, formatEventTime) {
  const dialog = document.getElementById("backtest-dialog");
  const content = document.getElementById("backtest-content");
  const percent = (value) => value === null || value === undefined ? "—" : `${(value * 100).toFixed(1)}%`;
  const metric = (value) => value === null || value === undefined ? "—" : value.toFixed(3);
  let loaded = false;

  document.getElementById("backtest-open").addEventListener("click", async () => {
    dialog.showModal();
    if (loaded) return;
    content.textContent = "正在读取模拟回测结果…";
    try {
      const result = await api("/v1/demo/backtest");
      const splits = { train: "训练", validation: "验证", test: "测试" };
      const rows = Object.entries(splits).flatMap(([key, label]) => (
        [["时序模型", result.model_metrics[key]], ["规则基线", result.rule_metrics[key]]]
          .map(([model, value]) => `<tr><th scope="row">${label} · ${model}</th>
            <td>${value.rows}</td><td>${value.positives}</td><td>${metric(value.pr_auc)}</td>
            <td>${percent(value.recall_at_top_fraction)}</td></tr>`)
      )).join("");
      content.innerHTML = `
        <div class="backtest-windows">
          <span>观察窗口 <strong>${result.observation_days} 天</strong></span>
          <span>预测窗口 <strong>${result.prediction_days} 天</strong></span>
          <span>标签成熟 <strong>${result.label_maturity_days} 天</strong></span>
        </div>
        <p>${formatEventTime(result.anchor_min)} 至 ${formatEventTime(result.anchor_max)} · ${result.anchor_count} 个观察时点</p>
        <div class="ledger-table" tabindex="0" role="region" aria-label="时序模型与规则基线对比">
          <table><thead><tr><th scope="col">分区 · 方法</th><th scope="col">样本</th><th scope="col">正样本</th><th scope="col">PR-AUC</th><th scope="col">Recall@Top5%</th></tr></thead>
          <tbody>${rows}</tbody></table>
        </div>
        <p>使用合成风险事件和标签可得时间。工作台的风险队列仍使用同一批模拟交易的静态回放模型。</p>
        <p class="backtest-versions">数据 ${escapeHtml(result.data_version)} · 样本 ${escapeHtml(result.sample_version)} · 模型 ${escapeHtml(result.model_version)}</p>`;
      loaded = true;
    } catch (error) {
      content.textContent = error.message;
    }
  });
}
