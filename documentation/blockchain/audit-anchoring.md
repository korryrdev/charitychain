# Audit Anchoring, IPFS Evidence & Chainlink Integration

This document details how off-chain PostgreSQL ledger records, IPFS Kubo encrypted documents, Chainlink feeds/upkeep, and browser `Web3.js` verification stay synchronized without trusting the application database blindly.

---

## 1. Transactional Outbox to Smart Contracts

1. **Atomic Persistence:** Whenever a verified donation (`DonationLot`), case submission/decision/release/disbursement (`MalkiaCase`), or quarterly report (`PeriodReport`) completes in PostgreSQL, the service inserts an `OutboxEvent` row (unique `idempotencyKey`) inside the same database transaction (`D6`).
2. **Idempotent Relay (`outboxProcessor.js`):** Background processing submits commitments via [contractRegistry.js](../../backend/src/integrations/blockchain/contractRegistry.js) (`EvidenceRegistry`) and persists `txHash` + confirmation depth in `BlockchainAnchor`.

---

## 2. Encrypted IPFS Evidence (`D8`, `FR-CASE-06`)

* Before pinning to IPFS Kubo (`IPFS_API_URL`, default `http://localhost:5001`), confidential disbursement and student receipts are encrypted via AES-256-GCM (`evidenceEncryption.service.js`).
* PostgreSQL stores the `ipfsCid`, sensitivity tag, and SHA-256 digest of the **plaintext** file (`EvidenceRecord`); `DonationLedger` / `CaseWorkflow` / `EvidenceRegistry` anchor the CID and commitment hash on-chain.
* Authorized internal staff decrypt on read through `GET /api/v1/evidence/*` (`evidence:read`), while public-only items explicitly flagged safe skip encryption.

---

## 3. Daily Merkle Digest & Chainlink FX / Automation

```mermaid
sequenceDiagram
  autonumber
  participant Audit as AuditEvent Chain
  participant Digest as dailyDigest.service.js
  participant Relayer as Backend Relayer
  participant CLContract as ChainlinkFxAndAutomation
  participant Anchor as PeriodAnchor.sol
  participant Verify as Browser / Auditor Verify

  Audit->>Digest: Ordered daily UTC entryHashes
  Digest->>Digest: computeDailyMerkleRoot() [sorted pairs]
  Relayer->>CLContract: stageDailyRoot(yyyymmdd, merkleRoot)
  Note over CLContract,Anchor: Chainlink Automation checks upkeep
  CLContract->>Anchor: performUpkeep() -> anchorDaily(yyyymmdd, root)
  Verify->>Digest: GET /api/v1/public/digest/:day (or /proof/:eventId)
  Verify->>Anchor: eth_call PeriodAnchor.dailyRoot(yyyymmdd)
```

* **Daily Digest Endpoint (`FR-AUD-02`):** `GET /api/v1/public/digest/:day` computes the canonical UTC daily root; `GET /api/v1/public/digest/:day/proof/:eventId` provides individual Merkle inclusion proofs verifiable via `POST /api/v1/public/verify-proof`.
* **Chainlink Automation Hook:** `ChainlinkFxAndAutomation.sol` stages daily roots (`stageDailyRoot`) and executes `checkUpkeep` / `performUpkeep` to write into `PeriodAnchor`; `GET /api/v1/public/chainlink/automation` exposes operational readiness & drift telemetry (`G36`).
* **Chainlink Price Feed (`AggregatorV3Interface`):** `convertUsdCentsToKesMinor` reads the USD/KES feed with `maxStalenessSeconds = 3600` (reverting with `StalePriceFeed` if stale, or serving a governance-configured fallback when `fallbackEnabled` is active on local dev).
* **Independent Browser Verify (`FR-TRACE-03`):** On `/trace`, clicking **Verify on Web3.js RPC** uses `Web3.js` directly against RPC to compare against `DonationLedger.recordHashOf(donationId)`.

---

## 4. IntegrityMonitor Oracle Verification Loop (Track A `A8` / Rule `R17`)

[IntegrityMonitor.sol](../../blockchain/contracts/IntegrityMonitor.sol) closes the verification loop on `PeriodAnchor`:
1. A requester calls `requestCheck(uint32 day)` for an already-anchored day (`PeriodAnchor.isDayAnchored(day)`).
2. An independent oracle / Chainlink Functions job computes the observed daily root from public audit outputs and calls `handleCheckResponse(requestId, day, observedRoot)`.
3. The contract compares `observedRoot` to `PeriodAnchor.dailyRoot(day)`:
   * **Match:** Emits `IntegrityVerified(day, observedRoot, timestamp)`.
   * **Mismatch:** Sets `dailyAlertRaised[day] = true` and emits `IntegrityAlert(day, anchoredRoot, observedRoot, timestamp)`, feeding Forensic Rule `R17` (Integrity Alert).
