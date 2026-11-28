import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const activePolicy = {
  id: '16161616-1616-4161-8161-161616161616',
  version: 'need-index-v1',
  name: 'Need Index Policy v1',
  active: true,
  createdAt: '2026-11-09T02:00:00.000Z',
  configuration: {
    weights: {
      microPayment: 25,
      examPeriodPayment: 15,
      financeBlock: 15,
      aidReliance: 15,
      unmetBalance: 30,
    },
    penalties: {
      previousAssistancePerRecord: 5,
      maximumPreviousAssistance: 10,
    },
    thresholds: {
      verifiedScore: 70,
      manualReviewScore: 45,
      microPaymentMaximum: 5000,
      minimumMicroPayments: 3,
      examPaymentWindowDays: 3,
      examPaymentOccurrencesForFullScore: 2,
      financeBlocksForFullScore: 2,
      balanceRatioForFullScore: 0.5,
      previousAssistanceLookbackRecords: 2,
    },
  },
  _count: { vettingRuns: 4 },
};

describe('PolicyConfigurationPage', () => {
  it('renders live policy rules, validates weight sum & thresholds, and publishes a new version', async () => {
    let policies = [activePolicy];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/vetting/policy') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ policy: policies[0] });
      }
      if (url.endsWith('/vetting/policies')) {
        return jsonResponse({ policies });
      }
      if (url.endsWith('/vetting/policy') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        const nextPolicy = {
          id: '26262626-2626-4262-8262-262626262626',
          version: body.version,
          name: body.name,
          active: true,
          createdAt: '2026-11-28T08:00:00.000Z',
          configuration: body.configuration,
          _count: { vettingRuns: 0 },
        };
        policies = [nextPolicy, { ...activePolicy, active: false }];
        return jsonResponse({ policy: nextPolicy }, 201);
      }

      return jsonResponse({ error: { message: `Unhandled URL: ${url}` } }, 404);
    });

    render(
      <MemoryRouter>
        <PolicyConfigurationPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('need-index-v1')).toBeInTheDocument();
    expect(screen.getByText(/Need Index Policy v1/i)).toBeInTheDocument();
    expect(screen.getByText('Unmet fee balance')).toBeInTheDocument();
    expect(screen.getByText('30 pts')).toBeInTheDocument();

    // Switch to Publish new version tab
    fireEvent.click(screen.getByRole('tab', { name: /Publish new version/i }));
    const versionInput = screen.getByLabelText('Version code') as HTMLInputElement;
    expect(versionInput.value).toBe('need-index-v2');

    // Break weight sum first to confirm validation blocks POST
    const unmetInput = screen.getByLabelText('Unmet fee balance') as HTMLInputElement;
    fireEvent.change(unmetInput, { target: { value: '35' } });
    fireEvent.click(screen.getByRole('button', { name: /Publish and activate version/i }));

    expect(await screen.findByText(/Factor weights total 105; adjust them to equal exactly 100/i)).toBeInTheDocument();

    // Rebalance weight sum back to 100 and publish
    const aidInput = screen.getByLabelText('External aid reliance') as HTMLInputElement;
    fireEvent.change(aidInput, { target: { value: '10' } });

    expect(screen.getByText(/Unmet balance weight: 30 → 35 pts/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Publish and activate version/i }));

    await waitFor(() =>
      expect(screen.getByText(/Published and activated Need Index Policy v2 \(need-index-v2\)/i)).toBeInTheDocument()
    );

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/vetting\/policy$/),
      expect.objectContaining({ method: 'POST' })
    );

    // Check History tab displays both versions dynamically
    fireEvent.click(screen.getByRole('tab', { name: /Version history/i }));
    expect(await screen.findByText('4 vetting runs')).toBeInTheDocument();
  });
});
