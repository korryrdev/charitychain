import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app/Providers';
import { TracePage } from '../TracePage';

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

function renderTracePage(initialEntries = ['/trace']) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <AppProviders sessionLoader={async () => null}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>
          <TracePage />
        </MemoryRouter>
      </QueryClientProvider>
    </AppProviders>
  );
}

const mockTrace = {
  receiptCode: 'MRC-C18CC465C2E10C03',
  lotId: 'lot-1234',
  recordHash: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
  txHash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
  blockNumber: 4219084,
  channel: 'MPESA_STK',
  amountMinor: 500000,
  currency: 'KES',
  status: 'POOLED',
  recordedAt: '2026-11-28T12:00:00Z',
  donorDisplayMode: 'ALIAS',
  donorAlias: 'Gentle-Acacia-2029',
  donorBadge: 'SILVER',
  allocations: [
    {
      id: 'alloc-1',
      caseNumber: 'AID-9041',
      caseCategory: 'TUITION',
      allocatedAt: '2026-11-28T14:00:00Z',
      amountMinor: 350000,
    },
  ],
};

describe('TracePage', () => {
  it('renders search bar and educational pillars when no code is active', async () => {
    renderTracePage();

    expect(screen.getByRole('heading', { level: 1, name: /Track a donation/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/e\.g\. MRC-C18CC465C2E10C03 or M-Pesa reference/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Find donation/i })).toBeInTheDocument();

    // Educational framework
    expect(screen.getByText('1. Certified Fiat Inflow')).toBeInTheDocument();
    expect(screen.getByText('2. Polygon Amoy Notarization')).toBeInTheDocument();
    expect(screen.getByText('3. Algorithmic FIFO Aid')).toBeInTheDocument();
    expect(screen.getByText('Where to find your receipt code')).toBeInTheDocument();
    expect(screen.getByText(/Student privacy & KDPA 2019 compliance/i)).toBeInTheDocument();
  });

  it('searches for a donation trace, renders allocation details, and displays audit ledger options', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/public/trace/MRC-C18CC465C2E10C03')) {
        return jsonResponse(mockTrace);
      }

      return jsonResponse({});
    });

    renderTracePage();

    // Enter receipt code and search
    fireEvent.change(screen.getByLabelText(/Receipt code or reference/i), {
      target: { value: 'MRC-C18CC465C2E10C03' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Find donation/i }));

    // Should render trace details
    expect(await screen.findByText(/Receipt Code/i)).toBeInTheDocument();
    expect(screen.getAllByText('MRC-C18CC465C2E10C03').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Gentle-Acacia-2029')).toBeInTheDocument();
    expect(screen.getAllByText('AID-9041').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('TUITION').length).toBeGreaterThanOrEqual(1);

    // Web3 ledger actions
    expect(screen.getByRole('button', { name: /Verify on Web3\.js RPC/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View audit fingerprint/i })).toBeInTheDocument();

    // Open technical fingerprint
    fireEvent.click(screen.getByRole('button', { name: /View audit fingerprint/i }));
    expect(screen.getAllByText(/0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef/i).length).toBeGreaterThanOrEqual(1);
  });
});
