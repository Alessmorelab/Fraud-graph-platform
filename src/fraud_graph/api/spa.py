"""Serve the compiled React workbench (``web/``) from the API process.

The frontend is built by Vite into ``src/fraud_graph/webui`` (or the directory named by
``FRAUD_GRAPH_WEB_DIST``). Every non-API GET falls back to ``index.html`` so client-side
routes such as ``/snapshots`` work on reload. When no build is present the service
still runs and the root page explains how to build the frontend.
"""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse, Response

WEB_DIST_ENV = "FRAUD_GRAPH_WEB_DIST"
PACKAGED_WEB_DIST = Path(__file__).resolve().parent.parent / "webui"
RESERVED_PREFIXES = ("api", "health", "static")
IMMUTABLE_CACHE = "public, max-age=31536000, immutable"

MISSING_BUILD_PAGE = """<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>TraceGraph · 前端未构建</title>
    <style>
      body { font: 15px/1.6 system-ui, sans-serif; margin: 12vh auto; max-width: 560px;
             padding: 0 24px; color: #1f2937; }
      code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; }
      pre { background: #111827; color: #e5e7eb; padding: 14px 16px; border-radius: 8px; }
    </style>
  </head>
  <body>
    <h1>TraceGraph API 已启动</h1>
    <p>没有找到前端构建产物。先构建工作台，再刷新本页：</p>
    <pre>cd web
npm install
npm run build</pre>
    <p>API 文档：<a href="/api/docs">/api/docs</a></p>
  </body>
</html>
"""


def resolve_web_dist(explicit: Path | None = None) -> Path:
    if explicit is not None:
        return explicit
    configured = os.environ.get(WEB_DIST_ENV)
    return Path(configured) if configured else PACKAGED_WEB_DIST


def mount_spa(app: FastAPI, dist: Path) -> None:
    """Register the catch-all route. Must be called after every API route."""
    root = dist.resolve()
    index = root / "index.html"

    @app.get("/", include_in_schema=False, response_model=None)
    @app.get("/{path:path}", include_in_schema=False, response_model=None)
    def frontend(path: str = "") -> Response:
        first_segment = path.split("/", 1)[0]
        if first_segment in RESERVED_PREFIXES:
            raise HTTPException(status_code=404, detail="not found")
        if path:
            candidate = (root / path).resolve()
            if candidate.is_file() and candidate.is_relative_to(root):
                headers = {"Cache-Control": IMMUTABLE_CACHE} if path.startswith("assets/") else {}
                return FileResponse(candidate, headers=headers)
            if "." in path.rsplit("/", 1)[-1]:
                # A missing file (e.g. an old hashed bundle) must not return index.html.
                raise HTTPException(status_code=404, detail="not found")
        if index.is_file():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return HTMLResponse(MISSING_BUILD_PAGE, headers={"Cache-Control": "no-store"})
