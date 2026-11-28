import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../app/auth/AuthContext';
import { DonationsPage } from '../DonationsPage';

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

function renderDonations() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter>
          <DonationsPage />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe('DonationsPage', () => {
  it('logs bank deposits cleanly, enforces maker-checker controls, and runs CSV reconciliation', async () => {
    const deposits: any[] = [];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/donations/bank/reconciliation')) {
        return jsonResponse({
          matchedCount: 1,
          unmatchedStatementCount: 0,
          unmatchedDepositCount: 0,
          unmatchedStatementLines: [],
          unmatchedLedgerDeposits: [],
        });
      }

      if (url.includes('/api/v1/donations/bank') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: deposits });
      }
      if (url.endsWith('/api/v1/donations/bank') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const created = {
          id: 'dep-1',
          depositReference: body.depositReference,
          amountMinor: Math.round(body.amount * 100),
          currency: body.currency,
          status: 'PENDING_VERIFICATION',
          enteredByUserId: 'maker-1',
          createdAt: '2026-11-28T09:00:00Z',
        };
        deposits.push(created);
        return jsonResponse({ deposit: created }, 201);
      }

      return jsonResponse({ items: [] });
    });

    renderDonations();

    expect(await screen.findByText('No bank deposits recorded yet')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Bank wire reference'), { target: { value: 'WIRE-892100' } });
    fireEvent.change(screen.getByLabelText('Amount (KES)'), { target: { value: '50000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for second verification' }));

    expect(await screen.findByText(/Bank deposit logged pending second-person verification/i)).toBeInTheDocument();
    expect(await screen.findByText('WIRE-892100')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /CSV import & matching/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Run 2-way reconciliation' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/donations\/bank\/reconciliation\?windowDays=7$/),
        expect.anything()
      )
    );
    expect(await screen.findByText('1 matched')).toBeInTheDocument();
  });
});
