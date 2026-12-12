from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ORCHESTRATOR_DIR = Path(__file__).resolve().parent
load_dotenv(ORCHESTRATOR_DIR / ".env")


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_origins(raw: str | None) -> list[str]:
    defaults = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "capacitor://localhost",
        "https://localhost",
    ]
    if not raw or not raw.strip():
        return defaults
    return [item.strip() for item in raw.split(",") if item.strip()]


@dataclass
class OrchestratorSettings:
    host: str = os.getenv("ORCHESTRATOR_HOST", "0.0.0.0")
    port: int = int(os.getenv("ORCHESTRATOR_PORT", "8000"))
    allowed_origins: list[str] = field(
        default_factory=lambda: _parse_origins(os.getenv("ALLOWED_ORIGINS"))
    )
    storage_dir: Path = Path(
        os.getenv("STORAGE_DIR", str(ORCHESTRATOR_DIR / "storage"))
    )
    db_path: Path = Path(
        os.getenv("ORCHESTRATOR_DB_PATH", str(ORCHESTRATOR_DIR / "storage" / "ciro_orchestrator.db"))
    )
    seed_resources_path: Path = Path(
        os.getenv("SEED_RESOURCES_PATH", str(ORCHESTRATOR_DIR / "data" / "resources_seed.json"))
    )

    # Phone / Twilio / SIP configuration
    twilio_account_sid: str | None = os.getenv("TWILIO_ACCOUNT_SID") or None
    twilio_auth_token: str | None = os.getenv("TWILIO_AUTH_TOKEN") or None
    twilio_phone_number: str = os.getenv("TWILIO_PHONE_NUMBER", "+1-555-CIRO-PAK")
    public_base_url: str | None = os.getenv("PUBLIC_BASE_URL") or None
    default_city: str = os.getenv("DEFAULT_CITY", "karachi")

    # Whisper worker configuration
    # Defaults to local (on-device, no API key, no per-call cost) for the zero-cost demo path.
    whisper_mode: str = os.getenv("WHISPER_MODE", "local")
    whisper_worker_url: str | None = os.getenv("WHISPER_WORKER_URL") or None
    whisper_model: str = os.getenv("WHISPER_MODEL", "openai/whisper-small")
    openai_api_key: str | None = os.getenv("OPENAI_API_KEY") or None
    groq_api_key: str | None = os.getenv("GROQ_API_KEY") or None

    # Zaryab verification agent configuration
    verification_agent_url: str | None = os.getenv("VERIFICATION_AGENT_URL") or None
    verification_threshold: float = float(os.getenv("VERIFICATION_THRESHOLD", "0.65"))
    verification_timeout_seconds: float = float(os.getenv("VERIFICATION_TIMEOUT_SECONDS", "12.0"))
    openrouter_api_key: str | None = os.getenv("OPENROUTER_API_KEY") or None
    # Defaults to a free (:free) OpenRouter model so this never costs money unless
    # OPENROUTER_MODEL is explicitly overridden to a paid model id.
    openrouter_model: str = os.getenv("OPENROUTER_MODEL", "openrouter/free")

    # Camera verification agent configuration (Zaryab's proposal 3.6). Optional:
    # unset by default, the pipeline stage is simply skipped if no URL is given.
    camera_verification_agent_url: str | None = os.getenv("CAMERA_VERIFICATION_AGENT_URL") or None
    camera_verification_timeout_seconds: float = float(os.getenv("CAMERA_VERIFICATION_TIMEOUT_SECONDS", "10.0"))

    # Routing & dispatch configuration
    route_backend_url: str | None = os.getenv("ROUTE_BACKEND_URL") or None
    require_human_approval: bool = _parse_bool(os.getenv("REQUIRE_HUMAN_APPROVAL"), default=False)

    def ensure_dirs(self) -> None:
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        (self.storage_dir / "recordings").mkdir(parents=True, exist_ok=True)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)


def get_settings() -> OrchestratorSettings:
    settings = OrchestratorSettings()
    settings.ensure_dirs()
    return settings
