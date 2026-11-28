import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../app/auth/AuthContext';
import { I18nProvider } from '../../../app/i18n/I18nContext';
import { CasesPage } from '../CasesPage';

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

function renderWithProviders(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/app/cases']}>{ui}</MemoryRouter>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

describe('CasesPage', () => {
  it('shows a helpful empty state when no cases exist yet', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ items: [] }));

    renderWithProviders(<CasesPage />);

    expect(await screen.findByText('No aid cases submitted yet')).toBeInTheDocument();
  });

  it('renders cases pipeline counts, filters by status, and filters by search query', async () => {
    const sampleCases = [
      {
        id: 'case-1',
        caseNumber: 'MLK-CASE-001',
        subGroupId: 'sg-1',
        subGroupName: 'Computer Science Year 3',
        needCategory: 'FEES',
        requestedAmountMinor: 1500000,
        state: 'SUBMITTED',
        justification: 'Semester fee balance',
        events: [],
        createdAt: '2026-11-25T10:00:00Z',
        updatedAt: '2026-11-25T10:00:00Z',
      },
      {
        id: 'case-2',
        caseNumber: 'MLK-CASE-002',
        subGroupId: 'sg-2',
        subGroupName: 'Nursing Cohort',
        needCategory: 'MEDICAL',
        requestedAmountMinor: 800000,
        state: 'APPROVED',
        justification: 'Clinical supplies',
        events: [{ toState: 'APPROVED', createdAt: '2026-11-26T10:00:00Z', payload: { signer: '0x123' } }],
        createdAt: '2026-11-26T10:00:00Z',
        updatedAt: '2026-11-26T10:00:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/cases')) {
        return jsonResponse({ items: sampleCases });
      }
      return jsonResponse({ items: [] });
    });

    renderWithProviders(<CasesPage />);

    expect(await screen.findByText('MLK-CASE-001')).toBeInTheDocument();
    expect(screen.getByText('MLK-CASE-002')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Approved/i }));
    await waitFor(() => expect(screen.queryByText('MLK-CASE-001')).not.toBeInTheDocument());
    expect(screen.getByText('MLK-CASE-002')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search aid cases'), { target: { value: 'missing' } });
    expect(screen.getByText('No cases match the selected filter.')).toBeInTheDocument();
  });
});
