import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InspectGoodsPage } from '../../../pages/clerk/InspectGoodsPage';
import { InventoryPage } from '../../../pages/clerk/InventoryPage';
import { PendingConfirmationsPage } from '../../../pages/clerk/PendingConfirmationsPage';
import { ReceiveDonationPage } from '../../../pages/clerk/ReceiveDonationPage';
import { RejectedTransactionsPage } from '../../../pages/clerk/RejectedTransactionsPage';
import { StudentCollectionPage } from '../../../pages/clerk/StudentCollectionPage';
import { InventorySupervisorDashboardPage } from '../../../pages/inventory/InventorySupervisorDashboardPage';

const api = vi.hoisted(() => ({
  catalog: vi.fn(),
  declarations: vi.fn(),
  verify: vi.fn(),
  record: vi.fn(),
  submit: vi.fn(),
  confirm: vi.fn(),
  decideConfirm: vi.fn(),
  donations: vi.fn(),
  donation: vi.fn(),
  locations: vi.fn(),
  receive: vi.fn(),
  queue: vi.fn(),
  release: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  overview: vi.fn(),
}));
let granted: string[] = [];

vi.mock('../../physicalDonations/services/physicalDonations.api', () => ({
  physicalDonationsApi: {
    goodsCatalog: () => api.catalog(),
    declarations: (...args: unknown[]) => api.declarations(...args),
    verifyDeclaration: (...args: unknown[]) => api.verify(...args),
  },
}));
vi.mock('../../inventory/services/inventory.api', () => ({
  inventoryApi: {
    recordPhysicalDonation: (...args: unknown[]) => api.record(...args),
    submitPhysicalDonation: (...args: unknown[]) => api.submit(...args),
    requestDonorConfirmation: (...args: unknown[]) => api.confirm(...args),
    decideDonorConfirmation: (...args: unknown[]) => api.decideConfirm(...args),
    physicalDonations: (...args: unknown[]) => api.donations(...args),
    physicalDonation: (...args: unknown[]) => api.donation(...args),
    locations: () => api.locations(),
    receiveDonation: (...args: unknown[]) => api.receive(...args),
    collectionQueue: (...args: unknown[]) => api.queue(...args),
    releaseCollection: (...args: unknown[]) => api.release(...args),
    list: (...args: unknown[]) => api.list(...args),
    get: (...args: unknown[]) => api.get(...args),
  },
}));
vi.mock('../services/clerkOverview.api', () => ({
  clerkOverviewApi: { overview: () => api.overview() },
}));
vi.mock('../../authorization/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => granted.includes(permission),
    hasAnyPermission: (permissions: string[] = []) => permissions.some((item) => granted.includes(item)),
  }),
}));

const DAY = 86_400_000;
const CATALOG = {
  items: [
    { id: 'i1', name: 'Bar soap', unit: 'bar' },
    { id: 'i2', name: 'Colgate toothpaste', unit: 'tube' },
  ],
};

const wrap = (ui: React.ReactElement, path = '/') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeEach(() => {
  granted = ['physical-donation:record', 'physical-donation:inspect', 'inventory:read', 'inventory:manage', 'goods-collection:release'];
  Object.values(api).forEach((mock) => mock.mockReset());
  api.overview.mockRejectedValue(new Error('not needed here'));
  api.catalog.mockResolvedValue(CATALOG);
  api.declarations.mockResolvedValue({ items: [], total: 0 });
});
afterEach(cleanup);

