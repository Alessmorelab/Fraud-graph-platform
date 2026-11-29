# 数据接入与运行手册

首次体验请从 [合成数据演示](../README.md#本地演示) 开始。下面的流程用于自有数据回放、结果复核和接口联调。

## 使用自有数据回放

在仓库根目录执行以下命令。每一步都会在终端输出 JSON 清单，下一步使用清单中的版本号。将示例路径和占位参数替换为实际值。

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -e '.[dev]'
source .venv/bin/activate

fraud-graph ingest --source-dir /path/to/source --config config/default.yaml
fraud-graph build-graph-snapshots --data-version <data-version>
fraud-graph build-features --data-version <data-version>

fraud-graph run-retrospective-experiment \
  --feature-version <feature-version> \
  --snapshot-set-version <snapshot-set-version> \
  --allow-static-labels

fraud-graph build-task3-artifacts \
  --experiment-version <experiment-version> \
  --candidate-limit 40 --case-limit 5 --top-k 20

fraud-graph serve --score-version <score-version> --case-sample-version <case-sample-version>
```

输入工作簿及字段见[数据字典](data-dictionary.md)和[默认配置](../config/default.yaml)。源交易时间归一到 UTC，接入层同时保存本地时间和稳定的版本内交易 ID。时点特征使用半开区间 `[as_of-lookback, as_of)`，风险标签单独存放。图快照默认每 7 天观察过去 28 天，相邻时间分区之间保留一个完整窗口的隔离期。静态回溯产物标记为 `production_eligible=false`。

若只需行为基线，运行 `fraud-graph train --feature-version <feature-version> --feature-set behavior --allow-static-labels`，再运行 `fraud-graph score --model-version <model-version>`。若标签表具备 `risk_event_at` 和 `label_available_at`，使用 `build-temporal-samples` 和 `train-temporal` 构建和训练时序样本。两条命令的帮助可用 `fraud-graph <command> --help` 查看。

## 服务入口

| 路径 | 用途 |
| --- | --- |
| `/` · `/snapshots` · `/reviews` | 风险工作台、滚动图快照、案例复核 |
| `/docs` | OpenAPI 接口文档 |
| `GET /health/live` · `GET /health/ready` | 存活和就绪检查 |
| `GET /v1/operations/summary` · `GET /v1/accounts` | 运营概览和风险队列 |
| `GET /v1/accounts/{account_id}/workspace` | 账户研判数据 |
| `GET /v1/accounts/{account_id}/transactions` | 观察窗口流水。支持 `direction`、`channel`、`offset` 和 `limit`，响应携带数据来源和窗口边界。 |
| `GET /v1/demo/backtest` | 演示模式下的合成时序回测。按训练、验证和测试分段返回模型与规则基线指标。 |
| `GET /v1/accounts/{account_id}/evidence` | 结构化证据包 |
| `GET /v1/accounts/{account_id}/report?view=html` | 可浏览的确定性研判报告 |
| `GET /v1/graph-snapshots` | 滚动图快照索引 |
| `POST /v1/agent/query` | 账户研判与系统解释 |

FastAPI 同时托管工作台和 API。默认情况下，案例复核为只读；写入需要上游可信 IAM 和显式服务配置，具体见[部署边界](production-readiness.md)。DeepSeek 默认关闭，开启方式见 [Agent 接入说明](agent-integration.zh-CN.md)。

## 产物与复核

| 目录 | 内容 |
| --- | --- |
| `var/normalized/<data_version>/` | 清单、账户表、标签表、按年月分区的交易 Parquet |
| `var/features/<feature_version>/` | 清单与账户时点特征 |
| `var/artifacts/graph_snapshots/<snapshot_set_version>/` | 全局统计、对账审计、滚动快照的节点、聚合边和交易事件 |
| `var/artifacts/retrospective_experiments/<experiment_version>/` | 固定划分、验证和锁定测试预测、模型、系数与评估报告 |
| `var/artifacts/scores/<score_version>/` | 批量评分与版本清单 |
| `var/artifacts/task3/<version>/` | 候选根账户、Top-20 关联、路径、资金流向模式和证据包 |
| `var/artifacts/case_samples/<case_sample_version>/` | 哈希绑定的案例、确定性报告和复核模板 |

用 `fraud-graph accept-task4 --case-sample-dir <case-dir>` 检查证据字段及 Markdown 渲染一致性。关联命中率依赖案件关系真值。人工复核要求每案两名独立复核员，意见冲突交由独立仲裁员，自动预检单独记录。详细的统计及复核流程见[快照构建](task-1-snapshots.zh-CN.md)和[证据复核说明](task-3-4-acceptance.zh-CN.md)。

## 开发检查

```bash
make verify
```

Docker 镜像使用 `fraud-graph` 作为入口点。可用 `docker build -t tracegraph .` 构建。数据回放和服务部署需要为容器挂载运行目录及所需源文件。
