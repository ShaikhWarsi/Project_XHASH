from __future__ import annotations
import asyncio
import hmac
import logging
import math
import os
import time

import pandas as pd
import yfinance as yf
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from api.state import app_state
from api.services.motd_service import get_motd
from api.websocket_manager import manager

DEV_MODE = os.getenv("DEV_MODE", "true").lower() in ("true", "1", "yes")


async def _verify_ws_auth(websocket: WebSocket) -> bool:
    """Enforce API key authentication on WebSocket handshakes when auth is enabled."""
    if os.environ.get("AUTH_DISABLED", "").lower() in ("1", "true", "yes"):
        return True
    expected = (
        getattr(getattr(websocket, "app", None), "state", None)
        and getattr(websocket.app.state, "api_key", None)
    ) or os.environ.get("TRADING_ENGINE_API_KEY") or os.environ.get("API_KEY")
    if not expected:
        return True
    token = websocket.query_params.get("api_key", "")
    if not token:
        auth_hdr = websocket.headers.get("authorization", "")
        if auth_hdr.lower().startswith("bearer "):
            token = auth_hdr[7:].strip()
    if token and hmac.compare_digest(token, expected):
        return True
    await websocket.close(code=1008, reason="Unauthorized")
    return False

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ws", tags=["websocket"])

from .market_data_constants import POPULAR_SYMBOLS as _POPULAR_SYMBOL_DICT
POPULAR_SYMBOLS = [s["symbol"] for s in _POPULAR_SYMBOL_DICT]

try:
    from cachetools import TTLCache
    _price_history: TTLCache = TTLCache(maxsize=500, ttl=3600)
    _volume_cache: TTLCache = TTLCache(maxsize=500, ttl=300)
except ImportError:
    _price_history: dict[str, list[float]] = {}
    _volume_cache: dict[str, int] = {}

_price_cache: dict[str, float] = {}
_price_cache_lock = asyncio.Lock()
_cache_last_refresh = 0.0
_is_refreshing = False
_CACHE_TTL = float(os.environ.get("WS_PRICE_CACHE_TTL", "60.0"))


async def _refresh_price_cache(symbols: list[str] | None = None):
    global _cache_last_refresh, _is_refreshing
    async with _price_cache_lock:
        now = time.time()
        if now - _cache_last_refresh < _CACHE_TTL or _is_refreshing:
            return
        _is_refreshing = True
    symbols = symbols or POPULAR_SYMBOLS
    prices = {}
    try:
        _CHUNK_SIZE = 30
        for i in range(0, len(symbols), _CHUNK_SIZE):
            chunk = symbols[i:i + _CHUNK_SIZE]
            df = await asyncio.to_thread(
                lambda s=chunk: yf.download(s, period="1d", group_by="ticker", progress=False)
            )
            if df.empty:
                continue
            for sym in chunk:
                try:
                    if isinstance(df.columns, pd.MultiIndex) and sym in df.columns.levels[0]:
                        price = float(df[sym]["Close"].iloc[-1])
                    elif sym in df.columns:
                        price_val = df[sym].iloc[-1] if hasattr(df[sym], "iloc") else float(df[sym])
                        price = float(price_val) if not isinstance(price_val, float) else price_val
                    else:
                        continue
                    if math.isnan(price) or math.isinf(price):
                        continue
                    prices[sym] = price
                except Exception:
                    logger.debug("Failed to extract price for symbol in chunk")
    except Exception as e:
        logger.warning("Batch price refresh failed: %s", e)
    finally:
        async with _price_cache_lock:
            if prices:
                _price_cache.update(prices)
            _cache_last_refresh = time.time()
            _is_refreshing = False


