'use strict';

export function toApprovalRound(round) {
  const approvals = round.decisions.filter(({ decision }) => decision === 'APPROVE').length;
  const declines = round.decisions.filter(({ decision }) => decision === 'DECLINE').length;
  return Object.freeze({
    id: round.id,
    applicationId: round.applicationId,
    applicationReference: round.application?.reference,
    sequence: round.sequence,
    applicationVersion: round.applicationVersion,
    evidenceDigest: round.evidenceDigest,
    threshold: round.threshold,
    status: round.status,
    approvals,
    declines,
    openedAt: round.openedAt,
    closedAt: round.closedAt,
    invalidationReason: round.invalidationReason,
    decisions: round.decisions.map((item) => ({
      id: item.id,
      membershipId: item.membershipId,
      seat: item.membership.seat,
      member: item.membership.user,
      decision: item.decision,
      digest: item.digest,
      rationale: item.rationale,
      criteriaEvaluated: Array.isArray(item.criteriaSnapshot) ? item.criteriaSnapshot : [],
      signedAt: item.signedAt,
    })),
  });
}
