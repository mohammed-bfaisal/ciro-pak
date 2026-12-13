# CIRO-PAK build log

Team Quadbyte, BuilderSpace Challenge 2026. This is the running record of what was built, when, and what is real versus simulated. It is updated with every feature so the demo video, the report and the LinkedIn post all draw from one source. All times are Pakistan time.

## In one paragraph

CIRO-PAK is a 911 style crisis dispatch console for Pakistani cities. A call comes in, a team of Gemini agents triages it, compares real road routes, picks units from a real map based fleet and dispatches them, while a human operator watches every step and can override. Cameras, voice reports, hospital capacity and live hazard data feed the same console. It runs from one codebase on two hosts, Google Cloud Run and Vercel.

## Timeline

| When | What happened |
|---|---|
| 15 to 21 May | Earlier prototype, outside the sprint. React, Vite and Capacitor app, 16 Pakistani cities, a Cloud Run proxy, an Android APK and routing through OSRM. |
| 10 Dec evening | Sprint starts. Responsive layout, a live FastAPI call to dispatch pipeline, local Whisper and a free model default. |
| 11 Dec | Camera verification wired into the pipeline, a real YOLOv4 tiny detector, a black and amber console theme. In the evening the whole console was rebuilt on an event sourced store with a pure reducer, a WebSocket feed with sequence numbers, and tasks T-01 to T-20. |
| 12 Dec early hours | Tasks T-21 to T-42. Live call card, rule extractor with a 40 transcript golden set, landmark gazetteer, dispatch optimiser, credibility and priority scoring, camera catalogue and view cones, burst voting, watch mode, training score, situation brief and coach. |
| 12 Dec morning | Incident simulator, the CCTV speeding flow with real footage and real detections, road routes from OSRM, automatic response to every incident. Gemini agents for triage, dispatch and verification. Firebase and Firestore. |
| 12 Dec afternoon | Commander agent with a Gemini tool calling loop. Multi agent team where the commander spawns an intel agent and one specialist per unit type, plus a verifier. Real OpenStreetMap fleet, Firestore agent runs, Google Routes, BigQuery analytics, Gemma fallback, Gemini vision camera check and voice reports. |
| 13 Dec early hours | Map camera markers, hospital bed badges, a live System view. Vercel twin deployment, a polling feed so the console goes live there, a parity checker and a version endpoint. Google Cloud billing closed, so the Vercel copy became the live deployment. |
| 13 Dec morning | Full test of every screen and every incident type on the live site. Found and fixed Gemini inventing a voice report from a plain tone. Fixed the System view naming the wrong host and a card hidden by the call panel. |
| 13 Dec morning, in progress | Live hazard feeds, daily satellite imagery, a past present future time bar with an event log, duplicate caller merging, road closures, hospital diversion and surge mode. |

## Features

### Call to dispatch
- Live call card with a streaming transcript and extraction rows for type, location, injured and hazards.
- Rule extractor with a traceability check and a 40 transcript golden test set.
- Landmark gazetteer for Karachi and Islamabad with a rate limited Nominatim fallback.
- Credibility, priority and deadline scoring with plain language reasons.
- Dispatch optimiser with preemption rules and reasons an operator can read.
- Real road routes from OSRM, with Google Routes first when a key is present.

### The agent team
- A commander that plans, calls tools and finishes with a decision.
- An intel agent, one specialist per unit type and a verifier, run in parallel.
- Tools for asking intel, asking a specialist, dispatching a unit and requesting human review.
- A live Agent Trace drawer and a System view that lights up as agents work.
- Falls back to Gemma, then to rules, so a dispatch always happens.
- Runs on both Vercel and Cloud Run.

### Console
- Incident queue with priority order, deadline rings and need chips.
- Context panel with Overview, Camera, Units and Log tabs.
- Unit tray with click and drag dispatch and keyboard shortcuts.
- Six simulated incident types, a CCTV speeding flow with auto dispatch of police.
- Analytics, signals, crises and resources panels, an after action report and a training score.
- Dark and satellite map styles, a phone layout and sound alerts.

