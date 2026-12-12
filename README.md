# CIRO-PAK

A crisis response dispatch console for Pakistani cities, in the style of a 911 operator screen. An operator sees incidents arrive, sees the nearest units, and sends help along real road routes. An AI layer helps decide, and every AI step has a plain rules fallback so the console never stops.

Built for the BuilderSpace Challenge 2026 by team Quadbyte.

**Live console** https://ciro-orchestrator-pakistan-quadbyte-gxembei3la-uc.a.run.app
**Live backend** https://ciro-api-gxembei3la-uc.a.run.app (try `/api/agents` and `/api/health`)

## The problem

Karachi is a city of more than 16 million, and its ambulance, fire and police help is split across many services: the government 1122 service, Edhi, Chhipa, Aman, JDC, fire stations and police stations. A dispatcher has to decide in seconds which unit is truly nearest by road, whether a report is credible, and whether sending the closest unit leaves a worse emergency nearby without help.

- Sindh's 1122 service reported an average response time of about 17 minutes 39 seconds in Karachi for 2023 to 2024 (SIEHS yearly highlights, as reproduced in a published copy of the report). Punjab's Rescue 1122 reports about 8 minutes across its districts (Dawn, 3 Jan 2025; Express Tribune, 2 Jan 2025).
- A study of Karachi hospital patients found most people do not use ambulances at all, and among the reasons were slow response and not knowing how to find one (Razzak, Cone, Rehmani, Prehospital Emergency Care, 2001).
- From road traffic injury hot spots in Karachi, reaching a government trauma centre took 13.3 minutes on average (Channa et al., International Journal of Emergency Medicine, 2008).

Part of every response time is the decision itself. CIRO-PAK makes that decision fast and explainable. A team of agents works every incident in seconds, compares real road routes with live traffic, keeps nearby severe incidents covered, and shows the operator every step. CIRO-PAK does not claim to have measured a real reduction in response time. The live analytics endpoint reports how fast the agents decide and the road ETAs of the units they send.

## Team

| Member | Contribution |
|---|---|
| Mohammed Bin Faisal | Architecture, backend, agent system, console logic, deployment |
| Issma Sultan Raja | All UI and UX design |
| Zaryab Ali | Research on the verification system |
| Varisha Fatima | Agentic pipeline and real resource dispatch |

## Judging criteria, where to look

| Criterion | Evidence |
|---|---|
| Problem and innovation | "The problem" above. A multi agent commander that delegates to parallel specialists, with code safety nets, built for Pakistan's mixed public and charity fleets |
| Functionality, technical, Google | Live backend `/api/agents`, `/api/agent/respond` (streamed team trace), `/api/agent/runs` (Firestore), `/api/analytics` (BigQuery), `/api/route` (Maps Routes with traffic). 166 backend and 115 frontend tests |
| Event day requirements | Deployed on Cloud Run, technical documentation PDF, Gemini through AI Studio. Stitch, Antigravity and LinkedIn evidence in `docs/evidence/` |
| UI and UX | Live console, "Try it" buttons on first load, live agent team panel in each incident's Units tab, Agent trace drawer, keyboard shortcuts, satellite and dark map |
| Demo and potential | 2 to 3 minute demo video (link below). 108 units at real OSM stations in two cities, the same pipeline scales to any city with station data |

## What works today

- Incident queue with priority and a deadline ring per incident. Click one and the map zooms to it.
- Report an emergency by voice (microphone button). Gemini listens and the incident appears on the map.
- Simulated calls on command (siren button) with a live transcript, marked as simulated. Fire, flood, road accident, medical, crowd unrest and a speeding vehicle.
- CCTV flow. Real traffic footage with vehicle detection (YOLOv4-tiny), per vehicle speed estimates, a flagged speeder, and automatic dispatch of the nearest police unit along a road route.
- Automatic response to every incident, in three modes. Off, Rules, or Agents.
- Dark map and satellite imagery toggle.
- Analytics in the incident panel and the All options drawer.
- Offline demo shift, so the console works with no server. It is labelled as scripted.

