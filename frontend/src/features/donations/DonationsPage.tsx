import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Money } from '@/components/Money';
import { useAuth } from '@/app/auth/AuthContext';
import { api } from '@/lib/api';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  FileSpreadsheet,
  RefreshCw,
  Scale,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { BankDeposit, BankReconciliationReport, NeedCategory } from '@/types';

const NEED_CATEGORIES: NeedCategory[] = ['FEES', 'UPKEEP', 'MEDICAL', 'EMERGENCY', 'BOOKS'];
type DonationsTab = 'deposits' | 'reconcile';

export const DonationsPage: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<DonationsTab>('deposits');
  const [bankRef, setBankRef] = useState('');
  const [amountMajor, setAmountMajor] = useState('');
  const [currency, setCurrency] = useState<'KES' | 'USD' | 'EUR' | 'GBP'>('KES');
  const [fxRate, setFxRate] = useState('');
  const [donorIdentity, setDonorIdentity] = useState('');
  const [verifyEarmark, setVerifyEarmark] = useState<string>('');
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'PENDING_VERIFICATION' | 'VERIFIED'>('ALL');
  const [actionMessage, setActionMessage] = useState<{ type: 'error' | 'ok'; text: string } | null>(
    null
  );

  const [csvContent, setCsvContent] = useState('');
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [windowDays, setWindowDays] = useState('7');
  const [reconReport, setReconReport] = useState<BankReconciliationReport | null>(null);

  const {
    data: deposits = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<BankDeposit[]>({
    queryKey: ['bank-deposits'],
    queryFn: () => api.getBankDeposits(),
  });

  const stats = useMemo(() => {
    const pending = deposits.filter((d) => d.status === 'PENDING_VERIFICATION');
    const verified = deposits.filter((d) => d.status === 'VERIFIED');
    const kesMinor = (d: BankDeposit) =>
      Number(d.convertedAmountMinor ?? (d.currency === 'KES' ? d.amountMinor : 0));
    return {
      pendingCount: pending.length,
      pendingMinor: pending.reduce((sum, d) => sum + kesMinor(d), 0),
      verifiedCount: verified.length,
      verifiedMinor: verified.reduce((sum, d) => sum + kesMinor(d), 0),
    };
  }, [deposits]);

  const filteredDeposits = useMemo(
    () =>
      deposits.filter((d) => {
        if (queueFilter === 'ALL') return true;
        return d.status === queueFilter;
      }),
    [deposits, queueFilter]
  );

  const createMutation = useMutation({
    mutationFn: (data: {
      depositReference: string;
      donorIdentity: string;
      amount: number;
      currency: string;
      fxRate?: number;
    }) => api.createBankDeposit(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bank-deposits'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      setBankRef('');
      setAmountMajor('');
      setFxRate('');
      setDonorIdentity('');
      setActionMessage({ type: 'ok', text: 'Bank deposit logged pending second-person verification.' });
    },
    onError: (err: unknown) => {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to record deposit.',
      });
    },
  });

  const verifyMutation = useMutation({
    mutationFn: ({ id, earmark }: { id: string; earmark?: NeedCategory }) =>
      api.verifyBankDeposit(id, earmark),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bank-deposits'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      setActionMessage({ type: 'ok', text: 'Bank deposit verified and donation lot anchored.' });
    },
    onError: (err: unknown) => {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Verification failed.',
      });
    },
  });

  const importCsvMutation = useMutation({
    mutationFn: (csv: string) => api.importBankStatementCsv(csv),
    onSuccess: (res) => {
      setActionMessage({
        type: 'ok',
        text: `Imported ${res.importedCount} new bank statement line(s) for reconciliation.`,
      });
    },
    onError: (err: unknown) => {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bank statement CSV import failed.',
      });
    },
  });

  const reconcileMutation = useMutation({
    mutationFn: (days: number) => api.reconcileBankStatements(days),
    onSuccess: (report) => {
      setReconReport(report);
      setActionMessage({
        type: 'ok',
        text: `2-way bank reconciliation complete: ${report.matchedCount} matched, ${report.unmatchedStatementCount} unmatched statement line(s).`,
      });
    },
    onError: (err: unknown) => {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : '2-way bank reconciliation failed.',
      });
    },
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankRef.trim()) {
      setActionMessage({ type: 'error', text: 'Enter the bank statement wire reference.' });
      return;
    }
    if (!amountMajor || Number(amountMajor) <= 0) {
      setActionMessage({ type: 'error', text: 'Enter a valid positive deposit amount.' });
      return;
    }
    if (currency !== 'KES' && (!fxRate || Number(fxRate) <= 0)) {
      setActionMessage({
        type: 'error',
        text: 'Enter a positive FX rate to convert non-KES bank deposits into KES.',
      });
      return;
    }
    createMutation.mutate({
      depositReference: bankRef.trim().toUpperCase(),
      donorIdentity: donorIdentity.trim() || 'Anonymous Bank Donor',
      amount: parseFloat(amountMajor),
      currency,
      ...(currency !== 'KES' && fxRate ? { fxRate: parseFloat(fxRate) } : {}),
    });
  };

  const handleVerify = (id: string, enteredBy: string) => {
    if (enteredBy === user?.id || enteredBy === user?.email) {
      setActionMessage({
        type: 'error',
        text: 'Maker-Checker violation: you cannot verify a bank deposit you entered.',
      });
      return;
    }
    verifyMutation.mutate({
      id,
      earmark: verifyEarmark ? (verifyEarmark as NeedCategory) : undefined,
    });
  };

  const handleImportCsv = () => {
    if (!csvContent.trim()) {
      setActionMessage({ type: 'error', text: 'Select a CSV file or paste bank statement lines first.' });
      return;
    }
    importCsvMutation.mutate(csvContent);
  };

  return (
    <div className="access-workspace bank-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Treasury & banking</p>
          <h1>Bank deposits & reconciliation</h1>
          <p className="cc-policy-lead">
            Log incoming wire transfers for dual-control verification, import statement lines, and match bank records against the ledger.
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

      {actionMessage && (
        <div
          role={actionMessage.type === 'error' ? 'alert' : 'status'}
          className={`cc-notice ${actionMessage.type === 'error' ? 'cc-notice--danger' : 'cc-notice--success'} cc-access-banner`}
        >
          {actionMessage.type === 'error' ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>{actionMessage.text}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss notice"
            onClick={() => setActionMessage(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <section className="cc-policy-summary" aria-label="Bank deposits summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Pending verification</span>
            <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.pendingCount}</strong>
          <p className="cc-policy-stat__sub">
            Value: <Money amountMinor={stats.pendingMinor} />
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Verified & pooled</span>
            <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.verifiedCount}</strong>
          <p className="cc-policy-stat__sub">
            Total anchored: <Money amountMinor={stats.verifiedMinor} />
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">2-way matching</span>
            <Scale size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {reconReport ? `${reconReport.matchedCount} matched` : 'Ready'}
          </strong>
          <p className="cc-policy-stat__sub">
            {reconReport
              ? `${reconReport.unmatchedStatementCount} CSV unmatched · ${reconReport.unmatchedDepositCount} stale`
              : 'Import statement CSV and run reconciliation'}
          </p>
        </article>
      </section>

      <div className="cc-tabs" role="tablist" aria-label="Banking views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'deposits'}
          className="cc-tab"
          onClick={() => setTab('deposits')}
        >
          <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Deposits & verification</span>
          {stats.pendingCount > 0 && <span className="cc-tab__count">{stats.pendingCount}</span>}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'reconcile'}
          className="cc-tab"
          onClick={() => setTab('reconcile')}
        >
          <FileSpreadsheet size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>CSV import & matching</span>
        </button>
      </div>

      {tab === 'deposits' && (
        <div className="cc-bank-layout">
          <section className="cc-policy-card cc-bank-form-card" aria-labelledby="log-deposit-title">
            <div>
              <h2 id="log-deposit-title">Log bank deposit</h2>
              <p className="cc-policy-card__sub">
                Maker entry enters the verification queue; a second officer confirms and anchors the lot.
              </p>
            </div>

            <form noValidate onSubmit={handleCreate} className="cc-inv-form">
              <div className="cc-policy-field">
                <label htmlFor="bank-wire-ref">Bank wire reference</label>
                <input
                  id="bank-wire-ref"
                  name="depositReference"
                  type="text"
                  placeholder="Enter wire or deposit reference"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={bankRef}
                  onChange={(e) => setBankRef(e.target.value.toUpperCase())}
                  required
                />
              </div>

              <div className="cc-policy-field">
                <label htmlFor="bank-donor-id">Donor identity or email (optional)</label>
                <span id="bank-donor-hint" className="cc-policy-field__hint">
                  Leave blank to attribute as an anonymous bank gift.
                </span>
                <input
                  id="bank-donor-id"
                  name="donorIdentity"
                  type="text"
                  placeholder="Name or email"
                  value={donorIdentity}
                  onChange={(e) => setDonorIdentity(e.target.value)}
                  aria-describedby="bank-donor-hint"
                />
              </div>

              <div className="cc-policy-grid">
                <div className="cc-policy-field">
                  <label htmlFor="bank-currency">Currency</label>
                  <select
                    id="bank-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as 'KES' | 'USD' | 'EUR' | 'GBP')}
                  >
                    <option value="KES">KES</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </div>

                <div className="cc-policy-field">
                  <label htmlFor="bank-amount">Amount ({currency})</label>
                  <input
                    id="bank-amount"
                    name="amount"
                    type="number"
                    min={1}
                    step="0.01"
                    placeholder="0.00"
                    value={amountMajor}
                    onChange={(e) => setAmountMajor(e.target.value)}
                    required
                  />
                </div>
              </div>

              {currency !== 'KES' && (
                <div className="cc-policy-field">
                  <label htmlFor="bank-fx">FX rate ({currency} to KES)</label>
                  <input
                    id="bank-fx"
                    name="fxRate"
                    type="number"
                    step="0.01"
                    min={0.01}
                    placeholder="0.00"
                    value={fxRate}
                    onChange={(e) => setFxRate(e.target.value)}
                    required
                  />
                </div>
              )}

              <button
                type="submit"
                className="cc-btn cc-btn--primary cc-btn--block"
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? 'Submitting…' : 'Submit for second verification'}
              </button>
            </form>
          </section>

          <section className="cc-policy-card cc-bank-queue-card" aria-labelledby="queue-title">
            <div className="cc-policy-card__head">
              <div>
                <h2 id="queue-title">Verification queue</h2>
                <p className="cc-policy-card__sub">
                  Segregation of duties enforced: maker cannot verify their own entry.
                </p>
              </div>

              <div className="cc-bank-queue-controls">
                <div className="cc-registry-pills" role="group" aria-label="Filter deposits by status">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'PENDING_VERIFICATION', label: 'Pending' },
                      { id: 'VERIFIED', label: 'Verified' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`cc-registry-pill${queueFilter === opt.id ? ' is-active' : ''}`}
                      aria-pressed={queueFilter === opt.id}
                      onClick={() => setQueueFilter(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="cc-registry-select-wrap">
                  <label htmlFor="verify-earmark-select">Earmark</label>
                  <select
                    id="verify-earmark-select"
                    value={verifyEarmark}
                    onChange={(e) => setVerifyEarmark(e.target.value)}
                  >
                    <option value="">Unrestricted pool</option>
                    {NEED_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {isLoading ? (
              <p className="cc-registry-muted">Loading bank deposits…</p>
            ) : isError ? (
              <div className="cc-notice cc-notice--danger" role="alert">
                <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
                <p>
                  {error instanceof Error
                    ? error.message
                    : 'Unable to load bank deposits from the backend.'}
                </p>
              </div>
            ) : filteredDeposits.length === 0 ? (
              <div className="cc-cases-empty">
                <span className="cc-empty__icon" aria-hidden="true">
                  <Coins size={22} strokeWidth={1.6} />
                </span>
                <h3>{deposits.length === 0 ? 'No bank deposits recorded yet' : 'No deposits match this filter'}</h3>
                <p>
                  {deposits.length === 0
                    ? 'Record a wire transfer on the left to queue it for second-person verification and lot anchoring.'
                    : 'Switch back to All to inspect every recorded deposit.'}
                </p>
              </div>
            ) : (
              <ul className="cc-bank-list">
                {filteredDeposits.map((d) => {
                  const isMaker =
                    d.enteredByUserId === user?.id || d.enteredByUserId === user?.email;
                  return (
                    <li key={d.id} className="cc-bank-item">
                      <div className="cc-bank-item__info">
                        <div className="cc-bank-item__top">
                          <strong className="cc-cases-ref">{d.depositReference}</strong>
                          <span
                            className={`cc-bank-status ${d.status === 'VERIFIED' ? 'is-verified' : 'is-pending'}`}
                          >
                            {d.status === 'VERIFIED' ? 'Verified' : 'Pending verification'}
                          </span>
                          <span className="cc-cases-cat">{d.currency}</span>
                        </div>
                        <p className="cc-bank-item__meta">
                          Entered by <strong>{d.enteredByUserId}</strong>
                          {d.verifiedByUserId && (
                            <>
                              {' · '}Verified by <strong>{d.verifiedByUserId}</strong>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="cc-bank-item__right">
                        <Money
                          amountMinor={d.amountMinor}
                          currency={d.currency}
                          className="cc-bank-amount"
                        />
                        {d.status === 'PENDING_VERIFICATION' && (
                          <button
                            type="button"
                            className={`cc-btn cc-btn--sm ${isMaker ? 'cc-btn--secondary' : 'cc-btn--primary'}`}
                            disabled={isMaker || verifyMutation.isPending}
                            onClick={() => handleVerify(d.id, d.enteredByUserId)}
                          >
                            {isMaker ? 'Self-Verify Blocked' : 'Verify & Anchor Lot'}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'reconcile' && (
        <div className="cc-inv-grid">
          <section className="cc-policy-card cc-inv-card" aria-labelledby="csv-import-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <Upload size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="csv-import-title">Import bank statement CSV</h2>
                <p className="cc-policy-card__sub">
                  Columns required: Date, Reference, Amount (KES). Duplicate lines are skipped automatically.
                </p>
              </div>
            </div>

            <div className="cc-inv-form">
              <div className="cc-policy-field">
                <label htmlFor="csv-file-upload">Upload CSV file</label>
                <input
                  id="csv-file-upload"
                  type="file"
                  accept=".csv,text/csv"
                  className="cc-file-input"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setCsvFileName(file.name);
                      setCsvContent(await file.text());
                    }
                  }}
                />
                {csvFileName && (
                  <span className="cc-policy-field__hint">Loaded file: {csvFileName}</span>
                )}
              </div>

              <div className="cc-policy-field">
                <label htmlFor="csv-raw-text">Statement rows</label>
                <textarea
                  id="csv-raw-text"
                  rows={5}
                  value={csvContent}
                  onChange={(e) => setCsvContent(e.target.value)}
                  placeholder="Date,Reference,Amount"
                  className="cc-bank-csv"
                />
              </div>

              <div className="cc-cases-actions">
                <button
                  type="button"
                  className="cc-btn cc-btn--primary cc-btn--sm"
                  disabled={importCsvMutation.isPending}
                  onClick={handleImportCsv}
                >
                  {importCsvMutation.isPending ? 'Importing…' : 'Import statement lines'}
                </button>
                {csvContent && (
                  <button
                    type="button"
                    className="cc-btn cc-btn--ghost cc-btn--sm"
                    onClick={() => {
                      setCsvContent('');
                      setCsvFileName(null);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="cc-policy-card cc-inv-card" aria-labelledby="recon-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <Scale size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="recon-title">2-way statement reconciliation</h2>
                <p className="cc-policy-card__sub">
                  Matches verified bank deposits against statement lines and flags stale unmatched deposits (Rule R07).
                </p>
              </div>
            </div>

            <div className="cc-recon-controls">
              <div className="cc-policy-field">
                <label htmlFor="recon-window-days">Unmatched alert window (days)</label>
                <input
                  id="recon-window-days"
                  type="number"
                  min={1}
                  max={90}
                  value={windowDays}
                  onChange={(e) => setWindowDays(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="cc-btn cc-btn--primary cc-btn--sm"
                disabled={reconcileMutation.isPending}
                onClick={() => reconcileMutation.mutate(parseInt(windowDays || '7', 10))}
              >
                {reconcileMutation.isPending ? 'Matching…' : 'Run 2-way reconciliation'}
              </button>
            </div>

            {!reconReport ? (
              <div className="cc-recon-placeholder">
                <p>
                  Run reconciliation after importing bank statement lines to confirm all verified deposits match bank settlement records within the selected day window.
                </p>
              </div>
            ) : (
              <div className="cc-recon-results">
                <div className="cc-recon-kpis">
                  <div className="is-ok">
                    <span>Matched</span>
                    <strong>{reconReport.matchedCount}</strong>
                  </div>
                  <div className="is-warn">
                    <span>Unmatched CSV</span>
                    <strong>{reconReport.unmatchedStatementCount}</strong>
                  </div>
                  <div className="is-danger">
                    <span>Stale deposits</span>
                    <strong>{reconReport.unmatchedDepositCount}</strong>
                  </div>
                </div>

                {(reconReport.unmatchedStatementLines?.length ?? 0) > 0 && (
                  <div className="cc-recon-list-box">
                    <strong>Unmatched statement lines</strong>
                    <ul>
                      {(reconReport.unmatchedStatementLines ?? []).map((line) => (
                        <li key={line.id}>
                          <span>{line.reference}</span>
                          <Money amountMinor={Number(line.amountMinor)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(reconReport.unmatchedLedgerDeposits?.length ?? 0) > 0 && (
                  <div className="cc-recon-list-box is-danger">
                    <strong>Stale unmatched verified deposits (R07)</strong>
                    <ul>
                      {(reconReport.unmatchedLedgerDeposits ?? []).map((dep) => (
                        <li key={dep.id}>
                          <span>{dep.reference}</span>
                          <Money amountMinor={Number(dep.amountMinor)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
