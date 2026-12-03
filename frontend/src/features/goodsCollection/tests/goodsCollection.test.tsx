import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentGoodsPage } from '../../../pages/student/StudentGoodsPage';
import { validateGoodsSelection } from '../validation/goodsCollection.schema';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const policy = {
  maximumCategories: 4,
  maximumTotalUnits: 12,
  categoryLimits: { PADS: 3, DEFAULT: 2 },
};
const item = {
  id: 'batch-1',
  itemName: 'Sanitary pads',
  unit: 'pack',
  availableQuantity: 8,
  category: { code: 'PADS', name: 'Pads' },
  quantity: 4,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderStudentGoodsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudentGoodsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('goods selection limits', () => {
  it('rejects a quantity above the category allowance', () => {
    expect(validateGoodsSelection([item], policy)[item.id]).toContain('limited to 3');
  });
  it('accepts an available selection within policy limits', () => {
    expect(validateGoodsSelection([{ ...item, quantity: 3 }], policy)).toEqual({});
  });
});

describe('StudentGoodsPage live backend integration', () => {
  it('renders live backend stock and eligibility without mock records and refreshes on demand', async () => {
    let calls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/goods-collections/student/overview')) {
        calls += 1;
        return jsonResponse({
          activeSemester: { code: '2026-S1', name: 'Semester 1 (2026/2027)' },
          policy: {
            version: 2,
            maximumCategories: 4,
            maximumTotalUnits: 12,
            categoryLimits: { PADS: 3, DEFAULT: 2 },
            cooldownDays: 30,
            reservationMinutes: 30,
          },
          eligibility:
            calls === 1
              ? { eligible: false, reason: 'Current-semester financial records are required.' }
              : { eligible: true },
          stock:
            calls === 1
              ? []
              : [
                  {
                    id: 'batch-live-1',
                    itemName: 'Sanitary pads (8-pack)',
                    unit: 'pack',
                    availableQuantity: 15,
                    category: { code: 'PADS', name: 'Hygiene' },
                    expiresAt: null,
                  },
                ],
        });
      }

      if (url.includes('/api/v1/goods-collections/mine')) {
        return jsonResponse({ items: [] });
      }

      return jsonResponse({});
    });

    renderStudentGoodsPage();

    expect(
      await screen.findByText('Current-semester financial records are required.')
    ).toBeInTheDocument();
    expect(screen.getByText('No inventory batches currently stocked')).toBeInTheDocument();
    expect(screen.getByText('0 item types available')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('Sanitary pads (8-pack)')).toBeInTheDocument();
    expect(screen.getByText('15 packs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose available goods' })).toHaveAttribute(
      'href',
      '/student/goods/request'
    );
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));
  });
});
