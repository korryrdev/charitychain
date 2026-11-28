import { Link } from 'react-router-dom';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../features/authentication/hooks/useAuth';
import { adminApi } from '../../features/administration/services/admin.api';
import { getErrorMessage } from '../../services/errorMapper';

interface MfaSetupResult {
  totpURI?: string;
  totpUri?: string;
  backupCodes?: string[];
}

interface AuditEventItem {
  id: string;
  sequence: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  actorId?: string | null;
  reason?: string | null;
  createdAt: string;
  eventHash?: string | null;
}

interface AuditIntegrityResult {
  valid: boolean;
  checked?: number;
  headHash?: string | null;
  failedSequence?: string;
}

interface ActiveSessionItem {
  id: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
  current: boolean;
}

interface AuditLogListResponse {
  items?: AuditEventItem[];
  total?: number;
  page?: number;
  pageSize?: number;
}

interface ActiveSessionListResponse {
  sessions?: ActiveSessionItem[];
}

type SecurityTab = 'audit' | 'access' | 'sessions';
type SortColumn = 'sequence' | 'action' | 'entityType' | 'createdAt';
type SortDirection = 'ascending' | 'descending';

const PAGE_SIZE = 25;
const LIVE_POLL_MS = 30_000;
const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function SecurityIncidentsPage() {
  const { session, enableMfa, verifyMfa } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<SecurityTab>('audit');
  const [searchDraft, setSearchDraft] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [sortColumn, setSortColumn] = useState<SortColumn>('sequence');
  const [sortDirection, setSortDirection] = useState<SortDirection>('descending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  const [exporting, setExporting] = useState(false);

  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState<MfaSetupResult | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaPending, setMfaPending] = useState(false);
  const [verifyingMfa, setVerifyingMfa] = useState(false);

  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === submittedQuery) return;
    const timer = window.setTimeout(() => {
      setSubmittedQuery(trimmed);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchDraft, submittedQuery]);

  const auditQuery = useQuery<AuditLogListResponse>({
    queryKey: ['security-audit-logs', { q: submittedQuery, page, pageSize: PAGE_SIZE }],
    queryFn: async () =>
      (await adminApi.auditLogs({
        q: submittedQuery || undefined,
        page,
        pageSize: PAGE_SIZE,
      })) as AuditLogListResponse,
    refetchOnWindowFocus: true,
    refetchInterval: LIVE_POLL_MS,
    staleTime: 10_000,
  });

  const integrityQuery = useQuery<AuditIntegrityResult>({
    queryKey: ['security-audit-integrity'],
    queryFn: async () =>
      (await adminApi.verifyAuditIntegrity()) as unknown as AuditIntegrityResult,
    refetchOnWindowFocus: true,
    refetchInterval: LIVE_POLL_MS,
    staleTime: 10_000,
  });

  const sessionsQuery = useQuery<ActiveSessionListResponse>({
    queryKey: ['security-sessions'],
    queryFn: async () => (await adminApi.mySessions()) as ActiveSessionListResponse,
    refetchOnWindowFocus: true,
    refetchInterval: LIVE_POLL_MS,
    staleTime: 10_000,
  });

  const events = useMemo(() => auditQuery.data?.items ?? [], [auditQuery.data]);
  const auditTotal =
    typeof auditQuery.data?.total === 'number' ? auditQuery.data.total : events.length;
  const totalPages = Math.max(1, Math.ceil(auditTotal / PAGE_SIZE));
  const integrity = integrityQuery.data ?? null;
  const sessions = useMemo(() => sessionsQuery.data?.sessions ?? [], [sessionsQuery.data]);

  const isRefreshing =
    auditQuery.isFetching || integrityQuery.isFetching || sessionsQuery.isFetching;

  const handleRefreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['security-audit-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['security-audit-integrity'] }),
      queryClient.invalidateQueries({ queryKey: ['security-sessions'] }),
    ]);
  };

  const verifyChainMutation = useMutation({
    mutationFn: async () =>
      (await adminApi.verifyAuditIntegrity()) as unknown as AuditIntegrityResult,
    onSuccess: async (res) => {
      queryClient.setQueryData(['security-audit-integrity'], res);
      await queryClient.invalidateQueries({ queryKey: ['security-audit-logs'] });
      setBanner({
        type: res.valid ? 'ok' : 'error',
        text: res.valid
          ? `Audit chain verified cleanly across ${res.checked ?? 0} retained event(s).`
          : `Audit chain mismatch detected at sequence #${res.failedSequence ?? 'unknown'}.`,
      });
    },
    onError: (cause: unknown) => {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to verify audit chain integrity.'),
      });
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      await adminApi.revokeSession(sessionId);
      return sessionId;
    },
    onSuccess: async (sessionId) => {
      queryClient.setQueryData<ActiveSessionListResponse>(['security-sessions'], (prev) => ({
        sessions: (prev?.sessions ?? []).filter((s) => s.id !== sessionId),
      }));
      setBanner({ type: 'ok', text: 'Session revoked and recorded in the audit trail.' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['security-sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['security-audit-logs'] }),
        queryClient.invalidateQueries({ queryKey: ['security-audit-integrity'] }),
      ]);
    },
    onError: (cause: unknown) => {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to revoke session.'),
      });
    },
  });

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmittedQuery(searchDraft.trim());
    setPage(1);
  };

  const handleExportAudit = async () => {
    setExporting(true);
    setBanner(null);
    try {
      const payload = await adminApi.exportAuditLogs({
        q: submittedQuery || undefined,
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `charitychain-audit-log-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setBanner({ type: 'ok', text: 'Audit log snapshot exported as JSON.' });
    } catch (cause: unknown) {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Unable to export audit log snapshot.'),
      });
    } finally {
      setExporting(false);
    }
  };

  const beginMfa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMfaPending(true);
    setMfaError(null);
    try {
      setSetup((await enableMfa(password)) as MfaSetupResult);
      setPassword('');
    } catch (cause: unknown) {
      setMfaError(getErrorMessage(cause, 'Failed to prepare authenticator setup.'));
    } finally {
      setMfaPending(false);
    }
  };

  const confirmMfa = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mfaCode.trim()) return;
    setVerifyingMfa(true);
    setMfaError(null);
    try {
      await verifyMfa({ code: mfaCode.trim() });
      setSetup(null);
      setMfaCode('');
      setBanner({
        type: 'ok',
        text: 'Multi-factor authentication verified and enabled for this session.',
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['security-audit-logs'] }),
        queryClient.invalidateQueries({ queryKey: ['security-audit-integrity'] }),
        queryClient.invalidateQueries({ queryKey: ['security-sessions'] }),
      ]);
    } catch (cause: unknown) {
      setMfaError(getErrorMessage(cause, 'Invalid authenticator code. Please try again.'));
    } finally {
      setVerifyingMfa(false);
    }
  };

  const sortedEvents = useMemo(() => {
    const copy = [...events];
    const factor = sortDirection === 'ascending' ? 1 : -1;
    copy.sort((a, b) => {
      if (sortColumn === 'sequence') {
        return factor * (Number(a.sequence) - Number(b.sequence));
      }
      if (sortColumn === 'createdAt') {
        return factor * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      }
      if (sortColumn === 'action') {
        return factor * textCollator.compare(a.action, b.action);
      }
      return factor * textCollator.compare(a.entityType, b.entityType);
    });
    return copy;
  }, [events, sortColumn, sortDirection]);

  const handleSort = (column: SortColumn, label: string) => {
    const nextDirection: SortDirection =
      sortColumn === column && sortDirection === 'ascending' ? 'descending' : 'ascending';
    setSortColumn(column);
    setSortDirection(nextDirection);
    setSortAnnouncement(`Sorted by ${label}, ${nextDirection}, ${sortedEvents.length} rows`);
  };

  const renderSortIcon = (column: SortColumn) => {
    if (sortColumn !== column) {
      return <ArrowUpDown size={13} aria-hidden="true" />;
    }
    return sortDirection === 'ascending' ? (
      <ArrowUp size={13} aria-hidden="true" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" />
    );
  };

  return (
    <main className="portal-page admin-page access-workspace security-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Security &amp; audit</p>
          <h1>Protect administrative access</h1>
          <p className="cc-policy-lead">
            Inspect the hash-chained audit ledger, verify cryptographic integrity, manage active sessions, and enforce MFA safeguards.
          </p>
        </div>

        <div className="cc-alerts-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void handleRefreshAll()}
            disabled={isRefreshing}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            className="cc-btn cc-btn--primary cc-btn--sm"
            onClick={() => verifyChainMutation.mutate()}
            disabled={verifyChainMutation.isPending}
          >
            <ShieldCheck size={15} strokeWidth={2} aria-hidden="true" />
            <span>{verifyChainMutation.isPending ? 'Verifying…' : 'Verify audit chain'}</span>
          </button>
        </div>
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

      <section className="cc-policy-summary" aria-label="Security status summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Audit chain integrity</span>
            <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {integrity ? (integrity.valid ? 'Verified' : 'Broken') : 'Pending'}
          </strong>
          <p className="cc-policy-stat__sub">
            {integrity?.valid
              ? `${integrity.checked ?? auditTotal} retained event(s) verified`
              : `${auditTotal} retained audit event(s)`}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Authenticator MFA</span>
            <KeyRound size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {session?.mfaVerified ? 'Enabled' : 'Setup required'}
          </strong>
          <p className="cc-policy-stat__sub">
            {session?.mfaVerified
              ? 'TOTP verified for high-risk actions'
              : 'Required for staff and role changes'}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Active sessions</span>
            <MonitorSmartphone size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{sessions.length}</strong>
          <p className="cc-policy-stat__sub">Signed-in browser or device session(s)</p>
        </article>
      </section>

      <div className="cc-tabs" role="tablist" aria-label="Audit and security views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'audit'}
          className="cc-tab"
          onClick={() => setTab('audit')}
        >
          <Shield size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Audit log</span>
          <span className="cc-tab__count">{auditTotal}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'access'}
          className="cc-tab"
          onClick={() => setTab('access')}
        >
          <KeyRound size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Access &amp; MFA</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sessions'}
          className="cc-tab"
          onClick={() => setTab('sessions')}
        >
          <MonitorSmartphone size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Active sessions</span>
          {sessions.length > 0 && <span className="cc-tab__count">{sessions.length}</span>}
        </button>
      </div>

      {tab === 'audit' && (
        <section className="cc-policy-card" aria-labelledby="audit-log-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="audit-log-title">Retained audit events</h2>
              <p className="cc-policy-card__sub">
                Append-only, hash-chained record of administrative, financial, and access changes. Auto-syncs every 30s and on window focus.
              </p>
            </div>

            <div className="cc-security-toolbar">
              <form role="search" className="cc-pharmacy-toolbar" onSubmit={handleSearchSubmit}>
                <div className="cc-pharmacy-search">
                  <Search size={15} aria-hidden="true" />
                  <label htmlFor="audit-event-search" className="cc-sr-only">
                    Search audit events
                  </label>
                  <input
                    id="audit-event-search"
                    type="search"
                    placeholder="Search action, entity, or reason"
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                  />
                </div>
              </form>

              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--sm"
                onClick={() => void handleExportAudit()}
                disabled={exporting || auditTotal === 0}
              >
                <Download size={14} aria-hidden="true" />
                <span>{exporting ? 'Exporting…' : 'Export JSON'}</span>
              </button>
            </div>
          </div>

          {integrity?.valid && integrity.headHash && (
            <div className="cc-security-head-hash">
              <span>Chain head hash</span>
              <code className="cc-graph-code">{integrity.headHash}</code>
            </div>
          )}

          <span className="cc-sr-only" role="status">
            {sortAnnouncement}
          </span>

          {auditQuery.isLoading ? (
            <p className="cc-registry-muted">Loading retained audit events…</p>
          ) : auditQuery.isError ? (
            <div role="alert" className="cc-notice cc-notice--danger">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <p>{getErrorMessage(auditQuery.error, 'Failed to load audit events.')}</p>
            </div>
          ) : sortedEvents.length === 0 ? (
            <div className="cc-cases-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <Shield size={22} strokeWidth={1.6} />
              </span>
              <h3>
                {submittedQuery
                  ? 'No audit events match your search'
                  : 'No audit events recorded yet'}
              </h3>
              <p>
                {submittedQuery
                  ? 'Clear the search filter to review every retained audit event.'
                  : 'Administrative actions and security transitions will appear here automatically.'}
              </p>
            </div>
          ) : (
            <>
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="audit-log-title"
                className="cc-responsive-table-wrap"
              >
                <table className="cc-responsive-table cc-audit-table">
                  <caption className="cc-sr-only">
                    Sortable hash-chained administrative audit events
                  </caption>
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        aria-sort={sortColumn === 'sequence' ? sortDirection : undefined}
                      >
                        <button
                          type="button"
                          className="cc-sort-btn"
                          onClick={() => handleSort('sequence', 'Sequence')}
                        >
                          <span>Seq</span>
                          {renderSortIcon('sequence')}
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={sortColumn === 'action' ? sortDirection : undefined}
                      >
                        <button
                          type="button"
                          className="cc-sort-btn"
                          onClick={() => handleSort('action', 'Action')}
                        >
                          <span>Action</span>
                          {renderSortIcon('action')}
                        </button>
                      </th>
                      <th
                        scope="col"
                        aria-sort={sortColumn === 'entityType' ? sortDirection : undefined}
                      >
                        <button
                          type="button"
                          className="cc-sort-btn"
                          onClick={() => handleSort('entityType', 'Entity')}
                        >
                          <span>Entity</span>
                          {renderSortIcon('entityType')}
                        </button>
                      </th>
                      <th scope="col">Reason / detail</th>
                      <th
                        scope="col"
                        aria-sort={sortColumn === 'createdAt' ? sortDirection : undefined}
                      >
                        <button
                          type="button"
                          className="cc-sort-btn"
                          onClick={() => handleSort('createdAt', 'Timestamp')}
                        >
                          <span>Timestamp</span>
                          {renderSortIcon('createdAt')}
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedEvents.map((ev) => (
                      <tr key={ev.id}>
                        <th scope="row" className="cc-pharmacy-num">
                          #{ev.sequence}
                        </th>
                        <td>
                          <strong className="cc-cases-ref">{ev.action}</strong>
                        </td>
                        <td>
                          <span className="cc-cases-cat">{ev.entityType}</span>
                        </td>
                        <td className="cc-pharmacy-muted">{ev.reason || '—'}</td>
                        <td className="cc-pharmacy-muted">
                          <time dateTime={ev.createdAt}>
                            {new Date(ev.createdAt).toLocaleString()}
                          </time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <nav className="cc-security-pagination" aria-label="Audit log pages">
                  <span className="cc-pharmacy-muted">
                    Page {page} of {totalPages} · {auditTotal} total event(s)
                  </span>
                  <div className="cc-security-pagination__actions">
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      disabled={page <= 1 || auditQuery.isFetching}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={14} aria-hidden="true" />
                      <span>Previous</span>
                    </button>
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      disabled={page >= totalPages || auditQuery.isFetching}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <span>Next</span>
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </nav>
              )}
            </>
          )}
        </section>
      )}

      {tab === 'access' && (
        <div className="cc-reports-tools">
          <section className="cc-policy-card" aria-labelledby="mfa-section-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <KeyRound size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="mfa-section-title">Authenticator app (MFA)</h2>
                <p className="cc-policy-card__sub">
                  TOTP two-factor protection for privileged staff and role operations.
                </p>
              </div>
            </div>

            {session?.mfaVerified ? (
              <div role="status" className="cc-notice cc-notice--success">
                <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
                <p>Multi-factor authentication is active and verified for this account.</p>
              </div>
            ) : (
              <form noValidate onSubmit={beginMfa} className="cc-inv-form">
                <p className="cc-policy-card__sub">
                  Set up an authenticator app before creating staff accounts, changing roles, or suspending access.
                </p>

                {mfaError && (
                  <div role="alert" className="cc-notice cc-notice--danger">
                    <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
                    <p>{mfaError}</p>
                  </div>
                )}

                <div className="cc-policy-field">
                  <label htmlFor="mfa-confirm-password">Confirm your password</label>
                  <input
                    id="mfa-confirm-password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter current password"
                  />
                </div>

                <button
                  type="submit"
                  className="cc-btn cc-btn--primary cc-btn--block"
                  disabled={mfaPending || !password}
                >
                  {mfaPending ? 'Preparing setup…' : 'Set up authenticator'}
                </button>
              </form>
            )}

            {setup && !session?.mfaVerified && (
              <div className="cc-security-mfa-result">
                <p>
                  Add this setup URI to your authenticator app, then enter the 6-digit code below to activate MFA immediately.
                </p>
                <code className="cc-graph-code">
                  {setup.totpURI ??
                    setup.totpUri ??
                    'Authenticator setup was created. Use the code shown by your authenticator application.'}
                </code>
                {setup.backupCodes?.length ? (
                  <div className="cc-security-backup-codes">
                    <strong>Backup codes (shown once — store offline)</strong>
                    <pre>{setup.backupCodes.join('\n')}</pre>
                  </div>
                ) : null}

                <form noValidate onSubmit={confirmMfa} className="cc-security-mfa-verify">
                  <div className="cc-policy-field">
                    <label htmlFor="mfa-verify-code">Authenticator 6-digit code</label>
                    <input
                      id="mfa-verify-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    className="cc-btn cc-btn--primary cc-btn--sm"
                    disabled={verifyingMfa || mfaCode.trim().length < 6}
                  >
                    {verifyingMfa ? 'Verifying code…' : 'Verify & enable MFA'}
                  </button>
                </form>
              </div>
            )}
          </section>

          <section className="cc-policy-card" aria-labelledby="safeguards-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <ShieldCheck size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="safeguards-title">Administrative safeguards</h2>
                <p className="cc-policy-card__sub">
                  Enforced controls governing super-administrator authority.
                </p>
              </div>
            </div>

            <ul className="cc-security-safeguards">
              <li>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>High-risk user creation and role changes require verified MFA.</span>
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Session revocation and account-status updates append to the audit chain.</span>
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>
                  Suspected fraud and anomalies are triaged in{' '}
                  <Link to="/app/alerts" className="cc-link">
                    forensic alerts
                  </Link>
                  .
                </span>
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>
                  Donor references remain masked; the{' '}
                  <Link to="/admin/donor-identity" className="cc-link">
                    audited reveal console
                  </Link>{' '}
                  requires a logged justification.
                </span>
              </li>
            </ul>
          </section>
        </div>
      )}

      {tab === 'sessions' && (
        <section className="cc-policy-card" aria-labelledby="sessions-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="sessions-title">Active account sessions</h2>
              <p className="cc-policy-card__sub">
                Review devices currently signed into your administrator account and revoke unrecognized sessions.
              </p>
            </div>
          </div>

          {sessionsQuery.isLoading ? (
            <p className="cc-registry-muted">Loading active sessions…</p>
          ) : sessionsQuery.isError ? (
            <div role="alert" className="cc-notice cc-notice--danger">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <p>{getErrorMessage(sessionsQuery.error, 'Failed to load active sessions.')}</p>
            </div>
          ) : sessions.length === 0 ? (
            <div className="cc-cases-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <MonitorSmartphone size={22} strokeWidth={1.6} />
              </span>
              <h3>No active sessions returned</h3>
              <p>Active authenticated sessions for your account appear here.</p>
            </div>
          ) : (
            <ul className="cc-bank-list">
              {sessions.map((item) => {
                const isRevokingThis =
                  revokeSessionMutation.isPending && revokeSessionMutation.variables === item.id;
                return (
                  <li key={item.id} className="cc-bank-item">
                    <div className="cc-bank-item__info">
                      <div className="cc-bank-item__top">
                        <strong className="cc-cases-ref">{item.ipAddress || 'Unknown IP'}</strong>
                        {item.current && (
                          <span className="cc-bank-status is-verified">Current session</span>
                        )}
                      </div>
                      <p className="cc-bank-item__meta">
                        {item.userAgent || 'Browser session'}
                        {item.expiresAt && (
                          <>
                            {' · '}Expires {new Date(item.expiresAt).toLocaleString()}
                          </>
                        )}
                      </p>
                    </div>

                    <div className="cc-bank-item__right">
                      {!item.current && (
                        <button
                          type="button"
                          className="cc-btn cc-btn--secondary cc-btn--sm"
                          disabled={isRevokingThis}
                          onClick={() => revokeSessionMutation.mutate(item.id)}
                        >
                          <LogOut size={14} aria-hidden="true" />
                          <span>{isRevokingThis ? 'Revoking…' : 'Revoke'}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
