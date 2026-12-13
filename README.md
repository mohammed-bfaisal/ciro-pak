# CIRO-PAK

A crisis response dispatch console for Pakistani cities, in the style of a 911 operator screen. An operator sees incidents arrive, sees the nearest units, and sends help along real road routes. An AI layer helps decide, and every AI step has a plain rules fallback so the console never stops.

Built for the BuilderSpace Challenge 2026 by team Quadbyte.

**Live console** https://ciro-orchestrator-pak.vercel.app
**Live backend** the same address, try `/api/agents`, `/api/health` and `/api/hazards`
**Demo video** added here when uploaded

The same code also deploys to Google Cloud Run with one command, see Deploying below.

## Architecture

![CIRO-PAK architecture](docs/architecture.png)

One codebase, two deployments. The browser console talks to the same orchestrator API on Vercel and on Google Cloud Run. Gemini agents plan the response, Maps Routes and OSRM give road routes, and Open-Meteo, USGS and NASA GIBS supply live hazard and satellite data.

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
| Functionality, technical, Google | Live backend `/api/agents`, `/api/agent/respond` (streamed team trace), `/api/hazards` (live weather and quakes), `/api/route` (road routing), plus Firestore and BigQuery run history on the Google Cloud deployment. 190 backend and 169 frontend tests |
| Event day requirements | Live deployment, technical documentation PDF, Gemini through Google AI Studio, build history in `docs/BUILD_LOG.md`. Google Antigravity was used during development |
| UI and UX | Live console, "Try it" buttons on first load, agent status on every queue card, operator approve or override, response route summary, time bar with replay, keyboard shortcuts, layer toggles for everything on the map |
| Demo and potential | 2 to 3 minute demo video (link below). 108 units at real OSM stations in two cities, the same pipeline scales to any city with station data |

## What works today

- Incident queue with priority and a deadline ring per incident. Click one and the map zooms to it.
- Report an emergency by voice (microphone button). Gemini listens and the incident appears on the map.
- Simulated calls on command (siren button) with a live transcript, marked as simulated. Fire, flood, road accident, medical, crowd unrest and a speeding vehicle.
- CCTV flow. Real traffic footage with vehicle detection (YOLOv4-tiny), per vehicle speed estimates, a flagged speeder, and automatic dispatch of the nearest police unit along a road route.
- Automatic response to every incident, in three modes. Off, Rules, or Agents.
- Layer chips on the map for cameras, hospitals, incidents, units, routes, flood closures and satellite.
- Live hazards. Open-Meteo weather and USGS earthquakes for the city, with a flood, heat or quake banner. A demo storm switch shows the flood watch on a dry day and is labelled as simulated.
- Daily satellite imagery from NASA GIBS (true colour, active fires, rain rate) for any day since 2012, plus the rain actually recorded that day.
- Time bar. Drag back to see the console exactly as it was, drag forward through projected arrivals and deadlines. Every event is in a log that exports as CSV or JSON.
- Realism behaviours. A second caller about the same incident joins it instead of making a duplicate. Ambulances take hospital ER beds and are diverted when an ER is full. Floods close roads and routes through them take a detour. A surge item sends ten calls in twelve seconds.
- Agent status on each queue card while the team works, an approve or override bar when the commander asks for a human, and a response routes card with road distance, travel time and hospital.
- A sample Urdu voice report that needs no microphone, labelled as a sample.
- Analytics in the incident panel and the All options drawer.
- Offline demo shift, so the console works with no server. It is labelled as scripted.

## The agent team

Every incident in Agents mode is worked by a team of Gemini agents on the backend (`backend/orchestrator/services/agent_loop.py`). Each agent has its own Gemini conversation, its own tools and its own step budget. The console streams every step live (server sent events) and shows the team in the incident panel.

