# Smart Contracts Specification (`blockchain/contracts/`)

CharityChain's smart contracts implement a **non-custodial public notary** compiled with **Solidity 0.8.28** (`production` optimizer `runs: 200`) and **OpenZeppelin Contracts 5.4** under Hardhat 3 ([PRD §9](../requirements/product-requirements-document.md#9-smart-contracts)). No contract holds native tokens or ERC-20 funds, and no upgradeable proxy pattern is used.

---

## 1. Current Compiled Contract Suite (`7` Contracts + `IIntegrityMonitor`)

| Contract | Source | Access Roles | Key Functions & Security Invariants |
| --- | --- | --- | --- |
| **`CharityChainAccess`** | [CharityChainAccess.sol](../../blockchain/contracts/CharityChainAccess.sol) | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `SYSTEM_WRITER_ROLE`, `AUDITOR_ROLE` | Base OpenZeppelin `AccessControl` & `Pausable` guard shared by commitment contracts. |
| **`DonationLedger`** | [DonationLedger.sol](../../blockchain/contracts/DonationLedger.sol) | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `RELAYER_ROLE` | Write-once `recordDonation(donationId, Donation)` computing canonical `HashLib.hashDonation(...)`. Reverts with `DonationAlreadyRecorded` on duplicate IDs; no update or delete path exists. |
| **`SignatoryRegistry`** | [SignatoryRegistry.sol](../../blockchain/contracts/SignatoryRegistry.sol) | `DEFAULT_ADMIN_ROLE`, `SIGNATORY_ADMIN_ROLE` | Maintains committee wallets (`getSignatories()`, `isSignatory()`, `signatoryCount()`); `verifyTwoOfThree` rejects `< 2` signatures, non-signatories (`NotASignatory`), or duplicate signers (`DuplicateSigner`). Rotating signatories via `addSignatory`/`removeSignatory` requires 2 existing signatories *(planned upgrade: add EIP-712 `nonce` + `deadline` per Track A `A4`)*. |
| **`CaseWorkflow`** | [CaseWorkflow.sol](../../blockchain/contracts/CaseWorkflow.sol) | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `RELAYER_ROLE` | Enforces forward case transitions (`SUBMITTED -> UNDER_REVIEW -> APPROVED -> AUTHORIZED -> DISBURSED -> CLOSED`), **EIP-712(`"CharityChain CaseWorkflow"`, `"1"`)** 2-of-3 `authorizeRelease` with per-case nonces (`caseNonce`) and deadlines, and `recordDisbursement` ceiling check (`disbursed <= approved`). |
| **`PeriodAnchor`** | [PeriodAnchor.sol](../../blockchain/contracts/PeriodAnchor.sol) | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `RELAYER_ROLE` | `anchorDaily(uint32 yyyymmdd, bytes32 merkleRoot)` (once per calendar day) and versioned `anchorReport(uint16 year, uint8 quarter, bytes32 reportHashVal, bytes32 periodRoot)` (amendments increment `uint8` version without overwriting history). |
| **`EvidenceRegistry`** | [EvidenceRegistry.sol](../../blockchain/contracts/EvidenceRegistry.sol) | `SYSTEM_WRITER_ROLE`, `AUDITOR_ROLE`, `PAUSER_ROLE` | Append-only commitment chaining (`anchor(commitment, subjectKey, previousCommitment)`) enforcing non-zero hashes, duplicate protection (`DuplicateCommitment`), and strict sequential chaining (`InvalidPreviousCommitment`). |
| **`ChainlinkFxAndAutomation`** | [ChainlinkFxAndAutomation.sol](../../blockchain/contracts/ChainlinkFxAndAutomation.sol) | `DEFAULT_ADMIN_ROLE`, `PAUSER_ROLE`, `RELAYER_ROLE` | Consumes USD/KES `IChainlinkAggregatorV3` price feeds (`latestUsdKesRate`, `convertUsdCentsToKesMinor`) with `StalePriceFeed` & `InvalidFeedPrice` checks + configurable fallback rate, and implements Chainlink `IAutomationCompatible` (`checkUpkeep`/`performUpkeep`) to anchor staged daily Merkle roots into `PeriodAnchor`. |
| **`IntegrityMonitor`** *(planned port — Track A `A8`)* | [IIntegrityMonitor.sol](../../blockchain/contracts/interfaces/IIntegrityMonitor.sol) | `DEFAULT_ADMIN_ROLE`, `REQUESTER_ROLE`, `ORACLE_ROLE`, `PAUSER_ROLE` | Interface exists today; concrete `IntegrityMonitor.sol` will be ported from Track A to compare off-chain observed roots against `PeriodAnchor.dailyRoot(uint32 day)` and emit `IntegrityAlert` on mismatch. |

Supporting shared Solidity modules:
* **Libraries:** `libraries/HashLib.sol` (matches [Canonical Hashing Specification](../architecture/hashing-specification.md)) and `libraries/Errors.sol` (gas-efficient custom errors).
* **Interfaces:** `interfaces/{IAutomationCompatible,ICaseWorkflow,IChainlinkAggregatorV3,IDonationLedger,IEvidenceRegistry,IIntegrityMonitor,IPeriodAnchor,ISignatoryRegistry}.sol`.
* **Local Test Mocks:** `contracts/mocks/MockChainlinkAggregator.sol`.

---

## 2. Cryptographic & EIP-712 Alignment (Frozen Compatibility Boundaries)

These contracts are coupled to [backend/src/modules/cases/cases.service.js](../../backend/src/modules/cases/cases.service.js) and [frontend/src/lib/web3Verify.ts](../../frontend/src/lib/web3Verify.ts) and must **not** be altered silently without updating all consumers:

1. **`CaseWorkflow` EIP-712 Domain & Struct:**
   ```solidity
   EIP712("CharityChain CaseWorkflow", "1")
   ReleaseAuthorization(bytes32 caseId,uint64 amountMinor,uint64 nonce,uint64 deadline)
   ```
   Browser MetaMask signing in [SigningQueuePage.tsx](../../frontend/src/features/signing/SigningQueuePage.tsx) and `computeReleaseAuthDigest` in `cases.service.js` depend on the exact domain name `"CharityChain CaseWorkflow"`.

2. **`DonationLedger` IC0 Canonical Hash Layout:**
   [HashLib.sol](../../blockchain/contracts/libraries/HashLib.sol) computes `DOMAIN_DONATION_V1` over `(donationId, sourceRefHash, donorRef, amountMinor, currency, channel, recordedAt, evidenceHash)` and exposes `isRecorded(bytes32)`, `recordHashOf(bytes32)`, and `recordedAtOf(bytes32)` for trustless browser verification on `/trace`.

3. **`PeriodAnchor` Indexing Types:**
   Uses `uint32 yyyymmdd` for daily roots and `uint8 version` for quarterly report anchors (`reportHash(uint16,uint8,uint8)`, `latestReportVersion(uint16,uint8)`). Both `ChainlinkFxAndAutomation.sol` and `/reports` on-chain verification read these exact signatures.

4. **`SignatoryRegistry.getSignatories()`:**
   Required by [web3Verify.ts](../../frontend/src/lib/web3Verify.ts) (`fetchRegisteredSignatories`) on `/committee/signing`.

---

## 3. Track A Hardening & Merge Plan

See [Track A Contract Merge & Security Plan](./merge-plan.md) for the step-by-step plan to unify the standalone Foundry Track A work (`IntegrityMonitor.sol`, `SignatoryRegistry` EIP-712 `nonce`/`deadline` replay guards, explicit `receive()` non-custody ETH reverts, operational scripts, and invariant tests) into this Hardhat workspace.
