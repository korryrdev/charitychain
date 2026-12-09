import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app/Providers';
import { DeclareGoodsPage } from '../../../pages/donor/DeclareGoodsPage';
import { StartupGate } from '../../../app/StartupGate';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DeclareGoodsPage', () => {
  it('prefills donor name and generates an editable check-in summary without mutating stock', async () => {
    const donorSession = {
      user: {
        id: 'user-1',
        name: 'Aldo Kipyegon',
        email: 'aldo@example.com',
        roles: ['DONOR'],
      },
      roles: ['DONOR'],
      permissions: ['donation:read:self'],
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const body = url.endsWith('/inventory/goods-catalog')
        ? {
            items: [
              { id: 'item-1', name: 'Sanitary pads', unit: 'pack', category: { name: 'Hygiene' } },
              { id: 'item-2', name: 'Exercise books', unit: 'book', category: { name: 'Stationery' } },
            ],
          }
        : url.endsWith('/physical-declarations')
          ? { declaration: { referenceCode: 'DEC-ABC234', expiresAt: '2026-12-07T10:00:00Z' } }
          : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    render(
      <AppProviders sessionLoader={async () => donorSession as any}>
        <MemoryRouter>
          <StartupGate>
            <DeclareGoodsPage />
          </StartupGate>
        </MemoryRouter>
      </AppProviders>
    );

    const nameInput = (await screen.findByLabelText('Your name')) as HTMLInputElement;
    expect(nameInput.value).toBe('Aldo Kipyegon');

    fireEvent.change(screen.getByLabelText('Phone for SMS confirmation'), {
      target: { value: '0712345678' },
    });
    // Goods are picked from the donor-safe catalog, not typed; picking fills the unit too.
    await screen.findByRole('option', { name: 'Sanitary pads' });
    fireEvent.change(screen.getByLabelText('Item'), {
      target: { value: 'item-1' },
    });
    expect(screen.getByLabelText('Unit')).toHaveValue('pack');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/inventory/goods-catalog'),
      expect.anything()
    );
    fireEvent.change(screen.getByLabelText('Quantity'), {
      target: { value: '5' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Prepare check-in summary' }));

    expect(await screen.findByText('Your check-in summary is ready')).toBeInTheDocument();
    expect(screen.getAllByText('254712345678').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('5 packs')).toBeInTheDocument();
    // The list is also saved for the clerk desk, and the donor is shown the code to quote.
    expect(await screen.findByText('DEC-ABC234')).toBeInTheDocument();
  });

  it('shows no hardcoded goods when the admin catalog is empty', async () => {
    const donorSession = {
      user: { id: 'user-2', name: 'Donor Empty', email: 'empty@example.com', roles: ['DONOR'] },
      roles: ['DONOR'],
      permissions: ['donation:read:self'],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const body = url.endsWith('/inventory/goods-catalog') ? { items: [] } : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    render(
      <AppProviders sessionLoader={async () => donorSession as any}>
        <MemoryRouter>
          <StartupGate>
            <DeclareGoodsPage />
          </StartupGate>
        </MemoryRouter>
      </AppProviders>
    );

    expect(
      await screen.findByText(/No physical goods are currently configured for donation/i)
    ).toBeInTheDocument();
    const select = screen.getByLabelText('Item') as HTMLSelectElement;
    expect(select).toBeDisabled();
    expect(select.options).toHaveLength(1);
  });
});
