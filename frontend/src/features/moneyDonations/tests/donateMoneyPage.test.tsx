import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DonateMoneyPage } from '../../../pages/donor/DonateMoneyPage';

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

function renderDonatePage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DonateMoneyPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('DonateMoneyPage', () => {
  it('shows live summary review, creates an M-Pesa STK request, and displays reconciled receipt & trace link', async () => {
    let statusCalls = 0;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/donations') && init?.method === 'POST') {
        return jsonResponse({
          donation: {
            id: 'don-1',
            trackingId: 'MAL-AB12CD34EF56',
            amount: '1000',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'TUITION',
            status: 'CREATED',
            createdAt: '2026-11-28T12:00:00Z',
          },
          verificationSecret: 'secret-token-32-chars-minimum-value',
        });
      }

      if (url.endsWith('/api/v1/payments') && init?.method === 'POST') {
        return jsonResponse({
          payment: {
            id: 'pay-1',
            status: 'PENDING',
          },
        });
      }

      if (url.includes('/api/v1/payments/pay-1/refresh') && init?.method === 'POST') {
        statusCalls += 1;
        return jsonResponse({
          payment: {
            id: 'pay-1',
            status: 'SUCCEEDED',
          },
        });
      }

      if (url.endsWith('/api/v1/donations/don-1')) {
        return jsonResponse({
          donation: {
            id: 'don-1',
            trackingId: 'MAL-AB12CD34EF56',
            amount: '1000',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'TUITION',
            status: statusCalls > 0 ? 'RECONCILED' : 'PAYMENT_REQUESTED',
            createdAt: '2026-11-28T12:00:00Z',
            receipt: statusCalls > 0 ? { receiptNumber: 'MRC-9876543210' } : null,
          },
        });
      }

      return jsonResponse({});
    });

    renderDonatePage();

    fireEvent.click(screen.getByRole('button', { name: 'KES 1,000' }));
    expect(screen.getByText('Review details and charges')).toBeInTheDocument();
    expect(screen.getAllByText('KES 1,000').length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText('M-Pesa phone number'), {
      target: { value: '0768720710' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));

    expect(await screen.findByText('MAL-AB12CD34EF56')).toBeInTheDocument();
    expect(screen.getByText('Payment requested')).toBeInTheDocument();
    expect(screen.getByText('Waiting for M-Pesa confirmation')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Return to dashboard' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Check payment status' }));

    expect(await screen.findByText('MRC-9876543210')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Trace on chain/i })).toHaveAttribute(
      'href',
      '/trace?receipt=MRC-9876543210'
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/payments\/pay-1\/refresh$/),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('supports M-Pesa Paybill tracking reference instructions and live status refresh', async () => {
    let settled = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/donations') && init?.method === 'POST') {
        return jsonResponse({
          donation: {
            id: 'don-paybill',
            trackingId: 'MAL-PAYBILL1234',
            amount: '2500',
            currency: 'KES',
            channel: 'MPESA_PAYBILL',
            purpose: 'UNRESTRICTED',
            status: 'CREATED',
            createdAt: '2026-11-28T12:00:00Z',
          },
          verificationSecret: 'secret-token-32-chars-minimum-value',
        });
      }

      if (url.endsWith('/api/v1/donations/don-paybill')) {
        settled = true;
        return jsonResponse({
          donation: {
            id: 'don-paybill',
            trackingId: 'MAL-PAYBILL1234',
            amount: '2500',
            currency: 'KES',
            channel: 'MPESA_PAYBILL',
            purpose: 'UNRESTRICTED',
            status: 'RECONCILED',
            createdAt: '2026-11-28T12:00:00Z',
            receipt: { receiptNumber: 'MRC-PAYBILL-01' },
          },
        });
      }

      return jsonResponse({});
    });

    renderDonatePage();

    fireEvent.click(screen.getByRole('radio', { name: /M-Pesa Paybill/i }));
    expect(screen.getByText(/M-Pesa Paybill instructions/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'KES 2,500' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));

    expect(await screen.findByRole('heading', { name: 'MAL-PAYBILL1234' })).toBeInTheDocument();
    expect(screen.getByText(/Complete your M-Pesa Paybill transfer/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check payment status' }));

    await waitFor(() => expect(settled).toBe(true));
    expect(await screen.findByText('MRC-PAYBILL-01')).toBeInTheDocument();
  });
});
