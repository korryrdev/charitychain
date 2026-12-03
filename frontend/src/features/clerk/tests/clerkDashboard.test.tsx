import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClerkDashboardPage } from '../../../pages/clerk/ClerkDashboardPage';
import type { ClerkOverview } from '../services/clerkOverview.api';

const overviewMock = vi.fn();
let granted: string[] = [];

vi.mock('../services/clerkOverview.api', () => ({
  clerkOverviewApi: { overview: () => overviewMock() },
}));
vi.mock('../../authorization/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => granted.includes(permission),
    hasAnyPermission: (permissions: string[] = []) => permissions.some((item) => granted.includes(item)),
  }),
}));

const CLERK = [
  'physical-donation:record',
  'confirmation:manage',
  'inventory:read',
  'goods-collection:record',
  'goods-collection:release',
];

const OVERVIEW: ClerkOverview = {
  generatedAt: '2026-11-30T10:00:00.000Z',
  thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
  receipts: {
    awaitingDonorConfirmation: 3,
    readyForInspection: 2,
    awaitingAnotherInspector: 1,
    depositPending: 4,
    rejectedRecently: 1,
    recordedToday: 5,
    recent: [{ id: 'r1', donorName: 'Amina Wanjiru', kind: 'GOODS', status: 'AWAITING_DONOR_CONFIRMATION', createdAt: '2026-11-30T08:00:00.000Z', lineCount: 2 }],
  },
  inventory: {
    availableUnits: 1250,
    reservedUnits: 8,
    activeBatches: 14,
    expiringSoon: 1,
    lowStockItems: 1,
    lowStock: [{ itemId: 'i1', name: 'Bar soap', unit: 'bar', available: 4 }],
    expiring: [{ batchId: 'b1', itemName: 'Juice drinks', unit: 'carton', quantity: 8, expiresAt: '2026-12-10T00:00:00.000Z' }],
  },
  collections: { awaitingRelease: 2, awaitingStudentConfirmation: 3, releasedToday: 1 },
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <ClerkDashboardPage />
    </MemoryRouter>
  );

beforeEach(() => {
  granted = CLERK;
  overviewMock.mockReset();
});
afterEach(cleanup);

describe('ClerkDashboardPage', () => {
  it('shows live figures from the database on each action card', async () => {
    overviewMock.mockResolvedValue(OVERVIEW);
    renderPage();
    expect(await screen.findByText('1,250')).toBeTruthy();
    expect(screen.getByText('units available')).toBeTruthy();
    expect(screen.getByText('awaiting the donor')).toBeTruthy();
    expect(screen.getByText('ready to release')).toBeTruthy();
    expect(screen.getByText('cash awaiting deposit match')).toBeTruthy();
    expect(screen.getByText('2 ready to inspect')).toBeTruthy();
    expect(screen.getByText('1 need another clerk to inspect')).toBeTruthy();
    expect(screen.getByText('1 expiring soon')).toBeTruthy();
  });

  it('lists low and expiring stock and recent receipts', async () => {
    overviewMock.mockResolvedValue(OVERVIEW);
    renderPage();
    expect(await screen.findByText('Bar soap')).toBeTruthy();
    expect(screen.getByText('4 bar left')).toBeTruthy();
    expect(screen.getByText('Juice drinks')).toBeTruthy();
    expect(screen.getByText('Amina Wanjiru')).toBeTruthy();
  });

  it('hides cards the account has no permission to use', async () => {
    granted = ['inventory:read'];
    overviewMock.mockResolvedValue({ ...OVERVIEW, receipts: null, collections: null });
    renderPage();
    expect(await screen.findByText('units available')).toBeTruthy();
    expect(screen.queryByText('Receive donation')).toBeNull();
    expect(screen.queryByText('Student collections')).toBeNull();
    expect(screen.queryByText('Recent receipts')).toBeNull();
  });

  it('keeps the action links usable and offers a retry when the figures cannot load', async () => {
    overviewMock.mockRejectedValueOnce(new Error('network down'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Receive donation')).toBeTruthy();
    overviewMock.mockResolvedValueOnce(OVERVIEW);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('1,250')).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an all-clear message when nothing needs attention', async () => {
    overviewMock.mockResolvedValue({
      ...OVERVIEW,
      inventory: { ...OVERVIEW.inventory!, expiringSoon: 0, lowStockItems: 0, lowStock: [], expiring: [] },
    });
    renderPage();
    expect(await screen.findByText(/Nothing is running low or expiring/)).toBeTruthy();
  });
});
