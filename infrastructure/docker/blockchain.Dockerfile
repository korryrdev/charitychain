FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY database/package.json database/package.json
COPY blockchain/package.json blockchain/package.json
COPY shared/package.json shared/package.json
RUN npm ci --legacy-peer-deps

COPY blockchain ./blockchain
COPY shared ./shared

RUN npm run compile -w @charitychain/blockchain

EXPOSE 8545

CMD ["npx", "--workspace=@charitychain/blockchain", "hardhat", "node", "--hostname", "0.0.0.0", "--port", "8545"]
