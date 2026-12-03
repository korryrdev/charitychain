import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app/Providers';
import { StartupGate } from '../../../app/StartupGate';
import { DonorPortalPage } from '../DonorPortalPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const donorSession = {
  authenticated: true,
  user: {
    id: 'user-1',
    name: 'Aldo Kipyegon',
    email: 'aldo@example.com',
    status: 'ACTIVE',
  },
  roles: ['DONOR'],
  permissions: ['donation:create'],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderDonorPortal() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <AppProviders sessionLoader={async () => donorSession as any}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StartupGate>
            <DonorPortalPage />
          </StartupGate>
        </MemoryRouter>
      </QueryClientProvider>
    </AppProviders>
  );
}

const mockDashboard = {
  donorRef: '0xe8832ef093337d1234567890abcdef',
  user: {
    id: 'user-1',
    name: 'Aldo Kipyegon',
    email: 'aldo@example.com',
  },
  profile: {
    id: 'donor-1',
    publicAlias: 'Gentle-Acacia-2029',
    recognitionTier: 'SILVER',
    totalContribution: 5000,
  },
  summary: {
    totalDonatedMinor: '500000',
    totalAllocatedMinor: '350000',
    totalRemainingMinor: '150000',
    casesSupportedCount: 2,
    lotsCount: 1,
    activeTrackingCount: 0,
    verifiedReceiptsCount: 1,
  },
  nextTier: {
    tier: 'BRONZE', // Note: backend raw fallback might say bronze, frontend smartly calculates GOLD for a SILVER donor
    remainingMinor: '2000000',
    progressPercent: 20,
  },
  settings: {
    displayMode: 'ALIAS',
    publicAlias: 'Gentle-Acacia-2029',
    confirmedName: 'Aldo Kipyegon',
    publicListed: true,
    showRecognitionTier: true,
  },
  lots: [
    {
      id: 'lot-1',
      receiptCode: 'MRC-C18CC465C2E10C03',
      channel: 'MPESA_STK',
      currency: 'KES',
      totalAmountMinor: '500000',
      remainingAmountMinor: '150000',
      isExhausted: false,
      earmark: 'TUITION',
      createdAt: '2026-11-28T10:00:00Z',
      allocations: [
        {
          id: 'alloc-1',
          amountMinor: '350000',
          allocatedAt: '2026-11-28T11:00:00Z',
          caseNumber: 'AID-9041',
          needCategory: 'TUITION',
          state: 'DISBURSED',
          justification: 'Approved 2nd year tuition support',
        },
      ],
    },
  ],
};

describe('DonorPortalPage', () => {
  it('renders verified supporter hero banner, computes correct next tier, and displays impact stats', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/auth/session')) {
        return jsonResponse(donorSession);
      }

      if (url.endsWith('/api/v1/donor/dashboard')) {
        return jsonResponse(mockDashboard);
      }

      return jsonResponse({});
    });

    renderDonorPortal();

    expect(await screen.findByRole('heading', { level: 1, name: /Impact badges & certificates/i })).toBeInTheDocument();

    expect(await screen.findByText('Verified Supporter')).toBeInTheDocument();
    expect(await screen.findByText(/Welcome back, Gentle-Acacia-2029!/i)).toBeInTheDocument();
    expect(screen.getByText('SILVER Supporter')).toBeInTheDocument();

    // Verify smart tier promotion: Silver supporter progresses to GOLD, not Bronze!
    expect(screen.getByText(/Next Milestone:/i)).toBeInTheDocument();
    expect(screen.getByText(/GOLD Tier/i)).toBeInTheDocument();

    // Verify stats
    expect(screen.getByText('Directly Allocated')).toBeInTheDocument();
    expect(screen.getByText('2 Students')).toBeInTheDocument();
    expect(screen.getByText('Alias Handle')).toBeInTheDocument();

    // Verify lot details
    expect(screen.getByText('MRC-C18CC465C2E10C03')).toBeInTheDocument();
    expect(screen.getByText('Active in pool')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Audit/i })).toHaveAttribute(
      'href',
      '/trace?receipt=MRC-C18CC465C2E10C03'
    );
  });

  it('supports linking an existing receipt and updating privacy settings', async () => {
    let claimedCode = '';
    let updatedSettings: any = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/auth/session')) {
        return jsonResponse(donorSession);
      }

      if (url.endsWith('/api/v1/donor/dashboard')) {
        return jsonResponse(mockDashboard);
      }

      if (url.endsWith('/api/v1/donor/claim') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        claimedCode = body.receiptCode;
        return jsonResponse({
          success: true,
          message: `Receipt ${claimedCode} linked successfully.`,
          receiptCode: claimedCode,
        });
      }

      if (url.endsWith('/api/v1/donor/settings') && init?.method === 'PATCH') {
        updatedSettings = JSON.parse(String(init.body));
        return jsonResponse({
          success: true,
          settings: updatedSettings,
        });
      }

      return jsonResponse({});
    });

    renderDonorPortal();

    await screen.findByText('Verified Supporter');

    // Switch to Claim tab
    fireEvent.click(screen.getByRole('tab', { name: /Link existing receipt/i }));
    expect(screen.getByRole('heading', { name: /Link an existing donation receipt/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Receipt code/i), {
      target: { value: 'MLK-1234-5678' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Link to account/i }));

    expect(await screen.findByText(/Receipt MLK-1234-5678 linked successfully/i)).toBeInTheDocument();
    expect(claimedCode).toBe('MLK-1234-5678');

    // Switch to Settings tab
    fireEvent.click(screen.getByRole('tab', { name: /Recognition wall visibility/i }));
    expect(screen.getByRole('heading', { name: /Recognition wall visibility/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Anonymous Supporter/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save privacy preferences/i }));

    await waitFor(() => expect(updatedSettings).not.toBeNull());
    expect(updatedSettings?.displayMode).toBe('ANONYMOUS');
  });
});
