#!/usr/bin/env bash
# Deploys the CIRO backend and frontend to Cloud Run from Google Cloud Shell.
# Usage, in Cloud Shell:  bash deploy-cloudshell.sh
set -euo pipefail
PROJECT="${PROJECT:-gdp-event-renuiy}"
REGION="${REGION:-us-central1}"
API_SVC="${API_SVC:-ciro-api}"
WEB_SVC="${WEB_SVC:-ciro-orchestrator-pakistan-quadbyte}"

gcloud config set project "$PROJECT" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --quiet

if [ -z "${GEMINI_API_KEY:-}" ]; then
  read -rsp "Paste your Gemini API key, or just press Enter to keep the one already deployed: " GEMINI_API_KEY; echo
fi
NUM=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
ORIGINS="https://${WEB_SVC}-${NUM}.${REGION}.run.app,https://ciro-web-${NUM}.${REGION}.run.app"

echo "1 of 3  backend ($API_SVC)"
gcloud run deploy "$API_SVC" --source backend --region "$REGION" --allow-unauthenticated \
  --memory 1Gi --cpu 1 --timeout 300 --min-instances 1 --quiet \
  --update-env-vars "^@^${GEMINI_API_KEY:+GEMINI_API_KEY=${GEMINI_API_KEY}@}GEMINI_MODEL=gemini-flash-lite-latest@ALLOWED_ORIGINS=${ORIGINS}"
API=$(gcloud run services describe "$API_SVC" --region "$REGION" --format='value(status.url)')
echo "backend at $API"
curl -fsS "$API/api/agents" && echo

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
