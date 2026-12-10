'use strict';

import { randomBytes } from 'node:crypto';
import { AppError } from '../../errors/AppError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { dailyDigestService } from '../auditLogs/dailyDigest.service.js';
import { outboxProcessor } from '../../events/outboxProcessor.js';
import {
  blockchainOutboxRelayer,
  computeEvidenceMovementCommitment
} from '../../integrations/blockchain/outboxRelayer.js';
import { anchorQueueService } from './anchorQueue.service.js';
import { commitmentBuilderService } from './commitmentBuilder.service.js';
import {
  assertCanManageBlockchainAudit,
  assertCanMonitorBlockchainAudit,
  assertCanOperateDigestAnchor,
  assertCanReadBlockchainAudit
} from './blockchainAudit.policy.js';
import { blockchainAuditRepository } from './blockchainAudit.repository.js';
import { transactionMonitorService } from './transactionMonitor.service.js';

function notFound() { return new AppError({ message: 'Blockchain anchor not found.', code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 }); }
function mapAnchor(anchor) {
  return { id: anchor.id, reference: anchor.reference, evidenceId: anchor.evidenceId, commitment: anchor.commitment, subjectKey: anchor.subjectKey, previousCommitment: anchor.previousCommitment, status: anchor.status, network: anchor.network, contractAddress: anchor.contractAddress, transactionHash: anchor.transactionHash, blockNumber: anchor.blockNumber?.toString() ?? null, confirmations: anchor.confirmations, requiredConfirmations: anchor.requiredConfirmations, attemptCount: anchor.attemptCount, lastError: anchor.lastError, submittedAt: anchor.submittedAt, confirmedAt: anchor.confirmedAt, failedAt: anchor.failedAt, createdAt: anchor.createdAt, attempts: anchor.attempts?.map((attempt) => ({ sequence: attempt.sequence, status: attempt.status, transactionHash: attempt.transactionHash, errorMessage: attempt.errorMessage, startedAt: attempt.startedAt, completedAt: attempt.completedAt })) ?? [] };
}
const EVIDENCE_EVENT_SUBJECTS = Object.freeze({
  'student_disbursement.completed': (p, id) => ({ subjectKind: 'disbursement', subjectId: p.disbursementId ?? id }),
  'physical_cash.received': (p, id) => ({ subjectKind: 'physical_cash', subjectId: p.physicalDonationId ?? id }),
  'inventory.batch_received': (p, id) => ({ subjectKind: 'inventory_batch', subjectId: p.batchId ?? id }),
  'goods.released': (p, id) => ({ subjectKind: 'inventory_batch', subjectId: p.batchId ?? id }),
  'inventory.stock_moved': (p, id) => ({ subjectKind: 'inventory_batch', subjectId: p.batchId ?? id }),
  'items.issued': (p, id) => ({ subjectKind: 'item_lot', subjectId: p.itemId ?? id })
});

function contractForEvent(eventName) {
  if (eventName === 'donation.recorded') return 'DonationLedger';
  if (eventName.startsWith('case.') || eventName === 'disbursement.recorded') return 'CaseWorkflow';
  if (eventName in EVIDENCE_EVENT_SUBJECTS) return 'EvidenceRegistry';
  return 'PeriodAnchor';
}
function mapLedgerEntry(event) {
  const payload = event.payload && typeof event.payload === 'object' ? event.payload : {};
  const evidenceResolver = EVIDENCE_EVENT_SUBJECTS[event.eventName];
  const commitment = evidenceResolver
    ? computeEvidenceMovementCommitment({
        eventName: event.eventName,
        ...evidenceResolver(payload, event.aggregateId),
        payload
      })
    : null;
  return {
    id: event.id,
    eventName: event.eventName,
    contract: contractForEvent(event.eventName),
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    status: event.status,
    attemptCount: event.attemptCount,
    lastError: event.lastError ?? null,
    publishedAt: event.publishedAt ?? null,
    failedAt: event.failedAt ?? null,
    createdAt: event.createdAt,
    summary: {
      lotId: payload.lotId ?? (event.eventName === 'donation.recorded' ? event.aggregateId : null),
      caseId: payload.caseId ?? (event.eventName.startsWith('case.') || event.eventName === 'disbursement.recorded' ? event.aggregateId : null),
      receiptCode: payload.receiptCode ?? payload.collectionReference ?? payload.batchNumber ?? null,
      amountMinor: payload.amountMinor != null ? String(payload.amountMinor) : null,
      currency: payload.currency ?? null,
      channel: payload.channel ?? null,
      poolRemainingAfterMinor:
        payload.poolRemainingAfterMinor != null ? String(payload.poolRemainingAfterMinor) : null,
      itemName: payload.itemName ?? null,
      unit: payload.unit ?? null,
      quantity:
        payload.quantityIssued ?? payload.receivedQuantity ?? payload.quantity ?? null,
      availableAfter: payload.availableAfter ?? null,
      reservedAfter: payload.reservedAfter ?? null,
      issuedAfter: payload.issuedAfter ?? null,
      movementType: payload.movementType ?? null,
      commitment,
      sourceRefHash: payload.sourceRefHash ?? null,
      recordHash: payload.recordHash ?? null,
      day: payload.day != null ? Number(payload.day) : null,
      entryCount: payload.entryCount != null ? Number(payload.entryCount) : null,
      merkleRoot: payload.merkleRoot ?? null,
      year: payload.year != null ? Number(payload.year) : null,
      quarter: payload.quarter != null ? Number(payload.quarter) : null,
      version: payload.version != null ? Number(payload.version) : null,
      reportHash: payload.reportHash ?? null,
      periodRoot: payload.periodRoot ?? null
    }
  };
}
function chainFailure(error) {
  if (error instanceof AppError) return error;
  return new AppError({ message: 'Blockchain anchor operation failed.', code: ERROR_CODES.INTEGRATION_UNAVAILABLE, statusCode: error.retryable === false ? 422 : 503, cause: error });
}

