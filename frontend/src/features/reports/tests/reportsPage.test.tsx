import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authStore } from '../../../store/auth.store';
import { ReportsPage } from '../ReportsPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  authStore.clear();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderReports(permissions: string[] = ['report:read', 'report:generate']) {
  authStore.setSession({
    roles: ['ADMINISTRATOR'],
    permissions,
    user: {
      id: 'admin-1',
      email: 'admin@charitychain.org',
      fullName: 'System Administrator',
      role: 'ADMINISTRATOR',
    },
  } as any);

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ReportsPage />
    </QueryClientProvider>
  );
}

describe('ReportsPage', () => {
  it('generates a quarterly report snapshot, displays hashes, copies hash, and verifies canonical digest', async () => {
    const published: any[] = [];
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/public/reports/semesters')) {
        return jsonResponse({
          items: [
            {
              id: 'sem-1',
              code: 'SEM1-2026',
              name: 'Semester 1 2026',
              academicYear: '2026/2027',
              startsAt: '2026-09-01T00:00:00Z',
              endsAt: '2026-12-20T00:00:00Z',
              active: true,
            },
          ],
        });
      }

      if (url.endsWith('/api/v1/public/reports') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: published });
      }

      if (url.endsWith('/api/v1/reports/quarterly') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const report = {
          id: 'rep-1',
          year: body.year,
          quarter: body.quarter,
          version: 1,
          reportHash: '0x1111111111111111111111111111111111111111111111111111111111111111',
          periodRoot: '0x2222222222222222222222222222222222222222222222222222222222222222',
          canonicalJson: {
            academicYear: '2026/2027',
            semester: { id: 'sem-1', code: 'SEM1-2026', name: 'Semester 1 2026' },
            meeting: { title: 'Semester 1 Membership Briefing' },
            totalInflowMinor: '500000',
            totalDisbursedMinor: '250000',
            inKindUnitsReceived: '12',
            disbursementsCount: 2,
          },
          createdAt: '2026-11-28T10:00:00Z',
        };
        published.unshift(report);
        return jsonResponse({ report }, 201);
      }

      return jsonResponse({ items: [] });
    });

    renderReports();

    expect(await screen.findByText('No quarterly reports published yet')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
    fireEvent.change(screen.getByLabelText('Quarter'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate report' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/reports\/quarterly$/),
        expect.objectContaining({ method: 'POST' })
      )
    );

    expect(await screen.findByText('Q4 2026 Report (v1)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Copy canonical hash for Q4 2026 v1/i }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        '0x1111111111111111111111111111111111111111111111111111111111111111'
      )
    );

    fireEvent.click(screen.getByRole('button', { name: 'Present' }));
    expect(
      await screen.findByRole('dialog', { name: 'Semester 1 Membership Briefing' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close presentation' }));

    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('Canonical database digest matched.')).toBeInTheDocument();
  });
});
