"""Finnhub market data provider using the official Finnhub REST v1 API."""

from __future__ import annotations

import logging
import os
from typing import Any

import httpx

logger = logging.getLogger(__name__)

_BASE_URL = "https://finnhub.io/api/v1"


class FinnhubProvider:
    """Real Finnhub REST client with graceful error handling when API key is absent."""

    def __init__(self, api_key: str | None = None, timeout: float = 10.0) -> None:
        self.api_key = api_key or os.environ.get("FINNHUB_API_KEY", "")
        self.timeout = timeout

    def _get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        if not self.api_key:
            return {"error": "FINNHUB_API_KEY not configured"}
        query = dict(params or {})
        query["token"] = self.api_key
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.get(f"{_BASE_URL}{path}", params=query)
                resp.raise_for_status()
                return resp.json()
        except Exception as exc:
            logger.warning("Finnhub request %s failed: %s", path, exc)
            return {"error": str(exc)}

    def get_quote(self, symbol: str) -> dict[str, Any]:
        return self._get("/quote", {"symbol": symbol.upper()})

    def get_company_news(self, symbol: str, from_date: str, to_date: str) -> list[dict[str, Any]]:
        data = self._get("/company-news", {"symbol": symbol.upper(), "from": from_date, "to": to_date})
        return data if isinstance(data, list) else []

    def get_financials(self, symbol: str, metric: str = "all") -> dict[str, Any]:
        data = self._get("/stock/metric", {"symbol": symbol.upper(), "metric": metric})
        return data if isinstance(data, dict) else {}
