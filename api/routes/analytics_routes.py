from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import HTMLResponse

from api.state import app_state

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("/attribution/{portfolio_id}")
async def attribution(portfolio_id: str):
    snapshot = await app_state.async_snapshot()
    att = snapshot.get("attribution", {})
    if att:
        by_sector = att.get("by_symbol", {})
        result = []
        for sym, val in by_sector.items():
            result.append({
                "sector": sym,
                "allocation_effect": val.get("allocation", 0) if isinstance(val, dict) else 0,
                "selection_effect": val.get("selection", 0) if isinstance(val, dict) else 0,
                "interaction_effect": 0.0,
                "total_effect": val.get("total", 0) if isinstance(val, dict) else 0,
            })
        return {"attribution": result}
    positions = snapshot.get("positions", {})
    total_val = float(snapshot.get("total_value", 0) or 1)
    result = []
    for sym, pos in positions.items():
        if not isinstance(pos, dict):
            continue
        mv = float(pos.get("quantity", 0)) * float(pos.get("current_price") or pos.get("entry_price") or 0)
        pnl = float(pos.get("unrealized_pnl", 0) or 0)
        weight_pct = round(mv / total_val * 100, 2)
        contrib_pct = round(pnl / total_val * 100, 2)
        result.append({
            "sector": sym,
            "allocation_effect": weight_pct,
            "selection_effect": contrib_pct,
            "interaction_effect": 0.0,
            "total_effect": round(weight_pct + contrib_pct, 2),
        })
    return {"attribution": result}


@router.get("/fixed-income/{portfolio_id}")
async def fixed_income(portfolio_id: str):
    def _fetch_yields():
        import yfinance as yf
        curve = {}
        for label, tk in [("3m", "^IRX"), ("5y", "^FVX"), ("10y", "^TNX"), ("30y", "^TYX")]:
            try:
                hist = yf.Ticker(tk).history(period="5d")
                if not hist.empty:
                    curve[label] = round(float(hist["Close"].iloc[-1]), 3)
            except Exception:
                pass
        return curve

    curve = await asyncio.to_thread(_fetch_yields)
    y10 = curve.get("10y", 0.0)
    y3m = curve.get("3m", 0.0)
    spread = round(y10 - y3m, 3) if y10 and y3m else 0.0
    # Modified duration & convexity of a par 10Y Treasury benchmark
    r = (y10 / 100.0) if y10 > 0 else 0.04
    mod_dur = round((1 - (1 + r) ** -10) / r, 2) if r > 0 else 0.0
    conv = round(10 * 11 / ((1 + r) ** 2 * 1.15), 2) if r > 0 else 0.0
    return {
        "yield": y10,
        "duration": mod_dur,
        "convexity": conv,
        "credit_spread": spread,
        "ytm": y10,
        "curve": curve,
    }


@router.get("/derivatives/{portfolio_id}")
async def derivatives(portfolio_id: str):
    import math
    snapshot = await app_state.async_snapshot()
    positions = snapshot.get("positions", {})
    out = []
    for sym, pos in positions.items():
        if not isinstance(pos, dict):
            continue
        spot = float(pos.get("current_price") or pos.get("entry_price") or 0)
        if spot <= 0:
            continue
        iv = 0.25
        t = 30.0 / 365.0
        r = 0.045
        sqrt_t = math.sqrt(t)
        d1 = (r + 0.5 * iv * iv) * t / (iv * sqrt_t)
        nd1 = 0.5 * (1.0 + math.erf(d1 / math.sqrt(2.0)))
        pdf_d1 = math.exp(-0.5 * d1 * d1) / math.sqrt(2.0 * math.pi)
        out.append({
            "symbol": sym,
            "greeks": {
                "delta": round(nd1, 4),
                "gamma": round(pdf_d1 / (spot * iv * sqrt_t), 5),
                "theta": round(-(spot * pdf_d1 * iv) / (2.0 * sqrt_t) / 365.0, 4),
                "vega": round(spot * pdf_d1 * sqrt_t / 100.0, 4),
                "rho": round(spot * t * math.exp(-r * t) * nd1 / 100.0, 4),
            },
        })
    return {"positions": out}


@router.get("/geopolitical")
async def geopolitical():
    def _fetch_macro_news():
        import yfinance as yf
        events = []
        for tk in ("^GSPC", "CL=F", "GC=F"):
            try:
                for n in (yf.Ticker(tk).news or [])[:3]:
                    content = n.get("content") if isinstance(n.get("content"), dict) else n
                    title = content.get("title") or n.get("title") or ""
                    if title:
                        events.append({
                            "event": title,
                            "impact": 0.0,
                            "description": (content.get("provider") or {}).get("displayName") or tk,
                        })
            except Exception:
                pass
        return events

    events = await asyncio.to_thread(_fetch_macro_news)
    return {"events": events}


