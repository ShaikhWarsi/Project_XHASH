from __future__ import annotations

import asyncio
import json
import logging
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from fastapi import APIRouter, Query

logger = logging.getLogger(__name__)

_AUDIT_DB_PATH = Path("data/audit_logs.db")


def _init_audit_db() -> None:
    _AUDIT_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(_AUDIT_DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action TEXT NOT NULL,
                entity_type TEXT,
                entity_id TEXT,
                details TEXT NOT NULL,
                timestamp TEXT NOT NULL
            )
            """
        )
        conn.commit()


def _load_recent_audit_logs(limit: int = 5000) -> list[dict[str, Any]]:
    try:
        _init_audit_db()
        with sqlite3.connect(_AUDIT_DB_PATH) as conn:
            rows = conn.execute(
                "SELECT action, entity_type, entity_id, details, timestamp FROM audit_logs ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [
            {
                "action": r[0],
                "entity_type": r[1],
                "entity_id": r[2],
                "details": json.loads(r[3]) if r[3] else {},
                "timestamp": r[4],
            }
            for r in reversed(rows)
        ]
    except Exception as exc:
        logger.warning("Failed to load audit logs from DB: %s", exc)
        return []


def _persist_audit_log(log: dict[str, Any]) -> None:
    try:
        _init_audit_db()
        with sqlite3.connect(_AUDIT_DB_PATH) as conn:
            conn.execute(
                "INSERT INTO audit_logs (action, entity_type, entity_id, details, timestamp) VALUES (?, ?, ?, ?, ?)",
                (
                    log["action"],
                    log.get("entity_type"),
                    log.get("entity_id"),
                    json.dumps(log.get("details", {}), default=str),
                    log["timestamp"],
                ),
            )
            conn.commit()
    except Exception as exc:
        logger.warning("Failed to persist audit log: %s", exc)


class AuditLogEntry(BaseModel):
    action: str
    entity_type: str | None = None
    entity_id: str | None = None
    details: dict[str, Any] = {}
    timestamp: str | None = None


router = APIRouter(prefix="/audit", tags=["audit"])

_MAX_AUDIT_LOGS = 5000
_audit_logs: list[dict[str, Any]] = _load_recent_audit_logs(_MAX_AUDIT_LOGS)


@router.get("/logs")
async def audit_logs(limit: int = Query(default=100, ge=1, le=500), offset: int = Query(default=0, ge=0)):
    total = len(_audit_logs)
    start = max(0, total - offset - limit)
    end = max(0, total - offset)
    return {"logs": _audit_logs[start:end], "total": total, "limit": limit, "offset": offset}


@router.post("/log")
async def create_log(entry: AuditLogEntry):
    log = entry.model_dump()
    if "timestamp" not in log or not log["timestamp"]:
        log["timestamp"] = datetime.now(timezone.utc).isoformat()
    _audit_logs.append(log)
    if len(_audit_logs) > _MAX_AUDIT_LOGS:
        _audit_logs[:len(_audit_logs) - _MAX_AUDIT_LOGS] = []
    await asyncio.to_thread(_persist_audit_log, log)
    logger.info("Audit log: %s", entry.action)
    return {"status": "ok"}
