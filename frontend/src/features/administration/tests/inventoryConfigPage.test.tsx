import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  it('lists configured categories & locations and creates/updates entries cleanly', async () => {
    const categories = [
      { id: 'c-1', code: 'PADS', name: 'Sanitary pads', description: 'Monthly packs' },
    ];
    const locations = [{ id: 'l-1', code: 'MAIN_STORE', name: 'Main store', _count: { batches: 2 } }];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/inventory/categories') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ categories });
      }
      if (url.endsWith('/inventory/locations') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ locations });
      }
      if (url.endsWith('/inventory/categories') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const created = { id: 'c-2', ...body };
        categories.push(created);
        return jsonResponse({ category: created }, 201);
      }
      if (url.endsWith('/inventory/locations') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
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

    expect(await screen.findByText('Sanitary pads')).toBeInTheDocument();
    expect(screen.getByText('Main store')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Category code'), { target: { value: 'personal_care' } });
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Personal care' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));

    await waitFor(() =>
      expect(screen.getByText(/Category PERSONAL_CARE saved/i)).toBeInTheDocument()
    );
    expect(screen.getByText('Personal care')).toBeInTheDocument();
  });
});
