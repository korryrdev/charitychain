import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DonationHistoryPage } from '../../../pages/donor/DonationHistoryPage';
import { DonationDetailPage } from '../../../pages/donor/DonationDetailPage';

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

function renderWithQuery(ui: React.ReactElement, initialEntry = '/') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('DonationHistoryPage', () => {
  it('renders an honest empty state without preview mock records when the donor has no donations', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({ items: [], total: 0, page: 1, pageSize: 25 })
    );

    renderWithQuery(<DonationHistoryPage />);

    expect(await screen.findByText('No money donations yet')).toBeInTheDocument();
    expect(screen.queryByText('MAL-8R3K2P7Q1Z5X')).not.toBeInTheDocument();
  });

  it('loads real donations, filters by status, sorts by amount, and verifies receipts', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/donations/don-1/receipt?format=pdf')) {
        return new Response(new Blob(['%PDF-1.4 mock receipt'], { type: 'application/pdf' }), {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="MRC-11112222.pdf"',
          },
        });
      }

      if (url.includes('/api/v1/donations/statement?format=pdf')) {
        return new Response(new Blob(['%PDF-1.4 mock statement'], { type: 'application/pdf' }), {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="charitychain-donor-statement-2026-12-03.pdf"',
          },
        });
      }

      if (url.includes('/api/v1/donations/don-1/receipt/verify')) {
        return jsonResponse({
          verification: { receiptNumber: 'MRC-11112222', valid: true },
        });
      }

      if (url.includes('status=RECONCILED')) {
        return jsonResponse({
          items: [
            {
              id: 'don-1',
              createdAt: '2026-11-28T10:00:00Z',
              amount: '2500',
              currency: 'KES',
              channel: 'MPESA_STK',
              purpose: 'TUITION',
              status: 'RECONCILED',
              trackingId: 'MAL-TRK111',
              receipt: { receiptNumber: 'MRC-11112222' },
            },
          ],
          total: 1,
          page: 1,
          pageSize: 25,
        });
      }

      return jsonResponse({
        items: [
          {
            id: 'don-1',
            createdAt: '2026-11-28T10:00:00Z',
            amount: '2500',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'TUITION',
            status: 'RECONCILED',
            trackingId: 'MAL-TRK111',
            receipt: { receiptNumber: 'MRC-11112222' },
          },
          {
            id: 'don-2',
            createdAt: '2026-11-27T10:00:00Z',
            amount: '500',
            currency: 'KES',
            channel: 'MPESA_PAYBILL',
            purpose: 'UNRESTRICTED',
            status: 'PAYMENT_REQUESTED',
            trackingId: 'MAL-TRK222',
            receipt: null,
          },
        ],
        total: 2,
        page: 1,
        pageSize: 25,
      });
    });

    renderWithQuery(<DonationHistoryPage />);

    expect(await screen.findByText('MAL-TRK111')).toBeInTheDocument();
    expect(screen.getByText('MAL-TRK222')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Amount' }));
    expect(screen.getByRole('button', { name: 'Amount' }).closest('th')).toHaveAttribute(
      'aria-sort',
      'ascending'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(
      await screen.findByText(/Receipt MRC-11112222 is valid/i)
    ).toBeInTheDocument();

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-pdf');
    URL.revokeObjectURL = vi.fn();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Download' }));
      expect(await screen.findByText(/Receipt MRC-11112222 \(PDF\) downloaded/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Download statement' }));
      expect(
        await screen.findByText(/Contribution statement \(charitychain-donor-statement-2026-12-03\.pdf\) downloaded/i)
      ).toBeInTheDocument();
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }

    fireEvent.click(screen.getByRole('button', { name: 'Reconciled' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('status=RECONCILED'),
        expect.anything()
      )
    );
  });

  it('confirms, shows a reissued verification secret once, and discards it on close', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/donations/don-1/verification-secret') && init?.method === 'POST') {
        return jsonResponse({
          donationId: 'don-1',
          trackingId: 'MAL-TRK111',
          verificationSecret: 'fresh-secret-value-32-characters',
        });
      }

      return jsonResponse({
        items: [
          {
            id: 'don-1',
            createdAt: '2026-11-28T10:00:00Z',
            amount: '2500',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'UNRESTRICTED',
            status: 'PAYMENT_REQUESTED',
            trackingId: 'MAL-TRK111',
            receipt: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
      });
    });

    renderWithQuery(<DonationHistoryPage />);
    expect(await screen.findByText('MAL-TRK111')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Get new verification secret for MAL-TRK111' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'New verification secret' });
    expect(within(dialog).getByText('The current secret will stop working')).toBeInTheDocument();
    // Nothing is rotated until the donor confirms.
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('verification-secret'),
      expect.anything()
    );

    fireEvent.click(within(dialog).getByRole('button', { name: /Generate new secret/i }));
    expect(await within(dialog).findByText('fresh-secret-value-32-characters')).toBeInTheDocument();
    expect(within(dialog).getByText('Shown only once')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('fresh-secret-value-32-characters')).not.toBeInTheDocument();
  });
});

describe('DonationDetailPage', () => {
  it('syncs pending M-Pesa payment status on demand and shows reconciled receipt actions', async () => {
    let refreshed = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/payments/donation/don-1/history')) {
        return jsonResponse({
          items: [
            {
              id: 'pay-99',
              status: refreshed ? 'SUCCEEDED' : 'PENDING',
            },
          ],
        });
      }

      if (url.includes('/api/v1/payments/pay-99/refresh') && init?.method === 'POST') {
        refreshed = true;
        return jsonResponse({ payment: { id: 'pay-99', status: 'SUCCEEDED' } });
      }

      if (url.endsWith('/api/v1/donations/don-1')) {
        return jsonResponse({
          donation: {
            id: 'don-1',
            amount: '1500',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'TUITION',
            status: refreshed ? 'RECONCILED' : 'PAYMENT_REQUESTED',
            trackingId: 'MAL-XYZ123456789',
            createdAt: '2026-11-28T10:00:00Z',
            confirmedAt: refreshed ? '2026-11-28T10:01:00Z' : null,
            reconciledAt: refreshed ? '2026-11-28T10:01:05Z' : null,
            allocations: [],
            receipt: refreshed
              ? {
                  receiptNumber: 'MRC-99887766',
                  evidenceDigest: 'sha256:abcdef',
                  issuedAt: '2026-11-28T10:01:05Z',
                }
              : null,
          },
        });
      }

      return jsonResponse({});
    });

    renderWithQuery(
      <Routes>
        <Route path="/donor/donations/:donationId" element={<DonationDetailPage />} />
      </Routes>,
      '/donor/donations/don-1'
    );

    expect(await screen.findByText('MAL-XYZ123456789')).toBeInTheDocument();
    const checkBtn = await screen.findByRole('button', { name: 'Check M-Pesa status' });
    fireEvent.click(checkBtn);

    expect(await screen.findByText('MRC-99887766')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Trace on chain/i })).toHaveAttribute(
      'href',
      '/trace?receipt=MRC-99887766'
    );
  });
});
