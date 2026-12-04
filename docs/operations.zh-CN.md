# 数据接入与运行手册

首次体验请从 [合成数据演示](../README.md#快速开始) 开始。下面的流程用于自有数据回放、结果复核和接口联调。

## 使用自有数据回放

在仓库根目录执行以下命令。每一步都会在终端输出 JSON 清单，下一步使用清单中的版本号。

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -e '.[dev]'
source .venv/bin/activate

# 前端只需构建一次（产物写入 src/fraud_graph/webui）
(cd web && npm install && npm run build)

fraud-graph ingest --source-dir dataset --config config/default.yaml
fraud-graph build-graph-snapshots --data-version <data-version>
fraud-graph build-features --data-version <data-version>

fraud-graph run-retrospective-experiment \
  --feature-version <feature-version> \
  --snapshot-set-version <snapshot-set-version> \
  --allow-static-labels

fraud-graph build-investigations \
  --experiment-version <experiment-version> \
  --candidate-limit 40 --case-limit 5 --top-k 20

fraud-graph serve --score-version <score-version> --case-sample-version <case-sample-version>
```

输入工作簿及字段见[数据字典](data-dictionary.md)和[默认配置](../config/default.yaml)。源交易时间归一到 UTC，接入层同时保存本地时间和稳定的版本内交易 ID。时点特征使用半开区间 `[as_of-lookback, as_of)`，风险标签单独存放。图快照默认每 7 天观察过去 28 天，相邻时间分区之间保留一个完整窗口的隔离期。静态回溯产物标记为 `production_eligible=false`。

若只需行为基线，运行 `fraud-graph train --feature-version <feature-version> --feature-set behavior --allow-static-labels`，再运行 `fraud-graph score --model-version <model-version>`。若标签表具备 `risk_event_at` 和 `label_available_at`，使用 `build-temporal-samples` 和 `train-temporal` 构建和训练时序样本。所有命令的参数可用 `fraud-graph <command> --help` 查看。

## 前端开发

```bash
fraud-graph demo            # 终端 1：API 与合成数据，端口 8080
cd web && npm run dev       # 终端 2：Vite 开发服务器，端口 5173，自动代理 /api
```

`TRACEGRAPH_API` 环境变量可让 Vite 代理到其他后端地址。服务端默认从 `src/fraud_graph/webui` 读取前端构建产物，也可以用 `FRAUD_GRAPH_WEB_DIST` 指向其他目录。

## 服务入口

| 路径 | 用途 |
| --- | --- |
| `/` · `/accounts/{id}` · `/snapshots` · `/reviews/{case}` | 风险工作台、滚动图快照、案例复核（前端路由） |
| `/api/docs` | OpenAPI 接口文档 |
| `GET /health/live` · `GET /health/ready` | 存活和就绪检查 |
| `GET /api/v1/operations/summary` · `GET /api/v1/accounts` | 运营概览和风险队列 |
| `GET /api/v1/accounts/{account_id}/workspace` | 账户研判数据（证据包 + 关联账户） |
| `GET /api/v1/accounts/{account_id}/transactions` | 观察窗口流水，支持 `direction`、`channel`、`offset`、`limit` |
| `GET /api/v1/accounts/{account_id}/evidence` | 结构化证据包 |
| `GET /api/v1/accounts/{account_id}/report?view=html` | 可浏览的确定性研判报告；省略 `view` 返回 Markdown |
| `GET /api/v1/graph-snapshots` · `GET /api/v1/graph-snapshots/{id}` | 滚动图快照索引与抽样子图 |
| `GET /api/v1/investigations/manifest` · `/roots` · `/{account_id}/graph` | 预计算的研判包 |
| `GET /api/v1/reviews/cases` · `/status` · `/templates/{name}` | 案例复核（默认只读） |
| `POST /api/v1/agent/query` | 账户研判与系统解释 |
| `GET /api/v1/demo/backtest` | 仅演示模式：合成数据时序回测 |

默认情况下，案例复核为只读；写入需要上游可信 IAM 和显式服务配置，具体见[部署边界](production-readiness.md)。DeepSeek 默认关闭，开启方式见 [Agent 接入说明](agent-integration.zh-CN.md)。

## 产物目录

| 目录 | 内容 |
| --- | --- |
| `var/normalized/<data_version>/` | 清单、账户表、标签表、按年月分区的交易 Parquet |
| `var/features/<feature_version>/` | 清单与账户时点特征 |
| `var/artifacts/graph_snapshots/<snapshot_set_version>/` | 全局统计、对账审计、滚动快照的节点、聚合边和交易事件 |
| `var/artifacts/retrospective_experiments/<experiment_version>/` | 固定划分、验证和锁定测试预测、模型、系数与评估报告 |
| `var/artifacts/scores/<score_version>/` | 批量评分与版本清单 |
| `var/artifacts/investigation_bundles/<bundle_version>/` | 候选根账户、Top-K 关联、路径、资金流向模式和证据包 |
| `var/artifacts/case_samples/<case_sample_version>/` | 哈希绑定的案例、确定性报告和复核模板 |

用 `fraud-graph accept-reports --case-sample-dir <case-dir>` 检查证据字段及 Markdown 渲染一致性。人工复核要求每案两名独立复核员，意见冲突交由独立仲裁员，自动预检单独记录。快照统计口径见[滚动图快照](graph-snapshots.zh-CN.md)，研判包见[研判包说明](investigation-bundle.zh-CN.md)。

## 开发检查

```bash
make verify        # ruff + mypy + pytest + 前端类型检查与构建
```

Docker 镜像会在构建阶段编译前端，入口为 `fraud-graph`：

```bash
docker build -t tracegraph .
docker run --rm -p 8080:8080 tracegraph demo --host 0.0.0.0
```

数据回放和正式服务需要为容器挂载 `var/` 运行目录及源文件。
