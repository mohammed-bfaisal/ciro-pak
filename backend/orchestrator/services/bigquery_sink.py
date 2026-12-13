"""Agent runs streamed into BigQuery for analytics.

Turned on with BIGQUERY_ENABLED=1. Dataset BIGQUERY_DATASET (default ciro), table agent_runs, created on first use.
Cloud Run uses its own service account. Failures never touch dispatch, after the first one the sink switches off.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
from typing import Any

from . import gcp_auth

logger = logging.getLogger(__name__)
_client: Any = None
_ready = False
_dead = False

SCHEMA = [
    ("run_id", "STRING"), ("finished_at", "TIMESTAMP"), ("city", "STRING"), ("incident_id", "STRING"),
    ("incident_type", "STRING"), ("severity", "STRING"), ("place", "STRING"), ("agents", "STRING", "REPEATED"),
    ("n_agents", "INTEGER"), ("model", "STRING"), ("seconds", "FLOAT"), ("n_dispatched", "INTEGER"),
    ("dispatched", "STRING", "REPEATED"), ("mean_eta_min", "FLOAT"), ("verifier_approve", "BOOLEAN"),
    ("flagged", "BOOLEAN"), ("uncovered", "STRING", "REPEATED"), ("summary", "STRING"), ("run_json", "STRING"),
]


def enabled() -> bool:
    return os.getenv("BIGQUERY_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"} and not _dead


def _project() -> str | None:
    return os.getenv("GOOGLE_CLOUD_PROJECT") or None


def _table_id() -> str:
    return f"{_project()}.{os.getenv('BIGQUERY_DATASET', 'ciro')}.{gcp_auth.bigquery_table()}"


def _get() -> Any:
    global _client, _ready
    from google.cloud import bigquery
    if _client is None:
        _client = bigquery.Client(project=_project(), credentials=gcp_auth.credentials())
    if not _ready:
        ds = bigquery.Dataset(f"{_project()}.{os.getenv('BIGQUERY_DATASET', 'ciro')}")
        ds.location = os.getenv("BIGQUERY_LOCATION", "US")
        _client.create_dataset(ds, exists_ok=True)
        schema = [bigquery.SchemaField(f[0], f[1], mode=f[2] if len(f) > 2 else "NULLABLE") for f in SCHEMA]
        table = bigquery.Table(_table_id(), schema=schema)
        table.time_partitioning = bigquery.TimePartitioning(field="finished_at")
        _client.create_table(table, exists_ok=True)
        _ready = True
    return _client


def row_of(run: dict[str, Any]) -> dict[str, Any]:
    inc = run.get("incident") or {}
    d = run.get("dispatches") or []
    etas = [x["eta_min"] for x in d if isinstance(x.get("eta_min"), (int, float))]
    return {
        "run_id": run.get("run_id"), "finished_at": run.get("finished_at"), "city": run.get("city"),
        "incident_id": inc.get("id"), "incident_type": inc.get("type"), "severity": inc.get("severity"), "place": inc.get("place"),
        "agents": list(run.get("agents") or []), "n_agents": len(run.get("agents") or []), "model": run.get("model"),
        "seconds": run.get("seconds"), "n_dispatched": len(d), "dispatched": [f"{x.get('callsign')} ({x.get('unit_type')})" for x in d],
        "mean_eta_min": round(sum(etas) / len(etas), 2) if etas else None,
        "verifier_approve": bool((run.get("verifier") or {}).get("approve", True)), "flagged": bool(run.get("flags")),
        "uncovered": list(run.get("uncovered") or []), "summary": (run.get("summary") or "")[:1000],
        "run_json": json.dumps({k: v for k, v in run.items() if k != "trace"}, ensure_ascii=False)[:20000],
    }


def _insert_sync(row: dict[str, Any]) -> None:
    errors = _get().insert_rows_json(_table_id(), [row])
    if errors:
        raise RuntimeError(str(errors)[:300])


async def save_run(run: dict[str, Any]) -> bool:
    global _dead
    if not enabled():
        return False
    try:
        await asyncio.get_running_loop().run_in_executor(None, _insert_sync, row_of(run))
        return True
    except Exception as exc:
        _dead = True
        logger.warning("bigquery sink disabled after error: %s", str(exc)[:200])
        return False


ANALYTICS_SQL = """
SELECT COUNT(*) AS runs,
       ROUND(AVG(seconds), 1) AS mean_agent_seconds,
       ROUND(AVG(n_agents), 1) AS mean_agents_per_run,
       ROUND(AVG(mean_eta_min), 1) AS mean_unit_eta_min,
       ROUND(100 * COUNTIF(verifier_approve) / COUNT(*), 0) AS verifier_approval_pct,
       COUNTIF(flagged) AS flagged_for_human,
       ARRAY_AGG(STRUCT(incident_type, n) ORDER BY n DESC LIMIT 8) AS by_type
FROM (SELECT *, COUNT(*) OVER (PARTITION BY incident_type) AS n FROM `{table}`
      WHERE finished_at > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY))
"""


def _analytics_sync() -> dict[str, Any]:
    rows = list(_get().query(ANALYTICS_SQL.format(table=_table_id())).result())
    r = dict(rows[0]) if rows else {}
    seen, by = set(), []
    for s in r.get("by_type") or []:
        t = s["incident_type"]
        if t not in seen:
            seen.add(t)
            by.append({"incident_type": t, "runs": s["n"]})
    r["by_type"] = by
    return r


async def analytics() -> dict[str, Any]:
    if not enabled():
        return {"source": "off", "note": "set BIGQUERY_ENABLED=1"}
    try:
        return {"source": "bigquery", "table": _table_id(), **(await asyncio.get_running_loop().run_in_executor(None, _analytics_sync))}
    except Exception as exc:
        return {"source": "error", "error": str(exc)[:300]}


def status() -> dict[str, Any]:
    return {"bigquery": enabled(), "table": _table_id() if _project() else None}
