import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PharmacyItemPage } from '../PharmacyItemPage';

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

function renderPharmacy() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PharmacyItemPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PharmacyItemPage', () => {
  it('loads categories dynamically from backend, logs an in-kind lot, and issues stock via native dialog', async () => {
    const items: any[] = [];
    const categories = [
      { id: 'cat-1', code: 'MEDICAL', name: 'Medical supplies', active: true },
      { id: 'cat-2', code: 'BOOKS', name: 'Study books', active: true },
    ];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/inventory/categories')) {
        return jsonResponse({ categories });
      }

      if (url.endsWith('/api/v1/donations/items') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items });
      }

      if (url.endsWith('/api/v1/donations/items') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const lot = {
          id: 'lot-1',
          receiptCode: 'MLK-ITM1-0001',
          earmark: body.category.toUpperCase(),
          totalAmountMinor: String(body.quantity),
          remainingAmountMinor: String(body.quantity),
          donorRef: 'donor_hash_123456',
          createdAt: '2026-11-28T09:30:00Z',
        };
        items.push(lot);
        return jsonResponse({ lot, item: { id: 'item-1', name: body.itemName } }, 201);
      }

      if (url.endsWith('/api/v1/donations/items/issue') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        items[0] = {
          ...items[0],
          remainingAmountMinor: String(Number(items[0].remainingAmountMinor) - body.quantity),
        };
        return jsonResponse({
          success: true,
          caseNumber: body.caseId,
          quantityIssued: body.quantity,
        });
      }

      if (url.includes('/api/v1/public/blockchain/status')) {
        return jsonResponse({
          enabled: true,
          network: 'polygon_amoy',
          contracts: { donationLedger: '0x2222222222222222222222222222222222222222' },
          onChain: { reachable: true, todayAnchored: true },
        });
      }

      if (url.includes('/api/v1/cases')) {
        return jsonResponse({
          items: [{ id: 'case-1', caseNumber: 'MLK-2026-0001', needCategory: 'MEDICAL', state: 'APPROVED' }],
        });
      }

      return jsonResponse({ items: [] });
    });

    renderPharmacy();

    expect(await screen.findByText('Medical supplies')).toBeInTheDocument();
    expect(screen.getByText('Study books')).toBeInTheDocument();
    expect(await screen.findByText('On-chain polygon_amoy (DonationLedger active)')).toBeInTheDocument();
    expect(screen.getByText('No in-kind items logged yet')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Item name / description'), {
      target: { value: 'First aid kit' },
    });
    fireEvent.change(screen.getByLabelText('Quantity (units)'), {
      target: { value: '8' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Log & anchor item lot' }));

    expect((await screen.findAllByText('MLK-ITM1-0001')).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('tab', { name: /Stock & case issuing/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Issue to case' }));

    expect(await screen.findByText('Issue items to student case')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Target case number or ID'), {
      target: { value: 'MLK-2026-0001' },
    });
    fireEvent.change(screen.getByLabelText('Quantity to issue'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Record distribution' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/donations\/items\/issue$/),
        expect.objectContaining({ method: 'POST' })
      )
    );
    expect(await screen.findByText(/Issued 3 unit\(s\) from MLK-ITM1-0001 to case MLK-2026-0001/i)).toBeInTheDocument();
    expect(await screen.findByText('5 units left')).toBeInTheDocument();
  });

  it('shows a custom category input when no categories are configured in the backend yet', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/inventory/categories')) {
        return jsonResponse({ categories: [] });
      }
      return jsonResponse({ items: [] });
    });

    renderPharmacy();

    expect(await screen.findByLabelText('Item category')).toBeInTheDocument();
    expect(screen.queryByText('Medical Textbooks / Study Materials')).not.toBeInTheDocument();
  });
});
