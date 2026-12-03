# Supervisor Expectations & Malkia Operations — Gap Analysis

**Date:** 2026-12-03  
**Purpose:** Concrete reference tracking where the current CharityChain codebase diverges from:
1. The **Supervisor Project Brief** (*CharityChain: A Blockchain-Based Donation Tracking System with Forensic Fund Flow Analysis*), and
2. The **Supervisor’s Operational Description of Malkia** (global donors, bank/Paybill/hospital pharmacy drop-offs, student & staff membership in sub-groups, Main Committee + 3 Executive Signatories, Quarterly Meetings during semesters).

---

## 1. Reference Requirements Summary

### Project Brief Expectations
- **Security Focus:** Financial transparency, anti-fraud, fund tracking, audit trail, donor protection.
- **Technologies:** Ethereum/Polygon, Solidity, IPFS, React, Web3.js, Chainlink for off-chain data, forensic analytics dashboard.
- **Deliverables:** Smart contracts, donation DApp, fund flow tracking, forensic analytics, transparency dashboard.

### Supervisor Reply on How Malkia Operates
- Registered charity group with **bank account**, **M-Pesa Paybill**, and **continuous year-round physical item drop-offs at the university hospital pharmacy**.
- **Global donors** ("from all parts of the world, not limited to Kenya only").
- Formed by **both students and staff**, with students organized into **smaller official sub-groups** within Malkia.
- **Needy students are identified within the sub-groups** and **forwarded to a Main group committee** that manages donations.
- **Amounts and items given vary case by case** as designated by the committee.
- Historically, donations were unrecorded — the system must manage the **entire process of receiving and distributing donations**.
- The committee presents reports to the **entire Malkia membership during Quarterly Meetings held in the semesters**.
- The collection account is managed by **Three Signatories** who are members of the Executive Committee.

---

## 2. Detailed Gaps (Where We Have Not Done Well)

