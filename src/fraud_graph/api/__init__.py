"""HTTP layer: FastAPI application factory, routers and frontend hosting."""

from fraud_graph.api.app import API_PREFIX, create_app

__all__ = ["API_PREFIX", "create_app"]