describe('ReceiveDonationPage', () => {
  const fill = async () => {
    fireEvent.change(screen.getByLabelText('Donor name'), { target: { value: 'Amina Wanjiru' } });
    fireEvent.change(screen.getByLabelText('Donor phone'), { target: { value: '0712 345 678' } });
    await screen.findByRole('option', { name: 'Colgate toothpaste' });
  };

  it('offers catalog items only and records the chosen item, its unit and the derived type', async () => {
    api.record.mockResolvedValue({ donation: { id: 'd1' } });
    wrap(<ReceiveDonationPage />);
    await fill();
    expect(screen.queryByPlaceholderText('Item name')).toBeNull();
    fireEvent.change(screen.getByLabelText('Entry 1 item'), { target: { value: 'i2' } });
    fireEvent.change(screen.getByLabelText('Entry 1 quantity'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for donor confirmation' }));
    await waitFor(() => expect(api.confirm).toHaveBeenCalledWith('d1'));
    expect(api.record).toHaveBeenCalledWith({
      donorName: 'Amina Wanjiru',
      donorPhone: '254712345678',
      kind: 'GOODS',
      lines: [{ lineType: 'GOODS', itemName: 'Colgate toothpaste', quantity: 3, unit: 'tube' }],
    });
    expect(await screen.findByText(/submitted for confirmation/)).toBeTruthy();
  });

  it('derives a mixed donation when goods and cash are both recorded', async () => {
    api.record.mockResolvedValue({ donation: { id: 'd2' } });
    wrap(<ReceiveDonationPage />);
    await fill();
    fireEvent.change(screen.getByLabelText('Entry 1 item'), { target: { value: 'i1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    fireEvent.change(screen.getByLabelText('Entry 2 type'), { target: { value: 'CASH' } });
    fireEvent.change(screen.getByLabelText('Entry 2 amount in KES'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for donor confirmation' }));
    await waitFor(() => expect(api.record).toHaveBeenCalled());
    const payload = api.record.mock.calls[0][0];
    expect(payload.kind).toBe('MIXED');
    expect(payload.lines[1]).toEqual({ lineType: 'CASH', itemName: 'Cash donation', quantity: 1, unit: 'KES', declaredValue: 500 });
  });

  it('explains an empty catalog instead of letting goods be typed in', async () => {
    api.catalog.mockResolvedValue({ items: [] });
    wrap(<ReceiveDonationPage />);
    expect(await screen.findByText(/catalog is empty/)).toBeTruthy();
    expect((screen.getByLabelText('Entry 1 item') as HTMLSelectElement).disabled).toBe(true);
  });

  it('queues the receipt for clerk confirmation without SMS and links to Confirmations', async () => {
    api.record.mockResolvedValue({ donation: { id: 'd-nosms' } });
    api.confirm.mockResolvedValue({
      confirmation: {
        id: 'c-nosms',
        smsSent: false,
        mode: 'CLERK_CONFIRMATION',
      },
    });
    wrap(<ReceiveDonationPage />);
    await fill();
    fireEvent.change(screen.getByLabelText('Entry 1 item'), { target: { value: 'i2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for donor confirmation' }));
    const card = await screen.findByRole('region', { name: 'Receipt sent' });
    expect(within(card).getByText(/Ready on the Confirmations page/)).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Open Confirmations to confirm or reject' }).getAttribute('href')).toBe(
      '/clerk/confirmations'
    );
  });
});

describe('ReceiveDonationPage donor declarations', () => {
  const DECLARATION = {
    id: 'dec1',
    referenceCode: 'DEC-ABC234',
    donorName: 'Amina Wanjiru',
    donorPhone: '*******5678',
    kind: 'GOODS',
    status: 'OPEN',
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * DAY).toISOString(),
    lines: [{ lineType: 'GOODS', itemId: 'i2', itemName: 'Colgate toothpaste', quantity: 6, unit: 'tube' }],
  };
  const open = async () => {
    api.declarations.mockResolvedValue({ items: [DECLARATION], total: 1 });
    wrap(<ReceiveDonationPage />);
    await screen.findByRole('option', { name: 'Colgate toothpaste' });
    fireEvent.click(await screen.findByRole('button', { name: 'Verify declaration DEC-ABC234 from Amina Wanjiru' }));
  };

  it('lists incoming declarations and prefills the form with blank counts and a locked donor', async () => {
    await open();
    expect((screen.getByLabelText('Donor name') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Donor phone') as HTMLInputElement).value).toBe('*******5678');
    expect((screen.getByLabelText('Entry 1 item') as HTMLSelectElement).value).toBe('i2');
    expect((screen.getByLabelText('Entry 1 quantity') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Enter what you counted.')).toBeTruthy();
  });

  it('flags a shortfall against the declaration and verifies with only the counted lines', async () => {
    api.verify.mockResolvedValue({ donation: { id: 'd9' } });
    await open();
    fireEvent.change(screen.getByLabelText('Entry 1 quantity'), { target: { value: '4' } });
    expect(screen.getByText(/2 fewer than declared \(6\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Submit for donor confirmation' }));
    await waitFor(() => expect(api.confirm).toHaveBeenCalledWith('d9'));
    expect(api.verify).toHaveBeenCalledWith('dec1', {
      kind: 'GOODS',
      lines: [{ lineType: 'GOODS', itemName: 'Colgate toothpaste', quantity: 4, unit: 'tube' }],
    });
    expect(api.record).not.toHaveBeenCalled();
    const card = await screen.findByRole('region', { name: 'Receipt sent' });
    expect(within(card).getByText(/\*{7}5678/)).toBeTruthy();
  });

  it('lists a declared item the donor did not bring, and retries without verifying twice', async () => {
    api.verify.mockResolvedValue({ donation: { id: 'd10' } });
    api.submit.mockRejectedValueOnce(new Error('network down')).mockResolvedValue(undefined);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
    fireEvent.change(screen.getByLabelText('Entry 2 item'), { target: { value: 'i1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove entry 1' }));
    expect(screen.getByText('Declared but not received:')).toBeTruthy();
    expect(screen.getByText(/Not on the donor’s declaration|Enter what you counted/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Entry 1 quantity'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for donor confirmation' }));
    expect(await screen.findByText(/Use “Retry sending” to finish/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Retry sending' }));
    await waitFor(() => expect(api.confirm).toHaveBeenCalledWith('d10'));
    expect(api.verify).toHaveBeenCalledTimes(1);
    expect(api.submit).toHaveBeenCalledTimes(2);
  });
});

describe('PendingConfirmationsPage', () => {
  it('loads the chosen stage from the server and blocks inspecting your own receipt', async () => {
    api.donations.mockImplementation(async (filters: { status: string }) =>
      filters.status === 'CONFIRMED'
        ? {
            total: 2,
            items: [
              { id: 'a', donorName: 'Recorded By Me', kind: 'GOODS', status: 'CONFIRMED', recordedByMe: true, createdAt: new Date().toISOString(), lines: [{ id: 'l' }] },
              { id: 'b', donorName: 'Recorded By Peer', kind: 'GOODS', status: 'CONFIRMED', recordedByMe: false, createdAt: new Date().toISOString(), lines: [{ id: 'l' }] },
            ],
          }
        : { total: 0, items: [] }
    );
    wrap(<PendingConfirmationsPage />);
    expect(await screen.findByText('No receipts are waiting for confirmation.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Ready to inspect/ }));
    expect(await screen.findByText(/You recorded this receipt, so another clerk must inspect it/)).toBeTruthy();
    expect(screen.getByText('Recorded By Peer').closest('a')?.getAttribute('href')).toBe('/clerk/inspect/b');
    expect(screen.getByText('Recorded By Me').closest('a')).toBeNull();
    expect(api.donations).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'CONFIRMED', page: 1 }));
  });

  it('lets a clerk confirm or reject a receipt directly from the Confirmations page without SMS', async () => {
    granted = ['confirmation:manage', 'physical-donation:inspect'];
    api.donations.mockResolvedValue({
      total: 1,
      items: [
        {
          id: 'p1',
          donorName: 'Aldo Kipyegon',
          kind: 'GOODS',
          status: 'AWAITING_DONOR_CONFIRMATION',
          createdAt: new Date().toISOString(),
          lines: [{ id: 'l1', lineType: 'GOODS', itemName: 'Maize flour', quantity: 1, unit: 'packet' }],
        },
      ],
    });
    api.decideConfirm.mockResolvedValue({ accepted: true, decision: 'YES', status: 'ACCEPTED', batches: [{ id: 'b-1' }] });
    wrap(<PendingConfirmationsPage />);
    expect(await screen.findByText('Aldo Kipyegon')).toBeTruthy();
    expect(screen.getByText(/1 packet Maize flour/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(api.decideConfirm).toHaveBeenCalledWith('p1', 'YES'));
    expect(await screen.findByText(/Receipt from Aldo Kipyegon confirmed and added to inventory/)).toBeTruthy();
  });
});

describe('InspectGoodsPage stock step', () => {
  const accepted = {
    donation: {
      id: 'd1',
      status: 'ACCEPTED',
      recordedByMe: false,
      lines: [{ id: 'l1', lineType: 'GOODS', itemName: 'Bar soap', quantity: 10, unit: 'bar', acceptedQuantity: 10, inspectionStatus: 'ACCEPTED' }],
    },
  };
  const page = () =>
    wrap(
      <Routes>
        <Route path="/clerk/inspect/:donationId" element={<InspectGoodsPage />} />
      </Routes>,
      '/clerk/inspect/d1'
    );

  it('adds accepted goods to stock at a chosen location with a batch number and expiry', async () => {
    api.donation.mockResolvedValue(accepted);
    api.locations.mockResolvedValue({ locations: [{ id: 'loc1', code: 'MAIN', name: 'Main store', active: true }] });
    api.receive.mockResolvedValue({ batches: [{ id: 'b1' }] });
    page();
    expect(await screen.findByRole('heading', { name: 'Add accepted goods to stock' })).toBeTruthy();
    await screen.findByRole('option', { name: 'Main store' });
    fireEvent.change(screen.getByLabelText('Expiry date (optional)'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to stock' }));
    await waitFor(() => expect(api.receive).toHaveBeenCalled());
    expect(api.receive).toHaveBeenCalledWith('d1', {
      locationId: 'loc1',
      lines: [{ lineId: 'l1', batchNumber: 'B-D1-1', expiresAt: '2026-12-31T23:59:59+03:00' }],
    });
    expect(await screen.findByText(/1 batch\(es\) added to stock/)).toBeTruthy();
  });

  it('shows the backend reason when an item is not in the catalog', async () => {
    api.donation.mockResolvedValue(accepted);
    api.locations.mockResolvedValue({ locations: [{ id: 'loc1', code: 'MAIN', name: 'Main store', active: true }] });
    api.receive.mockRejectedValue(new Error('"Bar soap" is not in the goods catalog.'));
    page();
    await screen.findByRole('option', { name: 'Main store' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to stock' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('will not let the recording clerk inspect their own receipt', async () => {
    api.donation.mockResolvedValue({ donation: { ...accepted.donation, status: 'CONFIRMED', recordedByMe: true } });
    page();
    expect(await screen.findByText(/another clerk must inspect it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record inspection' })).toBeNull();
  });

  it('asks an inventory manager to finish the stock step when the account cannot manage inventory', async () => {
    granted = ['physical-donation:inspect'];
    api.donation.mockResolvedValue(accepted);
    page();
    expect(await screen.findByText(/inventory manager needs to add the accepted goods to stock/)).toBeTruthy();
    expect(api.locations).not.toHaveBeenCalled();
  });
});

describe('StudentCollectionPage', () => {
  const confirmed = {
    total: 1,
    items: [
      {
        id: 'c1',
        reference: 'GC-1001',
        status: 'CONFIRMED',
        studentName: 'Brian Otieno',
        registrationNumber: 'REG/001',
        confirmedAt: new Date().toISOString(),
        lines: [{ id: 'l1', quantity: 2, unit: 'bar', itemName: 'Bar soap' }],
      },
    ],
  };

  it('lists collections ready to release and releases one, then refreshes the queue', async () => {
    api.queue.mockResolvedValue(confirmed);
    api.release.mockResolvedValue({ collection: { id: 'c1' } });
    wrap(<StudentCollectionPage />);
    expect(await screen.findByText('GC-1001')).toBeTruthy();
    expect(screen.getByText(/Brian Otieno · REG\/001/)).toBeTruthy();
    expect(api.queue).toHaveBeenCalledWith(expect.objectContaining({ status: 'CONFIRMED' }));
    fireEvent.click(screen.getByRole('button', { name: 'Release confirmed goods' }));
    await waitFor(() => expect(api.release).toHaveBeenCalledWith('c1'));
    expect(await screen.findByText(/GC-1001: goods have been released/)).toBeTruthy();
    await waitFor(() => expect(api.queue.mock.calls.length).toBeGreaterThan(1));
  });

  it('hides the release button from accounts without the release permission', async () => {
    granted = ['goods-collection:record'];
    api.queue.mockResolvedValue(confirmed);
    wrap(<StudentCollectionPage />);
    await screen.findByText('GC-1001');
    expect(screen.queryByRole('button', { name: 'Release confirmed goods' })).toBeNull();
  });

  it('displays live DB counts, blockchain telemetry, and refreshes the queue', async () => {
    api.queue.mockResolvedValue({ total: 0, items: [] });
    api.overview.mockResolvedValue({
      generatedAt: new Date().toISOString(),
      thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
      receipts: null,
      inventory: null,
      collections: { awaitingRelease: 2, awaitingStudentConfirmation: 1, releasedToday: 3 },
      blockchain: {
        enabled: true,
        network: 'polygon_amoy',
        contractsConfigured: true,
        confirmedAnchors: 5,
        pendingAnchors: 0,
        failedAnchors: 0,
        queuedOutbox: 0,
        publishedOutbox: 4,
        failedOutbox: 0,
        latestAnchor: null,
      },
    });
    wrap(<StudentCollectionPage />);
    expect(await screen.findByText(/2 ready to release · 1 awaiting student · 3 released today/)).toBeTruthy();
    expect(screen.getByText('On-chain polygon_amoy (5 anchored)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh queue' }));
    await waitFor(() => expect(api.queue.mock.calls.length).toBeGreaterThan(1));
  });
});

describe('InventoryPage', () => {
  it('badges low and expiring batches and sends the filters to the server', async () => {
    api.list.mockResolvedValue({
      total: 1,
      thresholds: { lowStockUnits: 10, expiryWindowDays: 30 },
      items: [
        {
          id: 'b1',
          item: { name: 'Bar soap', unit: 'bar', category: { name: 'Hygiene' } },
          availableQuantity: 4,
          reservedQuantity: 0,
          expiresAt: new Date(Date.now() + 9.5 * DAY).toISOString(),
          status: 'AVAILABLE',
        },
      ],
    });
    wrap(<InventoryPage />);
    expect(await screen.findByText('Bar soap')).toBeTruthy();
    expect(screen.getByText('Low stock', { selector: 'span.badge' })).toBeTruthy();
    expect(screen.getByText('Expires in 10 days')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Low stock' }));
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ lowStock: 'true', page: 1 })));
  });

  it('shows live inventory summary and blockchain sync bar and reloads on refresh', async () => {
    api.list.mockResolvedValue({ total: 0, thresholds: { lowStockUnits: 10, expiryWindowDays: 30 }, items: [] });
    api.overview.mockResolvedValue({
      generatedAt: new Date().toISOString(),
      thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
      receipts: null,
      inventory: { availableUnits: 24, reservedUnits: 4, activeBatches: 2, expiringSoon: 1, lowStockItems: 0, lowStock: [], expiring: [] },
      collections: null,
      blockchain: {
        enabled: false,
        network: 'localhost',
        contractsConfigured: false,
        confirmedAnchors: 0,
        pendingAnchors: 0,
        failedAnchors: 0,
        queuedOutbox: 3,
        publishedOutbox: 0,
        failedOutbox: 0,
        latestAnchor: null,
      },
    });
    wrap(<InventoryPage />);
    expect(await screen.findByText(/24 units available · 4 reserved · 2 active batches · 1 expiring/)).toBeTruthy();
    expect(screen.getByText('Local DB ledger (3 outbox queued)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh stock' }));
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1));
  });
});

describe('RejectedTransactionsPage', () => {
  it('lists rejected receipts with live blockchain status and reloads on refresh', async () => {
    api.donations.mockResolvedValue({
      items: [
        {
          id: 'rej-1',
          donorName: 'Grace Wanjiku',
          kind: 'GOODS',
          rejectedAt: '2026-12-03T10:00:00.000Z',
          lines: [{ quantity: 3, unit: 'bars', itemName: 'Bar soap' }],
        },
      ],
    });
    api.overview.mockResolvedValue({
      generatedAt: new Date().toISOString(),
      thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
      receipts: { awaitingDonorConfirmation: 0, readyForInspection: 0, awaitingDeposit: 0, rejectedRecently: 1, recordedToday: 0, recent: [] },
      inventory: null,
      collections: null,
      blockchain: {
        enabled: true,
        network: 'polygon_amoy',
        contractsConfigured: true,
        confirmedAnchors: 4,
        pendingAnchors: 0,
        failedAnchors: 0,
        queuedOutbox: 0,
        publishedOutbox: 4,
        failedOutbox: 0,
        latestAnchor: null,
      },
    });
    wrap(<RejectedTransactionsPage />);
    expect(await screen.findByText('Grace Wanjiku')).toBeTruthy();
    expect(screen.getByText(/1 rejected receipt · 1 in last 30 days/)).toBeTruthy();
    expect(screen.getByText('On-chain polygon_amoy (4 anchored)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Re-enter receipt' }).getAttribute('href')).toBe('/clerk/receive');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh records' }));
    await waitFor(() => expect(api.donations.mock.calls.length).toBeGreaterThan(1));
  });
});

describe('InventorySupervisorDashboardPage', () => {
  it('renders live KPI metrics, stock review items, blockchain status, and refreshes', async () => {
    api.list.mockResolvedValue({ items: [] });
    api.overview.mockResolvedValue({
      generatedAt: new Date().toISOString(),
      thresholds: { lowStockUnits: 10, expiryWindowDays: 30, rejectedWindowDays: 30 },
      receipts: null,
      inventory: {
        availableUnits: 42,
        reservedUnits: 6,
        activeBatches: 3,
        expiringSoon: 1,
        lowStockItems: 1,
        lowStock: [{ itemId: 'i1', name: 'Bar soap', unit: 'bars', available: 4 }],
        expiring: [],
      },
      collections: null,
      blockchain: {
        enabled: false,
        network: 'localhost',
        contractsConfigured: false,
        confirmedAnchors: 0,
        pendingAnchors: 0,
        failedAnchors: 0,
        queuedOutbox: 2,
        publishedOutbox: 0,
        failedOutbox: 0,
        latestAnchor: null,
      },
    });
    wrap(<InventorySupervisorDashboardPage />);
    expect(await screen.findByText('42')).toBeTruthy();
    expect(screen.getByText('Bar soap')).toBeTruthy();
    expect(screen.getByText('Local DB ledger (2 outbox queued)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh oversight' }));
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1));
  });
});
