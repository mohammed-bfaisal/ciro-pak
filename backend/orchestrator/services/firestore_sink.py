"""Optional Firestore mirror of the ops event log.

Turned on with FIRESTORE_ENABLED=1 (Cloud Run uses its own service account, so no key file is needed).
Every OpsEvent is written to shifts/{shift}/events/{seq}. Failures never touch the live feed. After the
first failure the sink switches itself off and logs once.
"""
from __future__ import annotations

import asyncio
import logging
import os
from typing import Any

from . import gcp_auth

logger = logging.getLogger(__name__)
_client: Any = None
_dead = False


def enabled() -> bool:
    return os.getenv("FIRESTORE_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"} and not _dead


def _get_client() -> Any:
    global _client
    if _client is None:
        from google.cloud import firestore  # imported lazily so local runs do not need it

        _client = firestore.Client(project=os.getenv("GOOGLE_CLOUD_PROJECT") or None, credentials=gcp_auth.credentials())
    return _client


def _write_sync(shift: str, ev: dict[str, Any]) -> None:
    _get_client().collection(gcp_auth.namespace() + "shifts").document(shift).collection("events").document(f"{int(ev['seq']):08d}").set(ev)


async def mirror(shift: str, ev: dict[str, Any]) -> None:
    global _dead
    if not enabled():
        return
    try:
        await asyncio.get_running_loop().run_in_executor(None, _write_sync, shift, ev)
    except Exception as exc:  # never break the live feed
        _dead = True
        logger.warning("firestore mirror disabled after error: %s", str(exc)[:200])


# ── agent runs ──────────────────────────────────────────────────────────────
# Every finished agent team response is kept, in Firestore when it is on, and always in a small memory ring,
# so /api/agent/runs can show the last decisions and how they were reached.
_recent: list[dict[str, Any]] = []
RECENT_MAX = 25


def _save_run_sync(run: dict[str, Any]) -> None:
    _get_client().collection(gcp_auth.namespace() + "agent_runs").document(run["run_id"]).set(run)


async def save_agent_run(run: dict[str, Any]) -> str:
    """Returns where it was stored, firestore or memory. Never raises."""
    global _dead
    _recent.insert(0, run)
    del _recent[RECENT_MAX:]
    if not enabled():
        return "memory"
    try:
        await asyncio.get_running_loop().run_in_executor(None, _save_run_sync, run)
        return "firestore"
    except Exception as exc:
        _dead = True
        logger.warning("firestore agent run write failed, sink disabled: %s", str(exc)[:200])
        return "memory"


def _list_runs_sync(limit: int) -> list[dict[str, Any]]:
    from google.cloud import firestore
    q = _get_client().collection(gcp_auth.namespace() + "agent_runs").order_by("finished_at", direction=firestore.Query.DESCENDING).limit(limit)
    return [d.to_dict() for d in q.stream()]


async def recent_runs(limit: int = 10) -> dict[str, Any]:
    if enabled():
        try:
            runs = await asyncio.get_running_loop().run_in_executor(None, _list_runs_sync, limit)
            return {"source": "firestore", "runs": runs}
        except Exception as exc:
            logger.warning("firestore agent run read failed: %s", str(exc)[:200])
    return {"source": "memory", "runs": _recent[:limit]}


def status() -> dict[str, Any]:
    return {"firestore": enabled(), "project": os.getenv("GOOGLE_CLOUD_PROJECT") or None}
