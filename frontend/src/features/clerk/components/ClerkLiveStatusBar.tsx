import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { ClerkBlockchainOverview } from '../services/clerkOverview.api';

interface ClerkLiveStatusBarProps {
  summary: string;
  blockchain?: ClerkBlockchainOverview | null;
  statusText?: string | null;
  connectedOverride?: boolean;
  syncing?: boolean;
  onRefresh: () => void;
  refreshLabel?: string;
  className?: string;
}

export function ClerkLiveStatusBar({
  summary,
  blockchain = null,
  statusText = null,
  connectedOverride,
  syncing = false,
  onRefresh,
  refreshLabel = 'Refresh',
  className = 'clerk-live-bar',
}: ClerkLiveStatusBarProps) {
  const connected =
    connectedOverride ?? Boolean(blockchain?.enabled && blockchain?.contractsConfigured);
  const badgeText =
    statusText ??
    (blockchain
      ? connected
        ? `On-chain ${blockchain.network} (${blockchain.confirmedAnchors} anchored)`
        : `Local DB ledger (${blockchain.queuedOutbox} outbox queued)`
      : null);

  return (
    <div className={`receive-live-bar${className ? ` ${className}` : ''}`}>
      <div className="receive-live-bar__meta">
        <span>{summary}</span>
        {badgeText && (
          <span className={`clerk-chip${connected ? ' clerk-chip--ok' : ''}`}>
            <ShieldCheck size={13} aria-hidden="true" style={{ marginRight: '0.3rem' }} />
            {badgeText}
          </span>
        )}
      </div>
      <button
        type="button"
        className="secondary-button receive-live-bar__refresh"
        onClick={onRefresh}
        disabled={syncing}
      >
        <RefreshCw size={14} className={syncing ? 'cc-spin' : undefined} aria-hidden="true" />
        {syncing ? 'Syncing…' : refreshLabel}
      </button>
    </div>
  );
}
