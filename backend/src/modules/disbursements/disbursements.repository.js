'use strict';

import { Prisma } from '@prisma/client';
import { prisma } from '@charitychain/database';
import { allocateFundsFifoTx } from '../lots/lots.service.js';

const include = {
  application: { include: { student: true } },
  attempts: { orderBy: { sequence: 'asc' } },
  providerEvents: { orderBy: { receivedAt: 'asc' } },
  allocations: { include: { lot: { select: { id: true, receiptCode: true, channel: true } } } }
};

function toMinorUnitsBigInt(decimalAmount) {
  return BigInt(new Prisma.Decimal(decimalAmount ?? 0).mul(100).toFixed(0));
}

export function createDisbursementsRepository(database = prisma) {
  return {
    application(id) {
      return database.assistanceApplication.findUnique({
        where: { id },
        include: {
          student: true,
          approvalRounds: { where: { status: 'APPROVED' }, orderBy: { closedAt: 'desc' }, take: 1 }
        }
      });
    },
    find(id) {
      return database.disbursement.findUnique({ where: { id }, include });
    },
    findByApplication(applicationId) {
      return database.disbursement.findUnique({ where: { applicationId }, include });
    },
    findByIdempotency(idempotencyKey) {
      return database.disbursement.findUnique({ where: { idempotencyKey }, include });
    },
    findByProviderRequest(providerRequestId) {
      return database.disbursement.findUnique({ where: { providerRequestId }, include });
    },
    async create(application, data, actorUserId) {
      return database.$transaction(async (tx) => {
        const version = application.version + 1;
        const changed = await tx.assistanceApplication.updateMany({
          where: { id: application.id, status: 'APPROVED', version: application.version },
          data: { status: 'DISBURSEMENT_PENDING', version }
        });
        if (!changed.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');
        await tx.assistanceApplicationHistory.create({
          data: {
            applicationId: application.id,
            fromStatus: 'APPROVED',
            toStatus: 'DISBURSEMENT_PENDING',
            actorUserId,
            reason: 'DISBURSEMENT_CREATED',
            version
          }
        });
        return tx.disbursement.create({ data, include });
      });
    },
    async startAttempt(disbursementId, requestPayload) {
      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "disbursements" WHERE "id" = ${disbursementId}::uuid FOR UPDATE`;
        const item = await tx.disbursement.findUniqueOrThrow({ where: { id: disbursementId } });
        if (!['CREATED', 'FAILED'].includes(item.status)) {
          throw new Error('DISBURSEMENT_NOT_EXECUTABLE');
        }
        if (item.attemptCount >= item.maximumAttempts) {
          throw new Error('MAXIMUM_ATTEMPTS_REACHED');
        }
        const sequence = item.attemptCount + 1;
        await tx.disbursement.update({
          where: { id: item.id },
          data: {
            status: 'PROCESSING',
            attemptCount: sequence,
            failureCode: null,
            failureMessage: null,
            initiatedAt: item.initiatedAt ?? new Date()
          }
        });
        const attempt = await tx.disbursementAttempt.create({
          data: { disbursementId: item.id, sequence, requestPayload }
        });
        return {
          item: await tx.disbursement.findUniqueOrThrow({ where: { id: item.id }, include }),
          attempt
        };
      });
    },
    async acceptAttempt(disbursementId, attemptId, providerRequestId, responsePayload) {
      return database.$transaction(async (tx) => {
        await tx.disbursementAttempt.update({
          where: { id: attemptId },
          data: { status: 'ACCEPTED', providerRequestId, responsePayload }
        });
        return tx.disbursement.update({
          where: { id: disbursementId },
          data: { providerRequestId },
          include
        });
      });
    },
    async failAttempt(disbursementId, attemptId, failureCode, failureMessage) {
      return database.$transaction(async (tx) => {
        await tx.disbursementAttempt.update({
          where: { id: attemptId },
          data: { status: 'FAILED', failureCode, failureMessage, completedAt: new Date() }
        });
        return tx.disbursement.update({
          where: { id: disbursementId },
          data: { status: 'FAILED', failureCode, failureMessage },
          include
        });
      });
    },
    providerEvent(providerEventId) {
      return database.disbursementProviderEvent.findUnique({ where: { providerEventId } });
    },
    createProviderEvent(data) {
      return database.disbursementProviderEvent.create({ data });
    },
    rejectProviderEvent(id, code, message) {
      return database.disbursementProviderEvent.update({
        where: { id },
        data: {
          processingStatus: 'REJECTED',
          resultCode: code,
          resultMessage: message,
          processedAt: new Date()
        }
      });
    },
    async completeFromCallback(disbursement, eventId, result) {
      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "disbursements" WHERE "id" = ${disbursement.id}::uuid FOR UPDATE`;
        const item = await tx.disbursement.findUniqueOrThrow({ where: { id: disbursement.id } });
        if (item.status === 'SUCCEEDED') {
          await tx.disbursementProviderEvent.update({
            where: { id: eventId },
            data: {
              processingStatus: 'PROCESSED',
              resultCode: result.resultCode,
              resultMessage: result.resultMessage,
              processedAt: new Date()
            }
          });
          return tx.disbursement.findUniqueOrThrow({ where: { id: item.id }, include });
        }

        const success = result.success;
        await tx.disbursementAttempt.updateMany({
          where: { disbursementId: item.id, sequence: item.attemptCount, status: 'ACCEPTED' },
          data: {
            status: success ? 'SUCCEEDED' : 'FAILED',
            failureCode: success ? null : result.resultCode,
            failureMessage: success ? null : result.resultMessage,
            completedAt: new Date(),
            responsePayload: result.rawPayload
          }
        });
        await tx.disbursementProviderEvent.update({
          where: { id: eventId },
          data: {
            processingStatus: 'PROCESSED',
            resultCode: result.resultCode,
            resultMessage: result.resultMessage,
            processedAt: new Date()
          }
        });

        await tx.disbursement.update({
          where: { id: item.id },
          data: success
            ? {
                status: 'SUCCEEDED',
                providerTransactionId: result.transactionId,
                receiptData: result.receiptData,
                receiptHash: result.receiptHash,
                completedAt: result.completedAt,
                failureCode: null,
                failureMessage: null
              }
            : {
                status: 'FAILED',
                failureCode: result.resultCode,
                failureMessage: result.resultMessage
              }
        });

        if (success) {
          const application = await tx.assistanceApplication.findUniqueOrThrow({
            where: { id: item.applicationId }
          });
          const version = application.version + 1;
          const changed = await tx.assistanceApplication.updateMany({
            where: {
              id: application.id,
              status: 'DISBURSEMENT_PENDING',
              version: application.version
            },
            data: { status: 'FUNDED', version, completedAt: result.completedAt }
          });
          if (!changed.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');

          await tx.assistanceApplicationHistory.create({
            data: {
              applicationId: application.id,
              fromStatus: 'DISBURSEMENT_PENDING',
              toStatus: 'FUNDED',
              reason: `DISBURSEMENT:${item.id}:SUCCEEDED`,
              version
            }
          });

          // Deduct FIFO from the unified KES money pool (Electronic + Deposited Cash)
          const amountMinor = toMinorUnitsBigInt(item.amount);
          let allocationResult = null;
          if (amountMinor > 0n && typeof tx.donationLot?.findMany === 'function') {
            allocationResult = await allocateFundsFifoTx(tx, {
              disbursementId: item.id,
              amountMinor,
              allowShortfall: true
            });

            if (
              allocationResult.shortfallMinor > 0n &&
              typeof tx.forensicAlert?.create === 'function'
            ) {
              await tx.forensicAlert.create({
                data: {
                  ruleId: 'R16_DISBURSEMENT_SHORTFALL',
                  severity: 'HIGH',
                  riskScore: 85,
                  description: `Student disbursement ${item.id} (${item.amount} ${item.currency}) exceeded tracked DonationLot KES balance by ${allocationResult.shortfallMinor.toString()} minor units.`,
                  entityType: 'DISBURSEMENT',
                  entityId: item.id,
                  status: 'OPEN'
                }
              });
            }
          }

          if (typeof tx.outboxEvent?.create === 'function') {
            await tx.outboxEvent.upsert({
              where: { idempotencyKey: `student-disbursement-${item.id}` },
              update: {},
              create: {
                eventName: 'student_disbursement.completed',
                aggregateType: 'DISBURSEMENT',
                aggregateId: item.id,
                idempotencyKey: `student-disbursement-${item.id}`,
                payload: {
                  disbursementId: item.id,
                  applicationId: item.applicationId,
                  type: item.type,
                  amountMinor: amountMinor.toString(),
                  currency: item.currency || 'KES',
                  provider: item.provider || 'MPESA',
                  providerTransactionId: result.transactionId ?? null,
                  receiptHash: result.receiptHash ?? null,
                  allocatedMinor: allocationResult ? allocationResult.allocatedMinor.toString() : amountMinor.toString(),
                  shortfallMinor: allocationResult ? allocationResult.shortfallMinor.toString() : '0',
                  poolRemainingAfterMinor: allocationResult
                    ? allocationResult.poolRemainingAfterMinor.toString()
                    : null,
                  allocations: (allocationResult?.allocations ?? []).map((a) => ({
                    lotId: a.lotId,
                    receiptCode: a.receiptCode ?? null,
                    sourceType: a.sourceType ?? 'ELECTRONIC',
                    amountMinor: BigInt(a.amountMinor).toString(),
                    lotRemainingAfterMinor:
                      a.lotRemainingAfterMinor != null ? a.lotRemainingAfterMinor.toString() : null
                  }))
                }
              }
            });
          }
        }

        return tx.disbursement.findUniqueOrThrow({ where: { id: item.id }, include });
      });
    }
  };
}

export const disbursementsRepository = createDisbursementsRepository();
