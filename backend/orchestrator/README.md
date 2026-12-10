# CIRO-PAK Python FastAPI + Asyncio Pipeline Orchestrator

Implements the live, unscripted call-to-dispatch agentic pipeline:

1. **Incoming Call & Automatic Recording** (`POST /api/calls/twilio/voice`, `POST /api/calls/twilio/recording`, `POST /api/calls/ingest-audio`)
2. **Automatic Whisper Transcription (Mixed Urdu + English)** (`WhisperWorker` / `POST /api/whisper/transcribe`)
3. **Zaryab Verification Agent Integration** (`VerificationClient` -> `VERIFICATION_AGENT_URL` or local compatible `POST /api/verification/verify`)
4. **Atomic Nearest-Available Resource Selection & Routing** (`ResourceDispatcher` backed by SQLite + OSM/Overpass `resources_seed.json` + OSRM/Haversine)
5. **Real-Time WebSocket Broadcasts & Reconnect Sync** (`WS /ws/pipeline` + `GET /api/incidents` + `GET /api/incidents/{id}/trace`)

## Run Locally

```bash
python backend/orchestrator/run.py
```

By default it listens on `http://0.0.0.0:8000`. Configure frontend with:

```bash
VITE_ORCHESTRATOR_URL=http://127.0.0.1:8000
```

## Twilio Setup

1. Expose port `8000` (e.g., `ngrok http 8000`) and set `PUBLIC_BASE_URL=https://<your-tunnel>`.
2. Point your Twilio phone number's **A Call Comes In** webhook (`POST`) to:
   `https://<your-tunnel>/api/calls/twilio/voice`
3. When a teammate calls the number, Twilio automatically records the call, posts `RecordingUrl` to `/api/calls/twilio/recording`, the backend saves the audio file, transcribes it with Whisper, verifies credibility, selects the nearest available unit, and streams every stage live over `WS /ws/pipeline`.
