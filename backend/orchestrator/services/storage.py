from __future__ import annotations

import mimetypes
from pathlib import Path
from urllib.parse import urlparse

import httpx


CONTENT_TYPE_TO_EXT = {
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
}


class RecordingStorage:
    """Stores call recordings on disk and resolves playable audio URLs."""

    def __init__(self, recordings_dir: Path) -> None:
        self.recordings_dir = recordings_dir
        self.recordings_dir.mkdir(parents=True, exist_ok=True)

    def save_bytes(self, call_id: str, audio_bytes: bytes, ext: str = ".wav") -> tuple[Path, str]:
        if not audio_bytes:
            raise ValueError("Recording audio payload is empty")
        safe_call_id = "".join(ch for ch in call_id if ch.isalnum() or ch in {"-", "_"}) or "call"
        normalized_ext = ext if ext.startswith(".") else f".{ext}"
        target = self.recordings_dir / f"{safe_call_id}{normalized_ext}"
        tmp_target = self.recordings_dir / f".{safe_call_id}{normalized_ext}.tmp"
        tmp_target.write_bytes(audio_bytes)
        tmp_target.replace(target)
        return target, f"/api/calls/{safe_call_id}/audio"

    async def download_recording(
        self,
        call_id: str,
        recording_url: str,
        twilio_account_sid: str | None = None,
        twilio_auth_token: str | None = None,
        timeout_seconds: float = 20.0,
    ) -> tuple[Path, str]:
        """Download recording automatically from Twilio or SIP webhook URL."""
        candidate_url = recording_url.strip()
        parsed = urlparse(candidate_url)
        ext = Path(parsed.path).suffix.lower()

        # Twilio recording URLs without an extension default to WAV when '.wav' is appended.
        if "twilio.com" in parsed.netloc.lower() and not ext:
            candidate_url = f"{candidate_url}.wav"
            ext = ".wav"

        auth = (
            httpx.BasicAuth(twilio_account_sid, twilio_auth_token)
            if twilio_account_sid and twilio_auth_token
            else None
        )
        async with httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=True) as client:
            resp = await client.get(candidate_url, auth=auth)
            resp.raise_for_status()
            content_type = resp.headers.get("content-type", "").split(";")[0].strip().lower()
            resolved_ext = ext or CONTENT_TYPE_TO_EXT.get(content_type) or ".wav"
            return self.save_bytes(call_id, resp.content, resolved_ext)

    def get_recording_path(self, call_id: str) -> Path | None:
        safe_call_id = "".join(ch for ch in call_id if ch.isalnum() or ch in {"-", "_"})
        if not safe_call_id:
            return None
        for ext in (".wav", ".mp3", ".webm", ".ogg", ".m4a"):
            candidate = self.recordings_dir / f"{safe_call_id}{ext}"
            if candidate.exists():
                return candidate
        return None

    @staticmethod
    def media_type_for(path: Path) -> str:
        guessed, _ = mimetypes.guess_type(str(path))
        return guessed or "audio/wav"
