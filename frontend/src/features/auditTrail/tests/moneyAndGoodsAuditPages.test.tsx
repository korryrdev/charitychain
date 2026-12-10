import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MoneyAuditPage } from '../../../pages/auditor/MoneyAuditPage';
import { GoodsAuditPage } from '../../../pages/auditor/GoodsAuditPage';

const mocks = vi.hoisted(() => ({
  events: vi.fn(),
  integrity: vi.fn(),
  liveStatus: vi.fn(),
  verifyDailyDigestAndIntegrityOnChain: vi.fn(),
  verifyEvidenceCommitmentOnChain: vi.fn(),
}));

vi.mock('../services/audit.api', () => ({
  auditApi: {
    events: mocks.events,
    integrity: mocks.integrity,
  },
}));

vi.mock('../../forensicAnalytics/services/forensics.api', () => ({
  forensicsApi: {
    liveStatus: mocks.liveStatus,
  },
}));

vi.mock('@/lib/web3Verify', () => ({
  resolveBrowserRpcUrl: () => 'http://localhost:5173/rpc',
  verifyDailyDigestAndIntegrityOnChain: mocks.verifyDailyDigestAndIntegrityOnChain,
  verifyEvidenceCommitmentOnChain: mocks.verifyEvidenceCommitmentOnChain,
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('MoneyAuditPage and GoodsAuditPage live backend & blockchain integration', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.liveStatus.mockResolvedValue({
      checkedAt: '2026-12-10T03:15:00.000Z',
      auditIntegrity: { valid: true, checked: 64, headHash: '0xhead' },
      blockchain: {
        enabled: true,
        network: 'localhost',
        checkedAt: '2026-12-10T03:15:00.000Z',
        anchors: {
          counts: { queued: 0, submitted: 0, confirmed: 9, failed: 0, total: 9 },
          recentFailed: [],
        },
        onChain: {
          reachable: true,
          blockNumber: 210,
          today: 20261210,
          yesterday: 20261209,
          todayAnchored: false,
          yesterdayAnchored: true,
          yesterdayAlertRaised: false,
          yesterdayLocalRoot: '0x' + '1'.repeat(64),
          yesterdayOnChainRoot: '0x' + '1'.repeat(64),
          yesterdayRootMatches: true,
        },
        discrepancies: [],
      },
      discrepancies: [],
    });

    mocks.verifyDailyDigestAndIntegrityOnChain.mockResolvedValue({
      status: 'VERIFIED',
      message: 'Verified daily Merkle root on PeriodAnchor.',
      alertRaised: false,
    });

    mocks.verifyEvidenceCommitmentOnChain.mockResolvedValue({
      status: 'VERIFIED',
      message: 'Verified commitment on EvidenceRegistry.',
    });
  });

  it('queries real MONEY entityTypes, renders anchor status, and verifies on-chain commitments', async () => {
    const user = userEvent.setup();
    mocks.events.mockResolvedValue({
      items: [
        {
          id: 'ev-m-1',
          sequence: '64',
          action: 'MONEY_DONATION_CONFIRMED',
          outcome: 'SUCCESS',
          entityType: 'MONEY_DONATION',
          entityId: 'don-123',
          reason: 'M-Pesa callback verified',
          eventHash: '0x' + 'a'.repeat(64),
          createdAt: '2026-12-10T03:10:00.000Z',
          blockchainAnchor: {
            id: 'anc-m-1',
            reference: 'ANC-2026-M01',
            status: 'CONFIRMED',
            network: 'localhost',
            commitment: '0x' + 'b'.repeat(64),
            blockNumber: '209',
          },
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    renderWithQuery(<MoneyAuditPage />);

    expect(await screen.findByText('MONEY_DONATION_CONFIRMED')).toBeInTheDocument();
    expect(mocks.events).toHaveBeenCalledWith(
      expect.objectContaining({
        entityTypes: expect.arrayContaining([
          'MONEY_DONATION',
          'PHYSICAL_CASH_DEPOSIT',
          'BANK_DEPOSIT',
          'DONATION_LOT',
          'DISBURSEMENTS',
        ]),
      })
    );
    expect(screen.getByText(/localhost · Block #210/i)).toBeInTheDocument();
    expect(screen.getByText('Root Matched')).toBeInTheDocument();
    expect(screen.getByText(/On-chain: CONFIRMED \(#209\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Verify on-chain/i }));
    await waitFor(() => {
      expect(mocks.verifyEvidenceCommitmentOnChain).toHaveBeenCalledWith(
        { commitment: '0x' + 'b'.repeat(64) },
        expect.anything()
      );
    });
    expect(await screen.findByText(/Verified commitment on EvidenceRegistry/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Verify digest via RPC/i }));
    await waitFor(() => {
      expect(mocks.verifyDailyDigestAndIntegrityOnChain).toHaveBeenCalledWith(
        expect.objectContaining({ day: 20261209 }),
        expect.anything()
      );
    });
  });

  it('queries real GOODS entityTypes and supports switching sub-category tabs', async () => {
    const user = userEvent.setup();
    mocks.events.mockResolvedValue({
      items: [
        {
          id: 'ev-g-1',
          sequence: '63',
          action: 'PHYSICAL_DONATION_INSPECTED',
          outcome: 'SUCCESS',
          entityType: 'PHYSICAL_DONATION',
          entityId: 'pd-77',
          reason: 'Batch accepted into store',
          eventHash: '0x' + 'c'.repeat(64),
          createdAt: '2026-12-10T03:05:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    renderWithQuery(<GoodsAuditPage />);

    expect(await screen.findByText('PHYSICAL_DONATION_INSPECTED')).toBeInTheDocument();
    expect(mocks.events).toHaveBeenCalledWith(
      expect.objectContaining({
        entityTypes: expect.arrayContaining([
          'GOODS_COLLECTION',
          'PHYSICAL_DONATION',
          'PHYSICAL_DONATION_DECLARATION',
          'INVENTORY_BATCH',
          'STOCK_COUNT',
        ]),
      })
    );

    await user.click(screen.getByRole('tab', { name: /Student collections/i }));
    await waitFor(() => {
      expect(mocks.events).toHaveBeenLastCalledWith(
        expect.objectContaining({
          entityTypes: ['GOODS_COLLECTION'],
        })
      );
    });
  });
});
