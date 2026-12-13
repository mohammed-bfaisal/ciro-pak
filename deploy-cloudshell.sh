#!/usr/bin/env bash
# Deploys the CIRO backend and frontend to Cloud Run from Google Cloud Shell.
# Usage, in Cloud Shell:  bash deploy-cloudshell.sh
set -euo pipefail
PROJECT="${PROJECT:-gdp-event-renuiy}"
REGION="${REGION:-us-central1}"
API_SVC="${API_SVC:-ciro-api}"
WEB_SVC="${WEB_SVC:-ciro-orchestrator-pakistan-quadbyte}"

gcloud config set project "$PROJECT" >/dev/null
GIT_SHA=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  firestore.googleapis.com routes.googleapis.com apikeys.googleapis.com bigquery.googleapis.com --quiet

echo "0 of 3  Google services, Firestore and the Maps Routes API"
NUM0=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
if ! gcloud firestore databases describe --database='(default)' >/dev/null 2>&1; then
  gcloud firestore databases create --location=nam5 --type=firestore-native --quiet || echo "firestore create skipped"
fi
# Roles for the backend's service account. Retried, because two policy changes at once are refused.
for ROLE in roles/datastore.user roles/bigquery.dataEditor roles/bigquery.jobUser; do
  for TRY in 1 2 3 4; do
    if gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:${NUM0}-compute@developer.gserviceaccount.com" \
         --role="$ROLE" --condition=None --quiet >/dev/null 2>&1; then echo "role $ROLE ok"; break; fi
    sleep $((TRY * 3))
  done
done
KEY_NAME=$(gcloud services api-keys list --filter="displayName=ciro-routes" --format='value(name)' 2>/dev/null | head -1 || true)
if [ -z "$KEY_NAME" ]; then
  gcloud services api-keys create --display-name=ciro-routes --api-target=service=routes.googleapis.com --quiet >/dev/null || true
  KEY_NAME=$(gcloud services api-keys list --filter="displayName=ciro-routes" --format='value(name)' 2>/dev/null | head -1 || true)
fi
MAPS_KEY=$(gcloud services api-keys get-key-string "$KEY_NAME" --format='value(keyString)' 2>/dev/null || true)
[ -n "$MAPS_KEY" ] && echo "maps routes key ready" || echo "no maps key, routing stays on OSRM"

if [ -z "${GEMINI_API_KEY:-}" ]; then
  read -rsp "Paste your Gemini API key, or just press Enter to keep the one already deployed: " GEMINI_API_KEY; echo
fi
NUM=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
ORIGINS="https://${WEB_SVC}-${NUM}.${REGION}.run.app,https://ciro-web-${NUM}.${REGION}.run.app"

echo "1 of 3  backend ($API_SVC)"
gcloud run deploy "$API_SVC" --source backend --region "$REGION" --allow-unauthenticated \
  --memory 1Gi --cpu 1 --timeout 300 --min-instances 1 --quiet \
  --update-env-vars "^@^${GEMINI_API_KEY:+GEMINI_API_KEY=${GEMINI_API_KEY}@}${MAPS_KEY:+GOOGLE_MAPS_API_KEY=${MAPS_KEY}@}FIRESTORE_ENABLED=1@BIGQUERY_ENABLED=1@GOOGLE_CLOUD_PROJECT=${PROJECT}@GEMINI_MODEL=gemini-flash-lite-latest@GIT_SHA=${GIT_SHA}@ALLOWED_ORIGINS=${ORIGINS}"
API=$(gcloud run services describe "$API_SVC" --region "$REGION" --format='value(status.url)')
echo "backend at $API"
curl -fsS "$API/api/agents" && echo
curl -fsS "$API/api/storage" && echo

echo "2 of 3  frontend image pointed at the backend"
gcloud builds submit --config cloudbuild.yaml --substitutions="_API=${API}" . --quiet

echo "3 of 3  frontend service ($WEB_SVC)"
gcloud run deploy "$WEB_SVC" --image "${REGION}-docker.pkg.dev/${PROJECT}/cloud-run-source-deploy/ciro-web:latest" \
  --region "$REGION" --allow-unauthenticated --quiet
WEB=$(gcloud run services describe "$WEB_SVC" --region "$REGION" --format='value(status.url)')
echo
echo "DONE"
echo "Backend   $API"
echo "Frontend  $WEB"
