import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { authStore } from '@/store/auth.store';
import { hasPermission } from '@/features/authorization/permissions';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  BenfordAnalysisResponse,
  ForensicAlert,
  ForensicRuleConfig,
  PortalSession,
} from '@/types';

type AlertsTab = 'alerts' | 'benford' | 'rules';
type AlertFilter = 'ALL' | 'OPEN' | 'RESOLVED';
type BenfordDataset = 'combined' | 'disbursements' | 'donations';

const FALLBACK_EXPECTED_BENFORD = [
  { digit: 1, expectedPct: 30.1 },
  { digit: 2, expectedPct: 17.6 },
  { digit: 3, expectedPct: 12.5 },
  { digit: 4, expectedPct: 9.7 },
  { digit: 5, expectedPct: 7.9 },
  { digit: 6, expectedPct: 6.7 },
  { digit: 7, expectedPct: 5.8 },
  { digit: 8, expectedPct: 5.1 },
  { digit: 9, expectedPct: 4.6 },
];

function formatParamLabel(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (ch) => ch.toUpperCase())
    .replace(/\bCid\b/g, 'CID')
    .replace(/\bPct\b/g, '%');
}

function formatParamValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
  if (typeof value === 'number') return value.toLocaleString();
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function severityTone(severity: string): string {
  switch (severity.toUpperCase()) {
    case 'CRITICAL':
      return 'is-critical';
    case 'HIGH':
      return 'is-high';
    case 'MEDIUM':
      return 'is-medium';
    default:
      return 'is-low';
  }
}

