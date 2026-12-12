from __future__ import annotations

import asyncio
import http.server
import io
import json
import math
import shutil
import socketserver
import sys
import tempfile
import threading
import unittest
import wave
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[2]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from orchestrator.app import create_app
from orchestrator.config import OrchestratorSettings
from orchestrator.services.camera_verification_client import CameraVerificationClient
from orchestrator.services.resource_dispatcher import haversine_km
from orchestrator.services.verification_agent import VerificationClient
from orchestrator.services.whisper_worker import (
    TranscriptionResult,
    WhisperWorker,
    decode_wav_to_16khz_mono,
    detect_mixed_language,
)


def make_test_wav_bytes(duration_sec: float = 0.6, sample_rate: int = 8000, freq: float = 440.0) -> bytes:
    """Create a real playable PCM WAV audio file in memory (e.g. 8kHz telephony)."""
    buf = io.BytesIO()
    n_samples = int(duration_sec * sample_rate)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n_samples):
            val = int(12000 * math.sin(2.0 * math.pi * freq * (i / sample_rate)))
            frames.extend(val.to_bytes(2, byteorder="little", signed=True))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


class ScriptedTestWhisperWorker(WhisperWorker):
    """Test Whisper worker that decodes real WAV bytes and returns configurable transcripts."""

    def __init__(self, transcript_map: dict[str, str], default_transcript: str) -> None:
        super().__init__(mode="local")
        self.transcript_map = transcript_map
        self.default_transcript = default_transcript

    async def transcribe(self, audio_path: Path, language_hint: str | None = None) -> TranscriptionResult:
        # Exercise real WAV decoding + 16kHz resampling path on the saved recording file
        audio_arr = decode_wav_to_16khz_mono(audio_path.read_bytes())
        assert isinstance(audio_arr, np.ndarray)
        assert len(audio_arr) > 100

        text = self.transcript_map.get(audio_path.stem, self.default_transcript)
        lang = detect_mixed_language(text, language_hint)
        return TranscriptionResult(
            text=text,
            language=lang,
            provider="test-whisper-urdu-en",
            segments=[{"start": 0.0, "end": 1.2, "text": text}],
        )


class _FakeCameraVerificationHandler(http.server.BaseHTTPRequestHandler):
    """Stands in for the standalone camera-verification/ service in tests,
    so the pipeline's new camera_verification stage can be exercised without
    actually running that FastAPI app."""

    response_payload: dict = {}

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", 0))
        self.rfile.read(length)  # drain the request body, content not needed by the fake
        body = json.dumps(self.response_payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return


class _WavHandler(http.server.BaseHTTPRequestHandler):
    wav_bytes: bytes = b""

    def do_GET(self) -> None:  # noqa: N802
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(self.wav_bytes)))
        self.end_headers()
        self.wfile.write(self.wav_bytes)

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return


class OrchestratorPipelineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="ciro_orch_test_"))
        self.seed_path = BACKEND_DIR / "orchestrator" / "data" / "resources_seed.json"
        self.settings = OrchestratorSettings(
            storage_dir=self.tmp_dir / "storage",
            db_path=self.tmp_dir / "storage" / "test.db",
            seed_resources_path=self.seed_path,
            verification_agent_url=None,
            verification_threshold=0.65,
            route_backend_url=None,
            require_human_approval=False,
        )

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def test_wav_decode_and_mixed_language_detection(self) -> None:
        wav_bytes = make_test_wav_bytes(duration_sec=0.5, sample_rate=8000)
        resampled = decode_wav_to_16khz_mono(wav_bytes)
        # 0.5s at 16kHz -> ~8000 samples
        self.assertGreaterEqual(len(resampled), 7900)
        self.assertLessEqual(len(resampled), 8100)

        self.assertEqual(
            detect_mixed_language(
                "Assalam o alaikum, Empress Market Saddar ke paas aag lag gayi hai, fire truck bhejen"
            ),
            "ur-en",
        )
        self.assertEqual(
            detect_mixed_language("There is a severe traffic collision on Shahrah-e-Faisal"),
            "en",
        )

    def test_strong_urdu_english_twilio_call_e2e_with_websocket(self) -> None:
        wav_bytes = make_test_wav_bytes(duration_sec=0.8, sample_rate=8000)
        _WavHandler.wav_bytes = wav_bytes

        with socketserver.TCPServer(("127.0.0.1", 0), _WavHandler) as httpd:
            port = httpd.server_address[1]
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()

            try:
                good_text = (
                    "Assalam o alaikum, Empress Market Saddar Karachi ke paas ground floor shops mein "
                    "aag lag gayi hai, thick smoke aur flames nikal rahi hain, fire truck jaldi bhejen."
                )
                whisper = ScriptedTestWhisperWorker(
                    transcript_map={},
                    default_transcript=good_text,
                )
                app = create_app(settings=self.settings, whisper_worker=whisper)

                with TestClient(app) as client:
                    with client.websocket_connect("/ws/pipeline") as ws:
                        snapshot = ws.receive_json()
                        self.assertEqual(snapshot["type"], "snapshot")
                        self.assertGreater(len(snapshot["data"]["resources"]), 50)

                        # 1. Twilio incoming voice webhook
                        voice_resp = client.post(
                            "/api/calls/twilio/voice",
                            data={"CallSid": "CA-STRONG-001", "From": "+923001234567", "To": "+15550001"},
                        )
                        self.assertEqual(voice_resp.status_code, 200)
                        self.assertIn("<Record", voice_resp.text)

                        # Receive call_connected + recording_started live over WebSocket
                        ev1 = ws.receive_json()
                        ev2 = ws.receive_json()
                        self.assertEqual(ev1["stage"], "call_connected")
                        self.assertEqual(ev1["status"], "completed")
                        self.assertEqual(ev2["stage"], "recording_started")
                        self.assertEqual(ev2["status"], "started")

                        # 2. Twilio recording ready webhook (auto-downloads WAV & runs full pipeline)
                        rec_resp = client.post(
                            "/api/calls/twilio/recording?sync=true",
                            data={
                                "CallSid": "CA-STRONG-001",
                                "RecordingUrl": f"http://127.0.0.1:{port}/rec.wav",
                                "RecordingStatus": "completed",
                                "RecordingDuration": "18",
                                "From": "+923001234567",
                            },
                        )
                        self.assertEqual(rec_resp.status_code, 200)
                        incident = rec_resp.json()

                        # Collect all remaining live WebSocket events in order
                        received_stages: list[tuple[str, str]] = []
                        while True:
                            msg = ws.receive_json()
                            received_stages.append((msg["stage"], msg["status"]))
                            if msg["stage"] == "dispatch_completed":
                                break

                        expected = [
                            ("recording_saved", "completed"),
                            ("transcription_started", "started"),
                            ("transcription_completed", "completed"),
                            ("verification_started", "started"),
                            ("verification_completed", "completed"),
                            # New camera-verification stage (Zaryab's proposal 3.6): skipped here
                            # because no CAMERA_VERIFICATION_AGENT_URL is configured in this test.
                            ("camera_verification_completed", "skipped"),
                            ("resource_selected", "completed"),
                            ("dispatch_completed", "completed"),
                        ]
                        self.assertEqual(received_stages, expected)

                        # Verify incident state, audio playback, verification, and nearest unit
                        self.assertEqual(incident["status"], "responding")
                        self.assertEqual(incident["language"], "ur-en")
                        self.assertGreaterEqual(incident["verification_score"], 0.65)
                        self.assertEqual(incident["verification_status"], "pass")
                        self.assertEqual(incident["selected_resource_id"], "karachi-fire-truck")
                        self.assertGreaterEqual(len(incident["route_coordinates"]), 2)

                        # Audio file is saved and playable over HTTP with zero manual step
                        audio_resp = client.get("/api/calls/CA-STRONG-001/audio")
                        self.assertEqual(audio_resp.status_code, 200)
                        self.assertEqual(audio_resp.content, wav_bytes)

                        # Resource status flipped to en_route in resource store
                        res_list = client.get("/api/resources?city=karachi").json()
                        fire_unit = next(r for r in res_list if r["id"] == "karachi-fire-truck")
                        self.assertEqual(fire_unit["status"], "en_route")
                        self.assertEqual(fire_unit["assigned_incident_id"], incident["incident_id"])
            finally:
                httpd.shutdown()

    def test_weak_contradictory_call_is_flagged_and_not_dispatched(self) -> None:
        wav_bytes = make_test_wav_bytes(duration_sec=0.4, sample_rate=8000)
        bad_text = (
            "Uh maybe something happened in Karachi or Islamabad, I don't know, "
            "someone said maybe a fire but there is no smoke and actually nothing happened false alarm."
        )
        whisper = ScriptedTestWhisperWorker(transcript_map={}, default_transcript=bad_text)
        app = create_app(settings=self.settings, whisper_worker=whisper)

        with TestClient(app) as client:
            resp = client.post(
                "/api/calls/ingest-audio?sync=true",
                files={"file": ("bad_call.wav", wav_bytes, "audio/wav")},
                data={"caller_number": "+923009998877", "city": "karachi", "duration_seconds": "6"},
            )
            self.assertEqual(resp.status_code, 200)
            incident = resp.json()

            self.assertEqual(incident["status"], "flagged_rejected")
            self.assertEqual(incident["verification_status"], "fail")
            self.assertLess(incident["verification_score"], 0.65)
            self.assertIn("conflicting_locations", incident["verification_flags"])
            self.assertIn("self_contradiction_or_retraction", incident["verification_flags"])
            self.assertIsNone(incident["selected_resource_id"])
            self.assertEqual(incident["stage_statuses"]["resource_selected"], "skipped")
            self.assertEqual(incident["stage_statuses"]["dispatch_completed"], "skipped")

            # Confirm zero resources were dispatched
            busy = [r for r in client.get("/api/resources").json() if r["status"] != "available"]
            self.assertEqual(busy, [])

    def test_external_verification_agent_down_never_rubber_stamps(self) -> None:
        wav_bytes = make_test_wav_bytes()
        whisper = ScriptedTestWhisperWorker(
            transcript_map={},
            default_transcript="Fire at Empress Market Saddar Karachi, thick smoke, send fire truck",
        )
        # Point to an unreachable port so Zaryab's verification agent simulates downtime
        failing_verifier = VerificationClient(
            agent_url="http://127.0.0.1:59999/verify",
            timeout_seconds=0.5,
        )
        app = create_app(
            settings=self.settings,
            whisper_worker=whisper,
            verification_client=failing_verifier,
        )

        with TestClient(app) as client:
            resp = client.post(
                "/api/calls/ingest-audio?sync=true",
                files={"file": ("good_call.wav", wav_bytes, "audio/wav")},
                data={"caller_number": "+923001112233", "city": "karachi"},
            )
            self.assertEqual(resp.status_code, 200)
            incident = resp.json()
            self.assertEqual(incident["status"], "pending_verification")
            self.assertEqual(incident["verification_status"], "error")
            self.assertEqual(incident["stage_statuses"]["verification_completed"], "failed")
            self.assertIsNone(incident["selected_resource_id"])

    def test_camera_verification_stage_runs_when_configured(self) -> None:
        wav_bytes = make_test_wav_bytes()
        whisper = ScriptedTestWhisperWorker(
            transcript_map={},
            default_transcript="Fire at Empress Market Saddar Karachi, thick smoke, send fire truck",
        )
        fake_camera_response = {
            "incident_id": "unused-by-fake",
            "camera": {"camera_id": "khi-cam-saddar", "label": "Saddar Market CCTV", "city": "karachi", "lat": 24.86, "lng": 67.03, "distance_km": 0.4},
            "analysis": {
                "flagged_type": "fire",
                "confidence": 0.82,
                "requires_human_review": True,
                "people_count": 0,
                "notes": "Fire-colored region covers a significant portion of frame (score 0.82).",
                "annotated_image_b64": "",
                "method_summary": "hsv_color_heuristics",
            },
        }
        _FakeCameraVerificationHandler.response_payload = fake_camera_response

        with socketserver.TCPServer(("127.0.0.1", 0), _FakeCameraVerificationHandler) as httpd:
            port = httpd.server_address[1]
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                camera_client = CameraVerificationClient(agent_url=f"http://127.0.0.1:{port}/analyze")
                app = create_app(settings=self.settings, whisper_worker=whisper, camera_verification_client=camera_client)

                with TestClient(app) as client:
                    resp = client.post(
                        "/api/calls/ingest-audio?sync=true",
                        files={"file": ("call.wav", wav_bytes, "audio/wav")},
                        data={"caller_number": "+923001119999", "city": "karachi"},
                    )
                    self.assertEqual(resp.status_code, 200)
                    incident = resp.json()
                    self.assertTrue(incident["camera_checked"])
                    self.assertEqual(incident["camera_flagged_type"], "fire")
                    self.assertEqual(incident["camera_label"], "Saddar Market CCTV")
                    self.assertEqual(incident["stage_statuses"]["camera_verification_completed"], "completed")
                    # Corroborating camera result should not force an otherwise-clean pass into approval.
                    self.assertEqual(incident["status"], "responding")
            finally:
                httpd.shutdown()
                thread.join(timeout=2)

    def test_camera_verification_disagreement_requires_approval(self) -> None:
        wav_bytes = make_test_wav_bytes()
        whisper = ScriptedTestWhisperWorker(
            transcript_map={},
            default_transcript="Fire at Empress Market Saddar Karachi, thick smoke, send fire truck",
        )
        # Camera sees nothing resembling the reported fire.
        _FakeCameraVerificationHandler.response_payload = {
            "incident_id": "unused-by-fake",
            "camera": {"camera_id": "khi-cam-saddar", "label": "Saddar Market CCTV", "city": "karachi", "lat": 24.86, "lng": 67.03, "distance_km": 0.4},
            "analysis": {"flagged_type": "none", "confidence": 0.0, "requires_human_review": True, "people_count": 0, "notes": "No hazard pattern matched.", "annotated_image_b64": "", "method_summary": "hsv_color_heuristics"},
        }

        with socketserver.TCPServer(("127.0.0.1", 0), _FakeCameraVerificationHandler) as httpd:
            port = httpd.server_address[1]
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                camera_client = CameraVerificationClient(agent_url=f"http://127.0.0.1:{port}/analyze")
                app = create_app(settings=self.settings, whisper_worker=whisper, camera_verification_client=camera_client)

                with TestClient(app) as client:
                    resp = client.post(
                        "/api/calls/ingest-audio?sync=true",
                        files={"file": ("call.wav", wav_bytes, "audio/wav")},
                        data={"caller_number": "+923001118888", "city": "karachi"},
                    )
                    incident = resp.json()
                    self.assertTrue(incident["camera_checked"])
                    self.assertEqual(incident["camera_flagged_type"], "none")
                    # Disagreement routes to a human, it never silently blocks or auto-rejects.
                    self.assertEqual(incident["status"], "awaiting_approval")
                    self.assertIsNone(incident["selected_resource_id"])
            finally:
                httpd.shutdown()
                thread.join(timeout=2)

    def test_concurrent_calls_cannot_double_assign_same_resource(self) -> None:
        wav_bytes = make_test_wav_bytes()
        whisper = ScriptedTestWhisperWorker(
            transcript_map={},
            default_transcript="Severe fire at Empress Market Saddar Karachi, flames visible, send fire truck urgently",
        )
        app = create_app(settings=self.settings, whisper_worker=whisper)

        with TestClient(app) as client:
            r1 = client.post(
                "/api/calls/ingest-audio?sync=true",
                files={"file": ("call1.wav", wav_bytes, "audio/wav")},
                data={"caller_number": "+923001110001", "city": "karachi"},
            ).json()
            r2 = client.post(
                "/api/calls/ingest-audio?sync=true",
                files={"file": ("call2.wav", wav_bytes, "audio/wav")},
                data={"caller_number": "+923001110002", "city": "karachi"},
            ).json()

            self.assertEqual(r1["status"], "responding")
            self.assertEqual(r2["status"], "responding")
            self.assertIsNotNone(r1["selected_resource_id"])
            self.assertIsNotNone(r2["selected_resource_id"])
            self.assertNotEqual(r1["selected_resource_id"], r2["selected_resource_id"])

    def test_pipeline_continues_without_dashboard_and_recovers_on_ws_reconnect(self) -> None:
        wav_bytes = make_test_wav_bytes()
        whisper = ScriptedTestWhisperWorker(
            transcript_map={},
            default_transcript="Flash flood water entering homes near Nullah Lai Rawalpindi, rescue team needed urgently",
        )
        app = create_app(settings=self.settings, whisper_worker=whisper)

        with TestClient(app) as client:
            # No WebSocket connected yet — pipeline still processes end to end
            inc = client.post(
                "/api/calls/ingest-audio?sync=true",
                files={"file": ("rwp.wav", wav_bytes, "audio/wav")},
                data={"caller_number": "+923005556677", "city": "rawalpindi"},
            ).json()
            self.assertEqual(inc["status"], "responding")
            self.assertEqual(inc["city"], "rawalpindi")

            # Dashboard reconnects later and gets full state snapshot + trace history
            with client.websocket_connect("/ws/pipeline") as ws:
                snap = ws.receive_json()
                self.assertEqual(snap["type"], "snapshot")
                ids = [item["incident_id"] for item in snap["data"]["incidents"]]
                self.assertIn(inc["incident_id"], ids)

            trace = client.get(f"/api/incidents/{inc['incident_id']}/trace").json()
            self.assertGreaterEqual(len(trace), 7)

    def test_nearest_unit_computed_by_actual_distance_and_approval_flow(self) -> None:
        self.settings.require_human_approval = True
        wav_bytes = make_test_wav_bytes()
        whisper = ScriptedTestWhisperWorker(
            transcript_map={},
            default_transcript="Medical heatstroke emergency at Blue Area Islamabad, patient unconscious, send ambulance",
        )
        app = create_app(settings=self.settings, whisper_worker=whisper)

        with TestClient(app) as client:
            inc = client.post(
                "/api/calls/ingest-audio?sync=true",
                files={"file": ("isb.wav", wav_bytes, "audio/wav")},
                data={"caller_number": "+923007778899", "city": "islamabad"},
            ).json()
            self.assertEqual(inc["status"], "awaiting_approval")
            self.assertIsNone(inc["selected_resource_id"])

            approved = client.post(
                f"/api/incidents/{inc['incident_id']}/approve",
                json={"approved_by": "supervisor"},
            ).json()
            self.assertEqual(approved["status"], "responding")
            self.assertIsNotNone(approved["selected_resource_id"])

            # Verify selected resource is indeed the nearest eligible ambulance/medical unit
            isb_resources = client.get("/api/resources?city=islamabad").json()
            chosen = next(r for r in isb_resources if r["id"] == approved["selected_resource_id"])
            ambulances = [r for r in isb_resources if r["type"] == "ambulance"]
            if ambulances:
                self.assertEqual(chosen["type"], "ambulance")
                chosen_dist = haversine_km(
                    chosen["location"]["lat"],
                    chosen["location"]["lng"],
                    approved["location"]["lat"],
                    approved["location"]["lng"],
                )
                for amb in ambulances:
                    other_dist = haversine_km(
                        amb["location"]["lat"],
                        amb["location"]["lng"],
                        approved["location"]["lat"],
                        approved["location"]["lng"],
                    )
                    self.assertLessEqual(chosen_dist, other_dist + 1e-6)


if __name__ == "__main__":
    unittest.main(verbosity=2)
