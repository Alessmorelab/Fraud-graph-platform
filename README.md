# TraceGraph · 反诈资金链路研判平台

[![CI](https://github.com/Alessmorelab/fraud-graph-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/Alessmorelab/fraud-graph-platform/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Python 3.12+](https://img.shields.io/badge/python-3.12%2B-3776ab)
![React 19](https://img.shields.io/badge/react-19-61dafb)

> An auditable fund-flow graph workbench for fraud investigation: versioned transaction
> graphs, risk ranking, time-ordered money paths, and an evidence-grounded assistant whose
> every claim cites a transaction, path or fact. Built with FastAPI, DuckDB, scikit-learn and
> React.

TraceGraph 把原始转账流水变成**可追溯的研判证据**：按时间滚动构建有向资金图，给账户做风险排序，在资金图上搜索满足时间顺序与金额连续性的多跳链路，并在工作台里把分数、链路、单笔交易和带引用的研判摘要串成一条完整的复核流程。

这是一个个人项目，起源于一次反诈资金图谱比赛，之后重写了前后端并以 MIT 协议开源。

## 功能

- **风险工作台**：按风险分数排列账户队列；资金图以「上游 ← 当前账户 → 下游」分层展示多跳链路，同一账户对的多笔交易聚合为一条边；点击账户或资金边查看明细，一键切换到关联账户继续研判。
- **交易流水**：观察窗口内的分页流水，可按资金方向和渠道筛选。
- **证据包**：风险摘要、结构化事实、资金汇聚 / 分散 / 快速中转 / 双向互转模式、局限性说明，以及可下载的确定性研判报告（HTML / Markdown）。
- **研判助手**：围绕当前账户提问。回答中的每个 `[路径:…]`、`[交易:…]` 引用都会被服务端校验，点击即可在图中定位；未配置外部模型时自动退回确定性摘要。
- **动态图快照**：28 天窗口、7 天步长的滚动快照，支持播放、趋势曲线和重点关系子图。
- **案例复核**：与证据包 SHA-256 绑定的案例包，支持双人独立主审与仲裁模板，默认只读。

## 快速开始

需要 Python 3.12+ 和 Node.js 20.19+。

```bash
git clone https://github.com/Alessmorelab/fraud-graph-platform.git
cd fraud-graph-platform

python3.12 -m venv .venv
.venv/bin/python -m pip install -e .
(cd web && npm install && npm run build)   # 构建前端到 src/fraud_graph/webui

.venv/bin/fraud-graph demo
```

打开 <http://127.0.0.1:8080>。演示模式会从合成交易现场构建图快照、特征、风险模型、研判包和时序回测，无需真实数据或 API Key；退出后清理临时产物。端口被占用时使用 `--port 8081`。

也可以直接用 Docker：

```bash
docker build -t tracegraph .
docker run --rm -p 8080:8080 tracegraph
```

### 演示路径

1. 在队列中搜索 `DEMO-001`（或直接打开 `/accounts/DEMO-001`）。在「链路」页签选择一条两跳路径，图谱会只保留这条链路。
2. 点击资金边查看聚合的多笔交易；点击关联账户后选择「以该账户为中心研判」。
3. 在「研判助手」点一个推荐问题，再点击回答里的引用编号，跳转到对应的路径、交易或证据。
4. 右上角「时序回测」对比时序模型与规则基线；「动态图快照」和「案例复核」在顶部导航。

## 架构

```mermaid
flowchart LR
    A["XLSX 交易明细"] --> B["Parquet 数据湖<br/>(按数据版本)"]
    B --> C["滚动图快照"]
    B --> D["时点账户特征"]
    C --> E["回溯 / 时序建模"]
    D --> E
    E --> F["批量风险评分"]
    F --> G["研判包<br/>路径 · 关联 · 案例"]
    B --> H["时序路径引擎<br/>(DuckDB)"]
    F --> I["FastAPI /api/v1"]
    G --> I
    H --> I
    I --> J["React 工作台"]
```

| 层 | 实现 |
| --- | --- |
| 数据接入 | PyArrow 规范化 XLSX，按年月写入 Parquet；每一步产出带上游版本号的清单，服务启动时校验整条版本链 |
| 动态图 | DuckDB 按 28 天窗口、7 天步长构建有向资金图，同时保留交易事件边和聚合账户对边，逐快照对账笔数与金额 |
| 风险排序 | scikit-learn 比较规则、行为、图结构、快照变化、无监督异常和画像特征；固定账户级划分，以 PR-AUC、Recall@Top5% 和 Lift 评估 |
| 资金路径 | 约束交易方向、时间顺序、相邻间隔、金额比例和最大跳数；所有证据都回指源交易 ID |
| 研判助手 | DeepSeek Tool Calling 只读取当前账户证据；服务端校验引用白名单、隔离跨账户请求，失败时退回确定性摘要 |
| 服务 | FastAPI 按领域拆分路由，统一错误映射、请求 ID 与安全响应头，并托管前端构建产物 |
| 前端 | React 19 + TypeScript + Vite；分层资金流向图、d3-force 快照布局、深浅色主题 |

更多细节见 [架构说明](docs/architecture.md)。

## 项目结构

```text
src/fraud_graph/
  data/        数据契约、XLSX 接入、Parquet 清单
  graph/       快照构建、DuckDB 事件仓库、时序路径引擎
  features/    时点账户特征
  modeling/    规则基线、风险模型、回溯实验与评估
  temporal/    带标签时间的时序样本与训练
  evidence/    证据包、资金流向模式、关联排序、研判包、案例包
  agent/       研判助手：工具、提示词、引用校验、确定性降级
  service/     读取产物的应用状态、快照视图、报告渲染、复核流程
  api/         FastAPI 应用工厂、/api/v1 路由、中间件、前端托管
web/           React 工作台（npm run dev / npm run build）
config/        默认配置
dataset/       历史脱敏数据（见下方数据说明）
docs/ results/ 文档与历史实验结果
```

## 在历史数据上的结果

| 项目 | 结果 |
| --- | --- |
| 图谱规模 | 11,087 个账户、904,395 笔交易、106,250 条聚合有向账户对边 |
| 快照审计 | 24 个滚动快照，源交易覆盖率 100%，观察窗口外的未来交易 0 笔 |
| 静态回溯锁定测试 | ROC-AUC 0.9573，PR-AUC 0.1753，Recall@Top5% 50.0%，Lift@Top5% 9.99× |

锁定测试集只有 2,217 个账户、12 个正样本，置信区间较宽。消融显示账户画像贡献了大部分排序表现，资金图主要提供可核对的研判依据并带来小幅增益。历史标签缺少风险发生时间和标签可得时间，因此这些都是**静态回溯**数字，所有产物都标记为 `production_eligible=false`。

- [图谱统计与快照审计](results/graph-statistics.md)
- [锁定测试与置信区间](docs/model-performance.md) · [基线对比与画像消融](docs/baseline-comparison.md)
- [研判包与案例复核](docs/investigation-bundle.zh-CN.md) · [Agent 接入与引用校验](docs/agent-integration.zh-CN.md)

## 使用自有数据

```bash
fraud-graph ingest --source-dir dataset --config config/default.yaml
fraud-graph build-graph-snapshots --data-version <data-version>
fraud-graph build-features --data-version <data-version>
fraud-graph run-retrospective-experiment --feature-version <fv> --snapshot-set-version <sv> --allow-static-labels
fraud-graph build-investigations --experiment-version <experiment-version>
fraud-graph serve --score-version <score-version> --case-sample-version <case-sample-version>
```

每条命令都会输出 JSON 清单，下一步使用其中的版本号。字段要求见 [数据字典](docs/data-dictionary.md)，完整流程、接口列表和产物目录见 [运行手册](docs/operations.zh-CN.md)。

## 开发

```bash
.venv/bin/python -m pip install -e '.[dev]'
make verify                 # ruff、mypy、pytest、前端类型检查与构建

fraud-graph demo            # 终端 1：后端 + 合成数据（8080）
cd web && npm run dev       # 终端 2：前端热更新（5173，代理 /api）
```

## 数据说明

`dataset/` 中是比赛主办方提供的**已脱敏**历史数据（账户表、交易边表、风险标签表，账户 ID 与地区编码均已脱敏），仅用于复现上面的历史结果。MIT 协议只覆盖本仓库的源代码和文档，**不覆盖这些数据**；如需再分发或用于其他用途，请先确认原始数据的使用条款。演示模式和测试只使用合成数据。

## 使用边界

TraceGraph 是辅助人工研判的工具。风险分数、资金链路和研判助手的输出都不构成涉诈认定，也不应直接用于自动止付、冻结或其他客户处置。生产部署所需的身份认证、权限、审计与模型审批见 [部署边界](docs/production-readiness.md)。

## License

[MIT](LICENSE) © 2026 Alessmorelab