export const AlertsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const resolveDialogRef = useRef<HTMLDialogElement | null>(null);

  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get) as {
    session: PortalSession | null;
  };
  const canResolve = Boolean(session && hasPermission(session, 'alert:resolve'));
  const canManageRules = Boolean(session && hasPermission(session, 'rules:manage'));

  const [activeTab, setActiveTab] = useState<AlertsTab>('alerts');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('ALL');
  const [benfordDataset, setBenfordDataset] = useState<BenfordDataset>('combined');
  const [ruleSearch, setRuleSearch] = useState('');

  const [selectedAlert, setSelectedAlert] = useState<ForensicAlert | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [paramDraft, setParamDraft] = useState<Record<string, unknown>>({});
  const [rawJsonDraft, setRawJsonDraft] = useState('');
  const [useRawJsonEditor, setUseRawJsonEditor] = useState(false);

  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const {
    data: alerts = [],
    isLoading: alertsLoading,
    isFetching: alertsFetching,
    isError: alertsError,
    error: alertsErrObj,
    refetch: refetchAlerts,
  } = useQuery<ForensicAlert[]>({
    queryKey: ['forensic-alerts'],
    queryFn: () => api.getForensicAlerts(),
  });

  const {
    data: rules = [],
    isLoading: rulesLoading,
    isFetching: rulesFetching,
    isError: rulesError,
    error: rulesErrObj,
    refetch: refetchRules,
  } = useQuery<ForensicRuleConfig[]>({
    queryKey: ['forensic-rules'],
    queryFn: () => api.getAlertRules(),
  });

  const {
    data: benford,
    isLoading: benfordLoading,
    isFetching: benfordFetching,
    isError: benfordError,
    error: benfordErrObj,
    refetch: refetchBenford,
  } = useQuery<BenfordAnalysisResponse>({
    queryKey: ['forensic-benford'],
    queryFn: () => api.getBenfordAnalysis(),
  });

  useEffect(() => {
    const dialog = resolveDialogRef.current;
    if (!dialog) return;
    if (selectedAlert) {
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
  }, [selectedAlert]);

  const closeResolveDialog = () => {
    const dialog = resolveDialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
    setSelectedAlert(null);
    setResolutionNote('');
    setResolveError(null);
  };

  const handleDialogClose = () => {
    const dialog = resolveDialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    setSelectedAlert(null);
    setResolutionNote('');
    setResolveError(null);
  };

  const rulesById = useMemo(
    () => new Map(rules.map((r) => [r.id, r])),
    [rules]
  );

  const alertCounts = useMemo(() => {
    const open = alerts.filter((a) => a.status !== 'RESOLVED').length;
    const resolved = alerts.filter((a) => a.status === 'RESOLVED').length;
    return { open, resolved, total: alerts.length };
  }, [alerts]);

  const ruleCounts = useMemo(() => {
    const enabled = rules.filter((r) => r.isEnabled).length;
    return { enabled, disabled: rules.length - enabled, total: rules.length };
  }, [rules]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (alertFilter === 'OPEN') return a.status !== 'RESOLVED';
      if (alertFilter === 'RESOLVED') return a.status === 'RESOLVED';
      return true;
    });
  }, [alerts, alertFilter]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
    );
  }, [rules, ruleSearch]);

  const resolveMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => api.resolveAlert(id, note),
    onSuccess: (_res, variables) => {
      queryClient.invalidateQueries({ queryKey: ['forensic-alerts'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      setBanner({
        type: 'ok',
        text: `Alert resolved with audit note: "${variables.note.trim()}".`,
      });
      closeResolveDialog();
    },
    onError: (err: unknown) => {
      setResolveError(
        err instanceof Error ? err.message : 'Unable to resolve alert on the backend.'
      );
    },
  });

  const scanMutation = useMutation({
    mutationFn: () => api.runForensicScan(),
    onSuccess: (res) => {
      setBanner({
        type: 'ok',
        text: `Forensic scan complete: evaluated ${res.rulesRun} active rule(s) and raised ${res.alertsGeneratedCount} new alert(s).`,
      });
      queryClient.invalidateQueries({ queryKey: ['forensic-alerts'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      queryClient.invalidateQueries({ queryKey: ['forensic-benford'] });
    },
    onError: (err: unknown) => {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Forensic scan failed.',
      });
    },
  });

  const updateRuleMutation = useMutation({
    mutationFn: ({
      ruleId,
      isEnabled,
      thresholdParams,
    }: {
      ruleId: string;
      isEnabled?: boolean;
      thresholdParams?: Record<string, unknown>;
    }) => api.updateAlertRule(ruleId, { isEnabled, thresholdParams }),
    onSuccess: (updated) => {
      setBanner({
        type: 'ok',
        text: `Updated rule ${updated.id} (${updated.isEnabled ? 'enabled' : 'disabled'}).`,
      });
      setEditingRuleId(null);
      queryClient.invalidateQueries({ queryKey: ['forensic-rules'] });
    },
    onError: (err: unknown) => {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update forensic rule.',
      });
    },
  });

  const startEditingRule = (rule: ForensicRuleConfig) => {
    const params =
      rule.thresholdParams && typeof rule.thresholdParams === 'object'
        ? { ...rule.thresholdParams }
        : {};
    const entries = Object.entries(params);
    const hasOnlyPrimitives =
      entries.length > 0 &&
      entries.every(
        ([, v]) => typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string'
      );

    setEditingRuleId(rule.id);
    setParamDraft(params);
    setRawJsonDraft(JSON.stringify(params, null, 2));
    setUseRawJsonEditor(!hasOnlyPrimitives);
    setBanner(null);
  };

  const handleSaveRuleParams = (e: React.FormEvent, ruleId: string) => {
    e.preventDefault();
    if (useRawJsonEditor) {
      try {
        const parsed = JSON.parse(rawJsonDraft || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setBanner({ type: 'error', text: 'Threshold parameters must be a JSON object.' });
          return;
        }
        updateRuleMutation.mutate({ ruleId, thresholdParams: parsed });
      } catch {
        setBanner({ type: 'error', text: 'Threshold parameters must be valid JSON.' });
      }
      return;
    }

    updateRuleMutation.mutate({ ruleId, thresholdParams: paramDraft });
  };

  const handleResolveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAlert) return;
    const trimmed = resolutionNote.trim();
    if (trimmed.length < 5) {
      setResolveError('Enter a resolution explanation of at least 5 characters.');
      return;
    }
    setResolveError(null);
    resolveMutation.mutate({ id: selectedAlert.id, note: trimmed });
  };

  const handleRefreshAll = () => {
    void refetchAlerts();
    void refetchRules();
    void refetchBenford();
  };

  const isAnyFetching = alertsFetching || rulesFetching || benfordFetching;
  const activeBenford = benford?.[benfordDataset];
  const expectedCurve =
    benford?.expectedDistribution && benford.expectedDistribution.length === 9
      ? benford.expectedDistribution
      : FALLBACK_EXPECTED_BENFORD;
  const criticalValue = benford?.criticalValue ?? 15.51;
  const benfordSufficient = Boolean(activeBenford && activeBenford.sampleSize >= 20);

  return (
    <div className="access-workspace alerts-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Forensic monitoring</p>
          <h1>Forensic alerts &amp; rule tuning</h1>
          <p className="cc-policy-lead">
            Inspect active anomalies, check Benford&apos;s Law first-digit distributions, and tune detection thresholds in real time.
          </p>
        </div>

        <div className="cc-alerts-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={handleRefreshAll}
            disabled={isAnyFetching}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isAnyFetching ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          {canResolve && (
            <button
              type="button"
              className="cc-btn cc-btn--primary cc-btn--sm"
              onClick={() => scanMutation.mutate()}
              disabled={scanMutation.isPending}
            >
              <Play size={15} strokeWidth={2} aria-hidden="true" />
              <span>{scanMutation.isPending ? 'Scanning…' : 'Run forensic scan'}</span>
            </button>
          )}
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

      <section className="cc-policy-summary" aria-label="Forensic status summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Open alerts</span>
            <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{alertCounts.open}</strong>
          <p className="cc-policy-stat__sub">
            {alertCounts.resolved > 0
              ? `${alertCounts.resolved} resolved in audit log`
              : 'All evaluated rules currently clean'}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Active rules</span>
            <SlidersHorizontal size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {ruleCounts.enabled} / {ruleCounts.total}
          </strong>
          <p className="cc-policy-stat__sub">
            {ruleCounts.disabled === 0
              ? 'All configured checks active'
              : `${ruleCounts.disabled} rule(s) paused`}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Benford curve (R14)</span>
            <BarChart3 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {benford?.combined && benford.combined.sampleSize >= 20
              ? benford.combined.isAnomalous
                ? 'Anomalous drift'
                : 'Within curve'
              : 'Waiting for data'}
          </strong>
          <p className="cc-policy-stat__sub">
            {benford?.combined?.sampleSize ?? 0} combined sample(s) · min 20 for χ²
          </p>
        </article>
      </section>

      <div className="cc-tabs" role="tablist" aria-label="Forensic workspace sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'alerts'}
          className="cc-tab"
          onClick={() => setActiveTab('alerts')}
        >
          <AlertTriangle size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Alerts queue</span>
          {alertCounts.open > 0 && <span className="cc-tab__count">{alertCounts.open}</span>}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'benford'}
          className="cc-tab"
          onClick={() => setActiveTab('benford')}
        >
          <BarChart3 size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Benford&apos;s Law (R14)</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rules'}
          className="cc-tab"
          onClick={() => setActiveTab('rules')}
        >
          <SlidersHorizontal size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Rule tuning</span>
          <span className="cc-tab__count">{ruleCounts.total}</span>
        </button>
      </div>

      {activeTab === 'alerts' && (
        <section className="cc-policy-card" aria-labelledby="alerts-queue-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="alerts-queue-title">Forensic alerts queue</h2>
              <p className="cc-policy-card__sub">
                Open anomalies require an auditable explanation before they can be marked resolved.
              </p>
            </div>

            <div className="cc-registry-pills" role="group" aria-label="Filter alerts by status">
              {(
                [
                  { id: 'ALL', label: `All (${alertCounts.total})` },
                  { id: 'OPEN', label: `Open (${alertCounts.open})` },
                  { id: 'RESOLVED', label: `Resolved (${alertCounts.resolved})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`cc-registry-pill${alertFilter === opt.id ? ' is-active' : ''}`}
                  aria-pressed={alertFilter === opt.id}
                  onClick={() => setAlertFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {alertsLoading ? (
            <p className="cc-registry-muted">Loading forensic alerts…</p>
          ) : alertsError ? (
            <div className="cc-notice cc-notice--danger" role="alert">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <p>
                {alertsErrObj instanceof Error
                  ? alertsErrObj.message
                  : 'Unable to load forensic alerts from the backend.'}
              </p>
            </div>
          ) : filteredAlerts.length === 0 ? (
            <div className="cc-cases-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <ShieldCheck size={22} strokeWidth={1.6} />
              </span>
              <h3>
                {alerts.length === 0
                  ? 'All rules evaluated clean'
                  : 'No alerts match this status filter'}
              </h3>
              <p>
                {alerts.length === 0
                  ? 'No open forensic anomalies were detected. Run a forensic scan anytime to re-evaluate the ledger.'
                  : 'Switch back to All to review every alert in the audit log.'}
              </p>
            </div>
          ) : (
            <ul className="cc-alerts-list">
              {filteredAlerts.map((alert) => {
                const resolvedTitle = rulesById.get(alert.ruleId)?.name ?? alert.ruleTitle;
                return (
                  <li key={alert.id} className="cc-alert-card">
                    <div className="cc-alert-card__main">
                      <div className="cc-alert-card__top">
                        <strong className="cc-cases-ref">{alert.ruleId}</strong>
                        <span className="cc-alert-card__title">{resolvedTitle}</span>
                        <span className={`cc-severity ${severityTone(alert.severity)}`}>
                          {alert.severity}
                        </span>
                        <span className="cc-cases-cat">Risk {alert.riskScore}/100</span>
                      </div>

                      <p className="cc-alert-card__why">{alert.why}</p>

                      <p className="cc-bank-item__meta">
                        Target: <strong>{alert.subjectKind}</strong> · Detected{' '}
                        {new Date(alert.createdAt).toLocaleString()}
                      </p>

                      {alert.status === 'RESOLVED' && alert.resolutionNote && (
                        <p className="cc-alert-card__note">
                          <strong>Resolution note:</strong> {alert.resolutionNote}
                        </p>
                      )}
                    </div>

                    <div className="cc-alert-card__action">
                      {alert.status === 'RESOLVED' ? (
                        <span className="cc-bank-status is-verified">Resolved</span>
                      ) : canResolve ? (
                        <button
                          type="button"
                          className="cc-btn cc-btn--secondary cc-btn--sm"
                          onClick={() => {
                            setSelectedAlert(alert);
                            setResolutionNote('');
                            setResolveError(null);
                          }}
                        >
                          Investigate &amp; resolve
                        </button>
                      ) : (
                        <span className="cc-bank-status is-pending">Open</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {activeTab === 'benford' && (
        <section className="cc-policy-card" aria-labelledby="benford-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="benford-title">Benford&apos;s Law first-digit distribution (Rule R14)</h2>
              <p className="cc-policy-card__sub">
                Compares observed leading digits of KES transactions against the expected Benford curve (χ² critical value {criticalValue}).
              </p>
            </div>

            <div className="cc-registry-pills" role="group" aria-label="Select Benford dataset">
              {(
                [
                  { id: 'combined', label: 'Combined' },
                  { id: 'disbursements', label: 'Disbursements' },
                  { id: 'donations', label: 'Donations' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`cc-registry-pill${benfordDataset === opt.id ? ' is-active' : ''}`}
                  aria-pressed={benfordDataset === opt.id}
                  onClick={() => setBenfordDataset(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {benfordLoading ? (
            <p className="cc-registry-muted">Calculating Benford distribution…</p>
          ) : benfordError ? (
            <div className="cc-notice cc-notice--danger" role="alert">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <p>
                {benfordErrObj instanceof Error
                  ? benfordErrObj.message
                  : 'Unable to load Benford analysis from the backend.'}
              </p>
            </div>
          ) : (
            <div className="cc-benford-wrap">
              <div className="cc-benford-metrics">
                <div>
                  <span>Samples</span>
                  <strong>{activeBenford?.sampleSize ?? 0}</strong>
                </div>
                <div>
                  <span>Chi-square (χ²)</span>
                  <strong>
                    {activeBenford?.chiSquare ?? 0} / {criticalValue}
                  </strong>
                </div>
                <div>
                  <span>Evaluation</span>
                  <strong
                    className={
                      benfordSufficient
                        ? activeBenford?.isAnomalous
                          ? 'cc-text-danger'
                          : 'cc-text-success'
                        : 'cc-text-muted'
                    }
                  >
                    {benfordSufficient
                      ? activeBenford?.isAnomalous
                        ? 'Anomalous drift'
                        : 'Within expected curve'
                      : 'Insufficient sample (< 20)'}
                  </strong>
                </div>
              </div>

              <div className="cc-benford-legend" aria-hidden="true">
                <span>
                  <i className="cc-benford-swatch is-observed" /> Observed
                </span>
                <span>
                  <i className="cc-benford-swatch is-expected" /> Expected (Benford)
                </span>
              </div>

              <div className="cc-benford-chart" role="list" aria-label="Leading digits 1 through 9">
                {expectedCurve.map(({ digit, expectedPct }) => {
                  const row = activeBenford?.distribution?.[String(digit)];
                  const observedPct = row?.observedPct ?? 0;
                  return (
                    <div key={digit} className="cc-benford-row" role="listitem">
                      <span className="cc-benford-digit">#{digit}</span>
                      <div className="cc-benford-track">
                        <div
                          className="cc-benford-bar is-expected"
                          style={{ width: `${Math.min(100, expectedPct * 2.6)}%` }}
                          title={`Expected ${expectedPct.toFixed(1)}%`}
                        />
                        <div
                          className="cc-benford-bar is-observed"
                          style={{ width: `${Math.min(100, observedPct * 2.6)}%` }}
                          title={`Observed ${observedPct.toFixed(1)}%`}
                        />
                      </div>
                      <span className="cc-benford-values">
                        <strong>{observedPct.toFixed(1)}%</strong>
                        <span> / exp {expectedPct.toFixed(1)}%</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {activeTab === 'rules' && (
        <section className="cc-policy-card" aria-labelledby="rules-config-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="rules-config-title">Forensic rule configuration &amp; thresholds</h2>
              <p className="cc-policy-card__sub">
                Enable, pause, or tune parameters persisted to the backend forensic rule store.
              </p>
            </div>

            <search className="cc-pharmacy-toolbar">
              <div className="cc-pharmacy-search">
                <Search size={15} aria-hidden="true" />
                <label htmlFor="forensic-rule-search" className="cc-sr-only">
                  Filter forensic rules
                </label>
                <input
                  id="forensic-rule-search"
                  type="search"
                  placeholder="Filter rules by ID or name"
                  value={ruleSearch}
                  onChange={(e) => setRuleSearch(e.target.value)}
                />
              </div>
            </search>
          </div>

          {rulesLoading ? (
            <p className="cc-registry-muted">Loading forensic rules…</p>
          ) : rulesError ? (
            <div className="cc-notice cc-notice--danger" role="alert">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <p>
                {rulesErrObj instanceof Error
                  ? rulesErrObj.message
                  : 'Unable to load forensic rules from the backend.'}
              </p>
            </div>
          ) : filteredRules.length === 0 ? (
            <div className="cc-cases-empty">
              <h3>No forensic rules match your filter</h3>
              <p>Clear the filter to see every configured rule.</p>
            </div>
          ) : (
            <ul className="cc-alerts-list">
              {filteredRules.map((rule) => {
                const isEditing = editingRuleId === rule.id;
                const params = Object.entries(rule.thresholdParams ?? {});
                return (
                  <li key={rule.id} className={`cc-rule-card${rule.isEnabled ? '' : ' is-paused'}`}>
                    <div className="cc-rule-card__main">
                      <div className="cc-alert-card__top">
                        <strong className="cc-cases-ref">{rule.id}</strong>
                        <span className="cc-alert-card__title">{rule.name}</span>
                        <span className={`cc-severity ${severityTone(rule.severity)}`}>
                          {rule.severity}
                        </span>
                      </div>

                      <p className="cc-alert-card__why">{rule.description}</p>

                      {!isEditing ? (
                        params.length > 0 && (
                          <div className="cc-rule-params">
                            {params.map(([key, value]) => (
                              <span key={key} className="cc-rule-param-chip">
                                <span>{formatParamLabel(key)}:</span>{' '}
                                <strong>{formatParamValue(value)}</strong>
                              </span>
                            ))}
                          </div>
                        )
                      ) : (
                        <form
                          noValidate
                          className="cc-rule-editor"
                          onSubmit={(e) => handleSaveRuleParams(e, rule.id)}
                          aria-label={`Tune threshold for ${rule.id}`}
                        >
                          {!useRawJsonEditor ? (
                            <div className="cc-rule-editor__fields">
                              {Object.entries(paramDraft).map(([key, value]) => {
                                const inputId = `rule-${rule.id}-${key}`;
                                if (typeof value === 'boolean') {
                                  return (
                                    <label key={key} htmlFor={inputId} className="cc-rule-bool-field">
                                      <input
                                        id={inputId}
                                        type="checkbox"
                                        checked={value}
                                        onChange={(e) =>
                                          setParamDraft((prev) => ({
                                            ...prev,
                                            [key]: e.target.checked,
                                          }))
                                        }
                                      />
                                      <span>{formatParamLabel(key)}</span>
                                    </label>
                                  );
                                }
                                if (typeof value === 'number') {
                                  return (
                                    <div key={key} className="cc-policy-field">
                                      <label htmlFor={inputId}>{formatParamLabel(key)}</label>
                                      <input
                                        id={inputId}
                                        type="number"
                                        step="any"
                                        value={Number.isFinite(value) ? value : 0}
                                        onChange={(e) =>
                                          setParamDraft((prev) => ({
                                            ...prev,
                                            [key]: e.target.value === '' ? 0 : Number(e.target.value),
                                          }))
                                        }
                                      />
                                    </div>
                                  );
                                }
                                return (
                                  <div key={key} className="cc-policy-field">
                                    <label htmlFor={inputId}>{formatParamLabel(key)}</label>
                                    <input
                                      id={inputId}
                                      type="text"
                                      value={String(value ?? '')}
                                      onChange={(e) =>
                                        setParamDraft((prev) => ({
                                          ...prev,
                                          [key]: e.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="cc-policy-field">
                              <label htmlFor={`rule-json-${rule.id}`}>Threshold JSON</label>
                              <textarea
                                id={`rule-json-${rule.id}`}
                                rows={3}
                                className="cc-bank-csv"
                                value={rawJsonDraft}
                                onChange={(e) => setRawJsonDraft(e.target.value)}
                              />
                            </div>
                          )}

                          <div className="cc-rule-editor__actions">
                            <button
                              type="submit"
                              className="cc-btn cc-btn--primary cc-btn--sm"
                              disabled={updateRuleMutation.isPending}
                            >
                              {updateRuleMutation.isPending ? 'Saving…' : 'Save threshold'}
                            </button>
                            <button
                              type="button"
                              className="cc-btn cc-btn--secondary cc-btn--sm"
                              onClick={() => setEditingRuleId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </div>

                    {canManageRules && (
                      <div className="cc-rule-card__controls">
                        <label className="cc-rule-switch-wrap">
                          <input
                            type="checkbox"
                            role="switch"
                            className="cc-rule-switch"
                            checked={rule.isEnabled}
                            disabled={updateRuleMutation.isPending}
                            aria-label={`${rule.isEnabled ? 'Disable' : 'Enable'} rule ${rule.id}`}
                            onChange={(e) =>
                              updateRuleMutation.mutate({
                                ruleId: rule.id,
                                isEnabled: e.target.checked,
                              })
                            }
                          />
                          <span>{rule.isEnabled ? 'Enabled' : 'Paused'}</span>
                        </label>

                        {!isEditing && (
                          <button
                            type="button"
                            className="cc-btn cc-btn--secondary cc-btn--sm"
                            onClick={() => startEditingRule(rule)}
                          >
                            Tune
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <dialog
        ref={resolveDialogRef}
        className="cc-pharmacy-dialog"
        aria-labelledby="resolve-alert-title"
        onClose={handleDialogClose}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        {selectedAlert && (
          <div className="cc-pharmacy-dialog__panel">
            <header className="cc-pharmacy-dialog__head">
              <div>
                <h1 id="resolve-alert-title">
                  Resolve {selectedAlert.ruleId}:{' '}
                  {rulesById.get(selectedAlert.ruleId)?.name ?? selectedAlert.ruleTitle}
                </h1>
                <p className="cc-policy-card__sub">
                  Severity {selectedAlert.severity} · Risk {selectedAlert.riskScore}/100
                </p>
              </div>
              <button
                type="button"
                className="cc-icon-btn"
                aria-label="Close resolution dialog"
                onClick={closeResolveDialog}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>

            <form
              noValidate
              onSubmit={handleResolveSubmit}
              className="cc-inv-form"
              aria-labelledby="resolve-alert-title"
            >
              <div className="cc-pharmacy-dialog__meta">
                <span>{selectedAlert.why}</span>
              </div>

              {resolveError && (
                <div role="alert" className="cc-notice cc-notice--danger">
                  <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
                  <p>{resolveError}</p>
                </div>
              )}

              <div className="cc-policy-field">
                <label htmlFor="resolve-alert-note">Resolution explanation</label>
                <span id="resolve-note-hint" className="cc-policy-field__hint">
                  Minimum 5 characters. Recorded permanently in the forensic audit log.
                </span>
                <textarea
                  id="resolve-alert-note"
                  name="notes"
                  rows={3}
                  autoFocus
                  required
                  minLength={5}
                  placeholder="Enter verification findings and disposition"
                  value={resolutionNote}
                  onChange={(e) => {
                    setResolutionNote(e.target.value);
                    if (resolveError) setResolveError(null);
                  }}
                  aria-describedby="resolve-note-hint"
                />
              </div>

              <div className="cc-pharmacy-dialog__actions">
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={closeResolveDialog}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cc-btn cc-btn--primary cc-btn--sm"
                  disabled={resolveMutation.isPending}
                >
                  {resolveMutation.isPending ? 'Recording…' : 'Mark resolved'}
                </button>
              </div>
            </form>
          </div>
        )}
      </dialog>
    </div>
  );
};
