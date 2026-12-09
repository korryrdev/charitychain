import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION } from '../../../layouts/navigation';
import { AdminActivityLedgerPage } from '../../../pages/admin/AdminActivityLedgerPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const sampleActivity = {
  generatedAt: '2026-12-09T10:00:00.000Z',
  summary: {
    totalMoneyReceived: 534,
    confirmedMoneyCount: 4,
    pendingMoneyCount: 1,
    failedMoneyCount: 0,
    uniqueMoneyDonors: 2,
    totalFundsDisbursed: 200,
    succeededDisbursementCount: 1,
    pendingDisbursementCount: 0,
    failedDisbursementCount: 0,
    committedApplicationsAmount: 0,
    activeApplicationsCount: 2,
    studentsFundedCount: 1,
    netPoolBalance: 334,
    storeAvailableUnits: 3,
    storeReservedUnits: 0,
    storeIssuedUnits: 2,
    storeReceivedUnits: 5,
    storeDamagedUnits: 0,
    storeBatchCount: 1,
    storeDistinctItems: 1,
    goodsDonationsConfirmedCount: 1,
    goodsDonationsPendingCount: 0,
    goodsIssuedCollectionsCount: 1,
    goodsPendingCollectionsCount: 0,
    studentsIssuedGoodsCount: 1,
  },
  moneyIn: [
    {
      id: 'm-1',
      source: 'ONLINE',
      reference: 'MNY-11111111',
      trackingId: 'MAL-1',
      providerReceipt: 'QWE999',
      donorKey: 'd-1',
      donorName: 'Aldo Kipyegon',
      donorEmail: 'aldo@example.test',
      donorAlias: 'Radiant-Weaver-7761',
      privacyMode: 'ALIAS',
      amount: 500,
      currency: 'KES',
      channel: 'MPESA_STK',
      purpose: 'UNRESTRICTED',
      status: 'RECONCILED',
      failureReason: null,
      confirmedAt: '2026-12-09T08:00:00.000Z',
      createdAt: '2026-12-09T07:59:00.000Z',
    },
  ],
  moneyOut: {
    disbursements: [
      {
        id: 'disb-1',
        applicationReference: 'APP-2026-001',
        applicationType: 'UPKEEP',
        semester: 'Semester 1',
        studentId: 's-1',
        studentName: 'Jane Wanjiku',
        registrationNumber: 'CT206/204483/24',
        programme: 'BSc Computer Science',
        amount: 200,
        currency: 'KES',
        type: 'UPKEEP',
        status: 'SUCCEEDED',
        provider: 'MPESA',
        destination: '254712345678',
        destinationReference: 'CT206/204483/24',
        providerTransactionId: 'TX-001',
        failureMessage: null,
        initiatedAt: '2026-12-09T09:00:00.000Z',
        completedAt: '2026-12-09T09:01:00.000Z',
        createdAt: '2026-12-09T09:00:00.000Z',
      },
    ],
    applications: [
      {
        id: 'app-1',
        reference: 'APP-2026-002',
        studentId: 's-2',
        studentName: 'Brian Otieno',
        registrationNumber: 'CT201/100200/24',
        programme: 'BSc IT',
        semester: 'Semester 1',
        type: 'TUITION',
        requestedAmount: 3000,
        currency: 'KES',
        reason: 'Tuition fee balance',
        status: 'VERIFIED',
        disbursementStatus: null,
        disbursementAmount: null,
        submittedAt: '2026-12-09T08:30:00.000Z',
        createdAt: '2026-12-09T08:30:00.000Z',
      },
    ],
  },
  goodsIn: [
    {
      id: 'g-1',
      reference: 'PHY-7F78CBE7',
      kind: 'GOODS',
      status: 'ACCEPTED',
      donorKey: 'd-1',
      donorName: 'Aldo Kipyegon',
      donorEmail: 'aldo@example.test',
      donorAlias: 'Radiant-Weaver-7761',
      privacyMode: 'ALIAS',
      recordedBy: 'Clerk Korryr',
      itemsSummary: '5 packet Maize flour',
      totalUnits: 5,
      lines: [
        {
          id: 'gl-1',
          itemName: 'Maize flour',
          quantity: 5,
          acceptedQuantity: 5,
          unit: 'packet',
          inspectionStatus: 'ACCEPTED',
        },
      ],
      confirmedAt: '2026-12-09T06:21:00.000Z',
      inspectedAt: '2026-12-09T06:21:00.000Z',
      createdAt: '2026-12-09T06:04:00.000Z',
    },
  ],
  storeStock: {
    byItem: [
      {
        itemId: 'item-1',
        itemName: 'Maize flour',
        sku: 'ITEM-MAIZE',
        unit: 'packet',
        categoryCode: 'FOOD_DRINK',
        categoryName: 'Food & drinks',
        receivedQuantity: 5,
        availableQuantity: 3,
        reservedQuantity: 0,
        issuedQuantity: 2,
        damagedQuantity: 0,
        batchCount: 1,
        locations: ['Main store'],
      },
    ],
    batches: [
      {
        id: 'b-1',
        batchNumber: 'B-7F78CBE7-1',
        itemId: 'item-1',
        itemName: 'Maize flour',
        sku: 'ITEM-MAIZE',
        unit: 'packet',
        categoryCode: 'FOOD_DRINK',
        categoryName: 'Food & drinks',
        locationCode: 'MAIN',
        locationName: 'Main store',
        donorName: 'Aldo Kipyegon',
        sourceDonationRef: 'PHY-7F78CBE7',
        receivedQuantity: 5,
        availableQuantity: 3,
        reservedQuantity: 0,
        issuedQuantity: 2,
        damagedQuantity: 0,
        status: 'AVAILABLE',
        expiresAt: null,
        receivedAt: '2026-12-09T06:24:00.000Z',
      },
    ],
    movements: [
      {
        id: 'mv-1',
        type: 'ISSUE',
        quantity: 2,
        availableAfter: 3,
        reservedAfter: 0,
        batchNumber: 'B-7F78CBE7-1',
        itemName: 'Maize flour',
        unit: 'packet',
        locationName: 'Main store',
        referenceType: 'RESERVATION',
        referenceId: 'res-1',
        reason: 'Issued to Jane Wanjiku',
        createdAt: '2026-12-09T09:45:00.000Z',
      },
    ],
  },
  goodsOut: [
    {
      id: 'col-1',
      reference: 'COL-2026-001',
      status: 'RELEASED',
      studentId: 's-1',
      studentName: 'Jane Wanjiku',
      registrationNumber: 'CT206/204483/24',
      programme: 'BSc Computer Science',
      semester: 'Semester 1',
      recordedBy: 'Clerk Korryr',
      releasedBy: 'Clerk Korryr',
      itemsSummary: '2 packet Maize flour',
      totalUnits: 2,
      lines: [
        {
          id: 'cl-1',
          itemName: 'Maize flour',
          categoryCode: 'FOOD_DRINK',
          unit: 'packet',
          quantity: 2,
          batchNumber: 'B-7F78CBE7-1',
        },
      ],
      reservedAt: '2026-12-09T09:40:00.000Z',
      confirmedAt: '2026-12-09T09:42:00.000Z',
      releasedAt: '2026-12-09T09:45:00.000Z',
      createdAt: '2026-12-09T09:40:00.000Z',
    },
  ],
  donorSummaries: [
    {
      donorKey: 'd-1',
      donorName: 'Aldo Kipyegon',
      donorEmail: 'aldo@example.test',
      donorAlias: 'Radiant-Weaver-7761',
      privacyMode: 'ALIAS',
      confirmedMoneyTotal: 500,
      confirmedMoneyCount: 1,
      confirmedGoodsDonations: 1,
      confirmedGoodsUnits: 5,
      lastContributionAt: '2026-12-09T08:00:00.000Z',
    },
  ],
  timeline: [
    {
      id: 'tl-1',
      category: 'MONEY_IN',
      direction: 'IN',
      title: 'KES 500 received via MPESA STK',
      actor: 'Aldo Kipyegon',
      counterparty: 'Central charity pool',
      reference: 'MNY-11111111',
      status: 'RECONCILED',
      timestamp: '2026-12-09T08:00:00.000Z',
    },
  ],
};

