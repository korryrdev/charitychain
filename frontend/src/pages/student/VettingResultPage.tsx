import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, CheckCircle2, Circle, ClipboardCheck, Clock, XCircle } from 'lucide-react';
import { applicationsApi } from '../../features/assistanceApplications/services/applications.api';
import {
  formatApplicationRequest,
  formatSupportType,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { vettingApi } from '../../features/studentVetting/services/vetting.api';
import { getErrorMessage } from '../../services/errorMapper';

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

interface StudentQuorumSeat {
  seat: 'CHAIRPERSON' | 'TREASURER' | 'SECRETARY';
  seatLabel: string;
  assigned: boolean;
  status: 'APPROVE' | 'DECLINE' | 'PENDING';
  rationale: string | null;
  signedAt: string | null;
  criteriaEvaluated: Array<{
    criterionId: string;
    title: string;
    category: string;
    checked: boolean;
    notes?: string | null;
  }>;
}

interface StudentQuorum {
  applicationId: string;
  applicationStatus: string;
  threshold: number;
  totalSeats: number;
  approvals: number;
  declines: number;
  pendingVotes: number;
  outcome: 'APPROVED' | 'DECLINED' | 'OPEN';
  seats: StudentQuorumSeat[];
}

interface HistoryEntry {
  toStatus?: string;
  reason?: string | null;
  version?: number;
  createdAt?: string;
}

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  FEES_AND_FINANCE: 'Fees & finance',
  FAMILY_SUPPORT: 'Parent / guardian support',
  ACADEMIC_STATUS: 'Academic status',
  WELFARE: 'Student welfare',
  DOCUMENTATION: 'Supporting documents',
  GENERAL: 'General',
};

const formatCategory = (value: string) => LEGACY_CATEGORY_LABELS[value.trim()] ?? value.trim();

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const STATUS_DESCRIPTIONS: Record<string, string> = {
  DRAFT: 'This application is still a draft and has not yet been submitted for committee review.',
  SUBMITTED:
    'Your application is in the 2-of-3 committee review queue. Three committee seats independently review your institutional records and eligibility criteria.',
  MANUAL_REVIEW:
    'Your application is under independent review by the 3-member committee.',
  VERIFIED:
    'Your application has passed initial check and is open for independent 2-of-3 committee votes.',
  AWAITING_APPROVALS:
    'Committee review is underway. At least 2 of the 3 committee seats must independently agree to approve or reject your request.',
  APPROVED: 'Your application was approved by a 2-of-3 committee quorum and queued for disbursement.',
  DISBURSEMENT_PENDING: 'Your approved application is currently being processed for disbursement.',
  FUNDED: 'Funding for your approved application has been disbursed.',
  REJECTED: 'Your application was not approved during committee review.',
  DECLINED: 'Your application was rejected by a 2-of-3 committee quorum.',
  CANCELLED: 'This application was cancelled.',
};

const COMMITTEE_DECISION_STATUSES = new Set([
  'VERIFIED',
  'AWAITING_APPROVALS',
  'APPROVED',
  'DISBURSEMENT_PENDING',
  'FUNDED',
  'REJECTED',
  'DECLINED',
]);