### A. Global Donors ("from all parts of the world, not limited to Kenya only")
* **M-Pesa-only online donor checkout:**
  * [DonationForm.tsx](../../frontend/src/features/moneyDonations/components/DonationForm.tsx#L87-L90), [donation.schema.ts](../../frontend/src/features/moneyDonations/validation/donation.schema.ts#L1-L26), and [DonateMoneyPage.tsx](../../frontend/src/pages/donor/DonateMoneyPage.tsx#L88) restrict online donor checkout to **KES**, `MPESA_STK` / `MPESA_PAYBILL`, and Kenyan phone numbers (`254...`), stating *"Actual payment stays with M-Pesa—never cryptocurrency."*
* **No international card / cross-border rail in UI:**
  * Backend exposes `POST /api/v1/crypto/stablecoin` ([crypto.routes.js](../../backend/src/modules/crypto/crypto.routes.js#L9-L16)) and `PaymentProvider.BANK`, **but there was no frontend UI** for international cards/bank checkout or multi-currency giving (`USD`, `EUR`, `GBP`) — without requiring donors to hold cryptocurrency wallets.
* **Hardcoded / manual FX conversion:**
  * [stablecoin.service.js](../../backend/src/modules/crypto/stablecoin.service.js#L17) defaults `fxRateKes = 130.0`, and [bank.service.js](../../backend/src/modules/bank/bank.service.js#L16-L25) relies on a manual staff-entered `fxRate`, instead of pulling live USD/KES FX rates from Chainlink.

### B. Chainlink for Off-Chain Data & Automation
* **Chainlink is largely scaffolding rather than live runtime integration:**
  * [chainlink.client.js](../../backend/src/integrations/chainlink/chainlink.client.js#L5) requires an external `CHAINLINK_ORACLE_URL` and defaults to `FEATURE_CHAINLINK_ENABLED=false`.
  * [auditor.service.js](../../backend/src/modules/public/auditor.service.js#L63-L99) exposes a read-only `checkChainlinkAutomation()` check and [ChainlinkFxAndAutomation.sol](../../blockchain/contracts/ChainlinkFxAndAutomation.sol) exists on-chain, **but nothing in the backend queries `ChainlinkFxAndAutomation` for live FX rates or connects live Chainlink Functions/Automation upkeeps**.
  * Scheduled daily anchoring runs via the Node background job ([blockchainAnchor.job.js](../../backend/src/jobs/blockchainAnchor.job.js)) rather than decentralized Chainlink Automation triggering on-chain upkeep in production.

### C. Smart Contracts & Three Executive Signatories
* **Contracts act as an audit ledger, not real fund escrow:**
  * [DonationLedger.sol](../../blockchain/contracts/DonationLedger.sol) and [CaseWorkflow.sol](../../blockchain/contracts/CaseWorkflow.sol) record hashes and state transitions, while real funds stay in off-chain M-Pesa/bank accounts and are marked disbursed by the treasurer ([cases.service.js](../../backend/src/modules/cases/cases.service.js#L485-L525)).
  * *Action needed:* Either add an optional on-chain stablecoin/MATIC escrow vault path for Web3 DApp donations or clearly document + enforce strict bank/M-Pesa reconciliation proofs against `DonationLedger` and `CaseWorkflow` on-chain commitments.
* **Backend `authorizeRelease` does not enforce `SignatoryRegistry` membership synchronously:**
  * In [cases.service.js](../../backend/src/modules/cases/cases.service.js#L315-L370), `authorizeRelease` recovers any two distinct ECDSA wallet addresses from the EIP-712 digest **without validating that those addresses belong to the 3 active Executive Committee signatories** in `SignatoryRegistry` or `SIGNATORY` database accounts.
  * When `CASE_WORKFLOW_ADDRESS` / `VITE_CASE_WORKFLOW_ADDRESS` are unset, [cases.service.js](../../backend/src/modules/cases/cases.service.js#L27-L28) and [SigningQueuePage.tsx](../../frontend/src/features/signing/SigningQueuePage.tsx#L24-L99) fall back to placeholder `0x0000000000000000000000000000000000000001`.
* **Blockchain & worker flags disabled by default:**
  * [.env](../../.env#L1-L9) has `FEATURE_BLOCKCHAIN_ANCHORING_ENABLED=false` and `FEATURE_BACKGROUND_JOBS_ENABLED=false`, and `blockchain/deployments/*/addresses.json` remain empty `{}` until a live deployment is run.

### D. Malkia Sub-Groups -> Main Committee & Case-by-Case Distribution
* **Dual / overlapping student-aid & goods-intake architectures:**
  * Legacy student portal (`AssistanceApplication`, `PhysicalDonation`, `GoodsCollection` under `/student/*`, `/clerk/*`, `/committee/review`) runs alongside the newer PRD Malkia flow (`MalkiaCase`, `DonationLot`, `Pharmacy` stock under `/committee/cases`, `/inventory/pharmacy`).
* **Sub-group identification & membership gaps:**
  * [cases.routes.js](../../backend/src/modules/cases/cases.routes.js#L29-L44) allows any `CASE_CREATE` user to create sub-groups ad hoc (`POST /subgroups`), rather than managing official Malkia sub-groups with assigned student/staff members and limiting `SUBGROUP_REP` users to identifying needy students within their assigned sub-group and forwarding them to the Main Committee.
* **In-kind item issuance bypasses Committee Approval & Signatory Authorization:**
  * In [items.service.js](../../backend/src/modules/items/items.service.js#L103-L200), `issueItemsToCase` deducts `IN_KIND` FIFO inventory lots and creates `LotAllocation` records for a `MalkiaCase` **without checking whether `malkiaCase.state` is `APPROVED` or `AUTHORIZED`**, and without recording a corresponding `CaseWorkflow` disbursement/update.
* **Pharmacy drop-off UX split:**
  * Both [ReceiveDonationPage.tsx](../../frontend/src/pages/clerk/ReceiveDonationPage.tsx) (`/clerk/receive`) and [PharmacyItemPage.tsx](../../frontend/src/app/routeConfig.ts#L302) (`/inventory/pharmacy`) exist as separate intake paths, and public donor pages lack clear university hospital pharmacy drop-off instructions / slip verification guidance tied to `PHARMACY_CUSTODIAN`.

### E. Quarterly Meetings During Semesters & Member Governance
* **Calendar quarters (`Q1–Q4`) instead of Academic Semesters:**
  * [ReportsPage.tsx](../../frontend/src/features/reports/ReportsPage.tsx#L25-L30) and [reports.service.js](../../backend/src/modules/reports/reports.service.js#L91-L100) model fixed Jan–Dec quarters (`Q1`–`Q4`) instead of linking quarterly committee reports to `AcademicSemester` cycles.
* **No dedicated Malkia Membership (students & staff) Quarterly Meeting portal:**
  * `GET /api/v1/reports` is public, but there is no authenticated Malkia Member view for presenting semester/quarterly meeting packets, minutes, Q&A/resolution notes, or member sign-off.

### F. Forensic Analytics Dashboard & Rule Execution
* **Two disconnected forensic modules (`forensicAnalytics` vs `alerts`):**
  * `/auditor/anomalies` uses [forensicAnalytics.service.js](../../backend/src/modules/forensicAnalytics/forensicAnalytics.service.js#L9-L17) (7 anomaly rules + investigation timeline).
  * `/auditor/forensic-rules` uses [alerts.service.js](../../backend/src/modules/alerts/alerts.service.js#L744-L841) (`R01–R17`, Benford's Law, pool conservation drift, Sankey/DAG fund flow).
* **Partial execution of documented rules:**
  * `DEFAULT_FORENSIC_RULES` ([alerts.service.js](../../backend/src/modules/alerts/alerts.service.js#L20-L93)) declares `R01–R08`, but `runPhase1Rules()` ([alerts.service.js](../../backend/src/modules/alerts/alerts.service.js#L744-L841)) only executes **`R01`, `R16`, and `R14`**. Rules like `R02` (ceiling overrun), `R04` (case velocity/split requests), `R05` (pre-signatory quorum anomaly), `R06` (duplicate callbacks), `R07` (bank recon mismatch), and `R08` (inventory shrinkage) are not executed in `runPhase1Rules()`.
* **Minimal forensic visualization on `/auditor`:**
  * [AnomalySummary.tsx](../../frontend/src/features/forensicAnalytics/components/AnomalySummary.tsx#L18-L39) only renders 3 numeric counters (`Cases`, `Open`, `High priority`). There is no visual Benford's Law expected-vs-observed bar chart, time-series anomaly trend, or unified dashboard surfacing live `IntegrityMonitor` on-chain alerts alongside database anomalies.

---

## 3. Priority Action Plan

| Priority | Gap | Impact on Supervisor Demo / Defense |
| :---: | :--- | :--- |
| **1 (High)** | **Global donor checkout + Chainlink live FX** | Directly addresses *"Donors are from all parts of the world"* and *"Chainlink for off-chain data."* Multi-currency international card checkout (Paystack Test Mode + built-in sandbox card fallback) powered by `ChainlinkFxAndAutomation.latestUsdKesRate()`, with zero crypto wallets required for donors. |
| **2 (High)** | **Enforce Executive Signatory & Committee gates** | Validate `SignatoryRegistry` membership inside `CasesService.authorizeRelease`, require `APPROVED`/`AUTHORIZED` state in `itemsService.issueItemsToCase`, and enforce sub-group scoping for `SUBGROUP_REP`. |
| **3 (Med)** | **Live deployed contracts + Chainlink runtime** | Deploy contracts (Hardhat / Polygon Amoy), populate `addresses.json` and `.env`, enable `FEATURE_BLOCKCHAIN_ANCHORING_ENABLED=true` & `FEATURE_BACKGROUND_JOBS_ENABLED=true`, and display live tx/anchor verification in the DApp. |
| **4 (Med)** | **Unified Forensic Analytics Dashboard** | Execute all `R01–R08` + `R14`/`R16`/`R17` rules from a unified scan, connect `IntegrityMonitor` on-chain alerts, and add Benford / anomaly distribution visualizations on `/auditor`. |
| **5 (Low–Med)** | **Semester-linked Quarterly Meetings & Member View** | Associate quarterly reports with active `AcademicSemester` rows, consolidate the pharmacy/aid UX, and add a Malkia Member quarterly meeting presentation/packet view. |

---

## 4. Tracking Checklist

- [x] Add international currency selector (USD / EUR / GBP / KES) + International Card / Bank checkout (Paystack Test Mode + Sandbox test card fallback) without requiring donor crypto wallets
- [x] Replace hardcoded `fxRateKes = 130.0` with live `ChainlinkFxAndAutomation.latestUsdKesRate()` lookup (`fxFeedService`) with clean offline fallback
- [x] Enforce on-chain `SignatoryRegistry.isSignatory()` (and configured `SIGNATORY_WALLET_ADDRESSES` allowlist) synchronously inside `CasesService.authorizeRelease()`
- [x] Require `malkiaCase.state` in `['APPROVED', 'AUTHORIZED', 'DISBURSED']` inside `ItemsService.issueItemsToCase()` and filter eligible cases in `PharmacyItemPage`
- [x] Restrict `SUBGROUP_REP` case creation/submission/listing to assigned sub-groups (`repUserId`) and restrict ad-hoc sub-group creation to Main Committee / Administrators
- [x] Add Hardhat deployment scripts (`node`, `deploy:localhost`, `deploy:amoy`, `print-env`), expose live `GET /api/v1/public/blockchain/status`, and surface live `PeriodAnchor` / `IntegrityMonitor` checks in UI (final Polygon Amoy testnet deploy deferred until defense prep)
- [x] Implement full `R01–R08`, `R14`, `R16`, `R17` forensic scan rules, unified `/api/v1/alerts/summary`, and upgraded `/auditor` overview dashboard with one-click full scan & Benford summary
- [x] Link `PeriodReport` quarterly snapshots and PDFs to `AcademicSemester`, add `GET /api/v1/public/reports/semesters`, and add a Quarterly Meeting presentation mode on `/reports`
