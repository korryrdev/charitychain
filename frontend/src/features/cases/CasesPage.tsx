import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { api } from '@/lib/api';
import { StatusChip } from '@/components/StatusChip';
import { Money } from '@/components/Money';
import { useAuth } from '@/app/auth/AuthContext';
import { authStore } from '../../store/auth.store';
import { hasPermission } from '../authorization/permissions';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileCheck2,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { CaseDetailModal } from './CaseDetailModal';
import type { CaseRecord, CaseState, PortalSession } from '@/types';

const PIPELINE_FILTERS: readonly { id: 'ALL' | CaseState; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'SUBMITTED', label: 'Submitted' },
  { id: 'UNDER_REVIEW', label: 'Under review' },
  { id: 'NEEDS_INFO', label: 'Needs info' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'AUTHORIZED', label: 'Authorized' },
  { id: 'DISBURSED', label: 'Disbursed' },
  { id: 'REJECTED', label: 'Rejected' },
];

export const CasesPage: React.FC = () => {
  const { role } = useAuth();
  const location = useLocation();
  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get) as {
    session: PortalSession | null;
  };
  const casesBasePath = location.pathname.startsWith('/app') ? '/app/cases' : '/committee/cases';
  const signingPath = location.pathname.startsWith('/app') ? '/app/signing' : '/committee/signing';
  const canCreateCase = session
    ? hasPermission(session, 'case:create')
    : ['SUBGROUP_REP', 'ADMIN'].includes(role);

  const [filterState, setFilterState] = useState<'ALL' | CaseState>('ALL');
  const [search, setSearch] = useState('');
  const [selectedCase, setSelectedCase] = useState<CaseRecord | null>(null);

  const {
    data: cases = [],
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['cases'],
    queryFn: () => api.getCases(),
  });

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: cases.length };
    for (const c of cases) {
      counts[c.state] = (counts[c.state] ?? 0) + 1;
    }
    return counts;
  }, [cases]);

  const metrics = useMemo(() => {
    const openStates = new Set<CaseState>(['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFO']);
    const openCases = cases.filter((c) => openStates.has(c.state));
    const signingCases = cases.filter((c) => c.state === 'APPROVED');
    const releasedCases = cases.filter((c) => c.state === 'AUTHORIZED' || c.state === 'DISBURSED');

    return {
      openCount: openCases.length,
      openRequestedMinor: openCases.reduce((sum, c) => sum + Number(c.requestedAmountMinor || 0), 0),
      signingCount: signingCases.length,
      releasedCount: releasedCases.length,
      releasedMinor: releasedCases.reduce(
        (sum, c) => sum + Number(c.disbursedAmountMinor ?? c.approvedAmountMinor ?? c.requestedAmountMinor ?? 0),
        0
      ),
    };
  }, [cases]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (filterState !== 'ALL' && c.state !== filterState) return false;
      if (!q) return true;
      return (
        c.caseNumber.toLowerCase().includes(q) ||
        c.subGroupName.toLowerCase().includes(q) ||
        c.needCategory.toLowerCase().includes(q) ||
        (c.justification ?? '').toLowerCase().includes(q)
      );
    });
  }, [cases, filterState, search]);

  return (
    <div className="access-workspace cases-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Case workflow</p>
          <h1>Aid cases</h1>
          <p className="cc-policy-lead">
            Sub-group assistance requests, committee decisions, and 2-of-3 EIP-712 disbursement authorizations.
          </p>
        </div>

        <div className="cc-cases-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isFetching ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          {canCreateCase && (
            <Link to={`${casesBasePath}/new`} className="cc-btn cc-btn--primary cc-btn--sm">
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
              <span>Submit new case</span>
            </Link>
          )}
        </div>
      </header>

      <section className="cc-policy-summary" aria-label="Cases pipeline summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">In committee queue</span>
            <FileCheck2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{metrics.openCount}</strong>
          <p className="cc-policy-stat__sub">
            Total requested: <Money amountMinor={metrics.openRequestedMinor} />
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Awaiting 2-of-3 signing</span>
            <KeyRound size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{metrics.signingCount}</strong>
          <p className="cc-policy-stat__sub">Approved cases needing quorum signatures</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Authorized & disbursed</span>
            <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{metrics.releasedCount}</strong>
          <p className="cc-policy-stat__sub">
            Committed value: <Money amountMinor={metrics.releasedMinor} />
          </p>
        </article>
      </section>

      <div className="cc-cases-toolbar">
        <div className="cc-registry-search">
          <Search size={16} strokeWidth={1.85} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by case ref, sub-group, or need category…"
            aria-label="Search aid cases"
          />
          {search && (
            <button
              type="button"
              className="cc-registry-search__clear"
              aria-label="Clear case search"
              onClick={() => setSearch('')}
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="cc-cases-filters" role="group" aria-label="Filter cases by status">
          {PIPELINE_FILTERS.map((item) => {
            const active = filterState === item.id;
            const count = statusCounts[item.id] ?? 0;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterState(item.id)}
                className={`cc-cases-pill${active ? ' is-active' : ''}`}
              >
                <span>{item.label}</span>
                <span className="cc-cases-pill__count">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {isError && (
        <div className="cc-notice cc-notice--danger" role="alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>Unable to load aid cases right now. Check your permissions or retry.</p>
          <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      )}

      <section className="cc-policy-card cc-cases-card" aria-labelledby="cases-table-caption">
        <div className="cc-policy-card__head">
          <h2 id="cases-table-caption" className="cc-registry-heading">
            <FileCheck2 size={18} strokeWidth={1.9} aria-hidden="true" />
            <span>
              Aid cases ({filteredCases.length} of {cases.length})
            </span>
          </h2>
        </div>

        {isLoading ? (
          <p className="cc-registry-muted">Loading aid cases…</p>
        ) : cases.length === 0 ? (
          <div className="cc-cases-empty">
            <span className="cc-empty__icon" aria-hidden="true">
              <FileCheck2 size={24} strokeWidth={1.6} />
            </span>
            <h3>No aid cases submitted yet</h3>
            <p>
              Assistance requests raised by sub-group representatives or committee operators will appear here for review, 2-of-3 EIP-712 signing, and disbursement.
            </p>
            {canCreateCase && (
              <Link to={`${casesBasePath}/new`} className="cc-btn cc-btn--primary cc-btn--sm">
                <Plus size={16} strokeWidth={2} aria-hidden="true" />
                <span>Submit first case</span>
              </Link>
            )}
          </div>
        ) : filteredCases.length === 0 ? (
          <div className="cc-cases-empty">
            <p className="cc-cases-empty__filtered">No cases match the selected filter.</p>
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              onClick={() => {
                setFilterState('ALL');
                setSearch('');
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby="cases-table-caption" className="cc-table-wrap">
            <table className="cc-registry-table cc-cases-table">
              <caption className="cc-sr-only">Malkia assistance cases</caption>
              <thead>
                <tr>
                  <th scope="col">Case ref</th>
                  <th scope="col">Sub-group</th>
                  <th scope="col">Category</th>
                  <th scope="col">Requested</th>
                  <th scope="col">Signatures (2-of-3)</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="is-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredCases.map((c) => {
                  const sigCount = c.signatorySignatures.length;
                  return (
                    <tr key={c.id}>
                      <th scope="row" className="cc-cases-ref">
                        {c.caseNumber}
                      </th>
                      <td>{c.subGroupName}</td>
                      <td>
                        <span className="cc-cases-cat">{c.needCategory}</span>
                      </td>
                      <td className="cc-cases-amount">
                        <Money amountMinor={c.requestedAmountMinor} />
                      </td>
                      <td>
                        <div className="cc-cases-sigs">
                          <span
                            className={`cc-cases-dot ${
                              sigCount >= 2 ? 'is-complete' : sigCount === 1 ? 'is-partial' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>{sigCount} of 3 signed</span>
                        </div>
                      </td>
                      <td>
                        <StatusChip status={c.state} />
                      </td>
                      <td className="is-right">
                        <div className="cc-cases-row-actions">
                          <button
                            type="button"
                            className="cc-btn cc-btn--secondary cc-btn--sm"
                            onClick={() => setSelectedCase(c)}
                          >
                            <Eye size={14} strokeWidth={2} aria-hidden="true" />
                            <span>{c.state === 'SUBMITTED' ? 'Review & decide' : 'Details'}</span>
                          </button>
                          {c.state === 'APPROVED' && (
                            <Link to={signingPath} className="cc-btn cc-btn--primary cc-btn--sm">
                              <span>Sign</span>
                              <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CaseDetailModal caseRecord={selectedCase} onClose={() => setSelectedCase(null)} />
    </div>
  );
};
