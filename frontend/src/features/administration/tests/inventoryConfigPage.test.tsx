import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventoryConfigurationPage } from '../../../pages/admin/InventoryConfigurationPage';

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

describe('InventoryConfigurationPage', () => {
  it('organizes accepted donation goods, categories, and storage locations in a tabbed workspace', async () => {
    const categories: Array<{
      id: string;
      code: string;
      name: string;
      description?: string;
      active: boolean;
      _count: { items: number };
    }> = [
      { id: 'c-1', code: 'PADS', name: 'Sanitary pads', description: 'Monthly packs', active: true, _count: { items: 1 } },
    ];
    const items: Array<{
      id: string;
      categoryId: string;
      sku: string;
      name: string;
      unit: string;
      active: boolean;
      category: { id: string; code: string; name: string; active: boolean };
      _count: { batches: number };
    }> = [
      {
        id: 'i-1',
        categoryId: 'c-1',
        sku: 'ITEM-SANITARY-PADS',
        name: 'Sanitary pads (8-pack)',
        unit: 'pack',
        active: true,
        category: { id: 'c-1', code: 'PADS', name: 'Sanitary pads', active: true },
        _count: { batches: 1 },
      },
    ];
    const locations = [{ id: 'l-1', code: 'MAIN_STORE', name: 'Main store', _count: { batches: 2 } }];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/inventory/items') && method === 'GET') {
        return jsonResponse({ items });
      }
      if (url.endsWith('/inventory/items') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        const cat = categories.find((entry) => entry.id === body.categoryId)!;
        const created = {
          id: `i-${items.length + 1}`,
          categoryId: body.categoryId,
          sku: `ITEM-${String(body.name).toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`,
          name: body.name,
          unit: body.unit,
          active: body.active ?? true,
          category: { id: cat.id, code: cat.code, name: cat.name, active: cat.active },
          _count: { batches: 0 },
        };
        items.push(created);
        cat._count.items += 1;
        return jsonResponse({ item: created }, 201);
      }
      if (url.includes('/inventory/items/') && method === 'PATCH') {
        const id = url.split('/').pop()!;
        const body = JSON.parse(String(init?.body));
        const target = items.find((entry) => entry.id === id)!;
        Object.assign(target, body);
        return jsonResponse({ item: target });
      }
      if (url.includes('/inventory/items/') && method === 'DELETE') {
        const id = url.split('/').pop()!;
        const idx = items.findIndex((entry) => entry.id === id);
        if (idx >= 0) {
          const [removed] = items.splice(idx, 1);
          const cat = categories.find((entry) => entry.id === removed.categoryId);
          if (cat) cat._count.items = Math.max(0, cat._count.items - 1);
        }
        return jsonResponse({ id, deleted: true });
      }
      if (url.endsWith('/inventory/categories') && method === 'GET') {
        return jsonResponse({ categories });
      }
      if (url.endsWith('/inventory/locations') && method === 'GET') {
        return jsonResponse({ locations });
      }
      if (url.endsWith('/inventory/categories') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        const created = { id: 'c-2', ...body, active: true, _count: { items: 0 } };
        categories.push(created);
        return jsonResponse({ category: created }, 201);
      }
      if (url.endsWith('/inventory/locations') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        const created = { id: 'l-2', ...body, _count: { batches: 0 } };
        locations.push(created);
        return jsonResponse({ location: created }, 201);
      }

      return jsonResponse({ error: { message: 'Not found' } }, 404);
    });

    render(
      <MemoryRouter>
        <InventoryConfigurationPage />
      </MemoryRouter>
    );

    // Default tab: Accepted goods table grouped by category.
    expect(await screen.findByText('Sanitary pads (8-pack)')).toBeInTheDocument();

    // Existing item with 1 stock batch cannot be hard-deleted.
    const existingRow = screen.getByText('Sanitary pads (8-pack)').closest('tr')!;
    expect(within(existingRow).getByRole('button', { name: 'Delete' })).toBeDisabled();

    // Add a new accepted item for donors using quick unit chip + composer form.
    fireEvent.change(screen.getByLabelText('Item name'), { target: { value: 'Maize flour 2kg' } });
    fireEvent.click(screen.getByRole('button', { name: 'packet' }));
    fireEvent.change(screen.getByLabelText('Goods category'), { target: { value: 'c-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add accepted item' }));

    await waitFor(() =>
      expect(screen.getByText(/Accepted item "Maize flour 2kg" \(packet\) added/i)).toBeInTheDocument()
    );
    expect(screen.getByText('Maize flour 2kg')).toBeInTheDocument();

    // Switch arrangement to A–Z (donor order) and confirm Category column renders.
    fireEvent.click(screen.getByRole('button', { name: 'A–Z' }));
    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeInTheDocument();

    // Hide the newly added item from donors, then remove it.
    const maizeRow = screen.getByText('Maize flour 2kg').closest('tr')!;
    fireEvent.click(within(maizeRow).getByRole('button', { name: 'Hide' }));
    await waitFor(() =>
      expect(screen.getByText(/hidden from the donor goods list/i)).toBeInTheDocument()
    );
    expect(within(screen.getByText('Maize flour 2kg').closest('tr')!).getByText('Hidden')).toBeInTheDocument();

    fireEvent.click(within(screen.getByText('Maize flour 2kg').closest('tr')!).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.queryByText('Maize flour 2kg')).not.toBeInTheDocument()
    );

    // Switch to Goods categories tab and create a new category.
    fireEvent.click(screen.getByRole('tab', { name: /Goods categories/i }));
    fireEvent.change(screen.getByLabelText('Category code'), { target: { value: 'personal_care' } });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Personal care' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));

    await waitFor(() =>
      expect(screen.getByText(/Category PERSONAL_CARE saved/i)).toBeInTheDocument()
    );
    expect(screen.getByText('Personal care')).toBeInTheDocument();

    // Switch to Storage locations tab and confirm Main store is listed.
    fireEvent.click(screen.getByRole('tab', { name: /Storage locations/i }));
    expect(screen.getByText('Main store')).toBeInTheDocument();
  });
});
