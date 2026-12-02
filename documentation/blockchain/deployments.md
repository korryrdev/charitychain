# Blockchain Deployments, Networks & ABI Exports

Contract compilation, deployment, and shared ABI synchronization are managed under `@charitychain/blockchain` (`blockchain/`).

---

## 1. Network Targets ([hardhat.config.js](../../blockchain/hardhat.config.js))

| Network Name | Chain ID | Default RPC URL Env / Fallback | Purpose |
| --- | --- | --- | --- |
| **`localhost`** | `31337` | `LOCAL_RPC_URL` (default `http://127.0.0.1:8545`) | Local Hardhat node + `MockChainlinkAggregator` for development and contract integration testing. |
| **`polygonAmoy`** | `80002` | `POLYGON_RPC_URL` (default `https://rpc-amoy.polygon.technology`) | Polygon Amoy EVM testnet deployment (`BLOCKCHAIN_SERVICE_PRIVATE_KEY` deployer account). |

Solidity compiler profile: `0.8.28` (`production` profile uses `optimizer: { enabled: true, runs: 200 }`).

---

## 2. Deployment Script & Role Wiring ([deploy.js](../../blockchain/scripts/deploy.js))

Executing `deploy.js` performs an ordered deployment:
1. Resolves `admin`, `relayer`, and 3 unique committee `signatories`.
2. Deploys `EvidenceRegistry(admin)`, `SignatoryRegistry(admin, signatories)`, `DonationLedger(admin, relayer)`, `CaseWorkflow(admin, relayer, signatoryRegistry)`, and `PeriodAnchor(admin, relayer)`.
3. Uses `CHAINLINK_USD_KES_FEED` on live testnets, or deploys `MockChainlinkAggregator` (`8` decimals, fallback rate `129.50 KES/USD`) on local networks.
4. Deploys `ChainlinkFxAndAutomation(admin, relayer, periodAnchor, feedAddress, 12950000000)`.
5. Grants `PeriodAnchor.RELAYER_ROLE` to `ChainlinkFxAndAutomation` so Chainlink Automation `performUpkeep(...)` can invoke `PeriodAnchor.anchorDaily(...)`.
6. *(Planned in Track A merge)* Deploys `IntegrityMonitor` wired to `PeriodAnchor` and registers its `REQUESTER_ROLE` / `ORACLE_ROLE`.
7. Writes deployed addresses to `blockchain/deployments/<localhost|polygon-amoy|polygon-mainnet>/addresses.json` and exports ABIs to `shared/abis/`.

---

## 3. Current Deployment Manifest & Script Status

* **Manifest Files (`blockchain/deployments/*/addresses.json`):** `polygon-amoy/addresses.json`, `polygon-mainnet/addresses.json`, and `localhost/addresses.json` currently start as `{}` until `deploy.js` is executed against that network.
* **Operational Helper Scripts (`blockchain/scripts/`):**
  * **Active:** `deploy.js`, `exportAbis.js`
  * **Pending Implementation (stubs tracked in [Merge Plan §2](./merge-plan.md#phase-2--deployment-abi-export--operational-scripts)):** `grantRoles.js`, `revokeRoles.js`, `pauseContracts.js`, `unpauseContracts.js`, `validateDeployment.js`, `verify.js`

---

## 4. Compiling, Testing & Exporting ABIs

```bash
# Compile Solidity sources (contracts, interfaces, libraries, mocks)
npm run contracts:compile

# Run Hardhat unit test suites
npm --prefix blockchain test

# Export compiled ABIs to shared/abis/*.json
node blockchain/scripts/exportAbis.js
```

Currently `exportAbis.js` exports `7` ABI files into `shared/abis/`: `CharityChainAccess.json`, `EvidenceRegistry.json`, `SignatoryRegistry.json`, `DonationLedger.json`, `CaseWorkflow.json`, `PeriodAnchor.json`, and `ChainlinkFxAndAutomation.json` *(expanding to `8` once `IntegrityMonitor.sol` is merged)*.

Relevant environment variables in `.env`:
* `BLOCKCHAIN_NETWORK` (`localhost` or `polygonAmoy`)
* `POLYGON_RPC_URL`, `BLOCKCHAIN_SERVICE_PRIVATE_KEY`, `BLOCKCHAIN_AUDIT_CONTRACT_ADDRESS`, `BLOCKCHAIN_CONFIRMATIONS`
* Frontend verification variables: `VITE_RPC_URL`, `VITE_CHAIN_ID`, `VITE_CASE_WORKFLOW_ADDRESS`, `VITE_DONATION_LEDGER_ADDRESS`, `VITE_PERIOD_ANCHOR_ADDRESS`, `VITE_EVIDENCE_REGISTRY_ADDRESS`, `VITE_SIGNATORY_REGISTRY_ADDRESS`
