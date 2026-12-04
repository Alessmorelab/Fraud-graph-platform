# ---- frontend ---------------------------------------------------------------
FROM node:22-slim AS web
WORKDIR /build/web
COPY web/package.json web/package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY web/ ./
# Vite writes the bundle to ../src/fraud_graph/webui
RUN mkdir -p ../src/fraud_graph && npm run build

# ---- runtime ----------------------------------------------------------------
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN groupadd --system app && useradd --system --gid app --create-home app
WORKDIR /app

COPY pyproject.toml README.md LICENSE ./
COPY src ./src
COPY --from=web /build/src/fraud_graph/webui ./src/fraud_graph/webui
COPY config ./config
RUN pip install .

RUN mkdir -p /app/var && chown -R app:app /app
USER app

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=60s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health/live', timeout=2)"
ENTRYPOINT ["fraud-graph"]
CMD ["demo", "--host", "0.0.0.0"]
