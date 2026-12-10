from __future__ import annotations

import sys
from pathlib import Path

import uvicorn

# Ensure `backend` is importable when running `python backend/orchestrator/run.py`
REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from orchestrator.config import get_settings


if __name__ == "__main__":
    cfg = get_settings()
    uvicorn.run(
        "orchestrator.app:app",
        host=cfg.host,
        port=cfg.port,
        reload=False,
    )