export function VettingResultPage() {
  const { applicationId } = useParams();
  const [application, setApplication] = useState<Record<string, any> | null>(null);
  const [checklist, setChecklist] = useState<ApplicationChecklist | null>(null);
  const [quorum, setQuorum] = useState<StudentQuorum | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!applicationId) return;
    Promise.all([
      applicationsApi.get(applicationId),
      vettingApi.checklist(applicationId).catch(() => null),
      vettingApi.quorum(applicationId).catch(() => null),
    ])
      .then(([appRes, checklistRes, quorumRes]) => {
        setApplication(appRes.application ?? null);
        setChecklist((checklistRes?.checklist ?? null) as ApplicationChecklist | null);
        setQuorum((quorumRes?.quorum ?? null) as StudentQuorum | null);
        setError(null);
      })
      .catch((cause: unknown) =>
        setError(getErrorMessage(cause, 'Unable to load committee assessment details.'))
      );
  }, [applicationId]);

  if (!applicationId) {
    return (
      <main className="portal-page">
        <p className="form-error" role="alert">
          Application identifier is missing.
        </p>
      </main>
    );
  }
  if (error) {
    return (
      <main className="portal-page">
        <p className="form-error" role="alert">
          {error}
        </p>
      </main>
    );
  }
  if (!application) {
    return (
      <main className="portal-page">
        <p className="loading-state">Loading committee assessment…</p>
      </main>
    );
  }

  const statusCode = String(application.status ?? 'SUBMITTED');
  const statusLabel = statusCode.replaceAll('_', ' ');
  const history = (application.history ?? []) as HistoryEntry[];
  const committeeHistory = history.filter(
    (entry) => entry.toStatus && COMMITTEE_DECISION_STATUSES.has(entry.toStatus)
  );
  const latestDecision = committeeHistory.length
    ? committeeHistory[committeeHistory.length - 1]
    : null;
  const items = checklist?.items ?? [];
  const checkedCount = checklist?.summary?.checkedCount ?? items.filter((item) => item.checked).length;
  const totalCount = checklist?.summary?.total ?? items.length;
  const seats = quorum?.seats ?? [];
  const votesCast = (quorum?.approvals ?? 0) + (quorum?.declines ?? 0);
  const isReviewed = COMMITTEE_DECISION_STATUSES.has(statusCode) || checkedCount > 0 || votesCast > 0;

  return (
    <main className="portal-page vetting-result-page">
      <p className="section-kicker">Committee assessment · {application.reference}</p>
      <h1>How your request was assessed.</h1>

      <section className="application-summary" aria-label="Assessment summary">
        <div>
          <span>Current status</span>
          <strong>{statusLabel}</strong>
          <small>{application.semester?.name ?? application.semester?.code ?? 'Active semester'}</small>
        </div>
        <div>
          <span>2-of-3 Committee quorum</span>
          <strong>
            {quorum
              ? `${quorum.approvals} approved · ${quorum.declines} rejected`
              : totalCount > 0
                ? `${checkedCount} of ${totalCount} criteria`
                : 'Pending'}
          </strong>
          <small>
            {quorum?.outcome === 'APPROVED'
              ? 'Approved by 2-of-3 majority'
              : quorum?.outcome === 'DECLINED'
                ? 'Rejected by 2-of-3 majority'
                : 'Requires 2 matching committee votes'}
          </small>
        </div>
        <div>
          <span>{application.type === 'GOODS' ? 'Requested physical goods' : 'Requested assistance'}</span>
          <strong>{formatApplicationRequest(application)}</strong>
          <small>{formatSupportType(application.type, 'support')}</small>
        </div>
      </section>

      <section className="student-assessment-card">
        <div className="student-assessment-card__head">
          <span className="student-assessment-icon" aria-hidden="true">
            {isReviewed ? <ClipboardCheck size={20} /> : <Clock size={20} />}
          </span>
          <div>
            <h2>{isReviewed ? `Committee status: ${statusLabel}` : 'Awaiting committee review'}</h2>
            <p>
              {STATUS_DESCRIPTIONS[statusCode] ??
                `Your request is currently ${statusLabel}. All eligibility decisions require an independent 2-of-3 committee quorum based on your verified university records.`}
            </p>
          </div>
        </div>

        {latestDecision?.reason && (
          <div className="student-assessment-note">
            <span>Latest committee status note</span>
            <p>{latestDecision.reason}</p>
            {latestDecision.createdAt && <small>{formatDateTime(latestDecision.createdAt)}</small>}
          </div>
        )}
      </section>

      {/* ALL 3 COMMITTEE SEATS & INDEPENDENT DECISIONS (ANONYMIZED BY SEAT) */}
      {seats.length > 0 && (
        <section className="student-quorum-section" aria-labelledby="student-quorum-heading">
          <div className="student-assessment-checklist__head">
            <h2 id="student-quorum-heading">Independent 3-member committee votes</h2>
            <p className="muted">
              Each committee seat reviews your request independently to prevent bias. Two matching votes determine the final decision.
            </p>
          </div>
          <div className="student-quorum-grid">
            {seats.map((seat, index) => {
              const checkedCriteria = seat.criteriaEvaluated.filter((c) => c.checked);
              const tone =
                seat.status === 'APPROVE'
                  ? 'is-approved'
                  : seat.status === 'DECLINE'
                    ? 'is-declined'
                    : 'is-pending';
              return (
                <article key={seat.seat} className={`student-quorum-card ${tone}`}>
                  <header className="student-quorum-card__head">
                    <strong>Committee member {index + 1}</strong>
                    <span className={`student-quorum-badge ${tone}`}>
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
                          <Clock size={13} aria-hidden="true" /> Pending review
                        </>
                      )}
                    </span>
                  </header>

                  {seat.status !== 'PENDING' ? (
                    <div className="student-quorum-card__body">
                      {seat.rationale && <p className="student-quorum-card__note">&ldquo;{seat.rationale}&rdquo;</p>}
                      {checkedCriteria.length > 0 && (
                        <ul className="student-quorum-card__criteria">
                          {checkedCriteria.map((c) => (
                            <li key={c.criterionId}>
                              <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                              <span>{c.title}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {seat.signedAt && (
                        <small className="student-assessment-item__date">
                          Recorded {formatDateTime(seat.signedAt)}
                        </small>
                      )}
                    </div>
                  ) : (
                    <p className="student-quorum-card__waiting">
                      This committee seat has not recorded a decision yet.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="student-assessment-checklist" aria-labelledby="student-criteria-heading">
        <div className="student-assessment-checklist__head">
          <div>
            <h2 id="student-criteria-heading">Committee eligibility checklist</h2>
            <p className="muted">
              The committee uses these criteria as guidance while reviewing your live university fee, guardian, and academic records. Not every criterion applies to every student.
            </p>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="muted">No eligibility criteria have been published yet.</p>
        ) : (
          <ul className="student-assessment-list">
            {items.map((item) => (
              <li
                key={item.criterionId}
                className={`student-assessment-item${item.checked ? ' is-checked' : ''}`}
              >
                <span className="student-assessment-item__icon" aria-hidden="true">
                  {item.checked ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                </span>
                <div className="student-assessment-item__body">
                  <div className="student-assessment-item__top">
                    <strong>{item.title}</strong>
                    <span className={`student-assessment-pill${item.checked ? ' is-checked' : ''}`}>
                      {item.checked ? 'Confirmed by committee' : isReviewed ? 'Not marked' : 'Pending review'}
                    </span>
                  </div>
                  <div className="student-assessment-item__meta">
                    <span>{formatCategory(item.category)}</span>
                    {item.threshold && <span>Threshold: {item.threshold}</span>}
                  </div>
                  {item.description && (
                    <p className="student-assessment-item__desc">{item.description}</p>
                  )}
                  {item.notes && (
                    <p className="student-assessment-item__note">Committee note: {item.notes}</p>
                  )}
                  {item.checked && item.checkedAt && (
                    <small className="student-assessment-item__date">
                      Reviewed on {formatDateTime(item.checkedAt)}
                    </small>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="student-assessment-actions">
        <Link className="secondary-button" to={`/student/applications/${application.id}`}>
          Back to application timeline
        </Link>
        {['REJECTED', 'DECLINED'].includes(statusCode) && (
          <Link className="primary-button" to="/student/appeals">
            Request a review or report a discrepancy
          </Link>
        )}
      </div>
    </main>
  );
}
