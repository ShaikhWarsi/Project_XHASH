from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

import yfinance as yf
from fastapi import APIRouter, HTTPException, Query

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/options", tags=["options"])

_chain_cache: dict[str, tuple[list, float]] = {}
_CHAIN_TTL = 300.0


@router.get("/chain/{symbol}")
async def get_options_chain(symbol: str):
    now = datetime.now(timezone.utc).timestamp()
    key = symbol.upper()

    if key in _chain_cache:
        data, ts = _chain_cache[key]
        if now - ts < _CHAIN_TTL:
            return {"symbol": key, "calls": data[0], "puts": data[1], "cached": True}

    try:
        ticker = yf.Ticker(key)
        expirations = await asyncio.to_thread(lambda: ticker.options)
        if not expirations:
            raise HTTPException(404, f"No options chain for {key}")
        nearest = expirations[0]
        opt = await asyncio.to_thread(lambda: ticker.option_chain(nearest))
        if opt is None:
            raise HTTPException(404, f"No options data for {key}")
    except HTTPException:
        raise
    except Exception as e:
        logger.warning("Failed to fetch options chain for %s: %s", key, e)
        if key in _chain_cache:
            data, ts = _chain_cache[key]
            return {"symbol": key, "calls": data[0], "puts": data[1], "cached": True, "stale": True}
        raise HTTPException(502, f"Options data unavailable for {key}")

    calls_raw = opt.calls.to_dict("records") if hasattr(opt.calls, "to_dict") else []
    puts_raw = opt.puts.to_dict("records") if hasattr(opt.puts, "to_dict") else []

    def _bs_greeks(spot: float, strike: float, t_years: float, iv: float, is_call: bool) -> dict:
        import math
        if spot <= 0 or strike <= 0 or t_years <= 0 or iv <= 0:
            return {}
        r = 0.045
        sqrt_t = math.sqrt(t_years)
        d1 = (math.log(spot / strike) + (r + 0.5 * iv * iv) * t_years) / (iv * sqrt_t)
        d2 = d1 - iv * sqrt_t
        nd1 = 0.5 * (1.0 + math.erf(d1 / math.sqrt(2.0)))
        pdf_d1 = math.exp(-0.5 * d1 * d1) / math.sqrt(2.0 * math.pi)
        delta = nd1 if is_call else nd1 - 1.0
        gamma = pdf_d1 / (spot * iv * sqrt_t)
        vega = spot * pdf_d1 * sqrt_t / 100.0
        theta = (-(spot * pdf_d1 * iv) / (2.0 * sqrt_t) - r * strike * math.exp(-r * t_years) * (0.5 * (1.0 + math.erf((d2 if is_call else -d2) / math.sqrt(2.0))))) / 365.0
        return {
            "delta": round(delta, 4),
            "gamma": round(gamma, 5),
            "theta": round(theta, 4),
            "vega": round(vega, 4),
        }

    try:
        spot_price = float(getattr(ticker, "fast_info", {}).get("lastPrice") or 0.0)
    except Exception:
        spot_price = 0.0
    try:
        exp_dt = datetime.strptime(nearest, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        t_years = max((exp_dt - datetime.now(timezone.utc)).total_seconds() / (365.0 * 86400.0), 1 / 365.0)
    except Exception:
        t_years = 30.0 / 365.0

    def serialize(rows, is_call: bool):
        out = []
        for r in rows:
            iv = float(r["impliedVolatility"]) if r.get("impliedVolatility") else None
            strike = float(r.get("strike", 0) or 0)
            greeks = _bs_greeks(spot_price, strike, t_years, iv, is_call) if iv else {}
            out.append({
                "strike": strike,
                "lastPrice": r.get("lastPrice", 0),
                "bid": r.get("bid", 0),
                "ask": r.get("ask", 0),
                "change": r.get("change", 0),
                "percentChange": r.get("percentChange", 0),
                "volume": r.get("volume", 0) or 0,
                "openInterest": r.get("openInterest", 0) or 0,
                "impliedVolatility": round(iv, 4) if iv else None,
                "inTheMoney": r.get("inTheMoney", False),
                "expiration": nearest,
                **greeks,
            })
        return out

    calls = serialize(calls_raw, True)
    puts = serialize(puts_raw, False)

    _chain_cache[key] = ([calls, puts, nearest], now)

    return {
        "symbol": key,
        "expiration": nearest,
        "expirations": expirations[:10],
        "calls": calls,
        "puts": puts,
        "cached": False,
    }


@router.get("/vol-surface/{symbol}")
async def get_vol_surface(symbol: str):
    """Compute a real implied-volatility surface across available expirations and strikes."""
    key = symbol.upper()
    try:
        ticker = yf.Ticker(key)
        expirations = await asyncio.to_thread(lambda: list(ticker.options or [])[:5])
        if not expirations:
            return {"symbol": key, "strikes": [], "expiries": [], "iv": []}

        now_dt = datetime.now(timezone.utc)
        chains = await asyncio.gather(
            *(asyncio.to_thread(lambda exp=exp: ticker.option_chain(exp)) for exp in expirations)
        )

        expiry_days: list[int] = []
        strike_sets: list[set[float]] = []
        iv_maps: list[dict[float, float]] = []

        for exp, opt in zip(expirations, chains):
            exp_dt = datetime.strptime(exp, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            days = max(1, int((exp_dt - now_dt).total_seconds() / 86400))
            expiry_days.append(days)
            m: dict[float, float] = {}
            for row in (opt.calls.to_dict("records") if hasattr(opt.calls, "to_dict") else []):
                st = row.get("strike")
                iv = row.get("impliedVolatility")
                if st is not None and iv is not None and float(iv) > 0:
                    m[float(st)] = float(iv)
            strike_sets.append(set(m.keys()))
            iv_maps.append(m)

        common = sorted(set.intersection(*strike_sets)) if strike_sets else []
        if len(common) < 3:
            all_strikes = sorted(set.union(*strike_sets)) if strike_sets else []
            step = max(1, len(all_strikes) // 20)
            strikes = all_strikes[::step][:20]
        else:
            step = max(1, len(common) // 20)
            strikes = common[::step][:20]

        iv_grid = [
            [round(iv_maps[ei].get(st, 0.25), 4) for ei in range(len(expiry_days))]
            for st in strikes
        ]
        return {"symbol": key, "strikes": strikes, "expiries": expiry_days, "iv": iv_grid}
    except Exception as exc:
        logger.warning("Vol surface failed for %s: %s", key, exc)
        return {"symbol": key, "strikes": [], "expiries": [], "iv": []}