### Cameras and vision
- 15 camera markers on the map with view cones. Seven are Karachi demo placements with real traffic stills.
- Camera check with Gemini vision that says what it sees and whether it matches the call.
- Real YOLO detections on real traffic footage, with speed estimates marked as rough.
- Watch mode loop with a CPU budget.

### Voice
- Spoken report in Urdu, Roman Urdu or English, transcribed and extracted by Gemini, then located by the gazetteer.
- Rejects clips with no speech instead of inventing a report.

### Hospitals
- Hospital badges on the map coloured by ER capacity. Positions are real, from OpenStreetMap. Bed counts are simulated and labelled so.

### Backend and platform
- FastAPI orchestrator with an event bus, sequence numbers and replay.
- Firestore run history and BigQuery analytics, off unless enabled.
- Two deployments from one codebase, Cloud Run and Vercel, with a parity checker.

### Quality
- 180 backend tests and 131 frontend tests pass.
- Type checked, with every deploy verified on the live site.

## Real versus simulated

| Thing | Status |
|---|---|
| Road routes and distances | Real, from OSRM or Google Routes |
| Fleet positions | Real station positions from OpenStreetMap |
| Hospital positions | Real, from OpenStreetMap |
| Hospital bed counts | Simulated and labelled |
| Emergency calls | Scripted and marked simulated |
| Camera stills | Real Karachi traffic frames with demo placement, CC BY 4.0 |
| CCTV footage and detections | Real footage, real YOLO detections |
| Agent decisions | Real Gemini calls |
| Voice reports | Real Gemini transcription |

## Problems met and how they were solved

- Gemini 2.0 and 2.5 flash were closed to new keys, so the default became the flash lite model and Gemma became the fallback.
- The fleet only loaded when the WebSocket connected, which would have left the Vercel copy without its 108 real units. A polling feed was added that loads the same events and seeds the fleet.
- Google Cloud billing closed the day before the deadline. A second deployment on Vercel now runs the same code, so both hosts stay identical and neither depends on the other.
- Gemini invented a fire report from a plain tone. The prompt now forbids guessing and the backend rejects empty transcripts.
- A card was hidden under the call panel and the System view named the wrong host. Both fixed and checked live.

## Numbers for the video

- 260 commits in the repository, with sprint history from 10 December.
- 6 incident types, 5 handled at once in testing.
- 112 resources, 108 units in the seeded fleet, 15 camera markers.
- 180 backend tests, 131 frontend tests.
- Two hosts, one codebase.

## Added in the final stretch

This section is filled in as each feature lands and is checked live.

### Live hazards and daily satellite imagery (13 Dec)

- The console now reads real weather and earthquake data for the city. Open-Meteo gives rain and heat, USGS gives quakes within 500 km. A flood, heat or quake alert appears as a banner when a watch or warning level is reached.
- A demo storm switch swaps in a clearly labelled simulated forecast so the flood warning can be shown on a dry day.
- A Hazards and satellite drawer holds the 24 hour rain bars, the quake list and the satellite controls.
- Real daily satellite images from NASA GIBS can be shown on the map. Layers are true colour, active fires and rain rate, and any day since 2012 can be picked.
- A rain on this day readout uses the Open-Meteo archive, so the Karachi monsoon of August 2022 shows the real recorded rain.
- Tests added. 8 backend hazard tests, 9 frontend tests. Totals are now 188 backend and 140 frontend.

### Time bar and event log (13 Dec)

- Every event the console applies is now written to a journal with the wall clock time it happened.
- A time bar sits above the unit tray. LIVE shows the present. Dragging the slider back shows the console exactly as it was at that moment, with incidents, units and routes rewound. The Live button returns to the present, and events that arrived while looking back are kept.
- A Next strip shows projections for the future. Unit arrival times, response deadlines and the forecast rain peak. These are projections and are labelled as such.
- An Event log drawer lists every event with its time. Clicking one jumps the console to that moment. The log exports as CSV or JSON.
- 4 new tests cover the replay. Frontend total is 144.

