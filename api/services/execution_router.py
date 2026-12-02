from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from core.models import Order, OrderSide, OrderStatus, OrderType, PortfolioState, Position

logger = logging.getLogger(__name__)


class ExecutionRouter:
    """Unified execution router bridging paper portfolio, live brokers, and OMS routes."""

    def __init__(self) -> None:
        self._active_provider: str | None = None
        self._active_config: dict[str, Any] = {}
        self._executor: Any = None
        self._connected: bool = False

    def status(self) -> dict[str, Any]:
        return {
            "connected": self._connected,
            "provider": self._active_provider,
            "mode": "live" if self._connected and self._executor is not None else "paper",
        }

    async def connect_broker(self, provider: str, config: dict[str, str]) -> dict[str, Any]:
        """Instantiate and connect a live broker executor."""
        p = provider.lower().strip()
        executor: Any = None
        if p == "alpaca":
            from execution.live.alpaca import AlpacaExecutor
            executor = AlpacaExecutor(
                api_key=config.get("api_key", ""),
                secret_key=config.get("api_secret", ""),
                paper=str(config.get("paper", "true")).lower() == "true",
            )
        elif p == "ibkr":
            from execution.live.ibkr import IBKRBroker
            executor = IBKRBroker(
                host=config.get("host", "127.0.0.1"),
                port=int(config.get("port", "7497")),
                client_id=int(config.get("client_id", "1")),
            )
        elif p in ("binance", "coinbase", "kraken", "bybit", "okx", "kucoin", "gate", "htx", "bitget"):
            from execution.live.ccxt import CCXTExecutor
            executor = CCXTExecutor(
                exchange_id=p,
                api_key=config.get("api_key", ""),
                secret=config.get("api_secret", ""),
                sandbox=str(config.get("sandbox", "false")).lower() == "true",
            )
        else:
            return {"connected": False, "message": f"Unsupported broker: {provider}"}

        ok = await asyncio.to_thread(executor.connect)
        if ok:
            self._active_provider = p
            self._active_config = dict(config)
            self._executor = executor
            self._connected = True
            return {"connected": True, "provider": p, "message": f"Connected to {p}"}
        return {"connected": False, "provider": p, "message": f"Failed to connect to {p}"}

    def disconnect_broker(self) -> None:
        if self._executor is not None:
            try:
                self._executor.disconnect()
            except Exception as exc:
                logger.warning("Broker disconnect warning: %s", exc)
        self._executor = None
        self._active_provider = None
        self._active_config = {}
        self._connected = False

    def _apply_paper_fill(
        self,
        app_state: Any,
        symbol: str,
        side: str,
        quantity: float,
        fill_price: float,
    ) -> None:
        """Update app_state._portfolio positions and cash on a paper fill."""
        portfolio = getattr(app_state, "_portfolio", None)
        if portfolio is None or fill_price <= 0:
            return

        sym = symbol.upper()
        s = side.upper()
        positions: dict[str, Position] = portfolio.positions
        existing = positions.get(sym)
        notional = quantity * fill_price

        if s in ("BUY", "COVER"):
            portfolio.cash = float(portfolio.cash) - notional
            if existing:
                new_qty = existing.quantity + quantity
                if abs(new_qty) < 1e-9:
                    positions.pop(sym, None)
                else:
                    avg = (
                        (existing.entry_price * existing.quantity + notional) / new_qty
                        if existing.quantity > 0
                        else fill_price
                    )
                    positions[sym] = Position(
                        symbol=sym,
                        quantity=new_qty,
                        side=OrderSide.BUY if new_qty > 0 else OrderSide.SHORT,
                        entry_price=avg,
                        current_price=fill_price,
                    )
            else:
                positions[sym] = Position(
                    symbol=sym,
                    quantity=quantity,
                    side=OrderSide.BUY,
                    entry_price=fill_price,
                    current_price=fill_price,
                )
        else:
            # SELL or SHORT
            portfolio.cash = float(portfolio.cash) + notional
            if existing:
                new_qty = existing.quantity - quantity
                if abs(new_qty) < 1e-9:
                    positions.pop(sym, None)
                else:
                    positions[sym] = Position(
                        symbol=sym,
                        quantity=new_qty,
                        side=OrderSide.BUY if new_qty > 0 else OrderSide.SHORT,
                        entry_price=existing.entry_price,
                        current_price=fill_price,
                    )
            else:
                positions[sym] = Position(
                    symbol=sym,
                    quantity=-quantity,
                    side=OrderSide.SHORT,
                    entry_price=fill_price,
                    current_price=fill_price,
                )

        portfolio.total_value = float(portfolio.cash) + sum(
            p.quantity * p.current_price for p in positions.values()
        )

    async def submit_order(
        self,
        app_state: Any,
        *,
        symbol: str,
        side: str,
        quantity: float,
        order_type: str = "MARKET",
        price: float | None = None,
        stop_price: float | None = None,
        mode: str = "paper",
        order_id: str | None = None,
    ) -> dict[str, Any]:
        """Route an order to either the connected live broker or the paper portfolio."""
        oid = order_id or f"ord_{uuid.uuid4().hex[:12]}"
        sym = symbol.upper()
        s = side.upper()
        ot = order_type.upper()

        use_live = mode == "live" or (mode == "auto" and self._connected and self._executor is not None)
        if use_live and self._connected and self._executor is not None:
            order_obj = Order(
                order_id=oid,
                symbol=sym,
                side=OrderSide[s] if s in OrderSide.__members__ else OrderSide.BUY,
                quantity=quantity,
                order_type=OrderType[ot] if ot in OrderType.__members__ else OrderType.MARKET,
                price=price,
                stop_price=stop_price,
            )
            fill = await asyncio.to_thread(self._executor.submit_order, order_obj)
            if fill is None:
                return {"order_id": oid, "status": "REJECTED", "mode": "live", "provider": self._active_provider}
            return {
                "order_id": fill.order_id or oid,
                "symbol": sym,
                "side": s,
                "quantity": fill.quantity,
                "price": fill.price,
                "status": "FILLED",
                "mode": "live",
                "provider": self._active_provider,
            }

        # Paper execution path
        fill_price = float(price or 0.0)
        if fill_price <= 0 and ot == "MARKET":
            # Look up existing position price or latest quote if available
            portfolio = getattr(app_state, "_portfolio", None)
            if portfolio and sym in portfolio.positions:
                fill_price = float(portfolio.positions[sym].current_price or portfolio.positions[sym].entry_price or 0.0)
        if ot == "MARKET" and fill_price > 0:
            self._apply_paper_fill(app_state, sym, s, quantity, fill_price)
            status = OrderStatus.FILLED.value
        elif ot == "MARKET":
            status = OrderStatus.FILLED.value
        else:
            status = OrderStatus.SUBMITTED.value

        return {
            "order_id": oid,
            "symbol": sym,
            "side": s,
            "quantity": quantity,
            "price": fill_price or None,
            "status": status,
            "mode": "paper",
        }

    async def flatten_all(self, app_state: Any) -> dict[str, Any]:
        """Cancel all open orders and flatten all open positions across paper & live."""
        cancelled_orders = 0
        closed_positions = 0
        errors: list[str] = []

        # 1. Cancel open paper/OMS orders
        for order in getattr(app_state, "orders", []):
            st = str(order.get("status", "")).upper()
            if st in ("PENDING", "SUBMITTED", "OPEN", "PARTIAL"):
                order["status"] = "CANCELLED"
                cancelled_orders += 1

        # 2. Flatten paper portfolio positions
        portfolio: PortfolioState | None = getattr(app_state, "_portfolio", None)
        if portfolio is not None:
            for sym, pos in list(portfolio.positions.items()):
                qty = abs(float(pos.quantity))
                if qty <= 0:
                    continue
                close_side = "SELL" if pos.quantity > 0 else "BUY"
                px = float(pos.current_price or pos.entry_price or 0.0)
                if px > 0:
                    self._apply_paper_fill(app_state, sym, close_side, qty, px)
                else:
                    portfolio.positions.pop(sym, None)
                closed_positions += 1

        # 3. Cancel & flatten on connected live broker
        if self._connected and self._executor is not None:
            try:
                open_orders = await asyncio.to_thread(self._executor.get_open_orders)
                for o in open_orders:
                    try:
                        ok = await asyncio.to_thread(self._executor.cancel_order, o.order_id)
                        if ok:
                            cancelled_orders += 1
                    except Exception as exc:
                        errors.append(f"cancel {o.order_id}: {exc}")
            except Exception as exc:
                errors.append(f"live get_open_orders: {exc}")

            try:
                live_port = await asyncio.to_thread(self._executor.get_portfolio)
                for sym, pos in live_port.positions.items():
                    qty = abs(float(pos.quantity))
                    if qty <= 0:
                        continue
                    close_side = OrderSide.SELL if pos.quantity > 0 else OrderSide.BUY
                    close_order = Order(
                        symbol=sym,
                        side=close_side,
                        quantity=qty,
                        order_type=OrderType.MARKET,
                    )
                    try:
                        fill = await asyncio.to_thread(self._executor.submit_order, close_order)
                        if fill is not None:
                            closed_positions += 1
                    except Exception as exc:
                        errors.append(f"flatten {sym}: {exc}")
            except Exception as exc:
                errors.append(f"live get_portfolio: {exc}")

        return {
            "cancelled_orders": cancelled_orders,
            "closed_positions": closed_positions,
            "errors": errors,
        }


execution_router = ExecutionRouter()
