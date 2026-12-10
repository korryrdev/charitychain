import { httpClient } from '../../../services/httpClient';

export interface AnomalyBlockchainAnchor {
  id: string;
  reference: string;
  status: string;
  network: string;
  commitment: string;
  transactionHash?: string | null;
  blockNumber?: string | null;
  confirmations?: number;
  lastError?: string | null;
  confirmedAt?: string | null;
  failedAt?: string | null;
}

export interface ForensicAnomalyRecord {
  id: string;
  ruleCode?: string;
  type?: string;
  title?: string;
  summary?: string;
  severity: string;
  status?: string;
  sourceType?: string | null;
  sourceId?: string | null;
  occurrenceCount?: number;
  detectedAt?: string;
  lastSeenAt?: string;
  investigation?: {
    id?: string;
    status?: string;
    conclusion?: string | null;
    summary?: string | null;
    openedAt?: string;
    closedAt?: string | null;
  } | null;
  blockchainAnchor?: AnomalyBlockchainAnchor | null;
}

export interface ForensicAnomalyListResponse {
  items?: ForensicAnomalyRecord[];
  anomalies?: ForensicAnomalyRecord[];
  total?: number;
  page?: number;
  pageSize?: number;
}

export interface BlockchainDiscrepancySignal {
  id: string;
  code: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | string;
  source: 'BLOCKCHAIN' | 'LEDGER' | string;
  title: string;
  summary: string;
  commitment?: string | null;
  transactionHash?: string | null;
  detectedAt?: string;
}

export interface LiveBlockchainStatusPayload {
  enabled: boolean;
  network: string;
  checkedAt?: string;
  contracts?: Record<string, string | null>;
  fx?: {
    source?: string;
    rates?: Record<string, number>;
  };
  anchors?: {
    counts: {
      queued: number;
      submitted: number;
      confirmed: number;
      failed: number;
      total: number;
    };
    recentFailed: Array<{
      id: string;
      reference: string;
      subjectKey: string;
      commitment: string;
      lastError?: string | null;
      failedAt?: string | null;
      transactionHash?: string | null;
    }>;
    latestConfirmed?: {
      reference: string;
      commitment: string;
      transactionHash?: string | null;
      blockNumber?: string | null;
      confirmedAt?: string | null;
    } | null;
  };
  outbox?: {
    pending: number;
    failed: number;
  };
  balances?: {
    money?: {
      currency: string;
      electronic: {
        inflowMinor: string;
        disbursedMinor: string;
        remainingMinor: string;
        lotCount: number;
      };
      cashDeposited: {
        inflowMinor: string;
        disbursedMinor: string;
        remainingMinor: string;
        lotCount: number;
      };
      cashPendingDeposit: {
        amountMinor: string;
        receiptCount: number;
      };
      combined: {
        inflowMinor: string;
        disbursedMinor: string;
        remainingMinor: string;
        totalRemainingIncludingCashOnHandMinor: string;
      };
    } | null;
    goods?: {
      batchCount: number;
      receivedUnits: number;
      availableUnits: number;
      reservedUnits: number;
      issuedUnits: number;
      batches: Array<{
        id: string;
        batchNumber: string;
        status: string;
        itemName: string;
        unit: string;
        receivedQuantity: number;
        availableQuantity: number;
        reservedQuantity: number;
        issuedQuantity: number;
      }>;
    } | null;
  } | null;
  automation?: {
    needsDailyDigest: boolean;
    poolDrift: boolean;
  } | null;
  onChain?: {
    reachable: boolean;
    blockNumber?: number | null;
    today?: number;
    yesterday?: number;
    todayAnchored?: boolean;
    yesterdayAnchored?: boolean;
    todayAlertRaised?: boolean;
    yesterdayAlertRaised?: boolean;
    todayOnChainRoot?: string | null;
    yesterdayOnChainRoot?: string | null;
    todayLocalRoot?: string | null;
    yesterdayLocalRoot?: string | null;
    todayRootMatches?: boolean | null;
    yesterdayRootMatches?: boolean | null;
    error?: string;
  };
  discrepancies?: BlockchainDiscrepancySignal[];
}

export interface LiveForensicStatusPayload {
  checkedAt: string;
  blockchain: LiveBlockchainStatusPayload | null;
  auditIntegrity: {
    valid: boolean;
    checked?: number;
    headHash?: string | null;
    failedSequence?: string;
    error?: string;
  } | null;
  discrepancies: BlockchainDiscrepancySignal[];
}

export interface AnomalyQueryParams {
  status?: string;
  severity?: string;
  ruleCode?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

function buildQuery(params?: AnomalyQueryParams): string {
  if (!params) return '';
  const search = new URLSearchParams();
  if (params.status) search.set('status', params.status);
  if (params.severity) search.set('severity', params.severity);
  if (params.ruleCode) search.set('ruleCode', params.ruleCode);
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.page) search.set('page', String(params.page));
  if (params.pageSize) search.set('pageSize', String(params.pageSize));
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const forensicsApi = Object.freeze({
  scan: () => httpClient.post<{ scannedAt?: string; detected?: number; anomalies?: ForensicAnomalyRecord[] }>('/forensics/scan', {}),
  liveStatus: () => httpClient.get<LiveForensicStatusPayload>('/forensics/live-status'),
  anomalies: (params?: AnomalyQueryParams) =>
    httpClient.get<ForensicAnomalyListResponse>(`/forensics/anomalies${buildQuery(params)}`),
  anomaly: (id: string) => httpClient.get<{ anomaly: ForensicAnomalyRecord }>(`/forensics/anomalies/${id}`),
  open: (id: string) => httpClient.post<{ anomaly: ForensicAnomalyRecord }>(`/forensics/anomalies/${id}/investigation`, {}),
  update: (id: string, payload: Record<string, unknown>) =>
    httpClient.request<{ anomaly: ForensicAnomalyRecord }>(`/forensics/anomalies/${id}/investigation`, {
      method: 'PATCH',
      body: payload,
    }),
});
