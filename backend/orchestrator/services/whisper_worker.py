from __future__ import annotations

import asyncio
import io
import logging
import re
import wave
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
import numpy as np

logger = logging.getLogger(__name__)


URDU_ENGLISH_EMERGENCY_PROMPT = (
    "Assalam o alaikum, Karachi, Islamabad, Lahore, Rawalpindi, Saddar, Empress Market, "
    "Gulshan-e-Iqbal, Clifton, Blue Area, F-10 Markaz, aag lag gayi hai, dhuwan, "
    "fire brigade, rescue 1122, ambulance, flood, paani, sailaab, accident, hadsa, "
    "gas leak, building collapse, hospital, jaldi bhejen."
)

ROMAN_URDU_MARKERS = {
    "aag", "lag", "gayi", "hai", "hain", "ke", "ka", "ki", "ko", "mein", "par",
    "paas", "qarib", "qareeb", "bhejen", "bhejo", "jaldi", "madad", "bachao",
    "paani", "pani", "sailaab", "dhuwan", "dhuan", "hadsa", "zakhmi", "log",
    "imarat", "gira", "gir", "road", "band", "masla", "shayad", "pata", "nahi",
    "kuch", "hua", "raha", "rahi", "assalam", "alaikum", "bhai", "janab", "idhar",
    "udhar", "wahan", "yahan", "bohat", "bohot", "zyada", "tez", "phir",
}

ENGLISH_EMERGENCY_MARKERS = {
    "fire", "smoke", "flames", "burning", "flood", "water", "accident", "crash",
    "collision", "injured", "ambulance", "truck", "rescue", "police", "hospital",
    "collapse", "building", "market", "road", "highway", "bridge", "emergency",
    "help", "send", "near", "urgent", "critical", "gas", "leak", "smoke",
    "explosion", "power", "outage", "protest", "crowd", "heatwave",
}


class WhisperUnavailableError(RuntimeError):
    """Raised when no configured Whisper transcription backend is available."""


@dataclass
class TranscriptionResult:
    text: str
    language: str
    provider: str
    segments: list[dict[str, Any]] = field(default_factory=list)


def detect_mixed_language(text: str, whisper_lang: str | None = None) -> str:
    has_urdu_script = bool(re.search(r"[\u0600-\u06FF]", text))
    tokens = set(re.findall(r"[a-zA-Z0-9']+", text.lower()))
    has_roman_urdu = bool(tokens & ROMAN_URDU_MARKERS)
    has_english = bool(tokens & ENGLISH_EMERGENCY_MARKERS)

    if (has_urdu_script or has_roman_urdu) and has_english:
        return "ur-en"
    if has_urdu_script or has_roman_urdu:
        return "ur"
    if whisper_lang:
        normalized = whisper_lang.lower().strip()
        if normalized in {"urdu", "ur"}:
            return "ur-en" if has_english else "ur"
        if normalized in {"english", "en"}:
            return "ur-en" if (has_roman_urdu or has_urdu_script) else "en"
        return normalized
    return "en"


