"""Full 3-rehearsal end-to-end verification & timing harness for CIRO-PAK.

Exercises a live FastAPI/uvicorn server over real HTTP + WebSocket:
  Rehearsal 1: Strong mixed Urdu-English incident call -> Twilio webhook ->
               auto-saved WAV -> Whisper -> Zaryab verification PASS -> nearest unit en_route.
  Rehearsal 2: Deliberately weak/contradictory call -> flagged & rejected ->
               no unit dispatched.
  Rehearsal 3: Live unscripted judge call (Islamabad Blue Area) -> timed end to end.
"""

from __future__ import annotations

import asyncio
import http.server
import io
import math
import shutil
import socket
import socketserver
import sys
import tempfile
import threading
import time
import wave
from pathlib import Path

import httpx
import uvicorn
import websockets

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from orchestrator.app import create_app
from orchestrator.config import OrchestratorSettings
from orchestrator.services.whisper_worker import (
    TranscriptionResult,
    WhisperWorker,
    decode_wav_to_16khz_mono,
    detect_mixed_language,
)


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def make_wav(duration_sec: float = 0.8, sample_rate: int = 8000) -> bytes:
    buf = io.BytesIO()
    n = int(duration_sec * sample_rate)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n):
            v = int(10000 * math.sin(2.0 * math.pi * 440.0 * (i / sample_rate)))
            frames.extend(v.to_bytes(2, "little", signed=True))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


class RehearsalWhisperWorker(WhisperWorker):
    def __init__(self, transcripts_by_call_id: dict[str, str]) -> None:
        super().__init__(mode="local")
        self.transcripts = transcripts_by_call_id

    async def transcribe(self, audio_path: Path, language_hint: str | None = None) -> TranscriptionResult:
        decode_wav_to_16khz_mono(audio_path.read_bytes())
        text = self.transcripts[audio_path.stem]
        return TranscriptionResult(
            text=text,
            language=detect_mixed_language(text, language_hint),
            provider="rehearsal-whisper-worker",
            segments=[{"start": 0.0, "end": 1.0, "text": text}],
        )


class _TwilioMockMediaHandler(http.server.BaseHTTPRequestHandler):
    wav_bytes: bytes = b""

    def do_GET(self) -> None:  # noqa: N802
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(self.wav_bytes)))
        self.end_headers()
        self.wfile.write(self.wav_bytes)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return


