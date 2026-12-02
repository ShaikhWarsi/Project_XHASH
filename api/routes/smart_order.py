from __future__ import annotations

import logging

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from typing import Optional

from api.services.smart_order_service import calculate_delta_quantity

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/smart-order", tags=["smart_order"])


class SmartOrderRequest(BaseModel):
    apikey: str
    symbol: str
    exchange: str
    action: str
    quantity: int
    pricetype: str = "MARKET"
    product: str = "MIS"
    price: Optional[float] = None
    trigger_price: Optional[float] = None
    strategy: Optional[str] = None
    squareoff: Optional[float] = None
    trailing_sl: Optional[float] = None


@router.post("/")
async def place_smart_order(req: SmartOrderRequest):
    from api.services.execution_router import execution_router
    from api.state import app_state

    portfolio = await app_state.async_get_portfolio()
    pos = portfolio.positions.get(req.symbol.upper()) if portfolio else None
    current_position = int(pos.quantity) if pos else 0

    delta = await calculate_delta_quantity(current_position, req.quantity, req.action)

    if delta["skip"]:
        return {
            "status": "success",
            "message": "Position already at requested level, no action needed",
            "data": {
                "symbol": req.symbol,
                "action": req.action,
                "quantity": 0,
                "current_position": current_position,
                "effective_qty": delta["effective_qty"],
            },
        }

    routed = await execution_router.submit_order(
        app_state,
        symbol=req.symbol,
        side=delta["action"],
        quantity=float(delta["delta_qty"]),
        order_type=req.pricetype,
        price=req.price,
        stop_price=req.trigger_price,
        mode="auto",
    )

    return {
        "status": "success" if routed.get("status") != "REJECTED" else "error",
        "message": "Smart order executed",
        "data": {
            "symbol": req.symbol,
            "action": delta["action"],
            "quantity": delta["delta_qty"],
            "current_position": current_position,
            "effective_qty": delta["effective_qty"],
            "original_action": req.action,
            "original_quantity": req.quantity,
            "order": routed,
        },
    }
