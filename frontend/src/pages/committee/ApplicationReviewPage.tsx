import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, CheckCircle2, Clock, UserCheck, XCircle } from 'lucide-react';
import { approvalsApi } from '../../features/committeeApprovals/services/approvals.api';
import {
  CriterionEvidenceModal,
  type EvidenceModalCriterion,
  type StudentEvidenceData,
} from '../../features/committeeApprovals/components/CriterionEvidenceModal';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { getErrorMessage } from '../../services/errorMapper';

interface ApplicationHistoryEntry {
  fromStatus?: string | null;
  toStatus?: string;
  reason?: string | null;
  version?: number;
  createdAt?: string;
}

interface CommitteeApplication {
  id: string;
  reference: string;
  type: string;
  requestedAmount: string | number;
  requestedItems?: RequestedGoodsItem[];
  reason?: string;
  status: string;
  version: number;
  submittedAt?: string | null;
  student?: {
    fullName?: string;
    registrationNumber?: string;
    programme?: string;
  };
  semester?: {
    code: string;
    name?: string;
  };
  financialSnapshot: {
    outstandingBalance: string | number;
  };
  history: ApplicationHistoryEntry[];
}

interface ChecklistItem {
  criterionId: string;
  title: string;
  category: string;
  threshold?: string | null;
  description?: string | null;
  required: boolean;
  active: boolean;
  checked: boolean;
  notes?: string | null;
  checkedAt?: string | null;
  checkedBy?: { id: string; name: string } | null;
}

interface ApplicationChecklist {
  applicationId: string;
  locked: boolean;
  items: ChecklistItem[];
  summary: {
    total: number;
    checkedCount: number;
    mandatoryTotal: number;
    mandatoryChecked: number;
    allMandatoryMet: boolean;
  };
}

interface QuorumCriterionSnapshot {
  criterionId: string;
  title: string;
  category: string;
  threshold?: string | null;
  checked: boolean;
  notes?: string | null;
}

interface QuorumSeat {
  seat: 'CHAIRPERSON' | 'TREASURER' | 'SECRETARY';
  seatLabel: string;
  assigned: boolean;
  member: { id: string; name: string; email?: string } | null;
  status: 'APPROVE' | 'DECLINE' | 'PENDING';
  rationale: string | null;
  signedAt: string | null;
  criteriaEvaluated: QuorumCriterionSnapshot[];
  isCurrentUser: boolean;
}

export interface CommitteeQuorumData {
  applicationId: string;
  applicationStatus: string;
  threshold: number;
  totalSeats: number;
  approvals: number;
  declines: number;
  pendingVotes: number;
  outcome: 'APPROVED' | 'DECLINED' | 'OPEN';
  seats: QuorumSeat[];
  myMembership: { id: string; seat: string; status: string; eligible: boolean } | null;
  myDecision: {
    decision: 'APPROVE' | 'DECLINE';
    rationale: string;
    signedAt: string;
    criteriaEvaluated: QuorumCriterionSnapshot[];
  } | null;
  hasVoted: boolean;
  canVote: boolean;
  needsSeatActivation: boolean;
}

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  FEES_AND_FINANCE: 'Fees & finance',
  FAMILY_SUPPORT: 'Parent / guardian support',
  ACADEMIC_STATUS: 'Academic status',
  WELFARE: 'Student welfare',
  DOCUMENTATION: 'Supporting documents',
  GENERAL: 'General',
};

const formatCategory = (value: string) => {
  const trimmed = value.trim();
  return LEGACY_CATEGORY_LABELS[trimmed] ?? trimmed;
};

const formatDate = (iso?: string | null) => {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
};

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const SEAT_LABELS: Record<string, string> = {
  CHAIRPERSON: 'Committee member 1',
  TREASURER: 'Committee member 2',
  SECRETARY: 'Committee member 3',
};

