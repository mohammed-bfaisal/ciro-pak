# Deploying CIRO-PAK

Needs a Google Cloud project with billing enabled (the free tier is enough) and the gcloud CLI signed in.

## Backend on Cloud Run

```
cd backend
gcloud run deploy ciro-orchestrator --source . --region us-central1 --allow-unauthenticated \
  --set-env-vars GEMINI_MODEL=gemini-flash-lite-latest,API_TOKEN=choose-a-secret \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```

Create the secret first with `gcloud secrets create gemini-api-key --data-file=-` and paste the key. Add the web origin to `allowed_origins` in `backend/orchestrator/config.py`.
The image skips the local speech model, so call audio transcription stays off in the cloud. Everything else runs.

## Frontend on Firebase Hosting or Vercel

Set `VITE_API_BASE_URL` to the Cloud Run URL and `VITE_API_TOKEN` to the same secret, then `npm run build` and publish `dist/`.