def decode_wav_to_16khz_mono(audio_bytes: bytes) -> np.ndarray:
    """Decode PCM WAV bytes into a 16kHz float32 mono numpy array without ffmpeg."""
    with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
        channels = wf.getnchannels()
        sample_width = wf.getsampwidth()
        sample_rate = wf.getframerate()
        n_frames = wf.getnframes()
        raw_frames = wf.readframes(n_frames)

    if sample_width == 1:
        data = (np.frombuffer(raw_frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif sample_width == 2:
        data = np.frombuffer(raw_frames, dtype=np.int16).astype(np.float32) / 32768.0
    elif sample_width == 4:
        data = np.frombuffer(raw_frames, dtype=np.int32).astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported WAV sample width: {sample_width} bytes")

    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)

    if sample_rate != 16000 and len(data) > 0:
        from scipy.signal import resample_poly  # imported here so hosts without scipy can still start
        gcd = int(np.gcd(sample_rate, 16000))
        up = 16000 // gcd
        down = sample_rate // gcd
        data = resample_poly(data, up, down).astype(np.float32)

    return data.astype(np.float32)


def load_audio_to_16khz_mono(audio_path: Path) -> np.ndarray:
    raw_bytes = audio_path.read_bytes()
    if audio_path.suffix.lower() == ".wav" or raw_bytes[:4] == b"RIFF":
        return decode_wav_to_16khz_mono(raw_bytes)

    import torch
    import torchaudio

    waveform, sr = torchaudio.load(str(audio_path))
    if waveform.shape[0] > 1:
        waveform = waveform.mean(dim=0, keepdim=True)
    if sr != 16000:
        waveform = torchaudio.functional.resample(waveform, sr, 16000)
    return waveform.squeeze(0).to(torch.float32).numpy()


def is_retryable_provider_error(exc: Exception) -> bool:
    """True for rate limits, server errors and network failures, which justify trying another provider."""
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        return code == 429 or code >= 500
    return isinstance(exc, (httpx.TransportError, httpx.TimeoutException))


class WhisperWorker:
    """Automatic Whisper transcription worker supporting mixed Urdu-English speech."""

    def __init__(
        self,
        mode: str = "auto",
        worker_url: str | None = None,
        model_name: str = "openai/whisper-small",
        openai_api_key: str | None = None,
        groq_api_key: str | None = None,
    ) -> None:
        self.mode = mode.lower().strip()
        self.worker_url = worker_url
        self.model_name = model_name
        self.openai_api_key = openai_api_key
        self.groq_api_key = groq_api_key
        self._local_pipeline: Any = None
        self._local_lock = asyncio.Lock()

    async def transcribe(self, audio_path: Path, language_hint: str | None = None) -> TranscriptionResult:
        if not audio_path.exists():
            raise FileNotFoundError(f"Audio file not found: {audio_path}")

        if self.mode == "remote" or (self.mode == "auto" and self.worker_url):
            if not self.worker_url:
                raise WhisperUnavailableError("WHISPER_WORKER_URL is not configured")
            return await self._transcribe_remote(audio_path, language_hint)

        # Cloud providers are tried in order. In auto mode a rate limit (429), a server error or a
        # network failure moves on to the next provider and finally to local Whisper (spec 6.3).
        # An explicit mode never falls back, so a misconfiguration is not hidden.
        auto = self.mode == "auto"
        cloud: list[tuple[str, str, str, str, str | None]] = []
        if self.mode == "groq" or (auto and self.groq_api_key):
            cloud.append(("https://api.groq.com/openai/v1/audio/transcriptions", "whisper-large-v3",
                          "groq-whisper-large-v3", "GROQ_API_KEY", self.groq_api_key))
        if self.mode == "openai" or (auto and self.openai_api_key):
            cloud.append(("https://api.openai.com/v1/audio/transcriptions", "whisper-1",
                          "openai-whisper-1", "OPENAI_API_KEY", self.openai_api_key))

        for url, model, provider, key_name, api_key in cloud:
            if not api_key:
                raise WhisperUnavailableError(f"{key_name} is not configured")
            try:
                return await self._transcribe_openai_compatible(
                    url=url, api_key=api_key, model=model, provider=provider,
                    audio_path=audio_path, language_hint=language_hint,
                )
            except Exception as exc:
                if not auto or not is_retryable_provider_error(exc):
                    raise
                logger.warning("%s failed (%s), falling back", provider, exc)

        return await self._transcribe_local_transformers(audio_path, language_hint)

    async def _transcribe_remote(self, audio_path: Path, language_hint: str | None) -> TranscriptionResult:
        assert self.worker_url is not None
        files = {"file": (audio_path.name, audio_path.read_bytes(), "audio/wav")}
        data = {"prompt": URDU_ENGLISH_EMERGENCY_PROMPT}
        if language_hint and language_hint not in {"auto", "ur-en"}:
            data["language"] = language_hint

        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(self.worker_url, files=files, data=data)
            resp.raise_for_status()
            payload = resp.json()

        text = str(payload.get("text", "")).strip()
        lang = detect_mixed_language(text, payload.get("language"))
        segments = payload.get("segments") or []
        return TranscriptionResult(
            text=text,
            language=lang,
            provider=str(payload.get("provider", "remote-whisper-worker")),
            segments=segments,
        )

    async def _transcribe_openai_compatible(
        self,
        url: str,
        api_key: str,
        model: str,
        provider: str,
        audio_path: Path,
        language_hint: str | None,
    ) -> TranscriptionResult:
        files = {"file": (audio_path.name, audio_path.read_bytes(), "audio/wav")}
        data: dict[str, Any] = {
            "model": model,
            "response_format": "verbose_json",
            "prompt": URDU_ENGLISH_EMERGENCY_PROMPT,
        }
        # Leave language unset for mixed Urdu-English auto-detection unless explicitly ISO-coded.
        if language_hint and language_hint in {"en", "ur"}:
            data["language"] = language_hint

        headers = {"Authorization": f"Bearer {api_key}"}
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, headers=headers, files=files, data=data)
            resp.raise_for_status()
            payload = resp.json()

        text = str(payload.get("text", "")).strip()
        raw_segments = payload.get("segments") or []
        segments = [
            {
                "start": float(seg.get("start", 0.0)),
                "end": float(seg.get("end", 0.0)),
                "text": str(seg.get("text", "")).strip(),
            }
            for seg in raw_segments
            if str(seg.get("text", "")).strip()
        ]
        lang = detect_mixed_language(text, payload.get("language"))
        return TranscriptionResult(
            text=text,
            language=lang,
            provider=provider,
            segments=segments,
        )

    async def _transcribe_local_transformers(
        self,
        audio_path: Path,
        language_hint: str | None,
    ) -> TranscriptionResult:
        try:
            audio_array = await asyncio.to_thread(load_audio_to_16khz_mono, audio_path)
        except Exception as exc:
            raise WhisperUnavailableError(f"Failed to decode audio for Whisper: {exc}") from exc

        pipe = await self._get_or_load_local_pipeline()

        generate_kwargs: dict[str, Any] = {"task": "transcribe"}
        if language_hint and language_hint in {"en", "ur"}:
            generate_kwargs["language"] = language_hint

        def _run() -> dict[str, Any]:
            return pipe(
                {"raw": audio_array, "sampling_rate": 16000},
                return_timestamps=True,
                generate_kwargs=generate_kwargs,
            )

        output = await asyncio.to_thread(_run)
        text = str(output.get("text", "")).strip()
        chunks = output.get("chunks") or []
        segments = []
        for chunk in chunks:
            ts = chunk.get("timestamp") or (0.0, 0.0)
            segments.append(
                {
                    "start": float(ts[0] or 0.0),
                    "end": float(ts[1] or ts[0] or 0.0),
                    "text": str(chunk.get("text", "")).strip(),
                }
            )
        lang = detect_mixed_language(text, None)
        return TranscriptionResult(
            text=text,
            language=lang,
            provider=f"local-transformers:{self.model_name}",
            segments=segments,
        )

    async def _get_or_load_local_pipeline(self) -> Any:
        if self._local_pipeline is not None:
            return self._local_pipeline
        async with self._local_lock:
            if self._local_pipeline is not None:
                return self._local_pipeline
            try:
                from transformers import pipeline
                import torch

                device = 0 if torch.cuda.is_available() else -1

                def _load() -> Any:
                    return pipeline(
                        "automatic-speech-recognition",
                        model=self.model_name,
                        device=device,
                    )

                self._local_pipeline = await asyncio.to_thread(_load)
                return self._local_pipeline
            except Exception as exc:
                raise WhisperUnavailableError(
                    f"Local Whisper model '{self.model_name}' unavailable ({exc}). "
                    "Configure WHISPER_WORKER_URL, OPENAI_API_KEY, GROQ_API_KEY, or cache the local Whisper model."
                ) from exc
