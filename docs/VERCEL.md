# Running CIRO-PAK on Vercel next to Google Cloud

The Vercel copy and the Google Cloud copy come from the same code. They are two separate deployments. They share no database, no URL and no environment variables, so changing or breaking one cannot affect the other.

## What differs between the two

| Part | Google Cloud | Vercel |
| --- | --- | --- |
| Frontend | Cloud Run service | Vercel static build |
| Backend | Cloud Run service, FastAPI in a container | Vercel Python function in api/index.py, the same FastAPI app |
| Where the page finds the API | Full Cloud Run URL baked in at build time | Same host as the page, set by VITE_API_BASE_URL = same-origin |
| Run history storage | Firestore and BigQuery when switched on | The same two stores when switched on, under their own collection and table names, so the two copies never mix data |
| Live ops feed | WebSocket | The same events over plain requests every two seconds, because Vercel has no WebSockets. The console goes live and loads the fleet exactly the same way |

Everything works the same on both. That covers the agent loop and its live stream, routing, camera vision, voice reports, weather and traffic.

## Set up on Vercel

1. Import the GitHub repo mohammed-bfaisal/ciro-pak into a new Vercel project. Leave the root folder as the repo root. vercel.json already sets the framework, the build and the function.
2. Add these environment variables, for Production.

   VITE_API_BASE_URL = same-origin
   VITE_ORCHESTRATOR_URL = same-origin
   VITE_LIVE_FEED = poll
   GEMINI_API_KEY = your key from AI Studio
   GEMINI_MODEL = gemini-flash-lite-latest

   Do not set FIRESTORE_ENABLED or BIGQUERY_ENABLED. Do not set ALLOWED_ORIGINS, because the page and the API share one host.
3. Deploy. Then open the project URL, then the same URL followed by /api/health, which should answer with status ok.

## Why the two cannot interfere

* The Vercel build only reads the three VITE variables above. The Cloud Run build keeps using its own full URL.
* api/index.py only changes its scratch folder when it runs on Vercel.
* The root requirements.txt is read by Vercel only. Cloud Run installs backend/orchestrator/requirements-cloudrun.txt.
* Redeploying one side never touches the other.

## Making the Vercel copy write to Google as well

This needs a working billing account on the Google Cloud project. Until then leave these out and the Vercel copy keeps its history in memory.

1. In the Google Cloud console create a service account for the project and give it the roles Cloud Datastore User, BigQuery Data Editor and BigQuery Job User.
2. Create a JSON key for it and paste the whole file as one line into a Vercel variable.

   GCP_SERVICE_ACCOUNT_JSON = the key file as one line
   GOOGLE_CLOUD_PROJECT = gdp-event-renuiy
   FIRESTORE_ENABLED = 1
   BIGQUERY_ENABLED = 1
   FIRESTORE_NAMESPACE = vercel_
   BIGQUERY_TABLE = agent_runs_vercel

3. Optional for identical routing, add the same GOOGLE_MAPS_API_KEY that Cloud Run uses.

Never commit the key file. Keep it only in Vercel's environment settings.

## Checking that both copies match

From the repo root run this with the two site addresses.

   python scripts/parity_check.py https://your-google-cloud-site https://your-vercel-site --run

It compares the commit, the agent setup, the storage switches, the event feed and the camera stills. With --run it sends one incident to both agent teams and compares the steps and the agents that took part. The wording of the model's answers can differ from run to run, so the text is not compared.

Cloud Run learns its commit from the deploy script. Vercel learns it from its own build. Both show up at /api/version.