### Realism behaviours (13 Dec)

- Duplicate callers. A second call about the same kind of incident within 300 m and 10 minutes joins the open incident. It gains a caller, credibility and priority rise, and no second incident or second dispatch is made. A menu item Another caller, same incident shows it.
- Living hospital beds. Each ambulance that is sent takes an ER bed at the nearest hospital with space and the bed frees after a couple of minutes. If the nearest ER is full the ambulance is diverted to the next one and a notice says so. The map badges and hospital card update live. Starting counts are simulated and labelled.
- Flood road closures. A flood incident closes the roads in a 400 m circle, drawn in red on the map with its own Closures chip. A route that crosses it takes a detour, with 1.5 times the travel time and two extra minutes. Closures are simulated and labelled.
- Surge mode. A menu item sends 10 calls 1.2 seconds apart with fast rules based dispatch, to show the console under load.
- 13 new tests. Frontend total is 157.

### Review fixes (13 Dec)

- Operator notices now appear as a toast above the unit tray, where before they sat at the far end of the scrolling unit list and could not be seen.
- The time bar sits under the CCTV panel so it no longer blocks the footage buttons.
- Local events now carry the real clock time, so call cards clear, response times are right and the header clock runs. Header pressure is worked out from the open incidents when no server sends one.
- The city list in the console shows only the cities with real fleet data, Karachi and Islamabad.
- The event log hides unit position updates by default. They stay in the CSV and JSON exports.
- Dispatch agents now read the live Open-Meteo conditions, rain, heat and quake alerts, instead of being told the weather was unknown.
- Camera vision no longer splits a plain answer such as none into letters.
- Unit tray sorts numerically. Time bar arrival chips show callsigns.
- Tests added. Totals are now 190 backend and 160 frontend.


### Agents working badge (13 Dec)

- In Agents mode a run can take 8 to 32 seconds. Each incident card in the queue now shows a pulsing line with the agent that is working and what it is doing, for example Intel checking the cameras. The line disappears when the run finishes or falls back to rules.
- 4 new tests cover the status helper. Frontend total is 164.

### Operator review, route summary and sample voice report (13 Dec)

- Approve or override bar. When the commander agent asks for a human, the incident Overview shows the reasons with two buttons. Approve plan accepts what the agents sent. Override opens the Units tab so the operator assigns by hand. The decision is kept and shown afterwards.
- Response routes card. The Overview lists each unit sent with road distance, travel time and a Detour badge when its route crosses a flood closure. It also states when the first unit arrives and which hospital the patient goes to, including a diversion when the nearest ER is full.
- Urdu voice report, sample clip. A Simulate menu item creates a call and incident from a fixed Urdu report with its English translation, so the voice flow can be shown with no microphone. It is labelled as a sample. The real microphone flow with Gemini is unchanged.
- 9 new tests. Frontend total is 169.

### Satellite layer fix (13 Dec)

- Live testing showed the NASA image did not appear on the map. The layer waited for the map to report its style as loaded, which stays false while any tile is still loading. It is now added straight away and added again if the map style changes.

### Satellite on from the chip alone (13 Dec)

- Turning Satellite on from the map chip used yesterday, which NASA has not published, so the map stayed blank. The console now looks up the newest published day as soon as the layer is on and moves to it.
- Checked live. The NASA image shows under the incidents and units on the dark map.

### Architecture diagram and route card estimate (13 Dec)

- A new architecture diagram, `docs/architecture.png`, shows inputs, the browser console, both deployments, the backend panel and every external service. The README links it.
- Response routes card. When a unit has no road route yet, as in Rules mode, the card now shows the straight line distance and an estimated time marked with a tilde, instead of blank.
