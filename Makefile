.PHONY: install web lint typecheck test web-check verify demo

install:
	.venv/bin/python -m pip install -e '.[dev]'
	cd web && npm install

web:
	cd web && npm run build

lint:
	.venv/bin/ruff check src tests

typecheck:
	.venv/bin/mypy src

test:
	PYTHONPATH=src .venv/bin/pytest

web-check:
	cd web && npm run build

verify: lint typecheck test web-check

demo: web
	.venv/bin/fraud-graph demo
