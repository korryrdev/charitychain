import { downloadFile } from '../../../services/downloadClient';
import { httpClient } from '../../../services/httpClient';

export type ClerkReportType = 'intake' | 'declarations' | 'inventory' | 'collections';
export type ClerkReportFormat = 'pdf' | 'csv';

export interface ClerkDeclarationsOverview {
  open: number;
  rejected: number;
  verifiedToday: number;
}

export interface ClerkReceiptsOverview {
  awaitingDonorConfirmation: number;
  /** Confirmed receipts this account may inspect (never ones it recorded itself). */
  readyForInspection: number;
  /** Confirmed receipts this account recorded, which a different clerk must inspect. */
  awaitingAnotherInspector: number;
  depositPending: number;
  rejectedRecently: number;
  recordedToday: number;
  recent: {
    id: string;
    donorName: string;
    kind: string;
    status: string;
    createdAt: string;
    lineCount: number;
  }[];
}

export interface ClerkInventoryOverview {
  availableUnits: number;
  reservedUnits: number;
  activeBatches: number;
  expiringSoon: number;
  lowStockItems: number;
  lowStock: { itemId: string; name: string; unit: string; available: number }[];
  expiring: { batchId: string; itemName: string; unit: string; quantity: number; expiresAt: string }[];
}

export interface ClerkCollectionsOverview {
  awaitingRelease: number;
  awaitingStudentConfirmation: number;
  releasedToday: number;
}

export interface ClerkBlockchainOverview {
  enabled: boolean;
  network: string;
  contractsConfigured: boolean;
  confirmedAnchors: number;
  pendingAnchors: number;
  failedAnchors: number;
  queuedOutbox: number;
  publishedOutbox: number;
  failedOutbox: number;
  latestAnchor: {
    id: string;
    subjectKey: string;
    status: string;
    transactionHash: string | null;
    blockNumber: string | null;
    anchoredAt: string;
  } | null;
}

/** Each section is null when the signed-in account has no permission to act on it. */
export interface ClerkOverview {
  generatedAt: string;
  thresholds: { lowStockUnits: number; expiryWindowDays: number; rejectedWindowDays: number };
  receipts: ClerkReceiptsOverview | null;
  inventory: ClerkInventoryOverview | null;
  collections: ClerkCollectionsOverview | null;
  declarations?: ClerkDeclarationsOverview | null;
  blockchain?: ClerkBlockchainOverview | null;
}

export const clerkOverviewApi = Object.freeze({
  overview: () => httpClient.get<ClerkOverview>('/clerk/overview'),
  downloadReport: (reportType: ClerkReportType, format: ClerkReportFormat = 'pdf') => {
    const stamp = new Date().toISOString().slice(0, 10);
    return downloadFile(`/clerk/reports/${reportType}?format=${format}`, {
      filename: `charitychain-clerk-${reportType}-report-${stamp}.${format}`,
    });
  },
});
