import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  GraduationCap,
  Link2,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { adminApi } from '@/features/administration/services/admin.api';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/services/errorMapper';
import type { AdminStudentRecord } from '@/types';

type LinkFilter = 'ALL' | 'LINKED' | 'UNCLAIMED';

interface FinancialSnapshot {
  semester?: { code?: string; name?: string; academicYear?: string };
  invoicedAmount: string;
  paidAmount: string;
  aidAmount: string;
  outstandingBalance: string;
  currency?: string;
  status: string;
  snapshotAt?: string;
}

interface PaymentEntry {
  id: string;
  reference: string;
  amount: string;
  source: string;
  paidAt: string;
  description?: string;
}

interface AidEntry {
  id: string;
  aidType: string;
  providerName: string;
  disbursedAmount: string;
  status: string;
}

interface BlockEntry {
  id: string;
  blockType: string;
  reason?: string;
  blockedAt: string;
  resolvedAt?: string | null;
}

interface StudentDossier {
  student?: AdminStudentRecord & {
    expectedGraduation?: string;
    admittedAt?: string;
    feePayerType?: string | null;
    guardianName?: string | null;
    guardianRelationship?: string | null;
    guardianSupportStatus?: string | null;
    welfareNotes?: string | null;
  };
  activeSemester?: { code?: string; name?: string } | null;
  financialRecords?: FinancialSnapshot[];
  payments?: PaymentEntry[];
  aidRecords?: AidEntry[];
  financeBlocks?: BlockEntry[];
  assistanceHistory?: Array<{ id: string; assistanceType: string; amount: string; providedAt: string }>;
}

const FEE_PAYER_OPTIONS = [
  { value: '', label: 'Not specified' },
  { value: 'PARENTS', label: 'Parents' },
  { value: 'GUARDIAN', label: 'Guardian' },
  { value: 'SELF_SPONSORED', label: 'Self-sponsored' },
  { value: 'HELB_ONLY', label: 'HELB / loan only' },
  { value: 'SCHOLARSHIP', label: 'Scholarship / bursary' },
  { value: 'NONE', label: 'No active sponsor' },
] as const;