describe('AdminActivityLedgerPage', () => {
  it('registers Activity & flows in the administration sidebar navigation', () => {
    const link = NAVIGATION.administration.find((item) => item.to === '/admin/activity');
    expect(link).toBeTruthy();
    expect(link?.label).toBe('Activity & flows');
  });

  it('displays money in, funds out to students, live store stock, goods donated, and goods issued out across tabs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/administration/activity')) {
        return jsonResponse({ activity: sampleActivity });
      }
      return jsonResponse({ error: { message: 'Not found' } }, 404);
    });

    render(
      <MemoryRouter>
        <AdminActivityLedgerPage />
      </MemoryRouter>
    );

    // Executive KPI summary strip
    const kpiSection = await screen.findByRole('region', { name: 'Resource flow totals' });
    expect(within(kpiSection).getByText('KES 534')).toBeInTheDocument();
    expect(within(kpiSection).getByText('KES 200')).toBeInTheDocument();
    expect(within(kpiSection).getByText('KES 334')).toBeInTheDocument();
    expect(within(kpiSection).getByText('3 units')).toBeInTheDocument();
    expect(within(kpiSection).getByText('2 issued')).toBeInTheDocument();

    // Activity feed + contributor summary
    expect(screen.getByText('KES 500 received via MPESA STK')).toBeInTheDocument();
    expect(screen.getByText('Confirmed contributor summary')).toBeInTheDocument();

    // Money in tab
    fireEvent.click(screen.getByRole('tab', { name: /Money in/i }));
    const moneyInPanel = screen.getByRole('tabpanel', { name: /Money in/i });
    expect(within(moneyInPanel).getByText('MNY-11111111')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /By donor/i }));
    expect(within(moneyInPanel).getByText('Aldo Kipyegon')).toBeInTheDocument();

    // Funds out & students tab
    fireEvent.click(screen.getByRole('tab', { name: /Funds out & students/i }));
    const moneyOutPanel = screen.getByRole('tabpanel', { name: /Funds out & students/i });
    expect(within(moneyOutPanel).getByText('Jane Wanjiku')).toBeInTheDocument();
    expect(within(moneyOutPanel).getByText('APP-2026-001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Student requests/i }));
    expect(within(moneyOutPanel).getByText('Brian Otieno')).toBeInTheDocument();
    expect(within(moneyOutPanel).getByText('APP-2026-002')).toBeInTheDocument();

    // Goods in store tab
    fireEvent.click(screen.getByRole('tab', { name: /Goods in store/i }));
    const storePanel = screen.getByRole('tabpanel', { name: /Goods in store/i });
    expect(within(storePanel).getByText('3 packet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Batches/i }));
    expect(within(storePanel).getByText('B-7F78CBE7-1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Movements/i }));
    expect(within(storePanel).getByText('Issued to Jane Wanjiku')).toBeInTheDocument();

    // Goods donated in tab
    fireEvent.click(screen.getByRole('tab', { name: /Goods donated in/i }));
    const goodsInPanel = screen.getByRole('tabpanel', { name: /Goods donated in/i });
    expect(within(goodsInPanel).getByText('5 packet Maize flour')).toBeInTheDocument();

    // Goods given to students tab
    fireEvent.click(screen.getByRole('tab', { name: /Goods to students/i }));
    const goodsOutPanel = screen.getByRole('tabpanel', { name: /Goods to students/i });
    expect(within(goodsOutPanel).getByText('COL-2026-001')).toBeInTheDocument();
    expect(within(goodsOutPanel).getByText('2 packet Maize flour')).toBeInTheDocument();
  });
});
