import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppSidebar } from '../../../layouts/components/AppSidebar';
import { ClerkTaskNotifications } from '../../../layouts/components/ClerkTaskNotifications';
import { NAVIGATION } from '../../../layouts/navigation';
import { notifyClerkTasksChanged, useClerkTaskBadges } from '../hooks/useClerkTaskBadges';

const overviewMock = vi.fn();

vi.mock('../services/clerkOverview.api', () => ({
  clerkOverviewApi: {
    overview: () => overviewMock(),
  },
}));

function ClerkShellHarness({ routes }: { routes: string[] }) {
  const tasks = useClerkTaskBadges(true, routes);
  const items = NAVIGATION.operations.filter((item) => routes.includes(item.to));
  return (
    <div>
      <ClerkTaskNotifications
        items={tasks.items}
        totalPending={tasks.totalPending}
        loading={tasks.loading}
        onRefresh={tasks.refresh}
      />
      <AppSidebar items={items} badges={tasks.badges} />
    </div>
  );
}

const ROUTES = [
  '/clerk',
  '/clerk/receive',
  '/clerk/confirmations',
  '/clerk/inventory',
  '/clerk/collections',
  '/clerk/reconciliation',
];

beforeEach(() => {
  overviewMock.mockReset();
});
afterEach(cleanup);

describe('Clerk sidebar & header task notification counters', () => {
  it('displays live notification counter badges on /clerk/receive and other actionable clerk sidebar links plus the header bell', async () => {
    overviewMock.mockResolvedValue({
      generatedAt: '2026-12-10T10:00:00.000Z',
      thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
      declarations: { open: 3, rejected: 1, verifiedToday: 2 },
      receipts: {
        awaitingDonorConfirmation: 2,
        readyForInspection: 1,
        awaitingAnotherInspector: 0,
        depositPending: 4,
        rejectedRecently: 0,
        recordedToday: 5,
        recent: [],
      },
      inventory: {
        availableUnits: 100,
        reservedUnits: 0,
        activeBatches: 5,
        expiringSoon: 0,
        lowStockItems: 0,
        lowStock: [],
        expiring: [],
      },
      collections: { awaitingRelease: 2, awaitingStudentConfirmation: 1, releasedToday: 0 },
    });

    render(
      <MemoryRouter initialEntries={['/clerk/receive']}>
        <ClerkShellHarness routes={ROUTES} />
      </MemoryRouter>
    );

    const receiveLink = await screen.findByRole('link', { name: /Receive donation/ });
    await waitFor(() => expect(within(receiveLink).getByLabelText('3 pending')).toBeTruthy());

    const confirmationsLink = screen.getByRole('link', { name: /Confirmations/ });
    expect(within(confirmationsLink).getByLabelText('3 pending')).toBeTruthy();

    const collectionsLink = screen.getByRole('link', { name: /Student collections/ });
    expect(within(collectionsLink).getByLabelText('2 pending')).toBeTruthy();

    const reconciliationLink = screen.getByRole('link', { name: /Daily reconciliation/ });
    expect(within(reconciliationLink).getByLabelText('4 pending')).toBeTruthy();

    // Non-actionable links should not have a counter badge
    const inventoryLink = screen.getByRole('link', { name: /^Inventory$/ });
    expect(within(inventoryLink).queryByLabelText(/pending/)).toBeNull();

    // Header bell should show total counter (3 + 3 + 2 + 4 = 12) and open task popover
    const bell = screen.getByRole('button', { name: 'Clerk task notifications, 12 pending' });
    fireEvent.click(bell);
    const dialog = await screen.findByRole('dialog', { name: 'Pending clerk tasks' });
    expect(within(dialog).getByText('3 donor pledges waiting for verification')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: /Receive donation/ }).getAttribute('href')).toBe(
      '/clerk/receive'
    );
  });

  it('updates sidebar and bell counters immediately when notifyClerkTasksChanged is dispatched', async () => {
    overviewMock
      .mockResolvedValueOnce({
        generatedAt: '2026-12-10T10:00:00.000Z',
        thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
        declarations: { open: 2, rejected: 0, verifiedToday: 0 },
        receipts: {
          awaitingDonorConfirmation: 0,
          readyForInspection: 0,
          awaitingAnotherInspector: 0,
          depositPending: 0,
          rejectedRecently: 0,
          recordedToday: 0,
          recent: [],
        },
        inventory: null,
        collections: { awaitingRelease: 0, awaitingStudentConfirmation: 0, releasedToday: 0 },
      })
      .mockResolvedValueOnce({
        generatedAt: '2026-12-10T10:01:00.000Z',
        thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
        declarations: { open: 1, rejected: 0, verifiedToday: 1 },
        receipts: {
          awaitingDonorConfirmation: 0,
          readyForInspection: 0,
          awaitingAnotherInspector: 0,
          depositPending: 0,
          rejectedRecently: 0,
          recordedToday: 1,
          recent: [],
        },
        inventory: null,
        collections: { awaitingRelease: 0, awaitingStudentConfirmation: 0, releasedToday: 0 },
      });

    render(
      <MemoryRouter initialEntries={['/clerk/receive']}>
        <ClerkShellHarness routes={ROUTES} />
      </MemoryRouter>
    );

    const receiveLink = await screen.findByRole('link', { name: /Receive donation/ });
    await waitFor(() => expect(within(receiveLink).getByLabelText('2 pending')).toBeTruthy());

    notifyClerkTasksChanged();
    await waitFor(() => expect(within(receiveLink).getByLabelText('1 pending')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Clerk task notifications, 1 pending' })).toBeTruthy();
  });
});
