import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarRange,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  FileDown,
  FileSpreadsheet,
  PlusCircle,
  Presentation,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Money } from '@/components/Money';
import { api } from '@/lib/api';
import { authStore } from '@/store/auth.store';
import { hasPermission } from '@/features/authorization/permissions';
import { verifyReportOnChain, type OnChainVerifyResult } from '@/lib/web3Verify';
import type { PortalSession, QuarterlyReport } from '@/types';

const QUARTERS = [
  { value: '1', label: 'Q1 (Jan – Mar)' },
  { value: '2', label: 'Q2 (Apr – Jun)' },
  { value: '3', label: 'Q3 (Jul – Sep)' },
  { value: '4', label: 'Q4 (Oct – Dec)' },
] as const;

interface CopyFeedbackState {
  key: string;
  ok: boolean;
  message: string;
}

export const ReportsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get) as {
    session: PortalSession | null;
  };
  const canGenerate = Boolean(session && hasPermission(session, 'report:generate'));

  const now = new Date();
  const [genYear, setGenYear] = useState(String(now.getUTCFullYear()));
  const [genQuarter, setGenQuarter] = useState(String(Math.floor(now.getUTCMonth() / 3) + 1));
  const [genSemesterId, setGenSemesterId] = useState('');
  const [genMeetingTitle, setGenMeetingTitle] = useState('');
  const [genMeetingNotes, setGenMeetingNotes] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [presentingReport, setPresentingReport] = useState<QuarterlyReport | null>(null);

  const [verifyInput, setVerifyInput] = useState('');
  const [verifyReportId, setVerifyReportId] = useState('');
  const [dbMatchStatus, setDbMatchStatus] = useState<'MATCH' | 'NONE' | 'MISMATCH'>('NONE');
  const [chainResult, setChainResult] = useState<OnChainVerifyResult | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);

  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastCopyAnnouncementRef = useRef('');

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const {
    data: reports = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<QuarterlyReport[]>({
    queryKey: ['quarterly-reports'],
    queryFn: () => api.getQuarterlyReports(),
    refetchOnMount: 'always',
  });

  const { data: semesters = [] } = useQuery({
    queryKey: ['report-semesters'],
    queryFn: async () => {
      try {
        return await api.getReportSemesters();
      } catch {
        return [];
      }
    },
    retry: false,
  });

  const stats = useMemo(() => {
    const latest = reports[0] ?? null;
    const totalInflowMinor = reports.reduce(
      (sum, r) => sum + Number(r.canonicalJson?.totalInflowMinor || 0),
      0
    );
    const totalDisbursements = reports.reduce(
      (sum, r) => sum + Number(r.canonicalJson?.disbursementsCount || 0),
      0
    );
    const years = [...new Set(reports.map((r) => String(r.year)))];
    return {
      count: reports.length,
      latestLabel: latest ? `Q${latest.quarter} ${latest.year}` : 'None yet',
      latestVersion: latest ? `Version ${latest.version}` : 'Generate your first snapshot',
      totalInflowMinor,
      totalDisbursements,
      years,
    };
  }, [reports]);

  const filteredReports = useMemo(() => {
    if (yearFilter === 'ALL') return reports;
    return reports.filter((r) => String(r.year) === yearFilter);
  }, [reports, yearFilter]);

  const generateMutation = useMutation({
    mutationFn: ({
      year,
      quarter,
      semesterId,
      meetingTitle,
      presentationNotes,
    }: {
      year: number;
      quarter: number;
      semesterId?: string;
      meetingTitle?: string;
      presentationNotes?: string;
    }) =>
      api.generateQuarterlyReport(year, quarter, {
        semesterId,
        meetingTitle,
        presentationNotes,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['quarterly-reports'] });
      setBanner({
        type: 'ok',
        text: `Published Q${created.quarter} ${created.year} report snapshot (v${created.version}).`,
      });
    },
    onError: (err: unknown) => {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate quarterly report.',
      });
    },
  });

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const y = parseInt(genYear, 10);
    const q = parseInt(genQuarter, 10);
    if (!Number.isInteger(y) || y < 2020 || y > 2100) {
      setBanner({ type: 'error', text: 'Enter a valid year between 2020 and 2100.' });
      return;
    }
    if (!Number.isInteger(q) || q < 1 || q > 4) {
      setBanner({ type: 'error', text: 'Select a quarter between Q1 and Q4.' });
      return;
    }
    const activeSemesterId = genSemesterId || semesters.find((s) => s.active)?.id || undefined;
    generateMutation.mutate({
      year: y,
      quarter: q,
      ...(activeSemesterId ? { semesterId: activeSemesterId } : {}),
      ...(genMeetingTitle.trim() ? { meetingTitle: genMeetingTitle.trim() } : {}),
      ...(genMeetingNotes.trim() ? { presentationNotes: genMeetingNotes.trim() } : {}),
    });
  };

  const runVerification = async (targetHash: string, report?: QuarterlyReport) => {
    const query = targetHash.trim().toLowerCase();
    if (!query) {
      setDbMatchStatus('NONE');
      setChainResult(null);
      return;
    }

    const matchedReport =
      report ||
      reports.find(
        (r) =>
          (verifyReportId && r.id === verifyReportId) ||
          r.reportHash.toLowerCase() === query ||
          r.periodRoot.toLowerCase() === query
      );

    if (!matchedReport) {
      setDbMatchStatus('MISMATCH');
      setChainResult(null);
      return;
    }

    const dbMatched =
      matchedReport.reportHash.toLowerCase() === query ||
      matchedReport.periodRoot.toLowerCase() === query;
    setDbMatchStatus(dbMatched ? 'MATCH' : 'MISMATCH');

    setVerifyingChain(true);
    try {
      const res = await verifyReportOnChain({
        year: matchedReport.year,
        quarter: matchedReport.quarter,
        version: matchedReport.version,
        reportHash: matchedReport.reportHash,
      });
      setChainResult(res);
    } catch (err) {
      setChainResult({
        status: 'RPC_ERROR',
        message: err instanceof Error ? err.message : 'On-chain verification request failed.',
      });
    } finally {
      setVerifyingChain(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    await runVerification(verifyInput);
  };

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      }
    } catch {
      ok = false;
    }

    let message = ok ? 'Copied' : 'Copy failed';
    if (message === lastCopyAnnouncementRef.current) {
      message += '\u00A0';
    }
    lastCopyAnnouncementRef.current = message;

    setCopyFeedback({ key, ok, message });
    copyTimerRef.current = window.setTimeout(() => {
      setCopyFeedback(null);
    }, 2000);
  };

  const downloadReportJson = (report: QuarterlyReport) => {
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `charitychain-report-${report.year}-Q${report.quarter}-v${report.version}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="access-workspace reports-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Audit &amp; transparency</p>
          <h1>Quarterly reports</h1>
          <p className="cc-policy-lead">
            Generate versioned quarterly ledger snapshots, download signed PDF or canonical JSON exports, and verify PeriodAnchor hashes.
          </p>
        </div>

        <button
          type="button"
          className="cc-btn cc-btn--secondary cc-btn--sm"
          onClick={() => void refetch()}
          disabled={isFetching}
        >
          <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
          <span>{isFetching ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </header>

      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`cc-notice ${banner.type === 'error' ? 'cc-notice--danger' : 'cc-notice--success'} cc-access-banner`}
        >
          {banner.type === 'error' ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>{banner.text}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss notice"
            onClick={() => setBanner(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <section className="cc-policy-summary" aria-label="Quarterly report summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Published snapshots</span>
            <FileSpreadsheet size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.count}</strong>
          <p className="cc-policy-stat__sub">
            {stats.totalDisbursements} disbursement allocation(s) indexed
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Latest period</span>
            <CalendarRange size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.latestLabel}</strong>
          <p className="cc-policy-stat__sub">{stats.latestVersion}</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Reported inflow</span>
            <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            <Money amountMinor={stats.totalInflowMinor} currency="KES" />
          </strong>
          <p className="cc-policy-stat__sub">Across published quarterly snapshots</p>
        </article>
      </section>

      <div className={`cc-reports-tools${canGenerate ? '' : ' is-single'}`}>
        {canGenerate && (
          <section className="cc-policy-card" aria-labelledby="generate-report-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <PlusCircle size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="generate-report-title">Generate quarterly snapshot</h2>
                <p className="cc-policy-card__sub">
                  Aggregates live lots and allocations for the selected period into a versioned canonical digest.
                </p>
              </div>
            </div>

            <form
              noValidate
              onSubmit={handleGenerate}
              className="cc-reports-gen-form"
              aria-labelledby="generate-report-title"
            >
              <div className="cc-policy-grid">
                <div className="cc-policy-field">
                  <label htmlFor="report-year">Year</label>
                  <input
                    id="report-year"
                    name="year"
                    type="number"
                    min={2020}
                    max={2100}
                    step={1}
                    inputMode="numeric"
                    value={genYear}
                    onChange={(e) => setGenYear(e.target.value)}
                    required
                  />
                </div>

                <div className="cc-policy-field">
                  <label htmlFor="report-quarter">Quarter</label>
                  <select
                    id="report-quarter"
                    name="quarter"
                    value={genQuarter}
                    onChange={(e) => setGenQuarter(e.target.value)}
                  >
                    {QUARTERS.map((q) => (
                      <option key={q.value} value={q.value}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </div>

                {semesters.length > 0 && (
                  <div className="cc-policy-field">
                    <label htmlFor="report-semester">Academic semester</label>
                    <select
                      id="report-semester"
                      name="semesterId"
                      value={genSemesterId || semesters.find((s) => s.active)?.id || ''}
                      onChange={(e) => setGenSemesterId(e.target.value)}
                    >
                      {semesters.map((sem) => (
                        <option key={sem.id} value={sem.id}>
                          {sem.name} ({sem.code}){sem.active ? ' — Active' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="cc-policy-field">
                  <label htmlFor="report-meeting-title">Quarterly meeting title (optional)</label>
                  <input
                    id="report-meeting-title"
                    name="meetingTitle"
                    type="text"
                    placeholder="e.g. Semester 1 General Assembly Brief"
                    value={genMeetingTitle}
                    onChange={(e) => setGenMeetingTitle(e.target.value)}
                  />
                </div>

                <div className="cc-policy-field">
                  <label htmlFor="report-meeting-notes">Member briefing notes (optional)</label>
                  <input
                    id="report-meeting-notes"
                    name="presentationNotes"
                    type="text"
                    placeholder="Highlights for Malkia students and staff"
                    value={genMeetingNotes}
                    onChange={(e) => setGenMeetingNotes(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="cc-btn cc-btn--primary cc-btn--block"
                disabled={generateMutation.isPending}
              >
                <PlusCircle size={16} strokeWidth={2} aria-hidden="true" />
                <span>
                  {generateMutation.isPending ? 'Generating snapshot…' : 'Generate report'}
                </span>
              </button>
            </form>
          </section>
        )}

        <section className="cc-policy-card" aria-labelledby="verify-report-title">
          <div className="cc-inv-card__head">
            <span className="cc-inv-card__icon" aria-hidden="true">
              <ShieldCheck size={18} strokeWidth={1.9} />
            </span>
            <div>
              <h2 id="verify-report-title">Verify report integrity</h2>
              <p className="cc-policy-card__sub">
                Check a report&apos;s canonical hash or period root against published snapshots and PeriodAnchor.
              </p>
            </div>
          </div>

          <form
            noValidate
            onSubmit={handleVerify}
            className="cc-inv-form"
            aria-labelledby="verify-report-title"
          >
            <div className="cc-policy-field">
              <label htmlFor="verify-report-hash">Canonical hash or period root</label>
              <input
                id="verify-report-hash"
                name="hash"
                type="text"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Paste 0x hash or period root"
                value={verifyInput}
                onChange={(e) => {
                  setVerifyInput(e.target.value);
                  setVerifyReportId('');
                  setDbMatchStatus('NONE');
                  setChainResult(null);
                }}
                className="cc-bank-csv"
                required
              />
            </div>

            <button
              type="submit"
              className="cc-btn cc-btn--primary cc-btn--block"
              disabled={verifyingChain || !verifyInput.trim()}
            >
              <ShieldCheck size={16} strokeWidth={2} aria-hidden="true" />
              <span>{verifyingChain ? 'Verifying on-chain…' : 'Verify on-chain'}</span>
            </button>
          </form>

          {dbMatchStatus === 'MISMATCH' && (
            <div role="alert" className="cc-notice cc-notice--danger">
              <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
              <p>No published report in the ledger matches that hash or period root.</p>
            </div>
          )}

          {dbMatchStatus === 'MATCH' && (
            <div role="status" className="cc-notice cc-notice--success">
              <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
              <p>Canonical database digest matched.</p>
            </div>
          )}

          {chainResult && (
            <div
              role="status"
              className={`cc-notice ${
                chainResult.status === 'VERIFIED'
                  ? 'cc-notice--success'
                  : chainResult.status === 'MISMATCH'
                    ? 'cc-notice--danger'
                    : 'cc-notice--info'
              }`}
            >
              <div>
                <strong>
                  PeriodAnchor ({chainResult.status}): {chainResult.message}
                </strong>
                {chainResult.onChainHash && (
                  <p className="cc-graph-code">On-chain hash: {chainResult.onChainHash}</p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="cc-policy-card" aria-labelledby="published-reports-title">
        <div className="cc-policy-card__head">
          <div>
            <h2 id="published-reports-title">Published reports</h2>
            <p className="cc-policy-card__sub">
              Immutable quarterly snapshots available for public verification and audit download.
            </p>
          </div>

          {stats.years.length > 1 && (
            <div className="cc-registry-pills" role="group" aria-label="Filter reports by year">
              <button
                type="button"
                className={`cc-registry-pill${yearFilter === 'ALL' ? ' is-active' : ''}`}
                aria-pressed={yearFilter === 'ALL'}
                onClick={() => setYearFilter('ALL')}
              >
                All years
              </button>
              {stats.years.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  className={`cc-registry-pill${yearFilter === yr ? ' is-active' : ''}`}
                  aria-pressed={yearFilter === yr}
                  onClick={() => setYearFilter(yr)}
                >
                  {yr}
                </button>
              ))}
            </div>
          )}
        </div>

        {isLoading ? (
          <p className="cc-registry-muted">Loading published reports…</p>
        ) : isError ? (
          <div className="cc-notice cc-notice--danger" role="alert">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
            <p>
              {error instanceof Error
                ? error.message
                : 'Unable to load published reports from the backend.'}
            </p>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="cc-cases-empty">
            <span className="cc-empty__icon" aria-hidden="true">
              <FileSpreadsheet size={22} strokeWidth={1.6} />
            </span>
            <h3>No quarterly reports published yet</h3>
            <p>
              {canGenerate
                ? 'Select a year and quarter above to generate and publish the first canonical ledger snapshot.'
                : 'Published quarterly reports will appear here as soon as an authorized auditor or administrator generates them.'}
            </p>
          </div>
        ) : (
          <ul className="cc-alerts-list">
            {filteredReports.map((r) => {
              const inflowMinor = Number(r.canonicalJson?.totalInflowMinor || 0);
              const outflowMinor = Number(r.canonicalJson?.totalDisbursedMinor || 0);
              const disbursementsCount = Number(r.canonicalJson?.disbursementsCount ?? 0);
              const hashKey = `hash-${r.id}`;
              const rootKey = `root-${r.id}`;
              const hashState = copyFeedback?.key === hashKey ? copyFeedback : null;
              const rootState = copyFeedback?.key === rootKey ? copyFeedback : null;

              return (
                <li key={r.id} className="cc-report-card">
                  <div className="cc-report-card__main">
                    <div className="cc-alert-card__top">
                      <strong className="cc-report-card__title">
                        Q{r.quarter} {r.year} Report (v{r.version})
                      </strong>
                      <span className="cc-bank-status is-verified">Published</span>
                      {r.canonicalJson?.semester?.code && (
                        <span className="cc-pharmacy-muted">
                          {r.canonicalJson.semester.name} ({r.canonicalJson.semester.code})
                        </span>
                      )}
                      {r.createdAt && (
                        <span className="cc-pharmacy-muted">
                          {new Date(r.createdAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    {r.canonicalJson?.meeting?.title && (
                      <p className="cc-pharmacy-muted">{r.canonicalJson.meeting.title}</p>
                    )}

                    <div className="cc-report-metrics">
                      <span>
                        Inflow: <Money amountMinor={inflowMinor} className="cc-bank-amount" />
                      </span>
                      <span>
                        Outflow: <Money amountMinor={outflowMinor} className="cc-bank-amount" />
                      </span>
                      <span>
                        Disbursements: <strong>{disbursementsCount}</strong>
                      </span>
                    </div>

                    <div className="cc-report-hashes">
                      <div className="cc-report-hash-row">
                        <span className="cc-report-hash-label">Canonical hash</span>
                        <code className="cc-graph-code">{r.reportHash}</code>
                        <span className="cc-copy-wrap">
                          <button
                            type="button"
                            className="cc-copy-btn"
                            aria-label={`Copy canonical hash for Q${r.quarter} ${r.year} v${r.version}`}
                            data-copied={hashState?.ok ? '' : undefined}
                            data-failed={hashState && !hashState.ok ? '' : undefined}
                            onClick={() => void handleCopy(hashKey, r.reportHash)}
                          >
                            {hashState?.ok ? (
                              <Check size={14} aria-hidden="true" />
                            ) : (
                              <Copy size={14} aria-hidden="true" />
                            )}
                          </button>
                          <span
                            className={`cc-copy-tip${hashState ? ' is-visible' : ''}`}
                            role="status"
                          >
                            {hashState?.message ?? ''}
                          </span>
                        </span>
                      </div>

                      <div className="cc-report-hash-row">
                        <span className="cc-report-hash-label">Period root</span>
                        <code className="cc-graph-code">{r.periodRoot}</code>
                        <span className="cc-copy-wrap">
                          <button
                            type="button"
                            className="cc-copy-btn"
                            aria-label={`Copy period root for Q${r.quarter} ${r.year} v${r.version}`}
                            data-copied={rootState?.ok ? '' : undefined}
                            data-failed={rootState && !rootState.ok ? '' : undefined}
                            onClick={() => void handleCopy(rootKey, r.periodRoot)}
                          >
                            {rootState?.ok ? (
                              <Check size={14} aria-hidden="true" />
                            ) : (
                              <Copy size={14} aria-hidden="true" />
                            )}
                          </button>
                          <span
                            className={`cc-copy-tip${rootState ? ' is-visible' : ''}`}
                            role="status"
                          >
                            {rootState?.message ?? ''}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="cc-report-card__actions">
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      onClick={() => setPresentingReport(r)}
                    >
                      <Presentation size={14} aria-hidden="true" />
                      <span>Present</span>
                    </button>

                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      onClick={() => {
                        setVerifyReportId(r.id);
                        setVerifyInput(r.reportHash);
                        void runVerification(r.reportHash, r);
                      }}
                    >
                      <ShieldCheck size={14} aria-hidden="true" />
                      <span>Verify</span>
                    </button>

                    <a
                      href={api.getReportPdfUrl(r.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                    >
                      <FileDown size={14} aria-hidden="true" />
                      <span>PDF</span>
                    </a>

                    <button
                      type="button"
                      className="cc-btn cc-btn--primary cc-btn--sm"
                      onClick={() => downloadReportJson(r)}
                    >
                      <Download size={14} aria-hidden="true" />
                      <span>JSON</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {presentingReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="meeting-presentation-title"
          className="cc-policy-card"
        >
          <div className="cc-access-header">
            <div>
              <p className="section-kicker">Malkia Quarterly Membership Briefing</p>
              <h2 id="meeting-presentation-title">
                {presentingReport.canonicalJson?.meeting?.title ||
                  `Q${presentingReport.quarter} ${presentingReport.year} Committee Financial Report`}
              </h2>
              {presentingReport.canonicalJson?.semester?.name && (
                <p className="cc-pharmacy-muted">
                  Semester: {presentingReport.canonicalJson.semester.name} (
                  {presentingReport.canonicalJson.semester.code}) · Academic Year{' '}
                  {presentingReport.canonicalJson.academicYear}
                </p>
              )}
            </div>
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              onClick={() => setPresentingReport(null)}
            >
              <X size={14} aria-hidden="true" />
              <span>Close presentation</span>
            </button>
          </div>

          <div className="cc-policy-summary">
            <article className="cc-policy-stat cc-policy-stat--primary">
              <span className="cc-policy-stat__label">Cash / Mobile Inflow</span>
              <strong className="cc-policy-stat__value">
                <Money
                  amountMinor={Number(presentingReport.canonicalJson?.totalInflowMinor || 0)}
                  currency="KES"
                />
              </strong>
            </article>
            <article className="cc-policy-stat">
              <span className="cc-policy-stat__label">Disbursed to Cases</span>
              <strong className="cc-policy-stat__value">
                <Money
                  amountMinor={Number(presentingReport.canonicalJson?.totalDisbursedMinor || 0)}
                  currency="KES"
                />
              </strong>
            </article>
            <article className="cc-policy-stat">
              <span className="cc-policy-stat__label">Pharmacy In-Kind Units</span>
              <strong className="cc-policy-stat__value">
                {Number(presentingReport.canonicalJson?.inKindUnitsReceived || 0).toLocaleString()}
              </strong>
            </article>
          </div>

          {Array.isArray(presentingReport.canonicalJson?.categoryBreakdown) &&
            presentingReport.canonicalJson.categoryBreakdown.length > 0 && (
              <div>
                <h3>Disbursements by Need Category</h3>
                <ul>
                  {presentingReport.canonicalJson.categoryBreakdown.map(
                    (row: { category: string; amountMinor: string }) => (
                      <li key={row.category}>
                        <strong>{row.category}:</strong>{' '}
                        <Money amountMinor={Number(row.amountMinor)} currency="KES" />
                      </li>
                    )
                  )}
                </ul>
              </div>
            )}

          {presentingReport.canonicalJson?.meeting?.presentationNotes && (
            <p className="cc-pharmacy-muted">
              <strong>Committee notes:</strong>{' '}
              {presentingReport.canonicalJson.meeting.presentationNotes}
            </p>
          )}

          <p className="cc-pharmacy-muted">
            PeriodAnchor Canonical Hash: <code>{presentingReport.reportHash}</code>
          </p>
        </div>
      )}
    </div>
  );
};