export function ApplicationReviewPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const [application, setApplication] = useState<CommitteeApplication | null>(null);
  const [quorum, setQuorum] = useState<CommitteeQuorumData | null>(null);
  const [checklist, setChecklist] = useState<ApplicationChecklist | null>(null);
  const [evidence, setEvidence] = useState<StudentEvidenceData | null>(null);
  const [activeCriterionId, setActiveCriterionId] = useState<string | null>(null);
  const [draftChecked, setDraftChecked] = useState<Record<string, boolean>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [voteRationale, setVoteRationale] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const syncIndependentChecklist = useCallback(
    (nextChecklist: ApplicationChecklist | null, nextQuorum: CommitteeQuorumData | null) => {
      setChecklist(nextChecklist);
      if (!nextChecklist) {
        setDraftChecked({});
        setDraftNotes({});
        return;
      }
      // If the logged-in committee member has already voted, display their exact saved criteria snapshot;
      // otherwise start from an independent draft (or existing checklist only when read-only).
      const myCriteria = nextQuorum?.myDecision?.criteriaEvaluated ?? [];
      if (nextQuorum?.hasVoted && myCriteria.length > 0) {
        const checkedMap: Record<string, boolean> = {};
        const notesMap: Record<string, string> = {};
        for (const item of myCriteria) {
          checkedMap[item.criterionId] = Boolean(item.checked);
          notesMap[item.criterionId] = item.notes ?? '';
        }
        setDraftChecked(checkedMap);
        setDraftNotes(notesMap);
        return;
      }
      if (nextQuorum?.canVote) {
        setDraftChecked((current) => {
          const nextMap: Record<string, boolean> = {};
          for (const item of nextChecklist.items) {
            nextMap[item.criterionId] = Boolean(current[item.criterionId]);
          }
          return nextMap;
        });
        setDraftNotes((current) => {
          const nextMap: Record<string, string> = {};
          for (const item of nextChecklist.items) {
            nextMap[item.criterionId] = current[item.criterionId] ?? '';
          }
          return nextMap;
        });
        return;
      }
      const checkedMap: Record<string, boolean> = {};
      const notesMap: Record<string, string> = {};
      for (const item of nextChecklist.items) {
        checkedMap[item.criterionId] = Boolean(item.checked);
        notesMap[item.criterionId] = item.notes ?? '';
      }
      setDraftChecked(checkedMap);
      setDraftNotes(notesMap);
    },
    []
  );

  const load = useCallback(async () => {
    if (!applicationId) return;
    try {
      const [appRes, quorumRes, checklistRes, evidenceRes] = await Promise.all([
        approvalsApi.application(applicationId),
        approvalsApi.quorum(applicationId).catch(() => null),
        approvalsApi.eligibilityChecklist(applicationId).catch(() => null),
        approvalsApi.studentEvidence(applicationId).catch(() => null),
      ]);
      const typedApplication = appRes.application as CommitteeApplication;
      const typedQuorum = (quorumRes?.quorum ?? null) as CommitteeQuorumData | null;
      const typedChecklist = (checklistRes?.checklist ?? null) as ApplicationChecklist | null;
      setApplication(typedApplication);
      setQuorum(typedQuorum);
      syncIndependentChecklist(typedChecklist, typedQuorum);
      setEvidence((evidenceRes?.evidence ?? null) as StudentEvidenceData | null);
      setError(null);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to load committee case.'));
    }
  }, [applicationId, syncIndependentChecklist]);

  useEffect(() => {
    void load();
  }, [load]);

  const checklistStats = useMemo(() => {
    const items = checklist?.items ?? [];
    const activeItems = items.filter((item) => item.active);
    const total = activeItems.length;
    const checkedCount = activeItems.filter((item) => Boolean(draftChecked[item.criterionId])).length;
    const progressPct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;
    return { total, checkedCount, progressPct };
  }, [checklist, draftChecked]);

  const activeModalCriterion = useMemo<EvidenceModalCriterion | null>(() => {
    if (!activeCriterionId || !checklist) return null;
    const found = checklist.items.find((item) => item.criterionId === activeCriterionId);
    if (!found) return null;
    return {
      criterionId: found.criterionId,
      title: found.title,
      category: found.category,
      threshold: found.threshold,
      description: found.description,
      required: found.required,
      checked: Boolean(draftChecked[found.criterionId]),
      notes: draftNotes[found.criterionId] ?? '',
    };
  }, [activeCriterionId, checklist, draftChecked, draftNotes]);

  const studentApplications = useMemo(() => {
    const fromEvidence = evidence?.welfareAndHistory.priorApplications ?? [];
    if (fromEvidence.length > 0) return fromEvidence;
    if (!application) return [];
    return [
      {
        id: application.id,
        reference: application.reference,
        type: application.type,
        semesterCode: application.semester?.code ?? '—',
        requestedAmount: Number(application.requestedAmount ?? 0),
        requestedItems: application.requestedItems ?? [],
        status: application.status,
        disbursementStatus: null,
        disbursementAmount: null,
        createdAt: application.submittedAt ?? null,
      },
    ];
  }, [evidence, application]);

  const checklistReadOnly = Boolean(
    !quorum?.canVote || quorum?.hasVoted || quorum?.outcome !== 'OPEN'
  );

  const handleConfirmModalCriterion = (criterionId: string, nextChecked: boolean, notes: string) => {
    if (checklistReadOnly) {
      setActiveCriterionId(null);
      return;
    }
    setDraftChecked((prev) => ({ ...prev, [criterionId]: nextChecked }));
    setDraftNotes((prev) => ({ ...prev, [criterionId]: notes }));
    setActiveCriterionId(null);
  };

  const handleCastVote = async (decision: 'APPROVE' | 'DECLINE', event?: FormEvent) => {
    event?.preventDefault();
    if (!application || !quorum?.canVote) return;
    const trimmed = voteRationale.trim();
    if (trimmed.length < 5) {
      setError('Enter your independent decision rationale (at least 5 characters).');
      return;
    }
    setPending(true);
    setError(null);
    setStatusMessage(null);
    try {
      const criteriaChecks = (checklist?.items ?? [])
        .filter((item) => item.active)
        .map((item) => ({
          criterionId: item.criterionId,
          checked: Boolean(draftChecked[item.criterionId]),
          notes: draftNotes[item.criterionId]?.trim() ? draftNotes[item.criterionId].trim() : null,
        }));
      const res = (await approvalsApi.vote(application.id, {
        decision,
        rationale: trimmed,
        criteriaChecks,
      })) as { quorum?: CommitteeQuorumData };
      const nextQuorum = res?.quorum ?? null;
      setVoteRationale('');
      if (nextQuorum?.outcome === 'APPROVED') {
        setStatusMessage(
          `Approved by 2-of-3 committee quorum (${nextQuorum.approvals} approvals, ${nextQuorum.declines} rejections). Application is now approved.`
        );
      } else if (nextQuorum?.outcome === 'DECLINED') {
        setStatusMessage(
          `Rejected by 2-of-3 committee quorum (${nextQuorum.declines} rejections, ${nextQuorum.approvals} approvals). Application has been declined.`
        );
      } else {
        setStatusMessage(
          `Your independent ${decision === 'APPROVE' ? 'approval' : 'rejection'} vote has been recorded (${
            nextQuorum?.approvals ?? 0
          } approvals, ${nextQuorum?.declines ?? 0} rejections). Awaiting another committee member to reach 2-of-3 quorum.`
        );
      }
      await load();
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to record committee vote.'));
    } finally {
      setPending(false);
    }
  };

  const handleClaimSeat = async () => {
    setPending(true);
    setError(null);
    setStatusMessage(null);
    try {
      await approvalsApi.claimSeat();
      setStatusMessage('Committee seat activated. You can now review and cast your independent vote.');
      await load();
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not activate committee seat.'));
    } finally {
      setPending(false);
    }
  };

  if (!application) {
    return (
      <main className="portal-page committee-page committee-case-page">
        <Link to="/committee/review" className="committee-back-link">
          ← Back to review queue
        </Link>
        {!error && <p className="loading-state" role="status">Loading committee case…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </main>
    );
  }

  const checklistItems = checklist?.items ?? [];
  const liveFeeBalance =
    evidence?.fees.currentSemesterRecord?.outstandingBalance ??
    Number(application.financialSnapshot.outstandingBalance ?? 0);
  const seats = quorum?.seats ?? [];
  const isFinalized =
    quorum?.outcome === 'APPROVED' ||
    quorum?.outcome === 'DECLINED' ||
    ['APPROVED', 'DECLINED', 'REJECTED', 'FUNDED', 'DISBURSEMENT_PENDING', 'CANCELLED'].includes(
      application.status
    );

  return (
    <main className="portal-page committee-page committee-case-page">
      <header className="committee-case-header">
        <Link to="/committee/review" className="committee-back-link">
          ← Back to review queue
        </Link>

        <div className="committee-header-row">
          <div>
            <p className="section-kicker">CASE-{application.reference.slice(-8)}</p>
            <h1>
              {application.type === 'GOODS'
                ? 'Physical goods assistance request'
                : `${application.type} assistance request`}
            </h1>
          </div>
          <span className={`committee-status-pill committee-status-pill--${application.status.toLowerCase()}`}>
            {application.status.replaceAll('_', ' ')}
          </span>
        </div>
      </header>

      {statusMessage && <p className="committee-status-msg" role="status">{statusMessage}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      {/* CASE OVERVIEW STRIP */}
      <dl className="committee-meta-grid committee-meta-grid--full">
        <div>
          <dt>Student</dt>
          <dd>{application.student?.fullName ?? '—'}</dd>
        </div>
        <div>
          <dt>Registration no.</dt>
          <dd>{application.student?.registrationNumber ?? '—'}</dd>
        </div>
        <div>
          <dt>Programme</dt>
          <dd>{application.student?.programme ?? '—'}</dd>
        </div>
        <div>
          <dt>Semester</dt>
          <dd>{application.semester?.code ?? '—'}</dd>
        </div>
        <div>
          <dt>{application.type === 'GOODS' ? 'Requested physical goods' : 'Requested amount'}</dt>
          <dd>{formatApplicationRequest(application)}</dd>
        </div>
        <div className={liveFeeBalance > 0 ? 'is-accent' : undefined}>
          <dt>Pending fee balance</dt>
          <dd>KES {Number(liveFeeBalance).toLocaleString()}</dd>
        </div>
      </dl>

      {application.reason && (
        <section className="committee-statement-banner">
          <span className="committee-statement-banner__label">Student statement</span>
          <p>{application.reason}</p>
        </section>
      )}

      {/* 3-MEMBER INDEPENDENT COMMITTEE QUORUM PANEL */}
      {quorum && (
        <section className="committee-review-card committee-quorum-panel" aria-labelledby="quorum-heading">
          <div className="committee-quorum-head">
            <div>
              <span className="committee-step-kicker">2-of-3 committee quorum</span>
              <h2 id="quorum-heading">Independent committee member decisions</h2>
              <p className="committee-checklist-sub">
                Each of the 3 committee members reviews this student independently. 2 approvals approve the request; 2 rejections decline it.
              </p>
            </div>
            <div className="committee-quorum-tally">
              <span className="committee-quorum-chip is-approve">
                {quorum.approvals} / {quorum.threshold} Approved
              </span>
              <span className="committee-quorum-chip is-decline">
                {quorum.declines} / {quorum.threshold} Rejected
              </span>
              <span className="committee-quorum-chip is-pending">
                {quorum.pendingVotes} Pending
              </span>
            </div>
          </div>

          <div className="committee-quorum-seats">
            {seats.map((seat, index) => {
              const checkedCriteria = seat.criteriaEvaluated.filter((c) => c.checked);
              const seatTone =
                seat.status === 'APPROVE'
                  ? 'is-approved'
                  : seat.status === 'DECLINE'
                    ? 'is-declined'
                    : 'is-pending';
              const memberSlotLabel = `Committee member ${index + 1}`;
              return (
                <article
                  key={seat.seat}
                  className={`committee-quorum-seat ${seatTone}${seat.isCurrentUser ? ' is-me' : ''}`}
                >
                  <header className="committee-quorum-seat__head">
                    <div>
                      <span className="committee-quorum-seat__role">
                        {memberSlotLabel}
                        {seat.isCurrentUser ? ' (You)' : ''}
                      </span>
                      <strong className="committee-quorum-seat__name">
                        {seat.member?.name ?? (seat.assigned ? 'Assigned member' : 'Open committee seat')}
                      </strong>
                    </div>
                    <span className={`committee-quorum-badge ${seatTone}`}>
                      {seat.status === 'APPROVE' ? (
                        <>
                          <CheckCircle2 size={13} aria-hidden="true" /> Approved
                        </>
                      ) : seat.status === 'DECLINE' ? (
                        <>
                          <XCircle size={13} aria-hidden="true" /> Rejected
                        </>
                      ) : (
                        <>
                          <Clock size={13} aria-hidden="true" /> Pending
                        </>
                      )}
                    </span>
                  </header>

                  {seat.status !== 'PENDING' ? (
                    <div className="committee-quorum-seat__body">
                      {seat.rationale && <p className="committee-quorum-seat__note">&ldquo;{seat.rationale}&rdquo;</p>}
                      {checkedCriteria.length > 0 && (
                        <ul className="committee-quorum-seat__criteria">
                          {checkedCriteria.map((c) => (
                            <li key={c.criterionId}>
                              <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                              <span>{c.title}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {seat.signedAt && (
                        <small className="committee-quorum-seat__time">
                          Decided {formatDateTime(seat.signedAt)}
                        </small>
                      )}
                    </div>
                  ) : (
                    <p className="committee-quorum-seat__waiting">
                      {seat.assigned
                        ? 'Awaiting this member’s independent review and vote.'
                        : 'No committee member assigned to this seat yet.'}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* PRIMARY WORKSPACE: STEP 1 CHECKLIST FIRST -> STEP 2 INDEPENDENT VOTE */}
      <div className="committee-review-workspace">
        {/* STEP 1: ELIGIBILITY CRITERIA CHECKLIST */}
        <section
          className="committee-review-card committee-checklist-card"
          aria-labelledby="checklist-heading"
        >
          <div className="committee-step-kicker">Step 1 · Eligibility criteria</div>
          <div className="committee-checklist-head">
            <div>
              <h2 id="checklist-heading">Eligibility criteria checklist</h2>
              <p className="committee-checklist-sub">
                Guidance checklist — click any checkbox to inspect the student&rsquo;s live database record. Checked items are attached to your independent vote (not all boxes need to be checked).
              </p>
            </div>
            {checklistItems.length > 0 && (
              <span
                className={`committee-status-pill ${
                  checklistStats.checkedCount > 0 ? 'committee-status-pill--verified' : ''
                }`}
              >
                {checklistStats.checkedCount}/{checklistStats.total} checked
              </span>
            )}
          </div>

          {checklistItems.length > 0 && (
            <div className="committee-checklist-meter" aria-hidden="true">
              <span style={{ width: `${checklistStats.progressPct}%` }} />
            </div>
          )}

          {checklistItems.length === 0 ? (
            <p className="committee-checklist-empty">
              No eligibility criteria have been configured yet by the administrator. An administrator can define criteria and thresholds under <strong>Admin → Eligibility criteria</strong>.
            </p>
          ) : (
            <ul className="committee-checklist-list">
              {checklistItems.map((item) => {
                const isChecked = Boolean(draftChecked[item.criterionId]);
                const inputId = `criterion-check-${item.criterionId}`;
                const itemNote = draftNotes[item.criterionId] || '';
                return (
                  <li
                    key={item.criterionId}
                    className={`committee-checklist-item${isChecked ? ' is-checked' : ''}${
                      !item.active ? ' is-archived' : ''
                    }`}
                  >
                    <div className="committee-checklist-row">
                      <label htmlFor={inputId} className="committee-checklist-label">
                        <input
                          id={inputId}
                          type="checkbox"
                          checked={isChecked}
                          disabled={pending}
                          onChange={() => setActiveCriterionId(item.criterionId)}
                        />
                        <span className="committee-checklist-body">
                          <span className="committee-checklist-top">
                            <strong>{item.title}</strong>
                          </span>
                          <span className="committee-checklist-tags">
                            <span
                              className={`committee-req-tag ${item.required ? 'is-mandatory' : 'is-supporting'}`}
                            >
                              {item.required ? 'Key criterion' : 'Supporting'}
                            </span>
                            <span className="committee-cat-tag">{formatCategory(item.category)}</span>
                          </span>
                          {item.threshold && (
                            <span className="committee-checklist-threshold">Threshold: {item.threshold}</span>
                          )}
                          {item.description && (
                            <span className="committee-checklist-desc">{item.description}</span>
                          )}
                          {itemNote && (
                            <span className="committee-checklist-note">Your note: {itemNote}</span>
                          )}
                        </span>
                      </label>
                      <button
                        type="button"
                        className="committee-checklist-inspect-btn"
                        onClick={() => setActiveCriterionId(item.criterionId)}
                      >
                        View data
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* STEP 2: CAST YOUR INDEPENDENT COMMITTEE VOTE */}
        <aside className="committee-decision-rail" aria-label="Committee decision">
          {isFinalized ? (
            <section className="committee-review-card committee-decision-card">
              <div className="committee-step-kicker">Step 2 · Quorum complete</div>
              <h2>
                {quorum?.outcome === 'APPROVED' || application.status === 'APPROVED' || application.status === 'FUNDED'
                  ? 'Approved by committee quorum'
                  : 'Rejected by committee quorum'}
              </h2>
              <p className="committee-decision-lead">
                A final 2-of-3 committee decision has been reached for this application. No further votes can be cast.
              </p>
              <dl className="committee-outcome-list">
                <div>
                  <dt>Final status</dt>
                  <dd>
                    <span
                      className={`committee-status-pill committee-status-pill--${application.status.toLowerCase()}`}
                    >
                      {application.status.replaceAll('_', ' ')}
                    </span>
                  </dd>
                </div>
                {quorum && (
                  <div>
                    <dt>Final tally</dt>
                    <dd>
                      {quorum.approvals} approved · {quorum.declines} rejected
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Submitted</dt>
                  <dd>{formatDate(application.submittedAt)}</dd>
                </div>
              </dl>
            </section>
          ) : quorum?.hasVoted && quorum.myDecision ? (
            <section className="committee-review-card committee-decision-card">
              <div className="committee-step-kicker">Step 2 · Your vote recorded</div>
              <h2>Your independent decision is saved</h2>
              <p className="committee-decision-lead">
                You voted as{' '}
                <strong>{SEAT_LABELS[quorum.myMembership?.seat ?? ''] ?? quorum.myMembership?.seat}</strong>. Another committee member must independently review and vote to reach 2-of-3 quorum.
              </p>
              <dl className="committee-outcome-list">
                <div>
                  <dt>Your decision</dt>
                  <dd>
                    <span
                      className={`committee-status-pill ${
                        quorum.myDecision.decision === 'APPROVE'
                          ? 'committee-status-pill--approved'
                          : 'committee-status-pill--declined'
                      }`}
                    >
                      {quorum.myDecision.decision === 'APPROVE' ? 'Approved' : 'Rejected'}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Your rationale</dt>
                  <dd>{quorum.myDecision.rationale}</dd>
                </div>
                <div>
                  <dt>Recorded</dt>
                  <dd>{formatDateTime(quorum.myDecision.signedAt)}</dd>
                </div>
              </dl>
            </section>
          ) : quorum?.needsSeatActivation ? (
            <section className="committee-review-card committee-decision-card">
              <div className="committee-step-kicker">Step 2 · Committee seat required</div>
              <h2>Activate your committee seat</h2>
              <p className="committee-decision-lead">
                An active committee reviewer seat is required to cast your independent 2-of-3 vote on this application.
              </p>
              <button
                type="button"
                className="primary-button"
                disabled={pending}
                onClick={() => void handleClaimSeat()}
              >
                {pending ? 'Activating…' : 'Activate signatory seat'}
              </button>
            </section>
          ) : quorum?.canVote ? (
            <section className="committee-review-card committee-decision-card">
              <div className="committee-step-kicker">Step 2 · Independent committee vote</div>
              <h2>Committee eligibility decision</h2>
              <p className="committee-decision-lead">
                Review the student&rsquo;s live records using the checklist, then record your independent Approve or Reject decision. Two matching member votes finalize the outcome.
              </p>

              <div className="committee-voter-badge">
                <UserCheck size={15} aria-hidden="true" />
                <span>
                  Voting as{' '}
                  <strong>{SEAT_LABELS[quorum.myMembership?.seat ?? ''] ?? quorum.myMembership?.seat}</strong>
                  {checklistStats.total > 0
                    ? ` · ${checklistStats.checkedCount}/${checklistStats.total} criteria checked`
                    : ''}
                </span>
              </div>

              <form onSubmit={(event) => void handleCastVote('APPROVE', event)}>
                <label className="committee-decision-field">
                  <span>Your decision rationale</span>
                  <textarea
                    rows={4}
                    minLength={5}
                    value={voteRationale}
                    onChange={(event) => setVoteRationale(event.target.value)}
                    placeholder="Explain what influenced your independent Approve or Reject vote (minimum 5 characters)…"
                    required
                  />
                </label>
                <div className="committee-decision-actions">
                  <button type="submit" className="primary-button" disabled={pending}>
                    {pending ? 'Recording…' : 'Approve application'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button committee-reject-btn"
                    disabled={pending}
                    onClick={() => void handleCastVote('DECLINE')}
                  >
                    Reject application
                  </button>
                </div>
              </form>
            </section>
          ) : (
            <section className="committee-review-card committee-decision-card">
              <div className="committee-step-kicker">Step 2 · Read-only view</div>
              <h2>Committee voting in progress</h2>
              <p className="committee-decision-lead">
                {quorum?.myMembership && !quorum.myMembership.eligible
                  ? 'Your committee seat requires an active, verified account with two-factor authentication enabled before you can cast a vote.'
                  : 'Only active committee reviewers can cast independent votes on this application.'}
              </p>
            </section>
          )}
        </aside>
      </div>

      {/* BOTTOM SECTION: STUDENT APPLICATION HISTORY & CASE TIMELINE */}
      <section className="committee-review-card committee-history-section" aria-labelledby="student-history-heading">
        <div className="committee-section__header">
          <div>
            <h2 id="student-history-heading">Student application history</h2>
            <p className="committee-checklist-sub">
              All assistance applications submitted by {application.student?.fullName ?? 'this student'}
              {application.student?.registrationNumber ? ` (${application.student.registrationNumber})` : ''}.
            </p>
          </div>
          <span className="committee-status-pill">
            {studentApplications.length}{' '}
            {studentApplications.length === 1 ? 'application' : 'applications'}
          </span>
        </div>

        <div className="table-wrap committee-history-table-wrap">
          <table className="committee-history-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Type</th>
                <th>Semester</th>
                <th>Requested</th>
                <th>Status</th>
                <th>Disbursement</th>
                <th>Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {studentApplications.map((item) => {
                const isCurrent = item.id === application.id;
                return (
                  <tr key={item.id} className={isCurrent ? 'is-current' : undefined}>
                    <td>
                      <strong>{item.reference}</strong>
                      {isCurrent && <span className="committee-current-badge">Current</span>}
                    </td>
                    <td>{formatSupportType(item.type)}</td>
                    <td>{item.semesterCode}</td>
                    <td>{formatApplicationRequest(item)}</td>
                    <td>
                      <span
                        className={`committee-status-pill committee-status-pill--${item.status.toLowerCase()}`}
                      >
                        {item.status.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td>
                      {item.disbursementStatus
                        ? `${item.disbursementStatus.replaceAll('_', ' ')}${
                            item.disbursementAmount
                              ? ` · KES ${Number(item.disbursementAmount).toLocaleString()}`
                              : ''
                          }`
                        : '—'}
                    </td>
                    <td>{formatDate(item.createdAt)}</td>
                    <td>
                      {isCurrent ? (
                        <span className="committee-viewing-label">Viewing</span>
                      ) : (
                        <Link className="committee-history-link" to={`/committee/review/${item.id}`}>
                          Open case
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {application.history?.length > 0 && (
          <div className="committee-case-log">
            <h3>Current case timeline</h3>
            <ul className="committee-timeline">
              {application.history.map((entry, index) => (
                <li key={`${entry.version ?? index}-${entry.toStatus ?? index}`}>
                  <span>
                    <strong>{(entry.toStatus ?? 'UPDATED').replaceAll('_', ' ')}</strong>
                    {entry.reason ? ` — ${entry.reason}` : ''}
                  </span>
                  {entry.createdAt && <small>{formatDateTime(entry.createdAt)}</small>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <CriterionEvidenceModal
        criterion={activeModalCriterion}
        evidence={evidence}
        locked={checklistReadOnly}
        saving={pending}
        onClose={() => setActiveCriterionId(null)}
        onConfirm={handleConfirmModalCriterion}
      />
    </main>
  );
}
