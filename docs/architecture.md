# Architecture

TraceGraph is a batch-first pipeline that turns raw transfer records into versioned,
auditable artifacts, plus a read-only service and a React workbench on top of them.

```text
XLSX extract ──► contract validation ──► Parquet lake (per data_version)
                                              │
              ┌───────────────────────────────┼───────────────────────────────┐
              ▼                               ▼                               ▼
   rolling graph snapshots          as-of account features           temporal samples
              │                               │                               │
              └──────────────► retrospective / temporal training ◄────────────┘
                                              │
                                       batch score store
                                              │
                         investigation bundle (paths, associations, cases)
                                              │
                         FastAPI service  ◄───┴───►  temporal path engine (DuckDB)
                                │
                         React workbench (web/)
```

Every stage writes an immutable directory keyed by a content-derived version and a
`manifest.json` that names the upstream versions it was built from. The service refuses to
start when the score, model, feature and data versions do not chain together.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/fraud_graph/data` | Source contracts, XLSX ingestion, Parquet lake and manifests |
| `src/fraud_graph/graph` | Rolling snapshot builder, DuckDB event repository, temporal path engine |
| `src/fraud_graph/features` | Point-in-time account features over `[as_of - lookback, as_of)` |
| `src/fraud_graph/modeling` | Rule baseline, risk model, retrospective experiment and evaluation |
| `src/fraud_graph/temporal` | Label-time aware samples and temporal model training |
| `src/fraud_graph/evidence` | Evidence packets, flow patterns, associations, investigation bundle, case packages |
| `src/fraud_graph/agent` | Evidence-grounded investigation agent with citation verification and deterministic fallback |
| `src/fraud_graph/service` | Artifact-backed `ServiceState`, snapshot view, report renderer, review workflow |
| `src/fraud_graph/api` | FastAPI factory, routers under `/api/v1`, middleware, SPA hosting |
| `web/` | React 19 + TypeScript + Vite workbench, built into `src/fraud_graph/webui` |

## HTTP layer

`fraud_graph.api.create_app(state)` builds the application:

- routers are grouped by area (`accounts`, `agent`, `graph-snapshots`, `investigations`,
  `reviews`, `operations`) and mounted under `/api/v1`; health checks live at `/health/*`;
- `ArtifactNotReadyError` maps to `503` and `ProductionSafetyError` to `409` through global
  handlers, while unknown accounts and cases are translated to `404` at the call site so that a
  stray `KeyError` elsewhere still surfaces as a `500`;
- middleware adds a request ID (caller-supplied IDs are echoed only when they are safe to
  reflect), a `Server-Timing` header and basic security headers;
- the compiled workbench is served by a catch-all route registered last; hashed assets get
  immutable caching, `index.html` is revalidated, and client-side routes such as
  `/accounts/<id>` work on reload.

`ServiceState` loads scores and features once, pre-ranks the risk queue and keeps a small LRU
cache of computed evidence packets so the workspace, report and agent see the same packet for
an account without re-running the path search.

## Data contracts

All identifiers are stored as opaque strings. Transaction time is normalised to UTC while the
source-local timestamp is retained for behavioural features. Amounts use `DECIMAL(20,2)` in the
normalised layer and are cast to floating point only inside model feature computation.

Labels used for temporal modelling must include:

```text
account_id
label
risk_event_at
label_available_at
case_id (optional but strongly recommended)
```

`label_available_at` controls what was knowable at each historical anchor; `risk_event_at`
defines the prediction target. They are not interchangeable. Without them the pipeline only
runs a retrospective (static) experiment and marks every artifact `production_eligible=false`.

## Evidence semantics

The path engine searches directed paths with monotonically ordered event times, bounded gaps,
bounded hops and configurable amount continuity. Each fact references normalised transaction
IDs. Model importance can nominate candidate edges, but only deterministic validation can place
an edge in an evidence packet.

Evidence grades:

- **A**: scored account, behavioural facts, and one or more source-backed multi-hop paths;
- **B**: scored account and transaction facts, but no qualifying multi-hop path;
- **C**: score with no observed transaction evidence. The score alone is not case evidence.

## Workbench

The frontend is a single-page React app with a tiny history router (`/`, `/accounts/:id`,
`/snapshots`, `/reviews/:caseId`). Notable pieces:

- `features/workbench/fundGraphLayout.ts` lays out evidence paths as a layered left-to-right
  fund flow (upstream hops ← account → downstream hops) and aggregates all transactions
  between the same ordered pair of accounts into one edge;
- `features/snapshots/snapshotLayout.ts` selects a "key relationships" subgraph and places it
  with `d3-force`, seeded deterministically so the same snapshot always looks the same;
- `lib/labels.ts` is the single place where pipeline codes and English narratives are
  localised for display;
- agent answers render `[路径:…]`-style citation markers as buttons that focus the cited path,
  transaction, fact or pattern in the workbench.

## Security boundary

The service does not embed credentials or implement its own identity system. In a real
deployment it must sit behind an approved API gateway with mTLS/OAuth, role- and
purpose-based authorisation, field-level access control, encrypted storage, managed secrets,
immutable audit events and retention policies. Review submissions are disabled unless the
process is started with trusted gateway-injected reviewer identity headers.

Raw account identifiers are not written to general application logs; `fraud_graph.observability`
emits a short one-way reference for operational correlation.
