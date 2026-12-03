import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

    const dialog = await screen.findByRole('dialog', { name: 'Waiting for confirmation' });
    expect(within(dialog).getByText('MAL-AB12CD34EF56')).toBeInTheDocument();
    expect(within(dialog).getByText('Confirm the prompt on your phone')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Check payment status' }));

    expect(await screen.findByText('MRC-9876543210')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Payment confirmed' })).toBeInTheDocument();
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

    const dialog = await screen.findByRole('dialog', { name: 'Waiting for confirmation' });
    expect(within(dialog).getAllByText('MAL-PAYBILL1234').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText(/Complete your M-Pesa Paybill transfer/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Check payment status' }));

    await waitFor(() => expect(settled).toBe(true));
    expect(await screen.findByText('MRC-PAYBILL-01')).toBeInTheDocument();
  });

  it('closes back to an empty form once a confirmed payment is dismissed', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/donations') && init?.method === 'POST') {
        return jsonResponse({
          donation: {
            id: 'don-done',
            trackingId: 'MAL-DONE1234567',
            amount: '500',
            currency: 'KES',
            channel: 'MPESA_PAYBILL',
            purpose: 'UNRESTRICTED',
            status: 'RECONCILED',
            createdAt: '2026-11-28T12:00:00Z',
            receipt: { receiptNumber: 'MRC-DONE-01' },
          },
          verificationSecret: 'secret-token-32-chars-minimum-value',
        });
      }

      return jsonResponse({});
    });

    renderDonatePage();

    fireEvent.click(screen.getByRole('radio', { name: /M-Pesa Paybill/i }));
    fireEvent.click(screen.getByRole('button', { name: 'KES 500' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));

    const dialog = await screen.findByRole('dialog', { name: 'Payment confirmed' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Contribution amount (KES)')).toHaveValue(null);
  });

  it('offers Kenyan M-Pesa and global multi-currency Paystack International Card / Bank checkout with Chainlink FX preview', async () => {
    let createBody: unknown;
    let paystackVerified = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/public/fx-rates')) {
        return jsonResponse({
          baseCurrency: 'KES',
          source: 'CHAINLINK_FEED',
          bankCheckoutReady: true,
          rates: { KES: 1, USD: 129.5, EUR: 139.86, GBP: 164.47 },
        });
      }

      if (url.endsWith('/api/v1/donations') && init?.method === 'POST') {
        createBody = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
        return jsonResponse({
          donation: {
            id: 'don-usd',
            trackingId: 'MAL-GLOBAL9999',
            amount: '50',
            currency: 'USD',
            channel: 'BANK',
            purpose: 'UNRESTRICTED',
            status: 'CREATED',
            createdAt: '2026-12-03T10:00:00Z',
          },
          verificationSecret: 'secret-token-32-chars-minimum-value',
        });
      }

      if (url.endsWith('/api/v1/payments') && init?.method === 'POST') {
        return jsonResponse({
          payment: {
            id: 'pay-usd-1',
            status: 'PENDING',
            checkoutMode: 'PAYSTACK_HOSTED',
            checkoutUrl: 'https://checkout.paystack.com/usd-session-50',
            fxQuote: { currency: 'USD', kesPerUnit: 129.5, kesAmount: 6475, source: 'CHAINLINK_FEED' },
          },
        });
      }

      if (url.endsWith('/api/v1/payments/pay-usd-1/refresh') && init?.method === 'POST') {
        paystackVerified = true;
        return jsonResponse({
          payment: {
            id: 'pay-usd-1',
            status: 'SUCCEEDED',
          },
        });
      }

      if (url.endsWith('/api/v1/donations/don-usd')) {
        return jsonResponse({
          donation: {
            id: 'don-usd',
            trackingId: 'MAL-GLOBAL9999',
            amount: '50',
            currency: 'USD',
            channel: 'BANK',
            purpose: 'UNRESTRICTED',
            status: paystackVerified ? 'RECONCILED' : 'PAYMENT_REQUESTED',
            createdAt: '2026-12-03T10:00:00Z',
            receipt: paystackVerified ? { receiptNumber: 'MRC-GLOBAL-50' } : null,
          },
        });
      }

      return jsonResponse({});
    });

    renderDonatePage();

    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.queryByText('Direct your support')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /International Card \/ Bank/i }));
    fireEvent.change(screen.getByLabelText('Contribution currency'), { target: { value: 'USD' } });
    fireEvent.click(screen.getByRole('button', { name: 'USD 50' }));
    expect(screen.getByText(/KES 6,475/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));

    const dialog = await screen.findByRole('dialog', { name: 'Waiting for confirmation' });
    expect(within(dialog).getByText(/Complete international card checkout/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /Open Paystack Card Checkout/i })).toHaveAttribute(
      'href',
      'https://checkout.paystack.com/usd-session-50'
    );
    expect(within(dialog).queryByRole('button', { name: /Approve test card payment/i })).not.toBeInTheDocument();
    expect(createBody).toMatchObject({
      channel: 'BANK',
      currency: 'USD',
      amount: 50,
      purpose: 'UNRESTRICTED',
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Check payment status' }));

    expect(await screen.findByText('MRC-GLOBAL-50')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Payment confirmed' })).toBeInTheDocument();
  });
});
