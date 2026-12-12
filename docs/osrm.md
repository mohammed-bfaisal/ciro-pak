# Self hosted OSRM

The public OSRM demo server is for light development only. For the demo day run it locally so routes do not fail on stage.

Steps. Install Docker. From `ops/osrm` run `docker compose --profile prepare run --rm prepare` once. It downloads the Pakistan extract from Geofabrik, about 200 MB, and builds the routing graph, which takes several minutes and a few GB of memory. Then run `docker compose up -d osrm`. Set `OSRM_BASE_URL=http://127.0.0.1:5000` in `.env` and restart the orchestrator.

Check it with `curl "http://127.0.0.1:5000/route/v1/driving/67.0011,24.8607;67.0598,24.8719"`.

When OSRM cannot be reached the orchestrator answers with a straight line labelled `estimate`, and the console shows it as an estimate (AT-09). Answers from OSRM are cached for 10 minutes, keyed on coordinates rounded to four decimals.

Status. The compose file has not been run in this workspace because Docker is not available here. Run the steps above once and report any error.
