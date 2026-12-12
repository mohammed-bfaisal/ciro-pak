# Frontend image for Cloud Run. The backend has its own Dockerfile in backend/.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
ARG VITE_API_BASE_URL=""
ARG VITE_ORCHESTRATOR_URL=""
ARG VITE_API_TOKEN=""
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL VITE_ORCHESTRATOR_URL=$VITE_ORCHESTRATOR_URL VITE_API_TOKEN=$VITE_API_TOKEN
RUN npm run build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV PORT=8080
EXPOSE 8080
