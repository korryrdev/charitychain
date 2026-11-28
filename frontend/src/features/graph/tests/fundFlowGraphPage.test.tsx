import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FundFlowGraphPage } from '../FundFlowGraphPage';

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

function renderGraph() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/graph']}>
        <FundFlowGraphPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('FundFlowGraphPage', () => {
  it('shows a clean empty state with zero mock signatories when backend returns no flows', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      jsonResponse({
        nodes: [],
        edges: [],
        summary: {
          totalLotsCount: 0,
          totalInflowMinor: 0,
          totalAllocationsCount: 0,
          totalDisbursedMinor: 0,
          openAlertsCount: 0,
        },
      })
    );

    renderGraph();

    expect(await screen.findByText('No fund flows recorded yet')).toBeInTheDocument();
    expect(screen.queryByText(/Wanjiku Mwangi/i)).not.toBeInTheDocument();
    expect(screen.getByText('No node selected')).toBeInTheDocument();
  });

  it('renders live nodes, supports keyboard selection and semantic table view, and filters by rail', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      jsonResponse({
        nodes: [
          {
            id: 'node-lot-1',
            label: 'MLK-AAAA-1111',
            sublabel: 'BANK Intake',
            type: 'INFLOW',
            channel: 'BANK',
            amountMinor: 500000,
            currency: 'KES',
            colIndex: 0,
            yRatio: 0.5,
            txHash: '0xabc123',
            metadata: { donorRef: 'hmac_123', earmark: 'FEES' },
          },
          {
            id: 'node-case-1',
            label: 'MLK-2026-0001',
            sublabel: 'FEES • AUTHORIZED',
            type: 'CASE',
            amountMinor: 500000,
            currency: 'KES',
            colIndex: 2,
            yRatio: 0.5,
            metadata: { needCategory: 'FEES', state: 'AUTHORIZED' },
          },
        ],
        edges: [
          {
            id: 'e-1',
            source: 'node-lot-1',
            target: 'node-case-1',
            amountMinor: 500000,
            currency: 'KES',
            channel: 'BANK',
          },
        ],
        summary: {
          totalLotsCount: 1,
          totalInflowMinor: 500000,
          totalAllocationsCount: 1,
          totalDisbursedMinor: 0,
          openAlertsCount: 0,
        },
      })
    );

    renderGraph();

    expect(await screen.findByText('MLK-2026-0001')).toBeInTheDocument();
    const caseNodeBtn = screen.getByRole('button', {
      name: /Need case MLK-2026-0001/i,
    });
    fireEvent.keyDown(caseNodeBtn, { key: 'Enter' });
    expect(await screen.findByRole('link', { name: /Inspect in cases queue/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'M-Pesa' }));
    expect(screen.queryByText('MLK-AAAA-1111')).not.toBeInTheDocument();
  });
});
