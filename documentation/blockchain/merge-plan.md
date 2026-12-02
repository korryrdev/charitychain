# Track A Blockchain Merge & Hardening Plan

This document specifies how the standalone Foundry **Track A (`A1`–`A9`)** deliverables (`/home/korryr/IdeaProjects/Charity-chain/blockchain/Charity-Chain/`) are selectively merged into the unified Hardhat workspace (`blockchain/`) without breaking existing `backend/`, `frontend/`, `EvidenceRegistry.sol`, or `ChainlinkFxAndAutomation.sol` contracts.

---

## 1. Compatibility Matrix (Foundry Track A vs. Hardhat Unified Repo)

| Component | Decision | Rationale & Adaptation Required |
| --- | --- | --- |
| **`EvidenceRegistry.sol` & `CharityChainAccess.sol`** | **Keep as-is** | Actively used by `backend/src/integrations/blockchain/contractRegistry.js`, `transactionSubmitter.js`, and `/auditor/blockchain`. |
| **`ChainlinkFxAndAutomation.sol` & `MockChainlinkAggregator.sol`** | **Keep as-is** | Actively tested and wired to `PeriodAnchor` daily upkeep and USD/KES FX feed conversion. |
| **`IntegrityMonitor.sol`** | **Port & Adapt (`A8`)** | Missing in `blockchain/contracts/`, while `IIntegrityMonitor.sol` already exists. Adapt from `uint64 day` to `uint32 day` so it binds cleanly to our `PeriodAnchor.sol` (`dailyRoot(uint32)` / `isDayAnchored(uint32)`). |
| **`SignatoryRegistry.sol`** | **Upgrade (`A4`)** | Port EIP-712 (`nonce` + `deadline`) replay protection on `addSignatory` / `removeSignatory` and strict raw-ECDSA `verifyTwoOfThree`, while **keeping** `getSignatories()` for `frontend/src/lib/web3Verify.ts`. |
| **`CaseWorkflow.sol`** | **Keep ABI, Harden Guards (`A5`)** | Keep `EIP712("CharityChain CaseWorkflow", "1")`, 5-arg `submitCase`, `closeCase()`, and `caseNonce()` (pinned to `cases.service.js` & `SigningQueuePage.tsx`). Add explicit `receive()` revert guard and missing invariant tests. |
| **`DonationLedger.sol` & `HashLib.sol`** | **Keep IC0 ABI, Harden Guards (`A3`)** | Keep 9-word `DOMAIN_DONATION_V1` layout frozen in [Canonical Hashing Specification](../architecture/hashing-specification.md) and `web3Verify.ts`. Add `receive()` revert guard. |
| **`PeriodAnchor.sol`** | **Keep ABI, Harden Guards (`A6`)** | Keep `uint32 yyyymmdd` and `uint8 version` for `ChainlinkFxAndAutomation.sol` and `/reports`. Add quarter bounds check (`1..4`) and `receive()` revert guard. |
| **Operational Scripts (`scripts/*.js`)** | **Implement (`A7`)** | Replace pending stubs (`grantRoles.js`, `revokeRoles.js`, `pauseContracts.js`, `unpauseContracts.js`, `validateDeployment.js`, `verify.js`) and add `IntegrityMonitor` to `deploy.js` + `exportAbis.js`. |
| **Tests (`test/integration`, `test/invariants`)** | **Port to Hardhat (`A5`/`A9`)** | Replace pending test stubs with executable `node --test` suites covering the 6 `CaseWorkflow` invariants, `SignatoryRegistry` replay/rotation checks, `IntegrityMonitor` alerts, and `EvidenceRegistry` writer checks. |

---

## 2. Security & Design Rules Applied Across All Contracts

From the Track A threat model and Slither triage guidelines:
* **Explicit Non-Custody:** Every contract includes `receive() external payable` that reverts with a custom error (`DirectEthRejected()`), guaranteeing zero accidental ETH custody.
* **Custom Errors Everywhere:** Replace any raw revert strings with typed custom errors in `Errors.sol` for lower gas and deterministic ABI selectors.
* **No Proxy / No `delegatecall` / No `selfdestruct`:** All audit and notary contracts remain immutable once deployed.
* **Replay & Malleability Resistance:** All EIP-712 authorizations (`CaseWorkflow` releases and `SignatoryRegistry` set rotations) consume monotonic on-chain nonces, enforce expiration deadlines, bind `chainId` + `verifyingContract`, and verify via OpenZeppelin `ECDSA.recover` (rejecting high-`s` malleable signatures and duplicate signers).
* **Zero-Bounds Loops in Hot Paths:** `verifyTwoOfThree` always performs exactly 2 `ecrecover` calls and 2 role/membership lookups regardless of signatory count `N`.

---

## 3. Merge Execution Sequence

1. **Contracts & Interfaces:** Implement `IntegrityMonitor.sol`, upgrade `SignatoryRegistry.sol` with EIP-712 `nonce`/`deadline`, add `receive()` guards and missing errors in `Errors.sol`.
2. **Compile & Sync Shared ABIs:** Run `npm --prefix blockchain run compile && node blockchain/scripts/exportAbis.js` to emit all `8` ABI artifacts under `shared/abis/`.
3. **Scripts & Tests:** Update `deploy.js`, implement operational scripts, and complete `test/unit/`, `test/integration/`, and `test/invariants/` suites.
4. **Full Cross-Workspace Verification:** Confirm `@charitychain/blockchain`, `@charitychain/backend`, and `@charitychain/frontend` suites all pass cleanly after ABI export.