```
call or report
  -> transcription (Whisper for phone calls, Gemini for voice reports)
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
| Routing with live traffic | Google Maps Routes API, traffic aware, used live by the agents' get_road_route tool when a key is set. OSRM is the fallback |

Firestore and BigQuery are switched on for the Google Cloud deployment. The Vercel deployment keeps run history in memory. The development history is in git.

## Run it

```
npm install
npm run dev            # http://localhost:5173
```

Backend, in a second terminal (macOS or Linux).

```
cd backend
pip install -r orchestrator/requirements.txt
cp orchestrator/.env.example orchestrator/.env   # add GEMINI_API_KEY, see below
PYTHONPATH=. python -m orchestrator.run          # http://127.0.0.1:8000
```

Backend on Windows PowerShell.

```
cd backend
pip install -r orchestrator/requirements.txt
copy orchestrator\.env.example orchestrator\.env   # then add GEMINI_API_KEY
$env:PYTHONPATH = "."
python -m orchestrator.run
```

`orchestrator/requirements-cloudrun.txt` is the smaller list used by the container image. It leaves out the heavy local only packages.

Get a free Gemini key at https://aistudio.google.com/apikey and put it in `backend/orchestrator/.env` as `GEMINI_API_KEY`. Check it with `GET /api/agents`, which reports whether Gemini is on.

Point the web app at the local backend by setting `VITE_API_BASE_URL=http://127.0.0.1:8000` in a `.env.local` file at the repo root, then restart `npm run dev`.

Optional settings. `GEMINI_MODEL` (default gemini-flash-lite-latest), `GOOGLE_MAPS_API_KEY`, `API_TOKEN` (when set, calls that change state need an `X-API-Token` header, and the web app sends `VITE_API_TOKEN`).

## Tests

```
npx tsc --noEmit -p .
npm test
cd backend && PYTHONPATH=. python -m pytest orchestrator/tests -q
cd camera-verification && python -m pytest tests -q   # run from the repo root
```

## Honest limits

- Calls are scripted and the voice is a browser voice unless a recording is added in `public/demo/calls/`.
- Vehicle speeds are rough estimates from box size on stock footage. The speed limit shown is a demo limit, not a legal one.
- The detector knows cars, trucks, buses and bikes, not rickshaws.
- Karachi camera frames are real stills with detections and counts, no speeds. Each catalog camera is paired with one still for the Gemini vision check, the pairing is a demo assignment.
- 63 Karachi and 45 Islamabad units sit at real OpenStreetMap stations (fire, police, Edhi, Chhipa, Aman, JDC, Rescue 1122, hospitals), see `src/ops/fleet.json`. How many units each station has, and their statuses, are simulated.
- Weather and earthquakes are real (Open-Meteo and USGS). The demo storm switch is simulated and labelled. Hospital bed counts, flood closures and the starting state of each unit are simulated and labelled.
- Incidents made by the simulator live in the browser session, they are not stored on the server.
- NASA true colour imagery is published with a delay of some weeks, so the newest day button finds the latest day that exists.
- The agent tests use scripted models. Live quality was checked by hand on the deployed backend.
- The demo plays drives faster than real time and says by how much.

## Layout

- `src/console/` the operator console, simulator and auto response
- `src/ops/` event store and the offline demo shift
- `src/world/` live hazards and NASA satellite imagery
- `src/time/` time bar, journal, replay and event log
- `src/realism/` duplicate callers, hospital beds, road closures, surge
- `backend/orchestrator/` FastAPI service, pipeline, scoring, agents
- `api/index.py` the same FastAPI app as a Vercel function
- `camera-verification/` vehicle and person detection service
- `hf-space/` a copy of the backend packaged for Hugging Face Spaces
- `docs/` build log, deployment guides, plans and limits. `docs/stale-*` is old and not maintained.

## Deploying

Vercel. The live deployment. Every push to master builds and deploys, see `docs/VERCEL.md` for the project setup and environment variables. `/api/version` reports the deployed commit.

Google Cloud. One command from Google Cloud Shell, `bash deploy-cloudshell.sh`. It deploys the backend (`backend/Dockerfile`) and the console (`Dockerfile`, built by `cloudbuild.yaml`) to Cloud Run, and `scripts/parity_check.py` compares the two deployments. See `docs/DEPLOY.md`.
