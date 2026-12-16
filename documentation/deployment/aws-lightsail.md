# CharityChain Deployment Guide (AWS Lightsail + Polygon Amoy)

**Target Environment:** AWS Lightsail (Ubuntu 24.04 LTS, 2 GB RAM / 2 vCPU / 60 GB SSD, \$12/mo)  
**Smart Contracts:** Polygon Amoy Testnet (`chainId: 80002`) — deployed externally, no local chain container on AWS.

---

## 1. Production Stack (`/opt/charitychain`)

Orchestrated via [docker-compose.prod.yml](../../docker-compose.prod.yml) and [Caddyfile](../../Caddyfile):

| Container               | Image                                          | Role                                                                                                                           |
| ----------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `charitychain-caddy`    | `caddy:2-alpine`                               | TLS termination (`80`/`443`), automatic Let's Encrypt HTTPS + HTTP/3, routes `/api/*` → `backend:3000` and `/` → `frontend:80` |
| `charitychain-frontend` | `ghcr.io/<owner>/charitychain/frontend:latest` | Built Vite SPA served by Nginx ([nginx.prod.conf](../../infrastructure/nginx/nginx.prod.conf))                                 |
| `charitychain-backend`  | `ghcr.io/<owner>/charitychain/backend:latest`  | Node 22 Express API + Prisma + outbox worker (`NODE_OPTIONS=--max-old-space-size=512`)                                         |
| `charitychain-postgres` | `postgres:17-alpine`                           | Private Docker network + `127.0.0.1:5432` (SSH-tunnel only)                                                                    |
| `charitychain-ipfs`     | `ipfs/kubo:v0.39.0`                            | Co-located IPFS node running with `IPFS_PROFILE=lowpower` on the private Docker network                                        |

---

## 2. Step 1 — Deploy Smart Contracts to Polygon Amoy (One-Time)

Do **not** run `hardhat node` on Lightsail (it is in-memory and resets on container restart). Deploy the 7 contracts once to Polygon Amoy:

1. Create a dedicated relayer/deployer wallet and fund it with test POL from the Polygon Amoy faucet.
2. Collect **3 distinct MetaMask / hardware wallet addresses** for the 2-of-3 committee signatories.
3. Obtain a Polygon Amoy HTTPS RPC URL (Alchemy, QuickNode, Infura, or `https://rpc-amoy.polygon.technology`).
4. Run the deployment locally:

```bash
export POLYGON_RPC_URL="https://polygon-amoy.g.alchemy.com/v2/YOUR_KEY"
export BLOCKCHAIN_SERVICE_PRIVATE_KEY="0xYOUR_DEPLOYER_RELAYER_KEY"
export SIGNATORY_WALLET_ADDRESSES="0xSIG1,0xSIG2,0xSIG3"

npm run deploy:amoy -w @charitychain/blockchain
npm run print-env -w @charitychain/blockchain -- polygon-amoy
```

Keep the printed `*_ADDRESS` and `VITE_*` values for Steps 3 and 4.

---

## 3. Step 2 — Bootstrap the AWS Lightsail Server

1. Provision an **Ubuntu 24.04 LTS** Lightsail instance (2 GB RAM / 2 vCPU) with a **Static IP**.
2. In Lightsail Networking, open only TCP **22** (SSH), **80** (HTTP/ACME), and **443** (HTTPS) (+ UDP **443** for HTTP/3). Keep `5432`, `3000`, and `5001` closed publicly.
3. Point your DNS `A` record (`charitychain.example.com`) to the Static IP.
4. SSH in and install Docker + 2 GB swapfile + `/opt/charitychain`:

```bash
# Install Docker Engine + Compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

# Add 2 GB swapfile for memory headroom
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf
sudo sysctl -p /etc/sysctl.d/99-swappiness.conf

# Prepare deployment directory & backups
sudo mkdir -p /opt/charitychain/backups
sudo chown -R ubuntu:ubuntu /opt/charitychain
```

5. Copy [config.example.env](../../infrastructure/environments/production/config.example.env) to `/opt/charitychain/.env` (`chmod 600 /opt/charitychain/.env`) and fill in real secrets (`openssl rand -hex 32` for `SESSION_SECRET` and `ENCRYPTION_KEY`) plus the Polygon Amoy contract addresses from Step 1.

---

## 4. Step 3 — Configure GitHub Secrets & Variables

In GitHub (**Settings → Secrets and variables → Actions**):

- **Secrets** (private):
  - `LIGHTSAIL_HOST` — Lightsail Static IP or hostname
  - `LIGHTSAIL_SSH_KEY` — Private SSH key (`.pem`) for `ubuntu@LIGHTSAIL_HOST`
  - `BANK_API_KEY` — Paystack secret key (`sk_test_...` or `sk_live_...`). When set, the deploy workflow automatically enables `FEATURE_BANK_ENABLED=true`, `BANK_PROVIDER=paystack`, and `PAYSTACK_BASE_URL=https://api.paystack.co` in `/opt/charitychain/.env`.
  - `BANK_WEBHOOK_SECRET` *(optional)* — Leave unset/empty for Paystack (the backend defaults to `BANK_API_KEY`), or set if using a separate webhook secret.
  - `ADMIN_EMAIL` / `ADMIN_PASSWORD` *(optional)* — Synced to `/opt/charitychain/.env` before `npm run seed -w @charitychain/database` runs.
- **Variables** (public build-time Vite config for on-chain browser verification):
  - `VITE_RPC_URL` — Public Polygon Amoy RPC URL (or browser-safe RPC key)
  - `VITE_CHAIN_ID` — `80002`
  - `VITE_DONATION_LEDGER_ADDRESS`
  - `VITE_PERIOD_ANCHOR_ADDRESS`
  - `VITE_CASE_WORKFLOW_ADDRESS`
  - `VITE_EVIDENCE_REGISTRY_ADDRESS`
  - `VITE_SIGNATORY_REGISTRY_ADDRESS`
  - `VITE_INTEGRITY_MONITOR_ADDRESS`

Push to `main` (or trigger **Deploy to AWS Lightsail** via `workflow_dispatch`) to build both images to `ghcr.io`, run Prisma migrations, and start the stack.

---

## 5. First-Time Database Seed & Nightly Backups

After the first deploy succeeds, run the idempotent reference/bootstrap seed once on Lightsail:

```bash
cd /opt/charitychain
docker compose -f docker-compose.prod.yml run --rm backend npm run seed -w @charitychain/database
```

Add a nightly `03:00 UTC` PostgreSQL backup cron (`crontab -e`):

```cron
0 3 * * * set -a; . /opt/charitychain/.env; set +a; docker exec charitychain-postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > /opt/charitychain/backups/charitychain_$(date +\%Y\%m\%d_\%H\%M\%S).dump && find /opt/charitychain/backups -name '*.dump' -mtime +7 -delete
```

---

## 6. Day-to-Day Operations

```bash
# Container status & memory
cd /opt/charitychain
docker compose -f docker-compose.prod.yml ps
docker stats --no-stream

# Tail logs
docker logs charitychain-backend -f --tail 100
docker logs charitychain-caddy -f --tail 50

# Restart backend after editing /opt/charitychain/.env
docker compose -f docker-compose.prod.yml up -d backend

# SSH tunnel to PostgreSQL for local SQL GUI
ssh -i <KEY.pem> -L 15432:127.0.0.1:5432 ubuntu@<LIGHTSAIL_HOST> -N
```
