'use strict';

import { prisma } from '@charitychain/database';
import { evaluateThreshold } from './approvalThreshold.service.js';

const include = {
  application: { select: { id: true, reference: true, status: true, version: true } },
  decisions: {
    include: {
      membership: { include: { user: { select: { id: true, name: true, email: true } } } },
    },
    orderBy: { signedAt: 'asc' },
  },
};

const REVIEWABLE_STATUSES = new Set(['SUBMITTED', 'MANUAL_REVIEW', 'VERIFIED', 'AWAITING_APPROVALS']);

export function createApprovalsRepository(database = prisma) {
  return {
    applicationContext(id) {
      return database.assistanceApplication.findUnique({
        where: { id },
        include: {
          student: { select: { id: true, userId: true, fullName: true, registrationNumber: true } },
          vettingRuns: {
            where: { status: { in: ['VERIFIED', 'MANUAL_REVIEW'] } },
            orderBy: { completedAt: 'desc' },
            take: 1,
            include: { factors: { orderBy: { factor: 'asc' } } },
          },
        },
      });
    },
    activeCommitteeSeats(now = new Date()) {
      return database.committeeMembership.findMany({
        where: {
          status: 'ACTIVE',
          termStartsAt: { lte: now },
          termEndsAt: { gt: now },
        },
        include: {
          user: { select: { id: true, name: true, email: true, status: true, emailVerified: true, twoFactorEnabled: true } },
        },
        orderBy: { appointedAt: 'asc' },
      });
    },
    findCriteriaByIds(ids) {
      if (!ids?.length) return Promise.resolve([]);
      return database.eligibilityCriterion.findMany({
        where: { id: { in: ids } },
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
      });
    },
    findRound(id) {
      return database.approvalRound.findUnique({ where: { id }, include });
    },
    findOpenRound(applicationId) {
      return database.approvalRound.findFirst({ where: { applicationId, status: 'OPEN' }, include });
    },
    list(applicationId) {
      return database.approvalRound.findMany({ where: { applicationId }, include, orderBy: { sequence: 'desc' } });
    },
    currentMembership(userId) {
      return database.committeeMembership.findFirst({
        where: { userId, status: 'ACTIVE' },
        include: { user: { select: { id: true, name: true, email: true, status: true, emailVerified: true, twoFactorEnabled: true } } },
      });
    },
    conflict(membershipId, applicationId) {
      return database.committeeConflict.findUnique({
        where: { membershipId_applicationId: { membershipId, applicationId } },
      });
    },
    blockingSignedConflict(roundId, applicationId) {
      return database.committeeConflict.findFirst({
        where: {
          applicationId,
          status: { in: ['DECLARED', 'CONFIRMED'] },
          membership: { approvalDecisions: { some: { roundId } } },
        },
      });
    },
    ineligibleSignedDecision(roundId, now) {
      return database.approvalDecision.findFirst({
        where: {
          roundId,
          OR: [
            { membership: { status: { not: 'ACTIVE' } } },
            { membership: { termStartsAt: { gt: now } } },
            { membership: { termEndsAt: { lte: now } } },
            { membership: { user: { status: { not: 'ACTIVE' } } } },
            { membership: { user: { emailVerified: false } } },
            { membership: { user: { twoFactorEnabled: false } } },
          ],
        },
      });
    },
    async open(application, digest, actorUserId, reason) {
      return database.$transaction(async (tx) => {
        const latest = await tx.approvalRound.aggregate({
          where: { applicationId: application.id },
          _max: { sequence: true },
        });
        const version = application.version + 1;
        const changed = await tx.assistanceApplication.updateMany({
          where: { id: application.id, status: 'VERIFIED', version: application.version },
          data: { status: 'AWAITING_APPROVALS', version },
        });
        if (!changed.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');
        await tx.assistanceApplicationHistory.create({
          data: {
            applicationId: application.id,
            fromStatus: 'VERIFIED',
            toStatus: 'AWAITING_APPROVALS',
            actorUserId,
            reason,
            version,
          },
        });
        return tx.approvalRound.create({
          data: {
            applicationId: application.id,
            sequence: (latest._max.sequence ?? 0) + 1,
            applicationVersion: version,
            evidenceDigest: digest,
            threshold: 2,
          },
          include,
        });
      });
    },
    async addDecision(round, membership, input) {
      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "approval_rounds" WHERE "id" = ${round.id}::uuid FOR UPDATE`;
        const current = await tx.approvalRound.findUniqueOrThrow({ where: { id: round.id } });
        if (current.status !== 'OPEN') throw new Error('ROUND_CLOSED');
        await tx.approvalDecision.create({
          data: {
            roundId: round.id,
            membershipId: membership.id,
            decision: input.decision,
            digest: round.evidenceDigest,
            rationale: input.rationale,
            ...(input.criteriaSnapshot ? { criteriaSnapshot: input.criteriaSnapshot } : {}),
          },
        });
        const decisions = await tx.approvalDecision.findMany({ where: { roundId: round.id } });
        const result = evaluateThreshold(decisions);
        if (result.outcome !== 'OPEN') {
          const applicationStatus = result.outcome === 'APPROVED' ? 'APPROVED' : 'DECLINED';
          await tx.approvalRound.update({
            where: { id: round.id },
            data: { status: result.outcome, closedAt: new Date() },
          });
          const application = await tx.assistanceApplication.findUniqueOrThrow({
            where: { id: round.applicationId },
          });
          const version = application.version + 1;
          const changed = await tx.assistanceApplication.updateMany({
            where: { id: application.id, status: 'AWAITING_APPROVALS', version: application.version },
            data: {
              status: applicationStatus,
              version,
              ...(applicationStatus === 'DECLINED' ? { completedAt: new Date() } : {}),
            },
          });
          if (!changed.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');
          await tx.assistanceApplicationHistory.create({
            data: {
              applicationId: application.id,
              fromStatus: 'AWAITING_APPROVALS',
              toStatus: applicationStatus,
              actorUserId: membership.userId,
              reason: `APPROVAL_ROUND:${round.id}:${result.outcome}`,
              version,
            },
          });
        }
        return tx.approvalRound.findUniqueOrThrow({ where: { id: round.id }, include });
      });
    },
    async castMemberVote(applicationId, digest, membership, { decision, rationale, criteriaSnapshot }) {
      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "assistance_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE`;
        const app = await tx.assistanceApplication.findUniqueOrThrow({ where: { id: applicationId } });
        if (!REVIEWABLE_STATUSES.has(app.status)) {
          throw new Error('ROUND_CLOSED');
        }

        let round = await tx.approvalRound.findFirst({
          where: { applicationId, status: 'OPEN' },
          orderBy: { sequence: 'desc' },
        });

        if (!round) {
          const latest = await tx.approvalRound.aggregate({
            where: { applicationId },
            _max: { sequence: true },
          });
          let nextVersion = app.version;
          if (app.status !== 'AWAITING_APPROVALS') {
            nextVersion = app.version + 1;
            const changed = await tx.assistanceApplication.updateMany({
              where: { id: app.id, status: app.status, version: app.version },
              data: { status: 'AWAITING_APPROVALS', version: nextVersion },
            });
            if (!changed.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');
            await tx.assistanceApplicationHistory.create({
              data: {
                applicationId: app.id,
                fromStatus: app.status,
                toStatus: 'AWAITING_APPROVALS',
                actorUserId: membership.userId,
                reason: '2-of-3 committee decision round opened.',
                version: nextVersion,
              },
            });
          }
          round = await tx.approvalRound.create({
            data: {
              applicationId: app.id,
              sequence: (latest._max.sequence ?? 0) + 1,
              applicationVersion: nextVersion,
              evidenceDigest: digest,
              threshold: 2,
            },
          });
        } else {
          await tx.$queryRaw`SELECT "id" FROM "approval_rounds" WHERE "id" = ${round.id}::uuid FOR UPDATE`;
          const lockedRound = await tx.approvalRound.findUniqueOrThrow({ where: { id: round.id } });
          if (lockedRound.status !== 'OPEN') throw new Error('ROUND_CLOSED');
        }

        const now = new Date();
        await tx.approvalDecision.create({
          data: {
            roundId: round.id,
            membershipId: membership.id,
            decision,
            digest: round.evidenceDigest,
            rationale,
            criteriaSnapshot: criteriaSnapshot ?? [],
          },
        });

        // Also sync checked criteria into shared application checklist audit table
        if (Array.isArray(criteriaSnapshot) && criteriaSnapshot.length > 0) {
          for (const item of criteriaSnapshot) {
            if (!item.checked) continue;
            await tx.applicationEligibilityCheck.upsert({
              where: {
                applicationId_criterionId: {
                  applicationId: app.id,
                  criterionId: item.criterionId,
                },
              },
              update: {
                checked: true,
                ...(item.notes ? { notes: item.notes } : {}),
                checkedByUserId: membership.userId,
                checkedAt: now,
              },
              create: {
                applicationId: app.id,
                criterionId: item.criterionId,
                checked: true,
                notes: item.notes ?? null,
                checkedByUserId: membership.userId,
                checkedAt: now,
              },
            });
          }
        }

        const decisions = await tx.approvalDecision.findMany({ where: { roundId: round.id } });
        const result = evaluateThreshold(decisions);
        if (result.outcome !== 'OPEN') {
          const applicationStatus = result.outcome === 'APPROVED' ? 'APPROVED' : 'DECLINED';
          await tx.approvalRound.update({
            where: { id: round.id },
            data: { status: result.outcome, closedAt: now },
          });
          const latestApp = await tx.assistanceApplication.findUniqueOrThrow({ where: { id: app.id } });
          const finalVersion = latestApp.version + 1;
          const changed = await tx.assistanceApplication.updateMany({
            where: { id: latestApp.id, status: 'AWAITING_APPROVALS', version: latestApp.version },
            data: {
              status: applicationStatus,
              version: finalVersion,
              ...(applicationStatus === 'DECLINED' ? { completedAt: now } : {}),
            },
          });
          if (!changed.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');
          await tx.assistanceApplicationHistory.create({
            data: {
              applicationId: latestApp.id,
              fromStatus: 'AWAITING_APPROVALS',
              toStatus: applicationStatus,
              actorUserId: membership.userId,
              reason:
                applicationStatus === 'APPROVED'
                  ? `Approved by 2-of-3 committee quorum (${result.approvals} approvals, ${result.declines} rejections).`
                  : `Rejected by 2-of-3 committee quorum (${result.declines} rejections, ${result.approvals} approvals).`,
              version: finalVersion,
            },
          });
        }

        return tx.approvalRound.findUniqueOrThrow({ where: { id: round.id }, include });
      });
    },
    async invalidate(round, actorUserId, reason) {
      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "approval_rounds" WHERE "id" = ${round.id}::uuid FOR UPDATE`;
        const changed = await tx.approvalRound.updateMany({
          where: { id: round.id, status: 'OPEN' },
          data: { status: 'INVALIDATED', closedAt: new Date(), invalidationReason: reason },
        });
        if (!changed.count) return tx.approvalRound.findUniqueOrThrow({ where: { id: round.id }, include });
        const application = await tx.assistanceApplication.findUniqueOrThrow({
          where: { id: round.applicationId },
        });
        const version = application.version + 1;
        const appChanged = await tx.assistanceApplication.updateMany({
          where: { id: application.id, status: 'AWAITING_APPROVALS', version: application.version },
          data: { status: 'VERIFIED', version },
        });
        if (!appChanged.count) throw new Error('APPLICATION_CONCURRENT_CHANGE');
        await tx.assistanceApplicationHistory.create({
          data: {
            applicationId: application.id,
            fromStatus: 'AWAITING_APPROVALS',
            toStatus: 'VERIFIED',
            actorUserId,
            reason: `APPROVAL_INVALIDATED:${reason}`,
            version,
          },
        });
        return tx.approvalRound.findUniqueOrThrow({ where: { id: round.id }, include });
      });
    },
  };
}

export const approvalsRepository = createApprovalsRepository();
