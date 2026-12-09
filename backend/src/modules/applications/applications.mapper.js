const COMMITTEE_SEATS = [
  { seat: 'CHAIRPERSON', seatLabel: 'Committee member 1' },
  { seat: 'TREASURER', seatLabel: 'Committee member 2' },
  { seat: 'SECRETARY', seatLabel: 'Committee member 3' },
];

export function toApplication(application) {
  const latestRound = application.approvalRounds?.[0] ?? null;
  const roundDecisions = latestRound?.decisions ?? [];
  const decisionBySeat = new Map(roundDecisions.map((d) => [d.membership?.seat, d]));
  const approvals = roundDecisions.filter((d) => d.decision === 'APPROVE').length;
  const declines = roundDecisions.filter((d) => d.decision === 'DECLINE').length;
  const threshold = latestRound?.threshold ?? 2;

  let outcome = 'OPEN';
  if (
    latestRound?.status === 'APPROVED' ||
    ['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(application.status)
  ) {
    outcome = 'APPROVED';
  } else if (
    latestRound?.status === 'DECLINED' ||
    ['DECLINED', 'REJECTED'].includes(application.status)
  ) {
    outcome = 'DECLINED';
  }

  const seats = COMMITTEE_SEATS.map(({ seat, seatLabel }) => {
    const decision = decisionBySeat.get(seat) ?? null;
    return {
      seat,
      seatLabel,
      status: decision ? decision.decision : 'PENDING',
      rationale: decision?.rationale ?? null,
      signedAt: decision?.signedAt ? new Date(decision.signedAt).toISOString() : null,
      criteriaEvaluated: Array.isArray(decision?.criteriaSnapshot) ? decision.criteriaSnapshot : [],
    };
  });

  const checkedCriteria = [...(application.eligibilityChecks ?? [])]
    .filter((item) => item.checked)
    .sort((a, b) => (a.criterion?.displayOrder ?? 0) - (b.criterion?.displayOrder ?? 0))
    .map((item) => ({
      criterionId: item.criterionId,
      title: item.criterion?.title ?? 'Criterion',
      category: item.criterion?.category ?? 'GENERAL',
      notes: item.notes ?? null,
    }));

  return Object.freeze({
    id: application.id,
    reference: application.reference,
    type: application.type,
    requestedAmount: application.requestedAmount.toString(),
    requestedItems: Array.isArray(application.requestedItems) ? application.requestedItems : [],
    currency: application.currency,
    reason: application.reason,
    status: application.status,
    version: application.version,
    student: {
      id: application.student.id,
      registrationNumber: application.student.registrationNumber,
      fullName: application.student.fullName,
      programme: application.student.programme,
    },
    semester: {
      id: application.semester.id,
      code: application.semester.code,
      name: application.semester.name,
      academicYear: application.semester.academicYear,
    },
    financialSnapshot: {
      financialRecordId: application.financialRecordId,
      outstandingBalance: application.outstandingBalanceSnapshot.toString(),
      capturedAt: application.financialSnapshotAt,
    },
    submittedAt: application.submittedAt,
    cancelledAt: application.cancelledAt,
    completedAt: application.completedAt,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
    history: application.history.map((entry) => ({
      fromStatus: entry.fromStatus,
      toStatus: entry.toStatus,
      reason: entry.reason,
      version: entry.version,
      createdAt: entry.createdAt,
    })),
    committeeQuorum: {
      threshold,
      totalSeats: 3,
      approvals,
      declines,
      pendingVotes: Math.max(0, 3 - (approvals + declines)),
      outcome,
      seats,
      checkedCriteria,
    },
  });
}