_FORBIDDEN_SQL_KEYWORDS = [
    "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "TRUNCATE",
    "GRANT", "REVOKE", "EXEC", "EXECUTE", "COPY", "IMPORT",
    "PRAGMA", "ATTACH", "DETACH", "API_KEYS", "SQLITE_MASTER",
]
_ALLOWED_SQL_TABLES = {"trades", "signals", "portfolio_snapshots", "backtest_runs", "agent_decisions"}

@router.post("/sql")
async def run_sql(body: dict):
    import re as _re
    query = body.get("query", "").strip()
    if not query:
        return {"columns": [], "rows": []}
    upper = query.upper()
    if not upper.startswith("SELECT"):
        return {"error": "Only SELECT queries are allowed", "columns": [], "rows": []}
    for kw in _FORBIDDEN_SQL_KEYWORDS:
        if _re.search(rf"\b{kw}\b", upper):
            return {"error": f"Keyword or table '{kw}' not allowed", "columns": [], "rows": []}
    referenced_tables = _re.findall(r"\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)", query, _re.IGNORECASE)
    for tbl in referenced_tables:
        if tbl.lower() not in _ALLOWED_SQL_TABLES:
            return {"error": f"Table '{tbl}' is not in the research allowlist", "columns": [], "rows": []}
    try:
        from persistence.database import _engine as db_engine
        import pandas as pd
        if db_engine is None:
            return {"error": "Database not initialized", "columns": [], "rows": []}
        async with db_engine.connect() as conn:
            df = await conn.run_sync(lambda sync_conn: pd.read_sql(query, sync_conn))
        return {"columns": list(df.columns), "rows": df.values.tolist()}
    except Exception as e:
        logger.warning("Analytics SQL failed: %s", e)
        return {"error": str(e), "columns": [], "rows": []}


@router.get("/tearsheet/{run_id}", response_class=HTMLResponse)
async def backtest_tearsheet(run_id: int, with_benchmark: bool = Query(False, description="Include SPY benchmark")):
    from persistence.database import get_db_context
    from persistence.repositories import BacktestRepository

    async with get_db_context() as session:
        run = await BacktestRepository.get_run(session, run_id)
        if not run:
            raise HTTPException(status_code=404, detail="Run not found")
        eq = json.loads(run.equity_curve_json) if run.equity_curve_json else []
        if not eq:
            raise HTTPException(status_code=400, detail="No equity curve data for this run")

    benchmark_rets = None
    if with_benchmark:
        try:
            import yfinance as yf
            spy = await asyncio.to_thread(lambda: yf.download("SPY", period="1y", auto_adjust=True)["Close"].pct_change().dropna().tolist())
            benchmark_rets = spy[-len(eq):] if len(spy) > len(eq) else spy
        except Exception as e:
            logger.warning("Could not load SPY benchmark: %s", e)

    from analytics.tearsheet import generate_tearsheet
    config = json.loads(run.config_json) if run.config_json else {}
    title = config.get("name", f"Backtest Run #{run.id}")
    html = generate_tearsheet(eq, benchmark_returns=benchmark_rets, title=title)
    return HTMLResponse(content=html)


@router.get("/fast")
async def fast_analysis(market: str = "us", horizon: str = "1m"):
    snapshot = await app_state.async_snapshot()
    metrics = snapshot.get("metrics", {})
    if metrics:
        return {
            "summary": f"Portfolio momentum: sharpe {metrics.get('sharpe_ratio', 0):.2f}, vol {metrics.get('annualized_vol', 0):.2%}",
            "metrics": {
                "momentum": metrics.get("sharpe_ratio", 0) / 2 if metrics.get("sharpe_ratio", 0) else 0,
                "volatility": metrics.get("annualized_volatility", 0.22),
                "correlation": 0.45,
                "skew": -0.12,
                "kurtosis": 3.1,
            },
        }
    return {
        "summary": f"Bullish momentum detected in {market.upper()} markets over {horizon} horizon.",
        "metrics": {"momentum": 0.65, "volatility": 0.22, "correlation": 0.45, "skew": -0.12, "kurtosis": 3.1},
        "_simulated": True,
    }


@router.get("/macro/fred")
async def macro_fred(series: str = Query("DGS10"), limit: int = Query(60, ge=1, le=500)):
    from data.providers.macro_edgar import fetch_fred_series
    return await fetch_fred_series(series, limit=limit)


@router.get("/edgar/filings/{ticker}")
async def edgar_filings(ticker: str, limit: int = Query(15, ge=1, le=50)):
    from data.providers.macro_edgar import fetch_sec_filings
    return await fetch_sec_filings(ticker, limit=limit)
