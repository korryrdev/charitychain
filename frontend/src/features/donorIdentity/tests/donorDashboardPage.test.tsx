import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DonorDashboardPage } from '../../../pages/donor/DonorDashboardPage';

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

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DonorDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('DonorDashboardPage', () => {
  it('renders live contribution split, tier progress, privacy status, FIFO lot impact, and refreshes after claiming a receipt', async () => {
    let claimed = false;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/donor/claim') && init?.method === 'POST') {
        claimed = true;
        return jsonResponse({
          success: true,
          message: 'Donation receipt MLK-4821-9034 linked successfully to your account!',
          receiptCode: 'MLK-4821-9034',
        });
      }

      if (url.includes('/api/v1/donor/dashboard')) {
        return jsonResponse({
          profile: {
            id: 'profile-1',
            publicAlias: 'Quiet Helper',
            displayNameMode: 'ALIAS',
            publicListed: false,
            recognitionTier: 'SILVER',
            moneyContribution: claimed ? '5002.00' : '2.00',
            goodsContribution: '0.00',
            totalContribution: claimed ? '5002.00' : '2.00',
          },
          summary: {
            totalDonatedMinor: claimed ? '500200' : '200',
            totalAllocatedMinor: claimed ? '300000' : '0',
            totalRemainingMinor: claimed ? '200200' : '200',
            lotsCount: claimed ? 2 : 1,
            casesSupportedCount: claimed ? 2 : 0,
            activeTrackingCount: 1,
            verifiedReceiptsCount: claimed ? 2 : 1,
          },
          lots: claimed
            ? [
                {
                  id: 'lot-2',
                  receiptCode: 'MLK-4821-9034',
                  channel: 'MPESA',
                  currency: 'KES',
                  totalAmountMinor: '500000',
                  remainingAmountMinor: '200000',
                  isExhausted: false,
                  earmark: 'TUITION',
                  createdAt: '2026-11-28T10:00:00Z',
                  allocations: [
                    {
                      id: 'alloc-1',
                      amountMinor: '300000',
                      allocatedAt: '2026-11-28T11:00:00Z',
                      caseNumber: 'C-0142',
                      needCategory: 'TUITION',
                      state: 'DISBURSED',
                    },
                  ],
                },
              ]
            : [],
          badges: [{ id: 'b-1', tier: 'BRONZE', academicYear: '2025/2026', awardedAt: '2026-11-28T09:00:00Z' }],
          settings: {
            displayMode: 'ANONYMOUS',
            publicAlias: 'Quiet Helper',
            publicListed: false,
          },
        });
      }

      if (url.includes('/api/v1/recognition/me')) {
        return jsonResponse({
          moneyContribution: claimed ? '5002.00' : '2.00',
          goodsContribution: '0.00',
          totalContribution: claimed ? '5002.00' : '2.00',
          recognitionTier: 'SILVER',
          nextTier: {
            code: 'GOLD',
            remainingValue: claimed ? '4998.00' : '9998.00',
          },
        });
      }

      if (url.includes('/api/v1/donations')) {
        return jsonResponse({
          items: [
            {
              id: 'don-1',
              amount: '2',
              channel: 'MPESA_STK',
              purpose: 'UNRESTRICTED',
              status: 'RECONCILED',
              createdAt: '2026-11-28T09:00:00Z',
              receipt: { receiptNumber: 'MRC-C18CC465C2E10C03' },
            },
            {
              id: 'don-2',
              amount: '2',
              channel: 'MPESA_STK',
              purpose: 'UNRESTRICTED',
              status: 'PAYMENT_REQUESTED',
              createdAt: '2026-11-27T09:00:00Z',
              receipt: null,
            },
          ],
        });
      }

      return jsonResponse({});
    });

    renderDashboard();

    expect(await screen.findByText('MRC-C18CC465C2E10C03')).toBeInTheDocument();
    const summarySection = screen.getByLabelText('Donor account summary');
    expect(within(summarySection).getByText('KES 2')).toBeInTheDocument();
    expect(within(summarySection).getByText(/Money KES 2 · Verified goods KES 0/i)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /Progress toward GOLD tier/i })).toBeInTheDocument();
    expect(within(summarySection).getByText('Anonymous')).toBeInTheDocument();
    expect(within(summarySection).getByText(/1 verified receipt available · Live sync active/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Receipt code'), {
      target: { value: 'mlk-4821-9034' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Claim & link receipt/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/donor\/claim$/),
        expect.objectContaining({ method: 'POST' })
      )
    );

    expect(await screen.findByText('MLK-4821-9034')).toBeInTheDocument();
    expect(screen.getByText('KES 5,002')).toBeInTheDocument();
    expect(screen.getByText(/TUITION · KES 3,000/i)).toBeInTheDocument();
  });

  it('shows clean empty states with zero mock data for a brand-new donor', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/donor/dashboard')) {
        return jsonResponse({
          profile: {
            id: 'profile-empty',
            recognitionTier: 'UNRANKED',
            moneyContribution: '0',
            goodsContribution: '0',
            totalContribution: '0',
          },
          summary: {
            totalDonatedMinor: '0',
            totalAllocatedMinor: '0',
            totalRemainingMinor: '0',
            lotsCount: 0,
            casesSupportedCount: 0,
            activeTrackingCount: 0,
            verifiedReceiptsCount: 0,
          },
          lots: [],
          badges: [],
          settings: { displayMode: 'ANONYMOUS', publicListed: false },
        });
      }
      if (url.includes('/api/v1/recognition/me')) {
        return jsonResponse({
          moneyContribution: '0',
          goodsContribution: '0',
          totalContribution: '0',
          recognitionTier: 'UNRANKED',
          nextTier: { code: 'SILVER', remainingValue: '1' },
        });
      }
      return jsonResponse({ items: [] });
    });

    renderDashboard();

    expect(await screen.findByText('No contributions recorded yet')).toBeInTheDocument();
    expect(screen.getByText(/No anchored donation lots linked to your account yet/i)).toBeInTheDocument();
    expect(screen.getByText('Starter')).toBeInTheDocument();
  });
});
