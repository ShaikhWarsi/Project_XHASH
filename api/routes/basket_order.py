from __future__ import annotations

import logging

from fastapi import APIRouter
from pydantic import BaseModel
from typing import Optional

from api.services.basket_order_service import execute_basket_order

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/basket-order", tags=["basket_order"])


class BasketLeg(BaseModel):
    symbol: str
    exchange: str
    action: str
    quantity: int
    pricetype: str = "MARKET"
    product: str = "MIS"
    price: Optional[float] = None
    trigger_price: Optional[float] = None
    strategy: Optional[str] = None


class BasketOrderRequest(BaseModel):
    apikey: str
    orders: list[BasketLeg]


@router.post("/")
async def place_basket_order(req: BasketOrderRequest):
    if not req.orders:
        return {
            "status": "error",
            "message": "No orders provided",
            "data": {"total_orders": 0, "successful": 0, "failed": 0, "results": []},
        }

    from api.services.execution_router import execution_router
    from api.state import app_state

    async def place_fn(order_data: dict) -> dict:
        res = await execution_router.submit_order(
            app_state,
            symbol=order_data.get("symbol", ""),
            side=order_data.get("action", "BUY"),
            quantity=float(order_data.get("quantity", 0)),
            order_type=order_data.get("pricetype", "MARKET"),
            price=order_data.get("price"),
            stop_price=order_data.get("trigger_price"),
            mode="auto",
        )
        ok = res.get("status") not in ("REJECTED", "FAILED")
        return {"orderid": res.get("order_id", ""), "status": "success" if ok else "error", **res}

    result = await execute_basket_order(
        orders=[o.model_dump() for o in req.orders],
        place_order_fn=place_fn,
    )

    return result
