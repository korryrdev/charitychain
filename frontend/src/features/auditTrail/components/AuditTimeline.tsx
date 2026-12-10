import { AlertTriangle, CheckCircle2, Link2 } from 'lucide-react';
import type { OnChainVerifyResult } from '@/lib/web3Verify';
import type { AnomalyBlockchainAnchor } from '../../forensicAnalytics/services/forensics.api';

export interface AuditEventItem {
  id: string;
  sequence?: string | number;
  action: string;
  outcome?: string | null;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  eventHash?: string | null;
  previousHash?: string | null;
  createdAt: string | number | Date;
  blockchainAnchor?: AnomalyBlockchainAnchor | null;
}

export interface AuditTimelineProps {
  items?: AuditEventItem[];
  verifyingId?: string | null;
  verifyResults?: Record<string, OnChainVerifyResult>;
  onVerifyCommitment?: (eventId: string, commitment: string) => void;
}

function shortHash(value?: string | null): string {
  if (!value) return '—';
  if (value.length <= 18) return value;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
}

export function AuditTimeline({
  items = [],
  verifyingId = null,
  verifyResults = {},
  onVerifyCommitment,
}: AuditTimelineProps) {
  return (
    <ol className="audit-timeline">
      {items.map((event) => {
        const anchor = event.blockchainAnchor;
        const verify = verifyResults[event.id];
        const outcome = String(event.outcome || '').toUpperCase();

        return (
          <li key={event.id} className="audit-timeline__item">
            <div className="audit-timeline__head">
              <div className="audit-timeline__title">
                {event.sequence != null && (
                  <span className="auditor-code">#{String(event.sequence)}</span>
                )}
                <strong>{event.action}</strong>
              </div>
              <div className="audit-timeline__badges">
                {outcome && (
                  <span
                    className={`auditor-chip${
                      outcome === 'SUCCESS'
                        ? ' auditor-chip--ok'
                        : outcome === 'FAILURE' || outcome === 'DENIED'
                          ? ' auditor-chip--danger'
                          : ''
                    }`}
                  >
                    {outcome}
                  </span>
                )}
                {anchor ? (
                  <span
                    className={`auditor-chip${
                      anchor.status === 'CONFIRMED'
                        ? ' auditor-chip--ok'
                        : anchor.status === 'FAILED'
                          ? ' auditor-chip--danger'
                          : ' auditor-chip--warn'
                    }`}
                  >
                    On-chain: {anchor.status}
                    {anchor.blockNumber ? ` (#${anchor.blockNumber})` : ''}
                  </span>
                ) : (
                  <span className="auditor-muted-tag">Hash-chained (PeriodAnchor batch)</span>
                )}
              </div>
            </div>

            <span>
              {event.entityType} · {event.entityId ?? '—'}
            </span>

            {event.reason && <p className="audit-timeline__reason">{event.reason}</p>}

            <div className="audit-timeline__foot">
              <small>
                {new Date(event.createdAt).toLocaleString('en-KE')}
                {event.eventHash ? (
                  <>
                    {' '}
                    · Hash: <code>{shortHash(event.eventHash)}</code>
                  </>
                ) : null}
                {anchor?.commitment ? (
                  <>
                    {' '}
                    · Commitment: <code>{shortHash(anchor.commitment)}</code>
                  </>
                ) : null}
              </small>

              {anchor?.commitment && onVerifyCommitment && (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={verifyingId === event.id}
                  onClick={() => onVerifyCommitment(event.id, anchor.commitment)}
                >
                  <Link2 size={13} aria-hidden="true" />
                  {verifyingId === event.id ? 'Checking RPC…' : 'Verify on-chain'}
                </button>
              )}
            </div>

            {verify && (
              <p
                className={
                  verify.status === 'VERIFIED' ? 'auditor-verify-ok' : 'auditor-verify-err'
                }
              >
                {verify.status === 'VERIFIED' ? (
                  <CheckCircle2 size={14} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={14} aria-hidden="true" />
                )}
                <strong>{verify.status}:</strong> {verify.message}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
