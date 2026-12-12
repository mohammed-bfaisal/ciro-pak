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

logger = logging.getLogger(__name__)
_client: Any = None
_dead = False


def enabled() -> bool:
    return os.getenv("FIRESTORE_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"} and not _dead


def _get_client() -> Any:
    global _client
    if _client is None:
        from google.cloud import firestore  # imported lazily so local runs do not need it

        _client = firestore.Client(project=os.getenv("GOOGLE_CLOUD_PROJECT") or None)
    return _client


def _write_sync(shift: str, ev: dict[str, Any]) -> None:
    _get_client().collection("shifts").document(shift).collection("events").document(f"{int(ev['seq']):08d}").set(ev)


async def mirror(shift: str, ev: dict[str, Any]) -> None:
    global _dead
    if not enabled():
        return
    try:
        await asyncio.get_running_loop().run_in_executor(None, _write_sync, shift, ev)
    except Exception as exc:  # never break the live feed
        _dead = True
        logger.warning("firestore mirror disabled after error: %s", str(exc)[:200])


def status() -> dict[str, Any]:
    return {"firestore": enabled(), "project": os.getenv("GOOGLE_CLOUD_PROJECT") or None}
