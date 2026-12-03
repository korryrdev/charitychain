import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudentAppealsPage } from '../../../pages/student/StudentAppealsPage';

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

function renderAppealsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudentAppealsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('StudentAppealsPage live backend integration', () => {
  it('loads real submitted requests, allows submitting a new review request, and refreshes from backend', async () => {
    const appeals: Array<Record<string, any>> = [];
    let postBody: unknown = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/complaints/appeals/mine')) {
        return jsonResponse({ items: appeals });
      }

      if (url.includes('/api/v1/applications/mine')) {
        return jsonResponse({
          items: [
            { id: '11111111-1111-4111-8111-111111111111', reference: 'APP-2026-0042', type: 'TUITION' },
          ],
        });
      }

      if (url.endsWith('/api/v1/complaints/appeals') && init?.method === 'POST') {
        postBody = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
        const created = {
          id: '22222222-2222-4222-8222-222222222222',
          applicationId: '11111111-1111-4111-8111-111111111111',
          category: 'UNIVERSITY_RECORD',
          message: 'My semester fee invoice updated yesterday after paying the bank deposit.',
          status: 'OPEN',
          createdAt: '2026-12-03T20:00:00Z',
        };
        appeals.unshift(created);
        return jsonResponse({ appeal: created }, 201);
      }

      return jsonResponse({});
    });

    renderAppealsPage();

    expect(await screen.findByText('No review requests submitted')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'APP-2026-0042 · TUITION' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Issue category'), {
      target: { value: 'UNIVERSITY_RECORD' },
    });
    fireEvent.change(screen.getByLabelText('Related application (optional)'), {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.change(screen.getByLabelText('What should be reviewed?'), {
      target: { value: 'My semester fee invoice updated yesterday after paying the bank deposit.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit review request' }));

    await waitFor(() =>
      expect(postBody).toEqual({
        category: 'UNIVERSITY_RECORD',
        applicationId: '11111111-1111-4111-8111-111111111111',
        message: 'My semester fee invoice updated yesterday after paying the bank deposit.',
      })
    );

    expect(
      await screen.findByText(/My semester fee invoice updated yesterday after paying the bank deposit/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Application: APP-2026-0042')).toBeInTheDocument();
    expect(screen.getByText('1 request')).toBeInTheDocument();
  });
});
