import { httpClient } from '../../../services/httpClient';
import type { AnomalyBlockchainAnchor } from '../../forensicAnalytics/services/forensics.api';

export interface AuditEventRecord {
  id: string;
  sequence?: string | number;
  action: string;
  outcome?: string | null;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  eventHash?: string | null;
  previousHash?: string | null;
  actorId?: string | null;
  createdAt: string | number | Date;
  blockchainAnchor?: AnomalyBlockchainAnchor | null;
}

export interface AuditEventListResponse {
  items: AuditEventRecord[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditIntegrityResponse {
  valid: boolean;
  checked?: number;
  headHash?: string | null;
  failedSequence?: string;
  message?: string;
}

export interface AuditEventQueryParams {
  entityType?: string;
  entityTypes?: readonly string[];
  outcome?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

function toQueryString(input?: string | AuditEventQueryParams): string {
  if (!input) return '';
  if (typeof input === 'string') return input;
  const params = new URLSearchParams();
  if (input.entityTypes && input.entityTypes.length > 0) {
    params.set('entityTypes', input.entityTypes.join(','));
  } else if (input.entityType) {
    params.set('entityType', input.entityType);
  }
  if (input.outcome) params.set('outcome', input.outcome);
  if (input.q?.trim()) params.set('q', input.q.trim());
  if (input.page) params.set('page', String(input.page));
  if (input.pageSize) params.set('pageSize', String(input.pageSize));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export interface BlockchainAnchorItem {
  id: string;
  reference: string;
  evidenceId: string;
  commitment: string;
  subjectKey: string;
  previousCommitment?: string | null;
  status: 'QUEUED' | 'SUBMITTED' | 'CONFIRMED' | 'FAILED' | string;
  network: string;
  contractAddress?: string | null;
  transactionHash?: string | null;
  blockNumber?: string | null;
  confirmations: number;
  requiredConfirmations: number;
  attemptCount: number;
  lastError?: string | null;
  submittedAt?: string | null;
  confirmedAt?: string | null;
  failedAt?: string | null;
  createdAt: string;
}

export interface BlockchainAnchorListResponse {
  items: BlockchainAnchorItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AnchorDigestResponse {
  day: number;
  date: string;
  entryCount: number;
  merkleRoot: string;
  outboxAnchored: boolean;
  onChain: {
    skipped?: boolean;
    reason?: string;
    day?: number;
    transactionHash?: string | null;
  };
  integrity: {
    skipped?: boolean;
    reason?: string;
    day?: number;
    requestId?: string | null;
    verified?: boolean;
    transactionHash?: string | null;
  };
}

export interface AnchorQueryParams {
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

function toAnchorQueryString(params?: AnchorQueryParams): string {
  if (!params) return '';
  const search = new URLSearchParams();
  if (params.status) search.set('status', params.status);
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.page) search.set('page', String(params.page));
  if (params.pageSize) search.set('pageSize', String(params.pageSize));
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const auditApi = Object.freeze({
  events: (query: string | AuditEventQueryParams = '') =>
    httpClient.get<AuditEventListResponse>(`/audit-logs/events${toQueryString(query)}`),
  integrity: () => httpClient.get<AuditIntegrityResponse>('/audit-logs/integrity'),
});

export interface BlockchainLedgerEntry {
  id: string;
  eventName: string;
  contract: 'DonationLedger' | 'CaseWorkflow' | 'PeriodAnchor' | 'EvidenceRegistry' | string;
  aggregateType: string;
  aggregateId?: string | null;
  status: 'PUBLISHED' | 'PENDING' | 'PROCESSING' | 'FAILED' | string;
  attemptCount: number;
  lastError?: string | null;
  publishedAt?: string | null;
  failedAt?: string | null;
  createdAt: string;
  summary: {
    lotId?: string | null;
    caseId?: string | null;
    receiptCode?: string | null;
    amountMinor?: string | null;
    currency?: string | null;
    channel?: string | number | null;
    poolRemainingAfterMinor?: string | null;
    itemName?: string | null;
    unit?: string | null;
    quantity?: number | null;
    availableAfter?: number | null;
    reservedAfter?: number | null;
    issuedAfter?: number | null;
    movementType?: string | null;
    commitment?: string | null;
    sourceRefHash?: string | null;
    recordHash?: string | null;
    day?: number | null;
    entryCount?: number | null;
    merkleRoot?: string | null;
    year?: number | null;
    quarter?: number | null;
    version?: number | null;
    reportHash?: string | null;
    periodRoot?: string | null;
  };
}

export interface BlockchainLedgerListResponse {
  items: BlockchainLedgerEntry[];
  total: number;
  page: number;
  pageSize: number;
  counts: {
    published: number;
    pending: number;
    processing: number;
    failed: number;
    total: number;
  };
}

export interface LedgerQueryParams {
  category?: string;
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

function toLedgerQueryString(params?: LedgerQueryParams): string {
  if (!params) return '';
  const search = new URLSearchParams();
  if (params.category) search.set('category', params.category);
  if (params.status) search.set('status', params.status);
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.page) search.set('page', String(params.page));
  if (params.pageSize) search.set('pageSize', String(params.pageSize));
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const blockchainAuditApi = Object.freeze({
  ledger: (params?: LedgerQueryParams) =>
    httpClient.get<BlockchainLedgerListResponse>(
      `/blockchain-audit/ledger${toLedgerQueryString(params)}`
    ),
  relayPending: () =>
    httpClient.post<{ claimed: number; published: number; retried: number; failed: number }>(
      '/blockchain-audit/ledger/relay',
      {}
    ),
  anchors: (params?: AnchorQueryParams) =>
    httpClient.get<BlockchainAnchorListResponse>(
      `/blockchain-audit/anchors${toAnchorQueryString(params)}`
    ),
  submitAnchor: (anchorId: string) =>
    httpClient.post<{ anchor: BlockchainAnchorItem }>(`/blockchain-audit/anchors/${anchorId}/submit`, {}),
  monitorAnchor: (anchorId: string) =>
    httpClient.post<{ anchor: BlockchainAnchorItem }>(`/blockchain-audit/anchors/${anchorId}/monitor`, {}),
  anchorDigest: (day?: number | string) =>
    httpClient.post<AnchorDigestResponse>(
      '/blockchain-audit/digests/anchor',
      day != null && String(day).trim() ? { day: String(day).trim() } : {}
    ),
});
