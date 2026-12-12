# CIRO-PAK

A crisis response dispatch console for Pakistani cities, in the style of a 911 operator screen. An operator sees incidents arrive, sees the nearest units, and sends help along real road routes. An AI layer helps decide, and every AI step has a plain rules fallback so the console never stops.

Built for the BuilderSpace Challenge 2026.

## What works today

- Incident queue with priority and a deadline ring per incident. Click one and the map zooms to it.
- Simulated calls on command (siren button) with a live transcript, marked as simulated. Fire, flood, road accident, medical, crowd unrest and a speeding vehicle.
- CCTV flow. Real traffic footage with vehicle detection (YOLOv4-tiny), per vehicle speed estimates, a flagged speeder, and automatic dispatch of the nearest police unit along a road route.
- Automatic response to every incident, in three modes. Off, Rules, or Agents.
- Dark map and satellite imagery toggle.
- Analytics in the incident panel and the All options drawer.
- Offline demo shift, so the console works with no server. It is labelled as scripted.

## The AI part, and what is Google

| Piece | What it does | Google technology |
|---|---|---|
| Triage agent | Decides which unit types an incident needs | Gemini (Google AI Studio API) |
| Dispatcher agent | Chooses one unit per need from road-routed candidates | Gemini |
| Verifier agent | Reviews the plan, raises concerns, never blocks the first response | Gemini |
| Situation brief, shift coach, call extractor | Short text from validated data | Gemini |
| Routing with live traffic | Route and ETA | Google Maps Platform Routes API when `GOOGLE_MAPS_API_KEY` is set, OSRM otherwise |

Rules for every model call. The model only sees data we send. A model answer is validated, so it cannot name a unit that was not offered. If there is no key, no network or a bad answer, the rules engine answers and the log says so. Code is in `backend/orchestrator/services/gemini.py` and `agents.py`, and in `src/console/autoResponse.ts`.

Not built, so not claimed. Firebase, BigQuery, Gemma, Cloud Run deployment. See "Deploying" below.

## Run it

```
npm install
npm run dev            # http://localhost:5173
```

Backend, in a second terminal.

```
cd backend
pip install -r orchestrator/requirements.txt
cp orchestrator/.env.example orchestrator/.env   # add GEMINI_API_KEY, see below
PYTHONPATH=. python -m orchestrator.run          # http://127.0.0.1:8000
```

Get a free Gemini key at https://aistudio.google.com/apikey and put it in `backend/orchestrator/.env` as `GEMINI_API_KEY`. Check it with `GET /api/agents`, which reports whether Gemini is on.

Optional settings. `GEMINI_MODEL` (default gemini-flash-lite-latest), `GOOGLE_MAPS_API_KEY`, `API_TOKEN` (when set, calls that change state need an `X-API-Token` header, and the web app sends `VITE_API_TOKEN`).

## Tests

```
npx tsc --noEmit -p .
npm test
cd backend && PYTHONPATH=. python -m pytest orchestrator/tests -q
cd camera-verification && python -m pytest tests -q
```

## Honest limits

- Calls are scripted and the voice is a browser voice unless a recording is added in `public/demo/calls/`.
- Vehicle speeds are rough estimates from box size on stock footage. The speed limit shown is a demo limit, not a legal one.
- The detector knows cars, trucks, buses and bikes, not rickshaws.
- Karachi camera frames are real stills with detections and counts, no speeds.
- Unit positions and the fleet are simulated.
- The demo plays drives faster than real time and says by how much.

## Layout

- `src/console/` the operator console, simulator and auto response
- `src/ops/` event store and the offline demo shift
- `backend/orchestrator/` FastAPI service, pipeline, scoring, agents
- `camera-verification/` vehicle and person detection service
- `docs/` plans, demo script and limits. `docs/stale-*` is old and not maintained.

## Deploying

The Dockerfile is in `backend/`. Steps are in `docs/DEPLOY.md`. A live URL is not set up yet.
