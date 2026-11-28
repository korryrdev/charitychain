import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntegrationHealthPage } from '../../../pages/admin/IntegrationHealthPage';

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

describe('IntegrationHealthPage', () => {
  it('renders live integration readiness cards without exposing secrets', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/administration/integrations')) {
        return jsonResponse({
          status: 'ok',
          service: 'charitychain-api',
          checkedAt: '2026-11-28T08:20:00.000Z',
          dependencies: {
            database: { status: 'ok', label: 'PostgreSQL Ledger' },
            ipfs: { status: 'enabled', label: 'IPFS Pinning' },
            mpesa: { status: 'disabled', mode: 'sandbox', label: 'M-Pesa (Daraja)' },
            bank: { status: 'enabled', mode: 'sandbox', label: 'Bank Channels' },
            sms: { status: 'disabled', mode: 'sandbox', label: 'SMS Gateway' },
            chainlink: { status: 'enabled', label: 'Blockchain Anchor' },
          },
        });
      }
      return jsonResponse({ error: { message: 'Not found' } }, 404);
    });

    render(
      <MemoryRouter>
        <IntegrationHealthPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Core services operational')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL ledger')).toBeInTheDocument();
    expect(screen.getByText('IPFS pinning')).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Check now/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
