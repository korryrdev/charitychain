import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PolicyConfigurationPage } from '../../../pages/admin/PolicyConfigurationPage';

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

describe('PolicyConfigurationPage (Eligibility criteria)', () => {
  it('lets administrators add, pause, and delete eligibility criteria shown on the committee checklist', async () => {
    const criteria = [
      {
        id: 'crit-1',
        title: 'Unpaid school fees balance verified',
        category: 'FEES_AND_FINANCE',
        threshold: 'Minimum KES 10,000 unpaid semester balance',
        description: 'Confirm via fee statement before ticking.',
        required: true,
        active: true,
        displayOrder: 0,
        _count: { checks: 2 },
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const method = init?.method ?? 'GET';

      if (url.endsWith('/vetting/criteria') && method === 'GET') {
        return jsonResponse({ criteria });
      }
      if (url.endsWith('/vetting/criteria') && method === 'POST') {
        const body = JSON.parse(String(init?.body));
        const created = {
          id: `crit-${criteria.length + 1}`,
          title: body.title,
          category: body.category,
          threshold: body.threshold ?? null,
          description: body.description ?? null,
          required: body.required ?? true,
          active: body.active ?? true,
          displayOrder: criteria.length,
          _count: { checks: 0 },
        };
        criteria.push(created);
        return jsonResponse({ criterion: created }, 201);
      }
      if (url.includes('/vetting/criteria/') && method === 'PATCH') {
        const id = url.split('/').pop()!;
        const body = JSON.parse(String(init?.body));
        const target = criteria.find((entry) => entry.id === id)!;
        Object.assign(target, body);
        return jsonResponse({ criterion: target });
      }
      if (url.includes('/vetting/criteria/') && method === 'DELETE') {
        const id = url.split('/').pop()!;
        const idx = criteria.findIndex((entry) => entry.id === id);
        if (idx >= 0) criteria.splice(idx, 1);
        return jsonResponse({ id, deleted: true });
      }

      return jsonResponse({ error: { message: `Unhandled URL: ${url}` } }, 404);
    });

    render(
      <MemoryRouter>
        <PolicyConfigurationPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Unpaid school fees balance verified')).toBeInTheDocument();
    expect(screen.getByText('Threshold: Minimum KES 10,000 unpaid semester balance')).toBeInTheDocument();

    // Criterion with recorded committee checks cannot be hard-deleted.
    const existingRow = screen.getByText('Unpaid school fees balance verified').closest('tr')!;
    expect(within(existingRow).getByRole('button', { name: 'Delete' })).toBeDisabled();

    // Add a new parent/guardian payment criterion with a custom admin-defined category
    fireEvent.change(screen.getByLabelText('Criterion title'), {
      target: { value: 'Fees not paid by parents or guardians' },
    });
    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: 'Guardian & Family Circumstances' },
    });
    fireEvent.change(screen.getByLabelText('Threshold or rule (optional)'), {
      target: { value: 'No guardian contribution this semester' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add criterion' }));

    await waitFor(() =>
      expect(
        screen.getByText(/Added "Fees not paid by parents or guardians" to the committee review checklist/i)
      ).toBeInTheDocument()
    );
    expect(screen.getByText('Fees not paid by parents or guardians')).toBeInTheDocument();
    expect(
      within(screen.getByText('Fees not paid by parents or guardians').closest('tr')!).getByText(
        'Guardian & Family Circumstances'
      )
    ).toBeInTheDocument();

    // Pause, then delete the unused criterion
    const newRow = screen.getByText('Fees not paid by parents or guardians').closest('tr')!;
    fireEvent.click(within(newRow).getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(screen.getByText(/has been paused/i)).toBeInTheDocument());

    const pausedRow = screen.getByText('Fees not paid by parents or guardians').closest('tr')!;
    fireEvent.click(within(pausedRow).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.queryByText('Fees not paid by parents or guardians')).not.toBeInTheDocument()
    );
  });
});
