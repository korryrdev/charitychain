import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewCasePage } from '../NewCasePage';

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

function renderNewCase() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/cases/new']}>
        <NewCasePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('NewCasePage', () => {
  it('lets staff create a sub-group when none exist and submit a validated aid case', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/cases/subgroups') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: [] });
      }
      if (url.endsWith('/api/v1/cases/subgroups') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return jsonResponse(
          { subgroup: { id: '11111111-1111-4111-8111-111111111111', code: body.code, name: body.name } },
          201
        );
      }
      if (url.endsWith('/api/v1/cases') && init?.method === 'POST') {
        return jsonResponse(
          {
            case: {
              id: '22222222-2222-4222-8222-222222222222',
              caseNumber: 'C-0001',
              subGroupId: '11111111-1111-4111-8111-111111111111',
              needCategory: 'FEES',
              requestedAmountMinor: 350000,
              createdByUserId: 'u-1',
              createdAt: '2026-11-28T08:00:00Z',
              updatedAt: '2026-11-28T08:00:00Z',
            },
          },
          201
        );
      }
      if (url.endsWith('/submit') && init?.method === 'POST') {
        return jsonResponse({ case: { state: 'SUBMITTED' } });
      }

      return jsonResponse({ error: { message: `Unhandled URL: ${url}` } }, 404);
    });

    renderNewCase();

    expect(await screen.findByText('Create your first sub-group')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Sub-group code'), { target: { value: 'computing' } });
    fireEvent.change(screen.getByLabelText('Sub-group name'), { target: { value: 'School of Computing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create & select' }));

    await waitFor(() =>
      expect(screen.getAllByText('School of Computing (COMPUTING)').length).toBeGreaterThanOrEqual(1)
    );

    fireEvent.change(screen.getByLabelText('Beneficiary full name'), { target: { value: 'Alice Muthoni' } });
    fireEvent.change(screen.getByLabelText('Registration number'), { target: { value: 'ct201/102345/23' } });
    fireEvent.change(screen.getByLabelText('Summary & justification'), {
      target: { value: 'Outstanding semester tuition fee balance blocking exam clearance.' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Submit case to committee' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/cases$/),
        expect.objectContaining({ method: 'POST' })
      )
    );
  });
});
