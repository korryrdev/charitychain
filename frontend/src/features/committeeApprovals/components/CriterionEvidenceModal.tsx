import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../assistanceApplications/utils/formatRequestedGoods';

export interface StudentEvidenceData {
  application: {
    id: string;
    reference: string;
    type: string;
    requestedAmount: number;
    requestedItems?: RequestedGoodsItem[];
    currency: string;
    reason: string;
    status: string;
    outstandingBalanceSnapshot: number;
    submittedAt: string | null;
    semester: {
      code: string;
      name: string;
      academicYear: string;
      feeDueAt: string | null;
    };
  };
  student: {
    id: string;
    registrationNumber: string;
    fullName: string;
    programme: string;
    school: string;
    yearOfStudy: number;
    academicStatus: string;
    admittedAt: string | null;
    expectedGraduation: string | null;
    linked: boolean;
    feePayerType: string | null;
    guardianName: string | null;
    guardianRelationship: string | null;
    guardianSupportStatus: string | null;
    welfareNotes: string | null;
  };
  fees: {
    currentSemesterRecord: {
      id: string;
      semesterCode: string;
      semesterName: string;
      academicYear: string;
      invoicedAmount: number;
      paidAmount: number;
      aidAmount: number;
      outstandingBalance: number;
      currency: string;
      status: string;
      snapshotAt: string | null;
    } | null;
    records: Array<{
      id: string;
      semesterCode: string;
      semesterName: string;
      academicYear: string;
      invoicedAmount: number;
      paidAmount: number;
      aidAmount: number;
      outstandingBalance: number;
      currency: string;
      status: string;
      snapshotAt: string | null;
    }>;
    activeBlocks: Array<{
      id: string;
      semesterCode: string;
      blockType: string;
      reason: string;
      blockedAt: string | null;
      resolvedAt: string | null;
    }>;
    allBlocks: Array<{
      id: string;
      semesterCode: string;
      blockType: string;
      reason: string;
      blockedAt: string | null;
      resolvedAt: string | null;
    }>;
  };
  guardianAndPayments: {
    feePayerType: string | null;
    guardianName: string | null;
    guardianRelationship: string | null;
    guardianSupportStatus: string | null;
    totalsBySource: Record<string, number>;
    totalPaymentsAmount: number;
    paymentCount: number;
    payments: Array<{
      id: string;
      semesterCode: string;
      reference: string;
      amount: number;
      source: string;
      paidAt: string | null;
      description: string | null;
    }>;
    aidRecords: Array<{
      id: string;
      semesterCode: string;
      aidType: string;
      providerName: string;
      awardedAmount: number;
      disbursedAmount: number;
      status: string;
      disbursedAt: string | null;
    }>;
    totalAidDisbursed: number;
  };
  welfareAndHistory: {
    welfareNotes: string | null;
    priorApplications: Array<{
      id: string;
      reference: string;
      type: string;
      semesterCode: string;
      requestedAmount: number;
      requestedItems?: RequestedGoodsItem[];
      status: string;
      disbursementStatus: string | null;
      disbursementAmount: number | null;
      createdAt: string | null;
    }>;
    goodsCollections: Array<{
      id: string;
      reference: string;
      semesterCode: string;
      status: string;
      releasedAt: string | null;
      itemsSummary: string;
    }>;
    externalAssistanceHistory: Array<{
      id: string;
      semesterCode: string;
      assistanceType: string;
      providerName: string;
      amount: number;
      providedAt: string | null;
    }>;
  };
}

export interface EvidenceModalCriterion {
  criterionId: string;
  title: string;
  category: string;
  threshold?: string | null;
  description?: string | null;
  required: boolean;
  checked: boolean;
  notes?: string | null;
}

type EvidenceSection = 'fees' | 'guardian' | 'academic' | 'welfare';

