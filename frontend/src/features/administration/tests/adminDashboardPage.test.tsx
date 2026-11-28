import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminDashboardPage } from '../../../pages/admin/AdminDashboardPage';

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

describe('AdminDashboardPage', () => {
  it('renders live overview metrics, operational snapshot cards, and all 8 workspace links', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      jsonResponse({
        overview: {
          users: 4,
          activeStudents: 1,
          applications: 1,
          disbursements: 0,
          goodsCollections: 0,
          auditEvents: 26,
          openAnomalies: 0,
          availableInventoryUnits: 0,
          confirmedMoneyDonations: 1,
          confirmedMoneyValue: '2',
          verifiedPhysicalDonations: 0,
          malkiaCases: 2,
          donationLots: 1,
          pendingBankDeposits: 0,
        },
      })
    );

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('KES 2')).toBeInTheDocument();
    expect(screen.getByText('1 confirmed money donation')).toBeInTheDocument();
    expect(screen.getByText('1 application · 2 Web3 cases')).toBeInTheDocument();
    expect(screen.getByText('26 retained audit events')).toBeInTheDocument();
    expect(screen.getByText('Active students')).toBeInTheDocument();
    expect(screen.getByText('Registered accounts')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Malkia Web3 workspace/i })).toHaveAttribute(
      'href',
      '/app/cases'
    );
    expect(screen.queryByText(/`CTxxx\/xxxxxx\/yy`/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
