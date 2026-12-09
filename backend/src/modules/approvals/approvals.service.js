'use strict';

import { PERMISSIONS } from '../../constants/permissions.js';
import { AppError } from '../../errors/AppError.js';
import { AuthorizationError } from '../../errors/AuthorizationError.js';
import { ConflictError } from '../../errors/ConflictError.js';
import { ERROR_CODES } from '../../errors/errorCodes.js';
import { approvalEvidenceChanged } from './approvalInvalidation.service.js';
import { createApprovalDigest } from './approvalDigest.service.js';
import { toApprovalRound } from './approvals.mapper.js';
import {
  assertCanDecide,
  assertCanOpenApproval,
  assertCanReadApprovals,
  hasStaffApprovalRead,
} from './approvals.policy.js';
import { approvalsRepository } from './approvals.repository.js';

const COMMITTEE_SEATS = [
  { seat: 'CHAIRPERSON', label: 'Committee member 1' },
  { seat: 'TREASURER', label: 'Committee member 2' },
  { seat: 'SECRETARY', label: 'Committee member 3' },
];

const REVIEWABLE_STATUSES = new Set(['SUBMITTED', 'MANUAL_REVIEW', 'VERIFIED', 'AWAITING_APPROVALS']);

const missing = (message) =>
  new AppError({ message, code: ERROR_CODES.APPLICATION_NOT_FOUND, statusCode: 404 });

function translate(error) {
  if (error.code === 'P2002') {
    throw new ConflictError('This signatory has already recorded a decision in the approval round.', {
      code: ERROR_CODES.APPROVAL_DUPLICATE,
    });
  }
  if (error.message === 'ROUND_CLOSED') throw new ConflictError('The approval round is already closed.');
  if (error.message === 'APPLICATION_CONCURRENT_CHANGE') {
    throw new ConflictError('The application changed concurrently.');
  }
  throw error;
}

function isEligibleMember(membership, now) {
  return Boolean(
    membership &&
      membership.status === 'ACTIVE' &&
      membership.termStartsAt <= now &&
      membership.termEndsAt > now &&
      membership.user?.status === 'ACTIVE' &&
      membership.user?.emailVerified &&
      membership.user?.twoFactorEnabled
  );
}

