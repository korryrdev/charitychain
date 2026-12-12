FROM node:22-bookworm-slim AS build

ARG VITE_API_BASE_URL=/api/v1
ARG VITE_RPC_URL=""
ARG VITE_CHAIN_ID=80002
ARG VITE_DONATION_LEDGER_ADDRESS=""
ARG VITE_PERIOD_ANCHOR_ADDRESS=""
ARG VITE_CASE_WORKFLOW_ADDRESS=""
ARG VITE_EVIDENCE_REGISTRY_ADDRESS=""
ARG VITE_SIGNATORY_REGISTRY_ADDRESS=""
ARG VITE_INTEGRITY_MONITOR_ADDRESS=""

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_RPC_URL=$VITE_RPC_URL \
    VITE_CHAIN_ID=$VITE_CHAIN_ID \
    VITE_DONATION_LEDGER_ADDRESS=$VITE_DONATION_LEDGER_ADDRESS \
    VITE_PERIOD_ANCHOR_ADDRESS=$VITE_PERIOD_ANCHOR_ADDRESS \
    VITE_CASE_WORKFLOW_ADDRESS=$VITE_CASE_WORKFLOW_ADDRESS \
    VITE_EVIDENCE_REGISTRY_ADDRESS=$VITE_EVIDENCE_REGISTRY_ADDRESS \
    VITE_SIGNATORY_REGISTRY_ADDRESS=$VITE_SIGNATORY_REGISTRY_ADDRESS \
    VITE_INTEGRITY_MONITOR_ADDRESS=$VITE_INTEGRITY_MONITOR_ADDRESS

WORKDIR /app

COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY database/package.json database/package.json
COPY blockchain/package.json blockchain/package.json
COPY shared/package.json shared/package.json
RUN --mount=type=cache,target=/root/.npm \
    npm ci --legacy-peer-deps \
    --fetch-retries=5 \
    --fetch-retry-mintimeout=20000 \
    --fetch-retry-maxtimeout=120000 \
    --maxsockets=5 \
    --no-audit \
    --no-fund

COPY . .
RUN npm run build -w @charitychain/frontend

FROM nginx:1.27-alpine

ARG NGINX_CONF=infrastructure/nginx/nginx.conf
COPY ${NGINX_CONF} /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html

EXPOSE 80
