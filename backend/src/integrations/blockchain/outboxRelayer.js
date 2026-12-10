'use strict';

import { prisma as defaultDatabase } from '@charitychain/database';
import { canonicalJson } from '../../utils/canonicalJson.js';
import { logger as defaultLogger } from '../../observability/logger.js';
import { web3Config } from './web3.config.js';
import { createWeb3Client, hashKeccak256 } from './web3.client.js';
import { attachServiceSigner } from './transactionSigner.js';
import {
  getCaseWorkflow,
  getDonationLedger,
  getEvidenceRegistry,
  getIntegrityMonitor,
  getPeriodAnchor
} from './contractRegistry.js';

const ZERO_BYTES32 = `0x${'0'.repeat(64)}`;

export const CHANNEL_MAP = Object.freeze({
  MPESA: 0,
  BANK: 1,
  CASH: 1,
  IN_KIND: 2,
  CRYPTO: 1
});

export const NEED_CATEGORY_CODES = Object.freeze({
  FEES: 'FEE',
  TUITION: 'FEE',
  UPKEEP: 'UPK',
  MEDICAL: 'MED',
  BOOKS: 'BOK',
  EMERGENCY: 'EMG'
});

export const CASE_STATE_CODES = Object.freeze({
  SUBMITTED: 0,
  UNDER_REVIEW: 1,
  APPROVED: 2,
  REJECTED: 3,
  AUTHORIZED: 4,
  DISBURSED: 5,
  CLOSED: 6
});

export function idOf(kind, value) {
  return hashKeccak256(`malkia:v1:${kind}:${String(value).toLowerCase()}`);
}

export function toBytes32(value, fallbackSeed = null) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
      return trimmed.toLowerCase();
    }
    if (trimmed.length > 0) {
      return hashKeccak256(trimmed);
    }
  }
  if (fallbackSeed !== null && fallbackSeed !== undefined && String(fallbackSeed).trim().length > 0) {
    return hashKeccak256(String(fallbackSeed).trim());
  }
  return ZERO_BYTES32;
}

export function toBytes3(code, fallback = 'KES') {
  const normalized = String(code || fallback)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3);
  const ascii = normalized || fallback;
  const hex = Buffer.from(ascii, 'ascii').toString('hex').padEnd(6, '0').slice(0, 6);
  return `0x${hex}`;
}

export function encodeNeedCategory(category) {
  const key = String(category || '').trim().toUpperCase();
  return toBytes3(NEED_CATEGORY_CODES[key] ?? key, 'GEN');
}

function toUintString(value, fallback = 0) {
  if (value === null || value === undefined || value === '') {
    return String(BigInt(fallback));
  }
  return String(BigInt(value));
}

function resolveChannelCode(channel, fallbackTxHash) {
  if (typeof channel === 'number' && Number.isInteger(channel) && channel >= 0 && channel <= 2) {
    return channel;
  }
  const normalized = String(channel ?? '').trim().toUpperCase();
  if (normalized in CHANNEL_MAP) {
    return CHANNEL_MAP[normalized];
  }
  return fallbackTxHash ? CHANNEL_MAP.CRYPTO : CHANNEL_MAP.MPESA;
}

function resolveRecordedAtSeconds(recordedAt, createdAt) {
  if (recordedAt !== null && recordedAt !== undefined && recordedAt !== '') {
    return toUintString(Math.floor(Number(recordedAt)));
  }
  if (createdAt) {
    return toUintString(Math.floor(new Date(createdAt).getTime() / 1000));
  }
  return toUintString(Math.floor(Date.now() / 1000));
}

/**
 * Creates a blockchain outbox relayer that projects domain OutboxEvent records
 * onto DonationLedger, CaseWorkflow, PeriodAnchor, and IntegrityMonitor.
 */