function formatMoney(raw: string | number | undefined, currency = 'KES'): string {
  const num = Number(raw ?? 0);
  if (!Number.isFinite(num)) return `${currency} 0`;
  return `${currency} ${num.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function UniversityRecordsAdminPage() {
  const [students, setStudents] = useState<AdminStudentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');
  const [linkFilter, setLinkFilter] = useState<LinkFilter>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dossierState, setDossierState] = useState<{
    studentId: string | null;
    data: StudentDossier | null;
    error: string | null;
  }>({ studentId: null, data: null, error: null });
  const [recordForm, setRecordForm] = useState({
    invoicedAmount: '',
    paidAmount: '',
    aidAmount: '',
    feePayerType: '',
    guardianName: '',
    guardianRelationship: '',
    guardianSupportStatus: '',
    welfareNotes: '',
  });
  const [savingRecord, setSavingRecord] = useState(false);
  const [recordNotice, setRecordNotice] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const fetchStudents = useCallback(
    (status: string) =>
      api.listStudents({
        ...(status ? { academicStatus: status } : {}),
        pageSize: 100,
      }),
    []
  );

  useEffect(() => {
    let active = true;
    fetchStudents(statusFilter)
      .then((res) => {
        if (!active) return;
        const items = res.items ?? [];
        setStudents(items);
        setTotal(res.total ?? items.length);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(getErrorMessage(err, 'Failed to load MUST student registry records.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchStudents, statusFilter]);

  const handleRefresh = () => {
    setLoading(true);
    fetchStudents(statusFilter)
      .then((res) => {
        const items = res.items ?? [];
        setStudents(items);
        setTotal(res.total ?? items.length);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(getErrorMessage(err, 'Failed to load MUST student registry records.'));
      })
      .finally(() => {
        setLoading(false);
      });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (linkFilter === 'LINKED' && !s.linked) return false;
      if (linkFilter === 'UNCLAIMED' && s.linked) return false;
      if (!q) return true;
      return (
        s.registrationNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        s.programme.toLowerCase().includes(q) ||
        (s.school ?? '').toLowerCase().includes(q)
      );
    });
  }, [students, search, linkFilter]);

  const activeStudent = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((s) => s.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  const activeStudentId = activeStudent?.id ?? null;

  useEffect(() => {
    if (!activeStudentId) return undefined;

    let cancelled = false;
    adminApi
      .universityRecord(activeStudentId)
      .then((res) => {
        if (cancelled) return;
        const unwrapped = ((res as { record?: StudentDossier })?.record ?? res) as StudentDossier;
        setDossierState({ studentId: activeStudentId, data: unwrapped, error: null });
        const fin = unwrapped.financialRecords?.[0];
        setRecordForm({
          invoicedAmount: fin ? String(fin.invoicedAmount) : '',
          paidAmount: fin ? String(fin.paidAmount) : '',
          aidAmount: fin ? String(fin.aidAmount) : '0',
          feePayerType: unwrapped.student?.feePayerType ?? '',
          guardianName: unwrapped.student?.guardianName ?? '',
          guardianRelationship: unwrapped.student?.guardianRelationship ?? '',
          guardianSupportStatus: unwrapped.student?.guardianSupportStatus ?? '',
          welfareNotes: unwrapped.student?.welfareNotes ?? '',
        });
        setRecordNotice(null);
        setRecordError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setDossierState({
          studentId: activeStudentId,
          data: null,
          error: getErrorMessage(err, 'Detailed financial record unavailable.'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [activeStudentId]);

  const dossierLoading = Boolean(activeStudentId) && dossierState.studentId !== activeStudentId;
  const dossier = activeStudentId && dossierState.studentId === activeStudentId ? dossierState.data : null;
  const dossierError = activeStudentId && dossierState.studentId === activeStudentId ? dossierState.error : null;

  const stats = useMemo(() => {
    const linkedCount = students.filter((s) => s.linked).length;
    const activeCount = students.filter((s) => s.academicStatus === 'ACTIVE').length;
    const programmes = new Set(students.map((s) => s.programme).filter(Boolean));
    return {
      linkedCount,
      unclaimedCount: Math.max(0, students.length - linkedCount),
      activeCount,
      programmeCount: programmes.size,
    };
  }, [students]);

  const latestFinancial = dossier?.financialRecords?.[0] ?? null;
  const unresolvedBlocks = (dossier?.financeBlocks ?? []).filter((b) => !b.resolvedAt);

  const handleSaveInstitutionalRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeStudentId) return;
    setSavingRecord(true);
    setRecordNotice(null);
    setRecordError(null);
    try {
      const hasFeeAmounts = recordForm.invoicedAmount.trim() !== '' || recordForm.paidAmount.trim() !== '';
      const payload: Record<string, unknown> = {
        feePayerType: recordForm.feePayerType || null,
        guardianName: recordForm.guardianName.trim() || null,
        guardianRelationship: recordForm.guardianRelationship.trim() || null,
        guardianSupportStatus: recordForm.guardianSupportStatus.trim() || null,
        welfareNotes: recordForm.welfareNotes.trim() || null,
      };
      if (hasFeeAmounts) {
        payload.financialRecord = {
          invoicedAmount: Number(recordForm.invoicedAmount || 0),
          paidAmount: Number(recordForm.paidAmount || 0),
          aidAmount: Number(recordForm.aidAmount || 0),
        };
      }
      const res = (await adminApi.updateUniversityInstitutionalRecord(activeStudentId, payload)) as {
        record?: StudentDossier;
      };
      const updated = (res?.record ?? res) as StudentDossier;
      setDossierState({ studentId: activeStudentId, data: updated, error: null });
      setRecordNotice('Student fee statement and guardian profile updated. Committee checklists now reflect this live data.');
    } catch (cause: unknown) {
      setRecordError(getErrorMessage(cause, 'Could not update institutional student record.'));
    } finally {
      setSavingRecord(false);
    }
  };

  return (
    <main className="portal-page admin-page access-workspace registry-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">University student registry</p>
          <h1>Verified MUST student records</h1>
          <p className="cc-policy-lead">
            Institutional student records indexed by registration number (<code>CTxxx/xxxxxx/yy</code>) for portal claiming, objective need vetting, and fee-balance verification.
          </p>
        </div>

        <button
          type="button"
          className="cc-btn cc-btn--secondary cc-btn--sm"
          onClick={handleRefresh}
          disabled={loading}
        >
          <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
          <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </header>

      <section className="cc-policy-summary" aria-label="Registry summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Registered students</span>
            <Users size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{total}</strong>
          <p className="cc-policy-stat__sub">
            {stats.activeCount} active · showing {filtered.length} matching filter
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Portal accounts linked</span>
            <Link2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.linkedCount}</strong>
          <p className="cc-policy-stat__sub">
            {stats.unclaimedCount} unclaimed record{stats.unclaimedCount === 1 ? '' : 's'}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Programmes indexed</span>
            <Building2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.programmeCount}</strong>
          <p className="cc-policy-stat__sub">Verified read-only academic records</p>
        </article>
      </section>

      <div className="cc-registry-toolbar">
        <div className="cc-registry-search">
          <Search size={16} strokeWidth={1.85} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by CTxxx/xxxxxx/yy, name, programme, or school…"
            aria-label="Search student records"
          />
          {search && (
            <button
              type="button"
              className="cc-registry-search__clear"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="cc-registry-filters">
          <div className="cc-registry-pills" role="group" aria-label="Filter by portal account link">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'LINKED', label: 'Linked' },
                { id: 'UNCLAIMED', label: 'Unclaimed' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`cc-registry-pill${linkFilter === opt.id ? ' is-active' : ''}`}
                aria-pressed={linkFilter === opt.id}
                onClick={() => setLinkFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="cc-registry-select-wrap">
            <label htmlFor="student-status-filter">Status</label>
            <select
              id="student-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setLoading(true);
                setStatusFilter(e.target.value);
              }}
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="DEFERRED">DEFERRED</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="cc-notice cc-notice--danger" role="alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{error}</p>
        </div>
      )}

      <div className="cc-registry-layout">
        <section className="cc-policy-card cc-registry-table-card" aria-labelledby="registry-table-caption">
          <div className="cc-policy-card__head">
            <h2 id="registry-table-caption" className="cc-registry-heading">
              <GraduationCap size={18} strokeWidth={1.9} aria-hidden="true" />
              <span>
                Registered students ({filtered.length} of {total})
              </span>
            </h2>
          </div>

          {loading ? (
            <p className="cc-registry-muted">Loading university student records…</p>
          ) : filtered.length === 0 ? (
            <div className="cc-registry-empty">
              <p>No student records match your current filter.</p>
              {(search || statusFilter || linkFilter !== 'ALL') && (
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={() => {
                    setSearch('');
                    setLinkFilter('ALL');
                    if (statusFilter) {
                      setLoading(true);
                      setStatusFilter('');
                    }
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="registry-table-caption"
              className="cc-table-wrap"
            >
              <table className="cc-registry-table">
                <caption className="cc-sr-only">Verified MUST student directory</caption>
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Programme</th>
                    <th scope="col">Year</th>
                    <th scope="col">Status</th>
                    <th scope="col">Portal</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((student) => {
                    const selected = activeStudent?.id === student.id;
                    return (
                      <tr
                        key={student.id}
                        className={selected ? 'is-selected' : ''}
                        onClick={() => setSelectedId(student.id)}
                      >
                        <th scope="row">
                          <button
                            type="button"
                            className="cc-registry-row-btn"
                            aria-current={selected ? 'true' : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(student.id);
                            }}
                          >
                            <span className="cc-registry-reg">{student.registrationNumber}</span>
                            <span className="cc-registry-name">{student.fullName}</span>
                          </button>
                        </th>
                        <td>
                          <span className="cc-registry-prog">{student.programme}</span>
                          {student.school && <span className="cc-registry-school">{student.school}</span>}
                        </td>
                        <td className="cc-registry-year">Year {student.yearOfStudy}</td>
                        <td>
                          <span className={`cc-registry-status cc-registry-status--${student.academicStatus.toLowerCase()}`}>
                            {student.academicStatus}
                          </span>
                        </td>
                        <td>
                          <span className={`cc-policy-badge ${student.linked ? 'cc-policy-badge--active' : 'cc-policy-badge--archived'}`}>
                            {student.linked ? 'Linked account' : 'Unclaimed'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="cc-policy-card cc-registry-inspector" aria-label="Selected student dossier">
          {!activeStudent ? (
            <p className="cc-registry-muted">Select a student record to inspect institutional fee and aid details.</p>
          ) : (
            <>
              <div className="cc-registry-inspector__head">
                <div>
                  <span className="cc-registry-reg">{activeStudent.registrationNumber}</span>
                  <h2>{activeStudent.fullName}</h2>
                  <p className="cc-policy-card__sub">
                    {activeStudent.programme}
                    {activeStudent.school ? ` · ${activeStudent.school}` : ''}
                  </p>
                </div>
                <span className={`cc-policy-badge ${activeStudent.linked ? 'cc-policy-badge--active' : 'cc-policy-badge--archived'}`}>
                  {activeStudent.linked ? 'Linked account' : 'Unclaimed'}
                </span>
              </div>

              <dl className="cc-registry-facts">
                <div>
                  <dt>Year of study</dt>
                  <dd>Year {activeStudent.yearOfStudy}</dd>
                </div>
                <div>
                  <dt>Academic status</dt>
                  <dd>{activeStudent.academicStatus}</dd>
                </div>
                <div>
                  <dt>Active term</dt>
                  <dd>{dossier?.activeSemester?.name ?? latestFinancial?.semester?.name ?? 'Current semester'}</dd>
                </div>
              </dl>

              {dossierLoading ? (
                <p className="cc-registry-muted">Loading synced university dossier…</p>
              ) : dossierError ? (
                <div className="cc-notice cc-notice--warning" role="status">
                  <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
                  <p>{dossierError}</p>
                </div>
              ) : (
                <>
                  <div className="cc-registry-section">
                    <h3>
                      <Banknote size={15} strokeWidth={1.9} aria-hidden="true" />
                      <span>Fee position</span>
                    </h3>
                    {latestFinancial ? (
                      <div className="cc-registry-money-grid">
                        <div>
                          <span>Invoiced</span>
                          <strong>{formatMoney(latestFinancial.invoicedAmount, latestFinancial.currency)}</strong>
                        </div>
                        <div>
                          <span>Paid</span>
                          <strong>{formatMoney(latestFinancial.paidAmount, latestFinancial.currency)}</strong>
                        </div>
                        <div>
                          <span>External aid</span>
                          <strong>{formatMoney(latestFinancial.aidAmount, latestFinancial.currency)}</strong>
                        </div>
                        <div className="is-balance">
                          <span>Outstanding</span>
                          <strong>{formatMoney(latestFinancial.outstandingBalance, latestFinancial.currency)}</strong>
                        </div>
                      </div>
                    ) : (
                      <p className="cc-registry-muted">No semester fee statement synced yet.</p>
                    )}
                  </div>

                  <div className="cc-registry-section">
                    <h3>
                      <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                      <span>Clearance status</span>
                    </h3>
                    {unresolvedBlocks.length === 0 ? (
                      <p className="cc-registry-ok">
                        <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                        <span>No active finance holds recorded</span>
                      </p>
                    ) : (
                      <ul className="cc-registry-list">
                        {unresolvedBlocks.map((block) => (
                          <li key={block.id} className="is-warn">
                            <strong>{block.blockType.replaceAll('_', ' ')}</strong>
                            <span>{block.reason ?? formatShortDate(block.blockedAt)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="cc-registry-section">
                    <h3>Parent / guardian &amp; fee payer</h3>
                    <dl className="cc-registry-facts">
                      <div>
                        <dt>Fee payer</dt>
                        <dd>
                          {FEE_PAYER_OPTIONS.find((opt) => opt.value === (dossier?.student?.feePayerType ?? ''))?.label ??
                            dossier?.student?.feePayerType ??
                            'Not specified'}
                        </dd>
                      </div>
                      <div>
                        <dt>Guardian</dt>
                        <dd>{dossier?.student?.guardianName || 'Not recorded'}</dd>
                      </div>
                      <div>
                        <dt>Support status</dt>
                        <dd>{dossier?.student?.guardianSupportStatus || 'Not recorded'}</dd>
                      </div>
                    </dl>
                  </div>

                  <details className="cc-registry-section">
                    <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: '0.88rem' }}>
                      Update fee statement &amp; guardian profile
                    </summary>
                    <form className="cc-inv-form" style={{ marginTop: '0.75rem' }} onSubmit={handleSaveInstitutionalRecord}>
                      {recordError && (
                        <div className="cc-notice cc-notice--danger" role="alert">
                          <p>{recordError}</p>
                        </div>
                      )}
                      {recordNotice && (
                        <div className="cc-notice cc-notice--success" role="status">
                          <p>{recordNotice}</p>
                        </div>
                      )}
                      <div className="cc-policy-field">
                        <label htmlFor="uni-invoiced">Semester invoiced fees (KES)</label>
                        <input
                          id="uni-invoiced"
                          type="number"
                          min="0"
                          step="1"
                          value={recordForm.invoicedAmount}
                          onChange={(e) => setRecordForm({ ...recordForm, invoicedAmount: e.target.value })}
                          placeholder="e.g. 45000"
                        />
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-paid">Total paid so far (KES)</label>
                        <input
                          id="uni-paid"
                          type="number"
                          min="0"
                          step="1"
                          value={recordForm.paidAmount}
                          onChange={(e) => setRecordForm({ ...recordForm, paidAmount: e.target.value })}
                          placeholder="e.g. 15000"
                        />
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-aid">External aid / HELB (KES)</label>
                        <input
                          id="uni-aid"
                          type="number"
                          min="0"
                          step="1"
                          value={recordForm.aidAmount}
                          onChange={(e) => setRecordForm({ ...recordForm, aidAmount: e.target.value })}
                          placeholder="e.g. 0"
                        />
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-payer">Primary fee payer</label>
                        <select
                          id="uni-payer"
                          value={recordForm.feePayerType}
                          onChange={(e) => setRecordForm({ ...recordForm, feePayerType: e.target.value })}
                        >
                          {FEE_PAYER_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-guardian-name">Parent / guardian name</label>
                        <input
                          id="uni-guardian-name"
                          type="text"
                          maxLength={120}
                          value={recordForm.guardianName}
                          onChange={(e) => setRecordForm({ ...recordForm, guardianName: e.target.value })}
                          placeholder="e.g. Mary Kipyegon"
                        />
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-guardian-rel">Relationship</label>
                        <input
                          id="uni-guardian-rel"
                          type="text"
                          maxLength={60}
                          value={recordForm.guardianRelationship}
                          onChange={(e) => setRecordForm({ ...recordForm, guardianRelationship: e.target.value })}
                          placeholder="e.g. Mother, Aunt, Guardian"
                        />
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-guardian-status">Guardian support status</label>
                        <input
                          id="uni-guardian-status"
                          type="text"
                          maxLength={160}
                          value={recordForm.guardianSupportStatus}
                          onChange={(e) => setRecordForm({ ...recordForm, guardianSupportStatus: e.target.value })}
                          placeholder="e.g. Unable to pay balance / partial irregular payments"
                        />
                      </div>
                      <div className="cc-policy-field">
                        <label htmlFor="uni-welfare">Welfare notes (optional)</label>
                        <textarea
                          id="uni-welfare"
                          rows={2}
                          maxLength={600}
                          value={recordForm.welfareNotes}
                          onChange={(e) => setRecordForm({ ...recordForm, welfareNotes: e.target.value })}
                          placeholder="Optional verified welfare notes visible to the committee"
                        />
                      </div>
                      <button type="submit" className="cc-btn cc-btn--primary cc-btn--sm" disabled={savingRecord}>
                        {savingRecord ? 'Saving…' : 'Save student record'}
                      </button>
                    </form>
                  </details>

                  <div className="cc-registry-section">
                    <h3>Recent payments & aid ({(dossier?.payments?.length ?? 0) + (dossier?.aidRecords?.length ?? 0)})</h3>
                    {!(dossier?.payments?.length || dossier?.aidRecords?.length) ? (
                      <p className="cc-registry-muted">No recent institutional payment or external aid entries.</p>
                    ) : (
                      <ul className="cc-registry-list">
                        {(dossier?.payments ?? []).slice(0, 3).map((payment) => (
                          <li key={payment.id}>
                            <div>
                              <strong>{formatMoney(payment.amount)}</strong>
                              <span>{payment.source} · {payment.reference}</span>
                            </div>
                            <time>{formatShortDate(payment.paidAt)}</time>
                          </li>
                        ))}
                        {(dossier?.aidRecords ?? []).slice(0, 2).map((aid) => (
                          <li key={aid.id}>
                            <div>
                              <strong>{formatMoney(aid.disbursedAmount)}</strong>
                              <span>{aid.providerName} ({aid.aidType})</span>
                            </div>
                            <span>{aid.status}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