interface CriterionEvidenceModalProps {
  criterion: EvidenceModalCriterion | null;
  evidence: StudentEvidenceData | null;
  locked: boolean;
  saving: boolean;
  onClose: () => void;
  onConfirm: (criterionId: string, nextChecked: boolean, notes: string) => void | Promise<void>;
}

const fmtKes = (amount: number | null | undefined, currency = 'KES') =>
  `${currency} ${Number(amount ?? 0).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
};

const fmtLabel = (value: string | null | undefined) => {
  if (!value) return 'Not recorded';
  const map: Record<string, string> = {
    PARENTS: 'Parents',
    GUARDIAN: 'Guardian',
    SELF_SPONSORED: 'Self-sponsored',
    HELB_ONLY: 'HELB / loan only',
    SCHOLARSHIP: 'Scholarship / bursary',
    NONE: 'No active sponsor',
    FAMILY: 'Family / Parents / Guardian',
    SELF: 'Self-paid',
    HELB: 'HELB loan',
    NGO: 'NGO sponsorship',
    UNIVERSITY_WAIVER: 'University waiver',
  };
  return map[value] ?? value.replaceAll('_', ' ');
};

export function inferEvidenceSection(criterion: Pick<EvidenceModalCriterion, 'title' | 'category'>): EvidenceSection {
  const text = `${criterion.category} ${criterion.title}`.toLowerCase();
  if (/(parent|guardian|family|sponsor|payer|orphan|bursary|helb|paid\s+by|who\s+pays)/.test(text)) {
    return 'guardian';
  }
  if (/(fee|fess|tuition|balance|pending|invoice|arrears|block|finance)/.test(text)) {
    return 'fees';
  }
  if (/(support|payment)/.test(text)) {
    return 'guardian';
  }
  if (/(academic|enrol|status|year|programme|course|school|graduat|semester)/.test(text)) {
    return 'academic';
  }
  return 'welfare';
}

export function CriterionEvidenceModal({
  criterion,
  evidence,
  locked,
  saving,
  onClose,
  onConfirm,
}: CriterionEvidenceModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState<EvidenceSection>('fees');
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    if (!criterion) return;
    setSection(inferEvidenceSection(criterion));
    setNoteDraft(criterion.notes ?? '');
  }, [criterion]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (criterion) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [criterion]);

  // Safari fallback for closedby="any" light-dismiss (per Modern Web Guidance)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof HTMLDialogElement === 'undefined' || 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      if (!dialog.open) return;
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (dialog.open && pressedOutside && isOutside(e)) {
        if (typeof dialog.close === 'function') {
          dialog.close();
        }
      }
      pressedOutside = false;
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleCloseEvent = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    if (criterion) {
      onClose();
    }
  };

  const currentFee = evidence?.fees.currentSemesterRecord ?? null;
  const student = evidence?.student ?? null;
  const guardian = evidence?.guardianAndPayments ?? null;
  const welfare = evidence?.welfareAndHistory ?? null;

  return (
    <dialog
      ref={dialogRef}
      className="committee-evidence-dialog"
      aria-labelledby={titleId}
      onClose={handleCloseEvent}
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      {criterion && (
        <div className="committee-dialog__shell">
          <header className="committee-dialog__header">
            <div>
              <p className="committee-dialog__kicker">
                Student database evidence · {student?.fullName ?? 'Applicant'}{' '}
                {student?.registrationNumber ? `(${student.registrationNumber})` : ''}
              </p>
              <h1 id={titleId} className="committee-dialog__title">
                {criterion.title}
              </h1>
              {criterion.threshold && (
                <p className="committee-dialog__threshold">Threshold: {criterion.threshold}</p>
              )}
            </div>
            <button
              type="button"
              className="committee-dialog__close"
              aria-label="Close evidence overlay"
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <nav className="committee-dialog__tabs" aria-label="Student evidence sections">
            {(
              [
                ['fees', 'School fees'],
                ['guardian', 'Parents / guardians'],
                ['academic', 'Academic status'],
                ['welfare', 'Welfare & history'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`committee-dialog__tab${section === key ? ' is-active' : ''}`}
                aria-pressed={section === key}
                onClick={() => setSection(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="committee-dialog__body">
            {!evidence ? (
              <p className="committee-dialog__empty">Loading student evidence from database…</p>
            ) : section === 'fees' ? (
              <div className="committee-dialog__section">
                {currentFee ? (
                  <>
                    <div className="committee-dialog__stats">
                      <article>
                        <span>Invoiced ({currentFee.semesterCode})</span>
                        <strong>{fmtKes(currentFee.invoicedAmount, currentFee.currency)}</strong>
                      </article>
                      <article>
                        <span>Total paid</span>
                        <strong>{fmtKes(currentFee.paidAmount, currentFee.currency)}</strong>
                      </article>
                      <article>
                        <span>External aid</span>
                        <strong>{fmtKes(currentFee.aidAmount, currentFee.currency)}</strong>
                      </article>
                      <article className="is-highlight">
                        <span>Pending school fees</span>
                        <strong>{fmtKes(currentFee.outstandingBalance, currentFee.currency)}</strong>
                      </article>
                    </div>

                    <dl className="committee-dialog__facts">
                      <div>
                        <dt>Fee account status</dt>
                        <dd>{currentFee.status.replaceAll('_', ' ')}</dd>
                      </div>
                      <div>
                        <dt>Requested on this application</dt>
                        <dd>{fmtKes(evidence.application.requestedAmount, evidence.application.currency)}</dd>
                      </div>
                      <div>
                        <dt>Semester fee due date</dt>
                        <dd>{fmtDate(evidence.application.semester.feeDueAt)}</dd>
                      </div>
                      <div>
                        <dt>Last fee sync</dt>
                        <dd>{fmtDate(currentFee.snapshotAt)}</dd>
                      </div>
                    </dl>
                  </>
                ) : (
                  <div className="committee-dialog__notice">
                    <strong>No semester fee statement synced yet</strong>
                    <p>
                      This student&rsquo;s application snapshot shows an outstanding balance of{' '}
                      <strong>{fmtKes(evidence.application.outstandingBalanceSnapshot)}</strong> and requests{' '}
                      <strong>{fmtKes(evidence.application.requestedAmount)}</strong> ({evidence.application.type}). An administrator can record the student&rsquo;s official fee statement under <strong>Admin → University records</strong>.
                    </p>
                  </div>
                )}

                <div className="committee-dialog__subblock">
                  <h2>Finance &amp; exam clearance holds ({evidence.fees.activeBlocks.length} active)</h2>
                  {evidence.fees.allBlocks.length === 0 ? (
                    <p className="committee-dialog__muted">No finance blocks recorded for this student.</p>
                  ) : (
                    <ul className="committee-dialog__list">
                      {evidence.fees.allBlocks.map((block) => (
                        <li key={block.id} className={!block.resolvedAt ? 'is-warn' : undefined}>
                          <div>
                            <strong>{block.blockType.replaceAll('_', ' ')}</strong>
                            <span>{block.reason}</span>
                          </div>
                          <small>
                            {block.semesterCode} · {block.resolvedAt ? 'Resolved' : 'Active'}
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {evidence.fees.records.length > 1 && (
                  <div className="committee-dialog__subblock">
                    <h2>Previous semester statements</h2>
                    <ul className="committee-dialog__list">
                      {evidence.fees.records.map((rec) => (
                        <li key={rec.id}>
                          <div>
                            <strong>{rec.semesterCode}</strong>
                            <span>
                              Invoiced {fmtKes(rec.invoicedAmount)} · Paid {fmtKes(rec.paidAmount)} · Aid {fmtKes(rec.aidAmount)}
                            </span>
                          </div>
                          <strong>Pending: {fmtKes(rec.outstandingBalance)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : section === 'guardian' ? (
              <div className="committee-dialog__section">
                <dl className="committee-dialog__facts">
                  <div>
                    <dt>Primary fee payer</dt>
                    <dd>{fmtLabel(guardian?.feePayerType)}</dd>
                  </div>
                  <div>
                    <dt>Guardian / parent name</dt>
                    <dd>{guardian?.guardianName || 'Not recorded'}</dd>
                  </div>
                  <div>
                    <dt>Relationship</dt>
                    <dd>{guardian?.guardianRelationship || 'Not recorded'}</dd>
                  </div>
                  <div>
                    <dt>Support status</dt>
                    <dd>{guardian?.guardianSupportStatus || 'Not recorded'}</dd>
                  </div>
                </dl>

                <div className="committee-dialog__stats">
                  <article>
                    <span>Family / guardian paid</span>
                    <strong>{fmtKes(guardian?.totalsBySource.FAMILY)}</strong>
                  </article>
                  <article>
                    <span>Self-paid</span>
                    <strong>{fmtKes(guardian?.totalsBySource.SELF)}</strong>
                  </article>
                  <article>
                    <span>HELB / scholarships</span>
                    <strong>
                      {fmtKes(
                        (guardian?.totalsBySource.HELB ?? 0) +
                          (guardian?.totalsBySource.SCHOLARSHIP ?? 0) +
                          (guardian?.totalsBySource.NGO ?? 0) +
                          (guardian?.totalsBySource.UNIVERSITY_WAIVER ?? 0)
                      )}
                    </strong>
                  </article>
                  <article className="is-highlight">
                    <span>External aid disbursed</span>
                    <strong>{fmtKes(guardian?.totalAidDisbursed)}</strong>
                  </article>
                </div>

                <div className="committee-dialog__subblock">
                  <h2>Recorded fee payments ({guardian?.paymentCount ?? 0})</h2>
                  {!guardian?.payments.length ? (
                    <p className="committee-dialog__muted">
                      No institutional fee payment entries are recorded yet for this student. An administrator can record guardian details and fee payments under <strong>Admin → University records</strong>.
                    </p>
                  ) : (
                    <ul className="committee-dialog__list">
                      {guardian.payments.slice(0, 8).map((payment) => (
                        <li key={payment.id}>
                          <div>
                            <strong>
                              {fmtKes(payment.amount)} · {fmtLabel(payment.source)}
                            </strong>
                            <span>
                              {payment.reference}
                              {payment.description ? ` — ${payment.description}` : ''}
                            </span>
                          </div>
                          <small>{fmtDate(payment.paidAt)}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {(guardian?.aidRecords.length ?? 0) > 0 && (
                  <div className="committee-dialog__subblock">
                    <h2>HELB, bursaries &amp; sponsorships ({guardian?.aidRecords.length})</h2>
                    <ul className="committee-dialog__list">
                      {guardian?.aidRecords.map((aid) => (
                        <li key={aid.id}>
                          <div>
                            <strong>
                              {aid.providerName} ({aid.aidType.replaceAll('_', ' ')})
                            </strong>
                            <span>
                              Awarded {fmtKes(aid.awardedAmount)} · Disbursed {fmtKes(aid.disbursedAmount)}
                            </span>
                          </div>
                          <small>{aid.status.replaceAll('_', ' ')}</small>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : section === 'academic' ? (
              <div className="committee-dialog__section">
                <dl className="committee-dialog__facts">
                  <div>
                    <dt>Full name</dt>
                    <dd>{student?.fullName}</dd>
                  </div>
                  <div>
                    <dt>Registration number</dt>
                    <dd>{student?.registrationNumber}</dd>
                  </div>
                  <div>
                    <dt>Academic status</dt>
                    <dd>
                      <span
                        className={`committee-status-pill committee-status-pill--${
                          student?.academicStatus === 'ACTIVE' ? 'verified' : 'manual_review'
                        }`}
                      >
                        {student?.academicStatus}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Year of study</dt>
                    <dd>Year {student?.yearOfStudy}</dd>
                  </div>
                  <div>
                    <dt>School / faculty</dt>
                    <dd>{student?.school}</dd>
                  </div>
                  <div>
                    <dt>Programme</dt>
                    <dd>{student?.programme}</dd>
                  </div>
                  <div>
                    <dt>Admitted</dt>
                    <dd>{fmtDate(student?.admittedAt)}</dd>
                  </div>
                  <div>
                    <dt>Expected graduation</dt>
                    <dd>{fmtDate(student?.expectedGraduation)}</dd>
                  </div>
                  <div>
                    <dt>Active semester</dt>
                    <dd>
                      {evidence.application.semester.name} ({evidence.application.semester.code})
                    </dd>
                  </div>
                  <div>
                    <dt>Portal account linked</dt>
                    <dd>{student?.linked ? 'Verified & linked' : 'Not linked'}</dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="committee-dialog__section">
                <div className="committee-dialog__subblock">
                  <h2>Student application statement</h2>
                  <p className="committee-dialog__statement">{evidence.application.reason}</p>
                </div>

                {welfare?.welfareNotes && (
                  <div className="committee-dialog__subblock">
                    <h2>Institutional welfare notes</h2>
                    <p className="committee-dialog__statement">{welfare.welfareNotes}</p>
                  </div>
                )}

                <div className="committee-dialog__subblock">
                  <h2>CharityChain applications ({welfare?.priorApplications.length ?? 0})</h2>
                  {!welfare?.priorApplications.length ? (
                    <p className="committee-dialog__muted">No prior funding applications found.</p>
                  ) : (
                    <ul className="committee-dialog__list">
                      {welfare.priorApplications.map((app) => (
                        <li key={app.id}>
                          <div>
                            <strong>
                              {app.reference} · {formatSupportType(app.type)}
                            </strong>
                            <span>
                              Requested {formatApplicationRequest(app)} ({app.semesterCode})
                            </span>
                          </div>
                          <small>{app.status.replaceAll('_', ' ')}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="committee-dialog__subblock">
                  <h2>Goods collections received ({welfare?.goodsCollections.length ?? 0})</h2>
                  {!welfare?.goodsCollections.length ? (
                    <p className="committee-dialog__muted">No goods collections recorded for this student.</p>
                  ) : (
                    <ul className="committee-dialog__list">
                      {welfare.goodsCollections.map((col) => (
                        <li key={col.id}>
                          <div>
                            <strong>{col.reference}</strong>
                            <span>{col.itemsSummary || 'Goods collection'}</span>
                          </div>
                          <small>{col.status.replaceAll('_', ' ')}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>

          <footer className="committee-dialog__footer">
            {!locked ? (
              <>
                <label className="committee-dialog__note-field">
                  <span>Committee verification note for this criterion (optional)</span>
                  <input
                    type="text"
                    maxLength={400}
                    value={noteDraft}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    placeholder="e.g. Confirmed unpaid balance of KES 18,500 on student fee statement"
                  />
                </label>

                <div className="committee-dialog__actions">
                  <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>
                    Cancel
                  </button>
                  {criterion.checked ? (
                    <>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={saving}
                        onClick={() => void onConfirm(criterion.criterionId, false, noteDraft)}
                      >
                        {saving ? 'Saving…' : 'Uncheck criterion'}
                      </button>
                      <button
                        type="button"
                        className="primary-button"
                        autoFocus
                        disabled={saving}
                        onClick={() => void onConfirm(criterion.criterionId, true, noteDraft)}
                      >
                        {saving ? 'Saving…' : 'Save & keep checked'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary-button"
                      autoFocus
                      disabled={saving}
                      onClick={() => void onConfirm(criterion.criterionId, true, noteDraft)}
                    >
                      {saving ? 'Saving…' : 'Confirm & check criterion'}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="committee-dialog__actions">
                <button type="button" className="primary-button" autoFocus onClick={onClose}>
                  Close
                </button>
              </div>
            )}
          </footer>
        </div>
      )}
    </dialog>
  );
}
