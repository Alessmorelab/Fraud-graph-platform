# TraceGraph · 反诈资金链研判平台

面向反诈运营分析员的研判工作台。按风险分数筛出优先复核账户，在资金图上追踪多跳转账，核对每一笔交易，再用带引用的研判摘要辅助复核。

[本地演示](#本地演示) · [技术设计](#技术设计) · [历史样本结果](#历史样本结果) · [数据接入与运行手册](docs/operations.zh-CN.md)

## 本地演示

使用 Python 3.12+。首次安装需要下载依赖。演示从合成交易现算风险分数、图快照和证据报告，默认使用本地确定性摘要，无需业务数据或 API Key。

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/fraud-graph demo
```

打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)，在风险队列搜索 **`DEMO-001`**。

1. 在资金图中定位流入示例账户的交易，沿中转账户查看两跳转出链路。展开资金路径可核对交易 ID、金额和时间。
2. 在「研判助手」提问「为什么该账户值得优先复核？」，查看分数、资金路径和流向模式的引用，再打开研判报告核对详情。
3. 切换到「动态图快照」比较不同观察时点，或进入「案例复核」查看与证据包 SHA-256 绑定的示例案例。

端口占用时可运行 `.venv/bin/fraud-graph demo --port 8081`。服务绑定本机回环地址，退出后清理演示产物。

## 技术设计

```mermaid
flowchart LR
    A["版本化交易明细"] --> B["滚动快照与特征"]
    A --> C["时序路径搜索"]
    B --> D["账户风险排序"]
    C --> E["研判工作台"]
    D --> E
    E --> F["引用校验与复核"]
```

| 能力 | 实现 |
| --- | --- |
| 交易接入与动态图 | 用 PyArrow 规范化 XLSX 交易并按年月写入 Parquet。DuckDB 按 28 天窗口、7 天步长构建有向资金图，分别保留交易事件边和聚合账户对边，逐快照对账交易笔数与金额。 |
| 风险排序与模型评估 | 用 scikit-learn 比较规则、行为、图结构、快照变化、无监督异常和画像特征。固定账户级训练、验证和测试划分，按验证集选型，以 PR-AUC、Recall@Top5% 和 Lift 衡量稀有风险样本的排序表现。 |
| 资金路径与证据 | 路径搜索约束交易方向、时间顺序、相邻交易间隔、金额连续性和最大跳数。关联账户、流向模式和报告都保留可追溯的交易依据。数据、特征、模型和评分通过版本清单串联。 |
| 研判 Agent | DeepSeek Tool Calling 通过只读工具查询当前账户证据。校验正文引用与证据包 ID，隔离跨账户请求。外部模型不可用或输出未通过校验时，回退到由同一证据包生成的确定性摘要。 |
| 全栈工作台 | FastAPI 同时托管 API 与静态工作台。风险队列、交互资金图、快照时间轴、报告和复核页贯穿同一条调查流程。 |

## 历史样本结果

| 项目 | 结果 |
| --- | --- |
| 图谱规模 | 11,087 个账户、904,395 笔交易、106,250 条聚合有向账户对边 |
| 快照审计 | 24 个滚动快照，源交易覆盖率 100%，观察窗口外的未来交易 0 笔 |
| 静态回溯锁定测试 | ROC-AUC 0.9573，PR-AUC 0.1753，Recall@Top5% 50.0%，Lift@Top5% 9.99× |

锁定测试集包含 2,217 个账户和 12 个正样本。消融显示，账户画像贡献了大部分排序表现，资金图提供可核对的研判依据，并为模型带来小幅增益。历史标签缺少风险发生和标签可得时间，因此表中模型数字属于静态回溯。报告与 Agent 均用于人工辅助研判。

- [图谱统计与时间窗口审计](results/graph-statistics.md)
- [锁定测试与置信区间](docs/task2-model-performance.md)
- [基线对比与画像消融](docs/baseline-comparison.md)
- [Agent 工具及引用校验](docs/agent-integration.zh-CN.md)

## 代码入口

| 模块 | 目录 |
| --- | --- |
| 接入、快照和时点特征 | [data](src/fraud_graph/data) · [graph](src/fraud_graph/graph) · [features](src/fraud_graph/features) |
| 风险评分与评估 | [modeling](src/fraud_graph/modeling) · [temporal](src/fraud_graph/temporal) |
| 资金路径、证据包和 Agent | [evidence](src/fraud_graph/evidence) · [agent](src/fraud_graph/agent) |
| FastAPI 和前端工作台 | [service](src/fraud_graph/service) |
