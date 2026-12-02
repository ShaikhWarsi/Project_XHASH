"""FRED macro series and SEC EDGAR filings client."""

from __future__ import annotations

import csv
import io
import logging
import os
from typing import Any

import httpx

logger = logging.getLogger(__name__)

_SEC_USER_AGENT = os.environ.get("SEC_EDGAR_USER_AGENT", "QuantTerminal/1.0 (research@quantterminal.local)")


async def fetch_fred_series(series_id: str, limit: int = 60) -> dict[str, Any]:
    """Fetch public FRED macro series via fredgraph.csv (no API key required)."""
    sid = series_id.upper().strip()
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(url)
            resp.raise_for_status()
        reader = csv.reader(io.StringIO(resp.text))
        rows = list(reader)
        if len(rows) <= 1:
            return {"series": sid, "observations": []}
        obs: list[dict[str, Any]] = []
        for dt, val in rows[1:]:
            if val and val != ".":
                try:
                    obs.append({"date": dt, "value": float(val)})
                except ValueError:
                    pass
        return {"series": sid, "observations": obs[-limit:]}
    except Exception as exc:
        logger.warning("FRED fetch failed for %s: %s", sid, exc)
        return {"series": sid, "observations": [], "error": str(exc)}


async def fetch_sec_filings(ticker: str, limit: int = 15) -> dict[str, Any]:
    """Fetch recent SEC EDGAR filings for a ticker via data.sec.gov."""
    sym = ticker.upper().strip()
    headers = {"User-Agent": _SEC_USER_AGENT, "Accept": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=12.0, headers=headers) as client:
            tickers_resp = await client.get("https://www.sec.gov/files/company_tickers.json")
            tickers_resp.raise_for_status()
            mapping = tickers_resp.json()
            cik_num = None
            entity_title = sym
            for item in mapping.values():
                if str(item.get("ticker", "")).upper() == sym:
                    cik_num = str(item["cik_str"]).zfill(10)
                    entity_title = item.get("title", sym)
                    break
            if not cik_num:
                return {"symbol": sym, "cik": None, "filings": []}

            sub_resp = await client.get(f"https://data.sec.gov/submissions/CIK{cik_num}.json")
            sub_resp.raise_for_status()
            recent = sub_resp.json().get("filings", {}).get("recent", {})
            forms = recent.get("form", [])
            dates = recent.get("filingDate", [])
            acc_nums = recent.get("accessionNumber", [])
            docs = recent.get("primaryDocument", [])
            filings = []
            for i in range(min(limit, len(forms))):
                acc_clean = str(acc_nums[i]).replace("-", "")
                filings.append({
                    "form": forms[i],
                    "filingDate": dates[i] if i < len(dates) else "",
                    "accessionNumber": acc_nums[i] if i < len(acc_nums) else "",
                    "url": f"https://www.sec.gov/Archives/edgar/data/{int(cik_num)}/{acc_clean}/{docs[i]}" if i < len(docs) else "",
                })
            return {"symbol": sym, "cik": cik_num, "entity": entity_title, "filings": filings}
    except Exception as exc:
        logger.warning("SEC EDGAR fetch failed for %s: %s", sym, exc)
        return {"symbol": sym, "cik": None, "filings": [], "error": str(exc)}