export function createBlockchainOutboxRelayer({
  database = defaultDatabase,
  config = web3Config,
  createWeb3 = createWeb3Client,
  attachSigner = attachServiceSigner,
  contractFactories = {},
  logger = defaultLogger
} = {}) {
  const factories = {
    evidenceRegistry:
      contractFactories.evidenceRegistry ??
      ((web3) =>
        getEvidenceRegistry(
          web3,
          config.contracts?.evidenceRegistry ?? config.auditContractAddress
        )),
    donationLedger: contractFactories.donationLedger ?? ((web3) => getDonationLedger(web3, config.contracts?.donationLedger)),
    caseWorkflow: contractFactories.caseWorkflow ?? ((web3) => getCaseWorkflow(web3, config.contracts?.caseWorkflow)),
    periodAnchor: contractFactories.periodAnchor ?? ((web3) => getPeriodAnchor(web3, config.contracts?.periodAnchor)),
    integrityMonitor: contractFactories.integrityMonitor ?? ((web3) => getIntegrityMonitor(web3, config.contracts?.integrityMonitor))
  };

  let cachedSession = null;

  function isEnabled() {
    return Boolean(config?.enabled);
  }

  function getSession() {
    if (cachedSession) return cachedSession;
    const web3 = createWeb3(config);
    const account = attachSigner(web3, config.servicePrivateKey);
    cachedSession = {
      web3,
      account,
      evidenceRegistry: null,
      donationLedger: factories.donationLedger(web3),
      caseWorkflow: factories.caseWorkflow(web3),
      periodAnchor: factories.periodAnchor(web3),
      integrityMonitor:
        config.contracts?.integrityMonitor || contractFactories.integrityMonitor
          ? factories.integrityMonitor(web3)
          : null
    };
    return cachedSession;
  }

  function getEvidenceRegistryContract(session) {
    if (session.evidenceRegistry) return session.evidenceRegistry;
    if (
      !config.contracts?.evidenceRegistry &&
      !config.auditContractAddress &&
      !contractFactories.evidenceRegistry
    ) {
      return null;
    }
    session.evidenceRegistry = factories.evidenceRegistry(session.web3);
    return session.evidenceRegistry;
  }

  async function hydrateDonationPayload(event) {
    const payload = event?.payload ?? {};
    let lot = null;
    const needsHydration =
      !payload.lotId || !payload.donorRef || payload.recordedAt == null || payload.channel == null;

    if (needsHydration && database?.donationLot) {
      if (payload.lotId && typeof database.donationLot.findUnique === 'function') {
        lot = await database.donationLot.findUnique({ where: { id: payload.lotId } });
      } else if (payload.receiptCode && typeof database.donationLot.findFirst === 'function') {
        lot = await database.donationLot.findFirst({ where: { receiptCode: payload.receiptCode } });
      } else if (payload.sourceRefHash && typeof database.donationLot.findFirst === 'function') {
        lot = await database.donationLot.findFirst({
          where: { sourceRefHash: payload.sourceRefHash }
        });
      } else if (event.aggregateId && typeof database.donationLot.findUnique === 'function') {
        lot = await database.donationLot.findUnique({ where: { id: event.aggregateId } });
      }
    }

    const lotId = payload.lotId ?? lot?.id ?? event.aggregateId;
    const sourceRefHash = payload.sourceRefHash ?? lot?.sourceRefHash ?? payload.receiptCode;
    const donorRef =
      payload.donorRef ?? lot?.donorRef ?? payload.donorWallet ?? payload.receiptCode ?? lotId;
    const amountMinor = payload.amountMinor ?? lot?.totalAmountMinor ?? 0;
    const currency = payload.currency ?? lot?.currency ?? 'KES';
    const channel = resolveChannelCode(payload.channel ?? lot?.channel, payload.txHash);
    const recordedAt = resolveRecordedAtSeconds(payload.recordedAt, lot?.createdAt);

    return {
      lotId,
      donationId: idOf('donation', lotId),
      struct: {
        sourceRefHash: toBytes32(sourceRefHash, payload.receiptCode ?? lotId),
        donorRef: toBytes32(donorRef, lotId),
        amountMinor: toUintString(amountMinor),
        currency: toBytes3(currency, 'KES'),
        channel,
        recordedAt,
        evidenceCid: String(payload.evidenceCid || ''),
        evidenceHash: toBytes32(payload.evidenceHash)
      }
    };
  }

  async function safeCaseState(caseWorkflow, caseIdBytes32) {
    try {
      const raw = await caseWorkflow.methods.caseState(caseIdBytes32).call();
      return Number(raw);
    } catch {
      return null;
    }
  }

  async function handleDonationRecorded(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const { donationLedger, account } = getSession();
    const { donationId, struct } = await hydrateDonationPayload(event);

    if (await donationLedger.methods.isRecorded(donationId).call()) {
      return { skipped: true, reason: 'already_recorded', donationId };
    }

    const receipt = await donationLedger.methods
      .recordDonation(donationId, struct)
      .send({ from: account.address });
    return {
      skipped: false,
      donationId,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleCaseSubmitted(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const payload = event?.payload ?? {};
    const { caseWorkflow, account } = getSession();
    const rawCaseId = payload.caseId ?? event.aggregateId;
    const caseIdBytes32 = idOf('case', rawCaseId);

    const existingState = await safeCaseState(caseWorkflow, caseIdBytes32);
    if (existingState !== null) {
      return { skipped: true, reason: 'already_submitted', caseId: caseIdBytes32, state: existingState };
    }

    const subGroupId = idOf('subgroup', payload.subGroupId ?? 'default');
    const caseHash = toBytes32(
      payload.caseHash,
      canonicalJson({
        caseId: rawCaseId,
        caseNumber: payload.caseNumber ?? null,
        subGroupId: payload.subGroupId ?? null,
        needCategory: payload.needCategory ?? null,
        requestedAmountMinor: toUintString(payload.requestedAmountMinor)
      })
    );

    const receipt = await caseWorkflow.methods
      .submitCase(
        caseIdBytes32,
        subGroupId,
        caseHash,
        encodeNeedCategory(payload.needCategory),
        toUintString(payload.requestedAmountMinor)
      )
      .send({ from: account.address });

    return {
      skipped: false,
      caseId: caseIdBytes32,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleCaseDecided(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const payload = event?.payload ?? {};
    const nextStateName = String(payload.state || '').trim().toUpperCase();

    if (nextStateName === 'NEEDS_INFO') {
      return { skipped: true, reason: 'offchain_only_state', state: nextStateName };
    }

    const targetStateCode = CASE_STATE_CODES[nextStateName];
    if (targetStateCode === undefined || targetStateCode < 1 || targetStateCode > 3) {
      return { skipped: true, reason: 'unsupported_decision_state', state: nextStateName };
    }

    const { caseWorkflow, account } = getSession();
    const rawCaseId = payload.caseId ?? event.aggregateId;
    const caseIdBytes32 = idOf('case', rawCaseId);

    const currentState = await safeCaseState(caseWorkflow, caseIdBytes32);
    if (
      currentState !== null &&
      (currentState >= targetStateCode ||
        currentState === CASE_STATE_CODES.APPROVED ||
        currentState === CASE_STATE_CODES.REJECTED)
    ) {
      return {
        skipped: true,
        reason: 'already_at_or_past_state',
        caseId: caseIdBytes32,
        currentState
      };
    }

    const approvedAmountMinor =
      nextStateName === 'APPROVED' ? toUintString(payload.approvedAmountMinor) : '0';
    const decisionHash = toBytes32(
      payload.decisionHash,
      canonicalJson({
        caseId: rawCaseId,
        state: nextStateName,
        approvedAmountMinor,
        decidedAt: payload.decidedAt ?? null
      })
    );

    const receipt = await caseWorkflow.methods
      .recordDecision(caseIdBytes32, targetStateCode, approvedAmountMinor, decisionHash)
      .send({ from: account.address });

    return {
      skipped: false,
      caseId: caseIdBytes32,
      state: nextStateName,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleCaseAuthorized(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const payload = event?.payload ?? {};
    const signatures = Array.isArray(payload.signatures) ? payload.signatures : [];
    if (signatures.length < 2) {
      return { skipped: true, reason: 'missing_signatures' };
    }

    const { caseWorkflow, account } = getSession();
    const rawCaseId = payload.caseId ?? event.aggregateId;
    const caseIdBytes32 = idOf('case', rawCaseId);

    const currentState = await safeCaseState(caseWorkflow, caseIdBytes32);
    if (currentState !== null && currentState >= CASE_STATE_CODES.AUTHORIZED) {
      return { skipped: true, reason: 'already_authorized', caseId: caseIdBytes32, currentState };
    }

    const receipt = await caseWorkflow.methods
      .authorizeRelease(
        caseIdBytes32,
        toUintString(payload.amountMinor),
        toUintString(payload.nonce, 0),
        toUintString(payload.deadline, Math.floor(Date.now() / 1000) + 3600),
        signatures
      )
      .send({ from: account.address });

    return {
      skipped: false,
      caseId: caseIdBytes32,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleDisbursementRecorded(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const payload = event?.payload ?? {};
    const { caseWorkflow, account } = getSession();
    const rawCaseId = payload.caseId ?? event.aggregateId;
    const caseIdBytes32 = idOf('case', rawCaseId);

    const currentState = await safeCaseState(caseWorkflow, caseIdBytes32);
    if (currentState !== null && currentState >= CASE_STATE_CODES.CLOSED) {
      return { skipped: true, reason: 'case_closed', caseId: caseIdBytes32 };
    }

    const methodRefHash = hashKeccak256(
      `${String(payload.method ?? '')}:${String(payload.methodReference ?? '')}`
    );

    const receipt = await caseWorkflow.methods
      .recordDisbursement(
        caseIdBytes32,
        toUintString(payload.amountMinor),
        methodRefHash,
        String(payload.evidenceCid || ''),
        toBytes32(payload.evidenceHash)
      )
      .send({ from: account.address });

    return {
      skipped: false,
      caseId: caseIdBytes32,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleReportGenerated(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const payload = event?.payload ?? {};
    const year = Number(payload.year);
    const quarter = Number(payload.quarter);
    const { periodAnchor, account } = getSession();

    if (payload.version != null && periodAnchor.methods.latestReportVersion) {
      const latest = Number(await periodAnchor.methods.latestReportVersion(year, quarter).call());
      if (latest >= Number(payload.version)) {
        return { skipped: true, reason: 'already_anchored', year, quarter, version: latest };
      }
    }

    const receipt = await periodAnchor.methods
      .anchorReport(
        year,
        quarter,
        toBytes32(payload.reportHash, payload.reportId ?? event.aggregateId),
        toBytes32(payload.periodRoot, payload.reportHash)
      )
      .send({ from: account.address });

    return {
      skipped: false,
      year,
      quarter,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleDailyDigestAnchored(event) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const payload = event?.payload ?? {};
    const day = Number(payload.day ?? event.aggregateId);
    const { periodAnchor, account } = getSession();

    if (await periodAnchor.methods.isDayAnchored(day).call()) {
      return { skipped: true, reason: 'already_anchored', day };
    }

    const receipt = await periodAnchor.methods
      .anchorDaily(day, toBytes32(payload.merkleRoot))
      .send({ from: account.address });

    return {
      skipped: false,
      day,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function runIntegrityCheck({ day, merkleRoot }) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const { periodAnchor, integrityMonitor, account } = getSession();
    if (!integrityMonitor) {
      return { skipped: true, reason: 'integrity_monitor_not_configured' };
    }

    const anchored = await periodAnchor.methods.isDayAnchored(day).call();
    if (!anchored) {
      return { skipped: true, reason: 'day_not_anchored', day };
    }

    if (await integrityMonitor.methods.dailyAlertRaised(day).call()) {
      return { skipped: true, reason: 'alert_already_raised', day };
    }

    const requestReceipt = await integrityMonitor.methods
      .requestCheck(day)
      .send({ from: account.address });

    const requestId = requestReceipt?.events?.CheckRequested?.returnValues?.requestId ?? null;
    let verified = false;

    if (requestId && integrityMonitor.methods.ORACLE_ROLE && integrityMonitor.methods.hasRole) {
      const oracleRole = await integrityMonitor.methods.ORACLE_ROLE().call();
      const canFulfill = await integrityMonitor.methods.hasRole(oracleRole, account.address).call();
      if (canFulfill) {
        await integrityMonitor.methods
          .handleCheckResponse(requestId, day, toBytes32(merkleRoot))
          .send({ from: account.address });
        verified = true;
      }
    }

    logger.debug?.({ day, requestId, verified }, 'IntegrityMonitor check cycle executed');
    return {
      skipped: false,
      day,
      requestId,
      verified,
      transactionHash: requestReceipt?.transactionHash ?? null
    };
  }

  async function anchorEvidenceMovement({ eventName, subjectKind, subjectId, payload }) {
    if (!isEnabled()) return { skipped: true, reason: 'blockchain_disabled' };
    const session = getSession();
    const { account } = session;
    const evidenceRegistry = getEvidenceRegistryContract(session);
    if (!evidenceRegistry) {
      return { skipped: true, reason: 'evidence_registry_not_configured' };
    }

    const subjectKey = idOf(subjectKind, subjectId);
    const commitment = computeEvidenceMovementCommitment({
      eventName,
      subjectKind,
      subjectId,
      payload
    });

    if (await evidenceRegistry.methods.isAnchored(commitment).call()) {
      return { skipped: true, reason: 'already_anchored', commitment, subjectKey };
    }

    let previousCommitment = ZERO_BYTES32;
    if (evidenceRegistry.methods.latestCommitment) {
      const latest = await evidenceRegistry.methods.latestCommitment(subjectKey).call();
      if (typeof latest === 'string' && /^0x[0-9a-fA-F]{64}$/.test(latest)) {
        previousCommitment = latest;
      }
    }

    const receipt = await evidenceRegistry.methods
      .anchor(commitment, subjectKey, previousCommitment)
      .send({ from: account.address });

    return {
      skipped: false,
      commitment,
      subjectKey,
      previousCommitment,
      transactionHash: receipt?.transactionHash ?? null
    };
  }

  async function handleStudentDisbursementCompleted(event) {
    const payload = event?.payload ?? {};
    return anchorEvidenceMovement({
      eventName: 'student_disbursement.completed',
      subjectKind: 'disbursement',
      subjectId: payload.disbursementId ?? event.aggregateId,
      payload
    });
  }

  async function handlePhysicalCashReceived(event) {
    const payload = event?.payload ?? {};
    return anchorEvidenceMovement({
      eventName: 'physical_cash.received',
      subjectKind: 'physical_cash',
      subjectId: payload.physicalDonationId ?? event.aggregateId,
      payload
    });
  }

  async function handleInventoryBatchReceived(event) {
    const payload = event?.payload ?? {};
    return anchorEvidenceMovement({
      eventName: 'inventory.batch_received',
      subjectKind: 'inventory_batch',
      subjectId: payload.batchId ?? event.aggregateId,
      payload
    });
  }

  async function handleGoodsReleased(event) {
    const payload = event?.payload ?? {};
    return anchorEvidenceMovement({
      eventName: 'goods.released',
      subjectKind: 'inventory_batch',
      subjectId: payload.batchId ?? event.aggregateId,
      payload
    });
  }

  async function handleInventoryStockMoved(event) {
    const payload = event?.payload ?? {};
    return anchorEvidenceMovement({
      eventName: 'inventory.stock_moved',
      subjectKind: 'inventory_batch',
      subjectId: payload.batchId ?? event.aggregateId,
      payload
    });
  }

  async function handleItemsIssued(event) {
    const payload = event?.payload ?? {};
    return anchorEvidenceMovement({
      eventName: 'items.issued',
      subjectKind: 'item_lot',
      subjectId: payload.itemId ?? event.aggregateId,
      payload
    });
  }

  const HANDLER_MAP = {
    'donation.recorded': handleDonationRecorded,
    'case.submitted': handleCaseSubmitted,
    'case.decided': handleCaseDecided,
    'case.authorized': handleCaseAuthorized,
    'disbursement.recorded': handleDisbursementRecorded,
    'student_disbursement.completed': handleStudentDisbursementCompleted,
    'physical_cash.received': handlePhysicalCashReceived,
    'inventory.batch_received': handleInventoryBatchReceived,
    'goods.released': handleGoodsReleased,
    'inventory.stock_moved': handleInventoryStockMoved,
    'items.issued': handleItemsIssued,
    'report.generated': handleReportGenerated,
    'daily_digest.anchored': handleDailyDigestAnchored
  };

  async function handleEvent(event) {
    const handler = HANDLER_MAP[event?.eventName];
    if (!handler) {
      return { skipped: true, reason: 'unhandled_event', eventName: event?.eventName ?? null };
    }
    return handler(event);
  }

  return Object.freeze({
    isEnabled,
    handleEvent,
    handleDonationRecorded,
    handleCaseSubmitted,
    handleCaseDecided,
    handleCaseAuthorized,
    handleDisbursementRecorded,
    handleStudentDisbursementCompleted,
    handlePhysicalCashReceived,
    handleInventoryBatchReceived,
    handleGoodsReleased,
    handleInventoryStockMoved,
    handleItemsIssued,
    handleReportGenerated,
    handleDailyDigestAnchored,
    runIntegrityCheck
  });
}

export function computeEvidenceMovementCommitment({ eventName, subjectKind, subjectId, payload }) {
  return hashKeccak256(
    canonicalJson({
      eventName,
      subjectKind,
      subjectId: String(subjectId),
      payload: payload ?? {}
    })
  );
}

export const blockchainOutboxRelayer = createBlockchainOutboxRelayer();