export function createBlockchainAuditService({
  repository = blockchainAuditRepository,
  builder = commitmentBuilderService,
  queue = anchorQueueService,
  monitor = transactionMonitorService,
  digest = null,
  relayer = null,
  processor = null,
  network = 'localhost',
  requiredConfirmations = 2
} = {}) {
  return {
    async listLedger(auth, query = {}) {
      assertCanReadBlockchainAudit(auth);
      const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
      const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize, 10) || 20));
      const category = typeof query.category === 'string' && query.category.trim() ? query.category.trim().toUpperCase() : undefined;
      const status = typeof query.status === 'string' && query.status.trim() ? query.status.trim().toUpperCase() : undefined;
      const q = typeof query.q === 'string' && query.q.trim() ? query.q.trim() : undefined;
      const [items, total, grouped] = await repository.listOutboxLedger({ category, status, q, page, pageSize });
      const counts = { published: 0, pending: 0, processing: 0, failed: 0, total: 0 };
      for (const row of grouped ?? []) {
        const key = String(row.status || '').toLowerCase();
        const count = Number(row._count?._all ?? 0);
        if (key in counts) counts[key] = count;
        counts.total += count;
      }
      return { items: items.map(mapLedgerEntry), total, page, pageSize, counts };
    },
    async relayPending(auth) {
      assertCanOperateDigestAnchor(auth);
      const resolvedProcessor = processor ?? outboxProcessor;
      return resolvedProcessor.processOnce({ limit: 50 });
    },
    async list(auth, query = {}) {
      assertCanReadBlockchainAudit(auth);
      const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
      const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize, 10) || 25));
      const status = typeof query.status === 'string' && query.status.trim() ? query.status.trim().toUpperCase() : undefined;
      const q = typeof query.q === 'string' && query.q.trim() ? query.q.trim() : undefined;
      const [items, total] = await repository.listAnchors({ status, q, page, pageSize });
      return { items: items.map(mapAnchor), total, page, pageSize };
    },
    async queue(auth, evidenceId) {
      assertCanManageBlockchainAudit(auth);
      const existing = await repository.findByEvidence(evidenceId);
      if (existing) return mapAnchor(existing);
      const evidence = await repository.findEvidence(evidenceId);
      if (!evidence || evidence.status === 'DESTROYED') throw new AppError({ message: 'Active evidence is required before anchoring.', code: ERROR_CODES.RESOURCE_NOT_FOUND, statusCode: 404 });
      const precursor = builder.build(evidence);
      const latest = await repository.latestForSubject(precursor.subjectKey);
      const commitment = builder.build(evidence, latest?.commitment ?? null);
      try {
        return mapAnchor(await repository.create({ reference: `ANC-${new Date().getUTCFullYear()}-${randomBytes(8).toString('hex').toUpperCase()}`, evidenceId, ...commitment, network, requiredConfirmations, queuedByUserId: auth.user.id }));
      } catch (error) {
        if (error.code === 'P2002') return mapAnchor(await repository.findByEvidence(evidenceId));
        throw error;
      }
    },
    async get(auth, id) { assertCanReadBlockchainAudit(auth); const anchor = await repository.findAnchor(id); if (!anchor) throw notFound(); return mapAnchor(anchor); },
    async submit(auth, id) { assertCanManageBlockchainAudit(auth); const anchor = await repository.findAnchor(id); if (!anchor) throw notFound(); if (anchor.status === 'CONFIRMED') return mapAnchor(anchor); try { return mapAnchor(await queue.submit(anchor)); } catch (error) { throw chainFailure(error); } },
    async monitor(auth, id) { assertCanMonitorBlockchainAudit(auth); const anchor = await repository.findAnchor(id); if (!anchor) throw notFound(); if (anchor.status === 'CONFIRMED') return mapAnchor(anchor); try { return mapAnchor(await monitor.monitor(anchor)); } catch (error) { throw chainFailure(error); } },
    async anchorDailyDigest(auth, input = {}) {
      assertCanOperateDigestAnchor(auth);
      const resolvedDigest = digest ?? dailyDigestService;
      const resolvedRelayer = relayer ?? blockchainOutboxRelayer;
      const target = input?.day ? String(input.day).trim() : new Date();
      const computed = await resolvedDigest.anchorDay(target, auth.user.id);

      let onChain = { skipped: true, reason: 'blockchain_disabled' };
      let integrity = { skipped: true, reason: 'blockchain_disabled' };

      if (resolvedRelayer?.isEnabled?.()) {
        try {
          onChain = await resolvedRelayer.handleDailyDigestAnchored({
            aggregateId: String(computed.day),
            payload: {
              day: computed.day,
              merkleRoot: computed.merkleRoot,
              entryCount: computed.entryCount
            }
          });
          integrity = await resolvedRelayer.runIntegrityCheck({
            day: computed.day,
            merkleRoot: computed.merkleRoot
          });
        } catch (error) {
          throw chainFailure(error);
        }
      }

      return {
        day: computed.day,
        date: computed.date,
        entryCount: computed.entryCount,
        merkleRoot: computed.merkleRoot,
        outboxAnchored: Boolean(computed.anchored),
        onChain,
        integrity
      };
    }
  };
}

export const blockchainAuditService = createBlockchainAuditService();