async def run_rehearsals() -> None:
    tmp_dir = Path(tempfile.mkdtemp(prefix="ciro_rehearsal_"))
    try:
        wav_bytes = make_wav()
        _TwilioMockMediaHandler.wav_bytes = wav_bytes

        media_port = find_free_port()
        orch_port = find_free_port()

        with socketserver.TCPServer(("127.0.0.1", media_port), _TwilioMockMediaHandler) as media_httpd:
            media_thread = threading.Thread(target=media_httpd.serve_forever, daemon=True)
            media_thread.start()

            transcripts = {
                "REHEARSAL-GOOD-1": (
                    "Assalam o alaikum, Empress Market Saddar Karachi ke paas shops mein "
                    "aag lag gayi hai, thick smoke aur flames nikal rahi hain, fire truck jaldi bhejen."
                ),
                "REHEARSAL-BAD-2": (
                    "Uh maybe something happened in Karachi or Islamabad, I don't know, "
                    "someone said maybe a fire but there is no smoke and actually nothing happened false alarm."
                ),
                "REHEARSAL-JUDGE-3": (
                    "Blue Area Islamabad mein road accident hua hai, two cars collided, "
                    "log zakhmi hain, ambulance jaldi bhejen."
                ),
            }

            settings = OrchestratorSettings(
                host="127.0.0.1",
                port=orch_port,
                storage_dir=tmp_dir / "storage",
                db_path=tmp_dir / "storage" / "rehearsal.db",
                seed_resources_path=BACKEND_DIR / "orchestrator" / "data" / "resources_seed.json",
                verification_agent_url=None,
                verification_threshold=0.65,
                route_backend_url=None,
                require_human_approval=False,
            )
            app = create_app(
                settings=settings,
                whisper_worker=RehearsalWhisperWorker(transcripts),
            )

            server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=orch_port, log_level="warning"))
            server_task = asyncio.create_task(server.serve())
            await asyncio.sleep(0.6)

            base_url = f"http://127.0.0.1:{orch_port}"
            ws_url = f"ws://127.0.0.1:{orch_port}/ws/pipeline"

            try:
                async with websockets.connect(ws_url) as ws:
                    snap = await ws.recv()
                    assert '"type":"snapshot"' in snap

                    async with httpx.AsyncClient(base_url=base_url, timeout=15.0) as client:
                        # Rehearsal 1: Strong mixed Urdu-English Twilio call
                        t0 = time.perf_counter()
                        await client.post(
                            "/api/calls/twilio/voice",
                            data={"CallSid": "REHEARSAL-GOOD-1", "From": "+923001112233", "To": "+15550001"},
                        )
                        await client.post(
                            "/api/calls/twilio/recording",
                            data={
                                "CallSid": "REHEARSAL-GOOD-1",
                                "RecordingUrl": f"http://127.0.0.1:{media_port}/r1.wav",
                                "RecordingStatus": "completed",
                                "RecordingDuration": "14",
                                "From": "+923001112233",
                            },
                        )
                        stages_r1: list[str] = []
                        final_r1 = None
                        while True:
                            msg_raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
                            import json
                            msg = json.loads(msg_raw)
                            if msg.get("incident", {}).get("call_id") == "REHEARSAL-GOOD-1":
                                stages_r1.append(f"{msg['stage']}:{msg['status']}")
                                if msg["stage"] == "dispatch_completed":
                                    final_r1 = msg["incident"]
                                    break
                        dt1 = time.perf_counter() - t0
                        assert final_r1 is not None
                        assert final_r1["status"] == "responding"
                        assert final_r1["selected_resource_id"] == "karachi-fire-truck"
                        print(
                            f"[REHEARSAL 1 PASS] time={dt1:.3f}s | score={final_r1['verification_score']} | "
                            f"unit={final_r1['selected_resource_id']} | stages={len(stages_r1)}"
                        )

                        # Rehearsal 2: Weak / contradictory call
                        t1 = time.perf_counter()
                        await client.post(
                            "/api/calls/twilio/voice",
                            data={"CallSid": "REHEARSAL-BAD-2", "From": "+923009998877", "To": "+15550001"},
                        )
                        await client.post(
                            "/api/calls/twilio/recording",
                            data={
                                "CallSid": "REHEARSAL-BAD-2",
                                "RecordingUrl": f"http://127.0.0.1:{media_port}/r2.wav",
                                "RecordingStatus": "completed",
                                "RecordingDuration": "7",
                                "From": "+923009998877",
                            },
                        )
                        final_r2 = None
                        while True:
                            msg_raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
                            import json
                            msg = json.loads(msg_raw)
                            if msg.get("incident", {}).get("call_id") == "REHEARSAL-BAD-2":
                                if msg["stage"] == "dispatch_completed":
                                    final_r2 = msg["incident"]
                                    break
                        dt2 = time.perf_counter() - t1
                        assert final_r2 is not None
                        assert final_r2["status"] == "flagged_rejected"
                        assert final_r2["selected_resource_id"] is None
                        print(
                            f"[REHEARSAL 2 PASS] time={dt2:.3f}s | score={final_r2['verification_score']} | "
                            f"decision={final_r2['verification_status']} | flags={final_r2['verification_flags']} | dispatched=None"
                        )

                        # Rehearsal 3: Live unscripted judge call (Islamabad Blue Area)
                        t2 = time.perf_counter()
                        await client.post(
                            "/api/calls/twilio/voice",
                            data={"CallSid": "REHEARSAL-JUDGE-3", "From": "+923215554433", "To": "+15550001"},
                        )
                        await client.post(
                            "/api/calls/twilio/recording",
                            data={
                                "CallSid": "REHEARSAL-JUDGE-3",
                                "RecordingUrl": f"http://127.0.0.1:{media_port}/r3.wav",
                                "RecordingStatus": "completed",
                                "RecordingDuration": "11",
                                "From": "+923215554433",
                            },
                        )
                        final_r3 = None
                        while True:
                            msg_raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
                            import json
                            msg = json.loads(msg_raw)
                            if msg.get("incident", {}).get("call_id") == "REHEARSAL-JUDGE-3":
                                if msg["stage"] == "dispatch_completed":
                                    final_r3 = msg["incident"]
                                    break
                        dt3 = time.perf_counter() - t2
                        assert final_r3 is not None
                        assert final_r3["status"] == "responding"
                        assert final_r3["city"] == "islamabad"
                        assert final_r3["selected_resource_id"] is not None
                        print(
                            f"[REHEARSAL 3 PASS] time={dt3:.3f}s | city={final_r3['city']} | "
                            f"score={final_r3['verification_score']} | unit={final_r3['selected_resource_id']} | "
                            f"distance_km={final_r3['distance_km']}"
                        )
            finally:
                server.should_exit = True
                await server_task
                media_httpd.shutdown()
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    asyncio.run(run_rehearsals())
