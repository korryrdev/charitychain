import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DonorNotificationsPage } from '../../../pages/donor/DonorNotificationsPage';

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

function renderNotificationsPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DonorNotificationsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('DonorNotificationsPage', () => {
  it('renders notifications, formats timestamps, and filters by status', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/notifications/mine')) {
        return jsonResponse({
          notifications: [
            {
              id: 'notif-1',
              title: 'Donation Reconciled',
              body: 'Your M-Pesa contribution of KES 1,000 has been reconciled under receipt MRC-1001.',
              channel: 'SMS',
              templateCode: 'DONATION_RECONCILED',
              status: 'DELIVERED',
              deliveredAt: '2026-11-28T12:00:00Z',
              createdAt: '2026-11-28T11:58:00Z',
            },
            {
              id: 'notif-2',
              title: 'Account Security Notice',
              body: 'MFA was recently verified for your account.',
              channel: 'EMAIL',
              templateCode: 'SECURITY_MFA_ENROLLED',
              status: 'QUEUED',
              createdAt: '2026-11-28T12:30:00Z',
            },
          ],
        });
      }

      return jsonResponse({});
    });

    renderNotificationsPage();

    expect(screen.getByRole('heading', { level: 1, name: /Stay informed about your contributions/i })).toBeInTheDocument();

    expect(await screen.findByText('Donation Reconciled')).toBeInTheDocument();
    expect(screen.getByText(/Your M-Pesa contribution of KES 1,000 has been reconciled/i)).toBeInTheDocument();
    expect(screen.getByText('Account Security Notice')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /All updates \(2\)/i })).toBeInTheDocument();

    // Filter to Delivered
    fireEvent.click(screen.getByRole('button', { name: 'Delivered' }));
    expect(screen.getByText('Donation Reconciled')).toBeInTheDocument();
    expect(screen.queryByText('Account Security Notice')).not.toBeInTheDocument();

    // Filter to System & Security
    fireEvent.click(screen.getByRole('button', { name: /System & Security/i }));
    expect(screen.getByText('Account Security Notice')).toBeInTheDocument();
    expect(screen.queryByText('Donation Reconciled')).not.toBeInTheDocument();
  });

  it('renders an empty state when no notifications are returned', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/notifications/mine')) {
        return jsonResponse({ notifications: [] });
      }

      return jsonResponse({});
    });

    renderNotificationsPage();

    expect(await screen.findByText('There are no donation updates yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Make a donation' })).toHaveAttribute('href', '/donor/donate');
  });
});
