"""Optional service account login for hosts that are not on Google Cloud (the Vercel copy).

Cloud Run signs in on its own, so nothing is set there and this returns None, which keeps the default login.
Elsewhere GCP_SERVICE_ACCOUNT_JSON holds the whole key file as one line of JSON.
"""
from __future__ import annotations

import json
import os
from typing import Any


def credentials() -> Any:
    raw = (os.getenv("GCP_SERVICE_ACCOUNT_JSON") or "").strip()
    if not raw:
        return None
    from google.oauth2 import service_account

    return service_account.Credentials.from_service_account_info(
        json.loads(raw),
        scopes=["https://www.googleapis.com/auth/cloud-platform"],
    )


def namespace() -> str:
    """Prefix for Firestore collection names. Empty on Cloud Run, so its data stays where it is."""
    return (os.getenv("FIRESTORE_NAMESPACE") or "").strip()


def bigquery_table() -> str:
    return (os.getenv("BIGQUERY_TABLE") or "agent_runs").strip()
