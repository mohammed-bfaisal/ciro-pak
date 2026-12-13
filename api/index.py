"""Vercel entry point. It serves the same FastAPI app that Cloud Run serves, from backend/orchestrator."""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend"))

if os.getenv("VERCEL"):
    # The deployment folder is read only on Vercel, so scratch files go to /tmp.
    os.environ.setdefault("STORAGE_DIR", "/tmp/ciro-storage")
    os.environ.setdefault("ORCHESTRATOR_DB_PATH", "/tmp/ciro-storage/ciro_orchestrator.db")

from orchestrator.app import app  # noqa  (Vercel looks for a module level name called app)
