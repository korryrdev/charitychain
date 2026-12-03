import { httpClient } from '../../../services/httpClient';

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

/** Each section is null when the signed-in account has no permission to act on it. */
export interface ClerkOverview {
  generatedAt: string;
  thresholds: { lowStockUnits: number; expiryWindowDays: number; rejectedWindowDays: number };
  receipts: ClerkReceiptsOverview | null;
  inventory: ClerkInventoryOverview | null;
  collections: ClerkCollectionsOverview | null;
}

export const clerkOverviewApi = Object.freeze({
  overview: () => httpClient.get<ClerkOverview>('/clerk/overview'),
});
