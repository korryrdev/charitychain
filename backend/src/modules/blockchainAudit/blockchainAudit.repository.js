'use strict';

import { prisma } from '@charitychain/database';

const include = { evidence: true, attempts: { orderBy: { sequence: 'asc' } } };
const BLOCKCHAIN_EVENT_NAMES = [
  'donation.recorded',
  'case.submitted',
  'case.decided',
  'case.authorized',
  'disbursement.recorded',
  'student_disbursement.completed',
  'physical_cash.received',
  'inventory.batch_received',
  'goods.released',
  'inventory.stock_moved',
  'items.issued',
  'report.generated',
  'daily_digest.anchored'
];
const CATEGORY_EVENTS = {
  MONEY: ['donation.recorded', 'student_disbursement.completed', 'physical_cash.received'],
  GOODS: ['inventory.batch_received', 'goods.released', 'inventory.stock_moved', 'items.issued'],
  CASES: ['case.submitted', 'case.decided', 'case.authorized', 'disbursement.recorded'],
  DIGESTS: ['report.generated', 'daily_digest.anchored']
};

export function createBlockchainAuditRepository(database = prisma) {
  return {
    findEvidence(id) { return database.evidenceRecord.findUnique({ where: { id } }); },
    findAnchor(id) { return database.blockchainAnchor.findUnique({ where: { id }, include }); },
    listOutboxLedger({ category, status, q, page = 1, pageSize = 25 } = {}) {
      const eventNames = CATEGORY_EVENTS[category] ?? BLOCKCHAIN_EVENT_NAMES;
      const trimmed = typeof q === 'string' && q.trim() ? q.trim() : null;
      const where = {
        eventName: { in: eventNames },
        ...(status ? { status } : {}),
        ...(trimmed
          ? {
              OR: [
                { eventName: { contains: trimmed, mode: 'insensitive' } },
                { aggregateType: { contains: trimmed, mode: 'insensitive' } },
                { aggregateId: { contains: trimmed, mode: 'insensitive' } },
                { idempotencyKey: { contains: trimmed, mode: 'insensitive' } }
              ]
            }
          : {})
      };
      return database.$transaction([
        database.outboxEvent.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize
        }),
        database.outboxEvent.count({ where }),
        database.outboxEvent.groupBy({
          by: ['status'],
          where: { eventName: { in: BLOCKCHAIN_EVENT_NAMES } },
          _count: { _all: true }
        })
      ]);
    },
    listAnchors({ status, q, page = 1, pageSize = 25 } = {}) {
      const trimmed = typeof q === 'string' && q.trim() ? q.trim() : null;
      const where = {
        ...(status ? { status } : {}),
        ...(trimmed
          ? {
              OR: [
                { reference: { contains: trimmed, mode: 'insensitive' } },
                { subjectKey: { contains: trimmed, mode: 'insensitive' } },
                { commitment: { contains: trimmed, mode: 'insensitive' } },
                { transactionHash: { contains: trimmed, mode: 'insensitive' } }
              ]
            }
          : {})
      };
      return database.$transaction([
        database.blockchainAnchor.findMany({
          where,
          include,
          orderBy: [{ createdAt: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize
        }),
        database.blockchainAnchor.count({ where })
      ]);
    },
    findByEvidence(evidenceId) { return database.blockchainAnchor.findUnique({ where: { evidenceId }, include }); },
    latestForSubject(subjectKey) { return database.blockchainAnchor.findFirst({ where: { subjectKey, status: { not: 'FAILED' } }, orderBy: { createdAt: 'desc' } }); },
    findByCommitment(commitment) { return database.blockchainAnchor.findUnique({ where: { commitment } }); },
    create(data) { return database.blockchainAnchor.create({ data, include }); },
    async startAttempt(anchor) {
      return database.$transaction(async (tx) => {
        const current = await tx.blockchainAnchor.findUniqueOrThrow({ where: { id: anchor.id } });
        const sequence = current.attemptCount + 1;
        await tx.blockchainAnchor.update({ where: { id: anchor.id }, data: { attemptCount: sequence, status: 'QUEUED', lastError: null, failedAt: null } });
        return tx.blockchainAnchorAttempt.create({ data: { anchorId: anchor.id, sequence, status: 'QUEUED' } });
      });
    },
    submitted(anchorId, attemptId, result) {
      return database.$transaction(async (tx) => {
        await tx.blockchainAnchorAttempt.update({ where: { id: attemptId }, data: { status: 'SUBMITTED', transactionHash: result.transactionHash, completedAt: new Date() } });
        return tx.blockchainAnchor.update({ where: { id: anchorId }, data: { status: 'SUBMITTED', transactionHash: result.transactionHash, contractAddress: result.contractAddress, blockNumber: BigInt(result.blockNumber), submittedAt: new Date() }, include });
      });
    },
    failed(anchorId, attemptId, message) {
      return database.$transaction(async (tx) => {
        await tx.blockchainAnchorAttempt.update({ where: { id: attemptId }, data: { status: 'FAILED', errorMessage: message, completedAt: new Date() } });
        return tx.blockchainAnchor.update({ where: { id: anchorId }, data: { status: 'FAILED', lastError: message, failedAt: new Date() }, include });
      });
    },
    monitored(id, state) {
      return database.blockchainAnchor.update({ where: { id }, data: state.state === 'CONFIRMED' ? { status: 'CONFIRMED', confirmations: state.confirmations, blockNumber: BigInt(state.blockNumber), confirmedAt: new Date(), lastError: null } : state.state === 'FAILED' ? { status: 'FAILED', confirmations: state.confirmations, blockNumber: BigInt(state.blockNumber), failedAt: new Date(), lastError: 'On-chain transaction reverted.' } : { confirmations: state.confirmations }, include });
    }
  };
}

export const blockchainAuditRepository = createBlockchainAuditRepository();