export function createApprovalsService(repository = approvalsRepository) {
  async function buildQuorumSummary(auth, applicationId) {
    const context = await repository.applicationContext(applicationId);
    if (!context) throw missing('Application not found.');

    const isStaffView = hasStaffApprovalRead(auth);
    const isOwningStudent = Boolean(auth?.user?.id && context.student?.userId === auth.user.id);
    if (!isStaffView && !isOwningStudent) {
      throw new AuthorizationError();
    }

    const now = new Date();
    const [activeSeats, rounds, myMembership] = await Promise.all([
      repository.activeCommitteeSeats(now),
      repository.list(applicationId),
      isStaffView && auth?.user?.id ? repository.currentMembership(auth.user.id) : Promise.resolve(null),
    ]);

    const currentRound = rounds.find((item) => item.status === 'OPEN') ?? rounds[0] ?? null;
    const mappedRound = currentRound ? toApprovalRound(currentRound) : null;

    const activeBySeat = new Map(activeSeats.map((m) => [m.seat, m]));
    const decisionBySeat = new Map((mappedRound?.decisions ?? []).map((d) => [d.seat, d]));

    const seats = COMMITTEE_SEATS.map(({ seat, label }) => {
      const assignedSeat = activeBySeat.get(seat) ?? null;
      const decision = decisionBySeat.get(seat) ?? null;
      const memberInfo = decision?.member ?? assignedSeat?.user ?? null;

      return {
        seat,
        seatLabel: label,
        assigned: Boolean(assignedSeat || decision),
        member:
          isStaffView && memberInfo
            ? { id: memberInfo.id, name: memberInfo.name, email: memberInfo.email }
            : null,
        status: decision ? decision.decision : 'PENDING',
        rationale: decision?.rationale ?? null,
        signedAt: decision?.signedAt ? new Date(decision.signedAt).toISOString() : null,
        criteriaEvaluated: decision?.criteriaEvaluated ?? [],
        isCurrentUser: Boolean(isStaffView && myMembership && myMembership.seat === seat),
      };
    });

    const approvals = mappedRound?.approvals ?? 0;
    const declines = mappedRound?.declines ?? 0;
    const threshold = mappedRound?.threshold ?? 2;
    const totalSeats = COMMITTEE_SEATS.length;
    const myDecision =
      isStaffView && myMembership
        ? (mappedRound?.decisions ?? []).find((d) => d.membershipId === myMembership.id) ?? null
        : null;

    const applicationReviewable = REVIEWABLE_STATUSES.has(context.status);
    const roundOpenOrUnstarted = !mappedRound || mappedRound.status === 'OPEN' || mappedRound.status === 'INVALIDATED';
    const hasApprovePerm = Boolean(auth?.permissions?.includes(PERMISSIONS.APPLICATION_APPROVE));
    const eligible = isEligibleMember(myMembership, now);

    let outcome = 'OPEN';
    if (mappedRound?.status === 'APPROVED' || ['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(context.status)) {
      outcome = 'APPROVED';
    } else if (mappedRound?.status === 'DECLINED' || ['DECLINED', 'REJECTED'].includes(context.status)) {
      outcome = 'DECLINED';
    }

    return {
      applicationId: context.id,
      applicationStatus: context.status,
      threshold,
      totalSeats,
      approvals,
      declines,
      pendingVotes: Math.max(0, totalSeats - (approvals + declines)),
      outcome,
      round: mappedRound,
      seats,
      myMembership:
        isStaffView && myMembership
          ? { id: myMembership.id, seat: myMembership.seat, status: myMembership.status, eligible }
          : null,
      myDecision: myDecision
        ? {
            decision: myDecision.decision,
            rationale: myDecision.rationale,
            signedAt: myDecision.signedAt,
            criteriaEvaluated: myDecision.criteriaEvaluated,
          }
        : null,
      hasVoted: Boolean(myDecision),
      canVote: Boolean(isStaffView && hasApprovePerm && eligible && applicationReviewable && roundOpenOrUnstarted && !myDecision),
      needsSeatActivation: Boolean(
        isStaffView && hasApprovePerm && !myMembership && activeSeats.length < totalSeats && applicationReviewable
      ),
    };
  }

  return {
    async open(auth, applicationId, input) {
      assertCanOpenApproval(auth);
      const context = await repository.applicationContext(applicationId);
      if (!context) throw missing('Application not found.');
      if (context.status !== 'VERIFIED') {
        throw new ConflictError('Only verified applications can enter committee approval.');
      }
      try {
        return toApprovalRound(
          await repository.open(context, createApprovalDigest(context), auth.user.id, input.reason)
        );
      } catch (error) {
        return translate(error);
      }
    },
    async decide(auth, roundId, input) {
      assertCanDecide(auth);
      const round = await repository.findRound(roundId);
      if (!round) throw missing('Approval round not found.');
      if (round.status !== 'OPEN') throw new ConflictError('The approval round is already closed.');
      const [context, membership] = await Promise.all([
        repository.applicationContext(round.applicationId),
        repository.currentMembership(auth.user.id),
      ]);
      if (!context) throw missing('Application not found.');
      if (approvalEvidenceChanged(round, context)) {
        await repository.invalidate(round, auth.user.id, 'MATERIAL_APPLICATION_OR_VETTING_EVIDENCE_CHANGED');
        throw new ConflictError('Approval evidence changed; the round was invalidated and must be reopened.', {
          code: ERROR_CODES.APPROVAL_CONFLICT,
        });
      }
      const now = new Date();
      const [signedConflict, ineligibleSignature] = await Promise.all([
        repository.blockingSignedConflict(round.id, round.applicationId),
        repository.ineligibleSignedDecision(round.id, now),
      ]);
      if (signedConflict || ineligibleSignature) {
        const reason = signedConflict ? 'SIGNATORY_CONFLICT_DISCOVERED' : 'SIGNATORY_BECAME_INELIGIBLE';
        await repository.invalidate(round, auth.user.id, reason);
        throw new ConflictError(
          'A previously recorded signature is no longer eligible; the round was invalidated.',
          { code: ERROR_CODES.APPROVAL_CONFLICT }
        );
      }
      if (!isEligibleMember(membership, now)) {
        throw new ConflictError('Only a current eligible committee signatory can decide.');
      }
      const conflict = await repository.conflict(membership.id, round.applicationId);
      if (conflict && conflict.status !== 'DISMISSED') {
        throw new ConflictError(
          'The signatory is excluded by an unresolved or confirmed conflict of interest.',
          { code: ERROR_CODES.APPROVAL_CONFLICT }
        );
      }
      try {
        return toApprovalRound(await repository.addDecision(round, membership, input));
      } catch (error) {
        return translate(error);
      }
    },
    async quorum(auth, applicationId) {
      return buildQuorumSummary(auth, applicationId);
    },
    async castMemberVote(auth, applicationId, input) {
      assertCanDecide(auth);
      const [context, membership] = await Promise.all([
        repository.applicationContext(applicationId),
        repository.currentMembership(auth.user.id),
      ]);
      if (!context) throw missing('Application not found.');
      if (!REVIEWABLE_STATUSES.has(context.status)) {
        throw new ConflictError('A final committee decision has already been reached for this application.');
      }
      const now = new Date();
      if (!isEligibleMember(membership, now)) {
        throw new ConflictError(
          'An active, verified committee signatory seat with two-factor authentication enabled is required to vote.'
        );
      }
      const conflict = await repository.conflict(membership.id, applicationId);
      if (conflict && conflict.status !== 'DISMISSED') {
        throw new ConflictError(
          'You are excluded from voting on this application due to a recorded conflict of interest.',
          { code: ERROR_CODES.APPROVAL_CONFLICT }
        );
      }

      // Build self-contained criteria snapshot for this member's independent vote
      let criteriaSnapshot = [];
      if (Array.isArray(input.criteriaChecks) && input.criteriaChecks.length > 0) {
        const ids = [...new Set(input.criteriaChecks.map((c) => c.criterionId))];
        const criteriaRows = await repository.findCriteriaByIds(ids);
        const byId = new Map(criteriaRows.map((c) => [c.id, c]));
        criteriaSnapshot = input.criteriaChecks
          .filter((entry) => byId.has(entry.criterionId))
          .map((entry) => {
            const meta = byId.get(entry.criterionId);
            return {
              criterionId: meta.id,
              title: meta.title,
              category: meta.category,
              threshold: meta.threshold ?? null,
              checked: Boolean(entry.checked),
              notes: entry.notes?.trim() ? entry.notes.trim() : null,
            };
          });
      }

      try {
        await repository.castMemberVote(applicationId, createApprovalDigest(context), membership, {
          decision: input.decision,
          rationale: input.rationale,
          criteriaSnapshot,
        });
      } catch (error) {
        return translate(error);
      }
      return buildQuorumSummary(auth, applicationId);
    },
    async get(auth, roundId) {
      assertCanReadApprovals(auth);
      const round = await repository.findRound(roundId);
      if (!round) throw missing('Approval round not found.');
      return toApprovalRound(round);
    },
    async list(auth, applicationId) {
      assertCanReadApprovals(auth);
      return (await repository.list(applicationId)).map(toApprovalRound);
    },
  };
}

export const approvalsService = createApprovalsService();