@router.websocket("/prices")
async def ws_prices(websocket: WebSocket, symbols: str = ""):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("prices", websocket)
    tracked = [s.upper().strip() for s in symbols.split(",") if s.strip()] or POPULAR_SYMBOLS
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=5.0)
                if msg == '{"type":"pong"}': mc.last_pong = time.time(); continue
            except asyncio.TimeoutError:
                pass
            await _refresh_price_cache(tracked)
            async with _price_cache_lock:
                prices = dict(_price_cache)
            data = {}
            for sym in tracked:
                price = prices.get(sym)
                if price is not None and not math.isnan(price) and not math.isinf(price):
                    prev = _price_history.get(sym)
                    openPrice = prev[0] if prev and len(prev) > 0 else price
                    change = price - openPrice
                    change_pct = (change / openPrice * 100) if openPrice else 0.0
                    if sym not in _price_history:
                        _price_history[sym] = []
                    _price_history[sym].append(price)
                    if len(_price_history[sym]) > 20:
                        _price_history[sym].pop(0)
                    data[sym] = {
                        "price": price,
                        "change": round(change, 2),
                        "changePercent": round(change_pct, 2),
                        "volume": _volume_cache.get(sym, 0),
                        "marketCap": 0,
                    }
            if data:
                await websocket.send_json({
                    "type": "prices",
                    "data": data,
                    "timestamp": time.time()
                })
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_prices error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/portfolio")
async def ws_portfolio(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("portfolio", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=5.0)
                if msg == '{"type":"pong"}': mc.last_pong = time.time(); continue
            except asyncio.TimeoutError:
                pass
            snapshot = await app_state.async_snapshot()
            await websocket.send_json({
                "type": "portfolio",
                "data": snapshot,
                "timestamp": time.time()
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_portfolio error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/orders")
async def ws_orders(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("orders", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=1.0)
                if msg == '{"type":"pong"}': mc.last_pong = time.time(); continue
            except asyncio.TimeoutError:
                pass
            orders = await app_state.async_get_open_orders() if app_state and hasattr(app_state, 'async_get_open_orders') else []
            await websocket.send_json({
                "type": "orders",
                "data": orders,
                "timestamp": time.time()
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_orders error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/orderbook/{symbol}")
async def ws_orderbook(websocket: WebSocket, symbol: str):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect(f"orderbook:{symbol}", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=2.0)
                if msg == '{"type":"pong"}':
                    mc.last_pong = time.time()
                    continue
            except asyncio.TimeoutError:
                pass
            sym = symbol.upper()
            bids: list[list[float]] = []
            asks: list[list[float]] = []
            base_price = 0.0
            try:
                info = await asyncio.to_thread(lambda: yf.Ticker(sym).info or {})
                bid = float(info.get("bid") or 0.0)
                ask = float(info.get("ask") or 0.0)
                bid_sz = float(info.get("bidSize") or 100.0)
                ask_sz = float(info.get("askSize") or 100.0)
                base_price = float(info.get("regularMarketPrice") or info.get("currentPrice") or 0.0)
                if bid > 0:
                    bids.append([round(bid, 4), bid_sz])
                if ask > 0:
                    asks.append([round(ask, 4), ask_sz])
            except Exception:
                pass
            await websocket.send_json({
                "type": "orderbook",
                "data": {"symbol": sym, "bids": bids, "asks": asks, "basePrice": base_price},
                "timestamp": time.time(),
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_orderbook error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/trades/{symbol}")
async def ws_trades(websocket: WebSocket, symbol: str):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect(f"trades:{symbol}", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=3.0)
                if msg == '{"type":"pong"}':
                    mc.last_pong = time.time()
                    continue
            except asyncio.TimeoutError:
                pass
            sym = symbol.upper()
            trades_out: list[dict] = []
            try:
                df = await asyncio.to_thread(lambda: yf.Ticker(sym).history(period="1d", interval="1m"))
                if df is not None and not df.empty:
                    tail = df.tail(5)
                    for idx, row in tail.iterrows():
                        o_px = float(row.get("Open", 0))
                        c_px = float(row.get("Close", 0))
                        vol = float(row.get("Volume", 0))
                        if c_px > 0:
                            trades_out.append({
                                "price": round(c_px, 4),
                                "size": vol,
                                "time": idx.strftime("%H:%M:%S") if hasattr(idx, "strftime") else str(idx),
                                "side": "buy" if c_px >= o_px else "sell",
                            })
            except Exception:
                pass
            await websocket.send_json({
                "type": "trades",
                "data": trades_out,
                "timestamp": time.time(),
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_trades error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/signals")
async def ws_social_signals(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("signals", websocket)
    try:
        while True:
            data = await asyncio.wait_for(websocket.receive_json(), timeout=60)
            if data.get("type") == "signal":
                broadcast = {
                    "type": "signal",
                    "data": data.get("data", {}),
                }
                for conn in manager.get_connections("signals"):
                    try:
                        await conn.ws.send_json(broadcast)
                    except Exception as e:
                        logger.warning("ws_social_signals broadcast error: %s", e)

    except (WebSocketDisconnect, asyncio.TimeoutError):
        pass
    except Exception as e:
        logger.warning("ws_social_signals error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/motd")
async def ws_motd(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("motd", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=30.0)
                if msg == '{"type":"pong"}': mc.last_pong = time.time(); continue
            except asyncio.TimeoutError:
                pass
            motd = get_motd()
            await websocket.send_json({
                "type": "motd",
                "data": motd,
                "timestamp": time.time(),
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_motd error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/news")
async def ws_news(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("news", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=60.0)
                if msg == '{"type":"pong"}':
                    mc.last_pong = time.time()
                    continue
            except asyncio.TimeoutError:
                pass
            items: list[dict] = []
            try:
                raw_news = await asyncio.to_thread(lambda: yf.Ticker("SPY").news or [])
                for n in raw_news[:15]:
                    content = n.get("content") if isinstance(n.get("content"), dict) else n
                    items.append({
                        "title": content.get("title") or n.get("title", ""),
                        "publisher": (content.get("provider") or {}).get("displayName") or n.get("publisher", ""),
                        "link": (content.get("canonicalUrl") or {}).get("url") or n.get("link", ""),
                        "published": content.get("pubDate") or n.get("providerPublishTime", ""),
                    })
            except Exception:
                pass
            await manager.broadcast("news", {
                "type": "news",
                "data": {"items": items},
                "timestamp": time.time(),
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_news error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/calendar")
async def ws_calendar(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("calendar", websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=60.0)
                if msg == '{"type":"pong"}':
                    mc.last_pong = time.time()
                    continue
            except asyncio.TimeoutError:
                pass
            cal_data: dict = {}
            try:
                cal = await asyncio.to_thread(lambda: yf.Ticker("AAPL").calendar)
                if isinstance(cal, dict):
                    cal_data = {k: (v.isoformat() if hasattr(v, "isoformat") else str(v)) for k, v in cal.items()}
            except Exception:
                pass
            await manager.broadcast("calendar", {
                "type": "calendar",
                "data": cal_data,
                "timestamp": time.time(),
            })

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_calendar error: %s", e)
    finally:
        await manager.disconnect(mc)


@router.websocket("/collaboration")
async def ws_collaboration(websocket: WebSocket):
    if not await _verify_ws_auth(websocket):
        return
    mc = await manager.connect("collaboration", websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == '{"type":"pong"}':
                mc.last_pong = time.time()
                continue
            if '"type":"ping"' in msg or '"type": "ping"' in msg:
                await websocket.send_text('{"type":"pong"}')
                continue
            try:
                import json
                payload = json.loads(msg)
            except Exception:
                payload = {"type": "message", "data": msg}
            await manager.broadcast("collaboration", {
                **payload,
                "timestamp": time.time(),
            })
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning("ws_collaboration error: %s", e)
    finally:
        await manager.disconnect(mc)