## The agent team

Every incident in Agents mode is worked by a team of Gemini agents on the backend (`backend/orchestrator/services/agent_loop.py`). Each agent has its own Gemini conversation, its own tools and its own step budget. The console streams every step live (server sent events) and shows the team in the incident panel.

```
call or report
  -> transcription (Whisper)
  -> verification agent (keyword scoring plus a Gemini audit, clamped)
  -> commander agent (Gemini function calling)
       spawns in parallel, in one turn
       |-> intel agent           get_conditions, check_cameras, check_nearby_incidents -> report
       |-> fire truck specialist find_units, get_road_route -> recommend
       |-> ambulance specialist  find_units, get_road_route -> recommend
       reads their reports, dispatch_unit per unit, request_human_review if needed, finish
  -> safety net in code, any planned need left uncovered gets the specialist's pick or the fastest unit by road
  -> verifier agent reviews the plan
```

Rules that do not depend on any model. Only the commander dispatches, and every dispatch is checked against the units the console sent. Unknown, busy, wrong type or repeated units are refused and the refusal goes back to the model, which corrects itself. A sub agent whose model fails is replaced by plain code and the trace says so. If the commander's model fails, the console's older step by step agents answer, then the rules.

## What is Google

| Piece | Google technology |
|---|---|
| Commander, intel, specialist and verifier agents | Gemini through the Google AI Studio API, function calling |
| Camera check | Gemini vision reads the still of the camera nearest the incident and says what it sees and whether it matches the report (`POST /api/cameras/vision`) |
| Report by voice | The browser records the caller, Gemini transcribes Urdu, Roman Urdu or English and extracts type, place, injuries and hazards, the gazetteer places it on the map (`POST /api/report/voice`) |
| Call verification audit, situation brief, shift coach, call extractor | Gemini |
| Database | Cloud Firestore, every agent team run with all its steps (`GET /api/agent/runs`), and the ops event log |
| Analytics | BigQuery table `ciro.agent_runs`, one row per agent team run, `GET /api/analytics` reports decision time, unit ETAs, verifier approval and runs by incident type |
| Fallback model | Gemma (`gemma-3-27b-it`) on the same AI Studio key answers the verifier, call audit, brief and coach when Gemini is rate limited |
| Backend and console hosting | Google Cloud Run |
| Container builds | Google Cloud Build, Artifact Registry |
| Routing with live traffic | Google Maps Routes API, traffic aware, used live by the agents' get_road_route tool. OSRM is the fallback |

Not used, so not claimed. BigQuery, Gemma, Google Stitch. The development history is in git, built with Claude Code.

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
- Karachi camera frames are real stills with detections and counts, no speeds. Each catalog camera is paired with one still for the Gemini vision check, the pairing is a demo assignment.
- 63 Karachi and 45 Islamabad units sit at real OpenStreetMap stations (fire, police, Edhi, Chhipa, Aman, JDC, Rescue 1122, hospitals), see `src/ops/fleet.json`. How many units each station has, and their statuses, are simulated.
- No live weather key is set, so the agents are told weather is unknown rather than given canned weather.
- The agent tests use scripted models. Live quality was checked by hand on the deployed backend.
- The demo plays drives faster than real time and says by how much.

## Layout

- `src/console/` the operator console, simulator and auto response
- `src/ops/` event store and the offline demo shift
- `backend/orchestrator/` FastAPI service, pipeline, scoring, agents
- `camera-verification/` vehicle and person detection service
- `docs/` plans, demo script and limits. `docs/stale-*` is old and not maintained.

## Deploying

One command from Google Cloud Shell, `bash deploy-cloudshell.sh`. It deploys the backend (`backend/Dockerfile`) and the console (`Dockerfile`, built by `cloudbuild.yaml`) to Cloud Run. The live addresses are at the top of this file.
