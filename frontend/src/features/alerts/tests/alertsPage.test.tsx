import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authStore } from '../../../store/auth.store';
import { AlertsPage } from '../AlertsPage';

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

function renderAlerts() {
  authStore.setSession({
    roles: ['ADMINISTRATOR'],
    permissions: ['alert:read', 'alert:resolve', 'rules:manage'],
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
      <AlertsPage />
    </QueryClientProvider>
  );
}

describe('AlertsPage', () => {
  it('runs forensic scans, resolves alerts via native dialog, switches Benford datasets, and tunes rules', async () => {
    const alerts: any[] = [
      {
        id: 'alert-1',
        ruleId: 'R01',
        severity: 'HIGH',
        riskScore: 75,
        description: 'Disbursement recorded without evidence CID.',
        entityType: 'CASE',
        entityId: 'case-1',
        status: 'OPEN',
        createdAt: '2026-11-28T09:00:00Z',
        events: [],
      },
    ];

    const rules: any[] = [
      {
        id: 'R01',
        name: 'Disbursement Evidence Completeness',
        description: 'Flags disbursements recorded without an IPFS evidence CID.',
        severity: 'HIGH',
        isEnabled: true,
        thresholdParams: { requireEvidenceCid: true },
      },
      {
        id: 'R04',
        name: 'Case Velocity & Split Requests',
        description: 'Detects rapid repeated case creation below approval thresholds.',
        severity: 'MEDIUM',
        isEnabled: true,
        thresholdParams: { windowHours: 24, maxCasesPerDay: 5 },
      },
    ];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/v1/alerts') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: alerts });
      }
      if (url.endsWith('/api/v1/alerts/rules') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ items: rules });
      }
      if (url.endsWith('/api/v1/alerts/benford')) {
        return jsonResponse({
          combined: { sampleSize: 25, chiSquare: 4.2, isAnomalous: false, distribution: { '1': { observed: 8, expected: 7.5, observedPct: 32.0, expectedPct: 30.1 } } },
          disbursements: { sampleSize: 12, chiSquare: 0, isAnomalous: false },
          donations: { sampleSize: 13, chiSquare: 0, isAnomalous: false },
          criticalValue: 15.51,
          expectedDistribution: [
            { digit: 1, expectedPct: 30.1 },
            { digit: 2, expectedPct: 17.6 },
            { digit: 3, expectedPct: 12.5 },
            { digit: 4, expectedPct: 9.7 },
            { digit: 5, expectedPct: 7.9 },
            { digit: 6, expectedPct: 6.7 },
            { digit: 7, expectedPct: 5.8 },
            { digit: 8, expectedPct: 5.1 },
            { digit: 9, expectedPct: 4.6 },
          ],
        });
      }
      if (url.endsWith('/api/v1/alerts/scan') && init?.method === 'POST') {
        return jsonResponse({ rulesRun: 2, alertsGeneratedCount: 0, alerts: [] });
      }
      if (url.endsWith('/api/v1/alerts/alert-1/resolve') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        alerts[0] = {
          ...alerts[0],
          status: 'RESOLVED',
          events: [{ notes: body.notes, createdAt: '2026-11-28T10:00:00Z' }],
        };
        return jsonResponse({ alert: alerts[0] });
      }
      if (url.includes('/api/v1/alerts/rules/R04') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        rules[1] = {
          ...rules[1],
          ...(typeof body.isEnabled === 'boolean' ? { isEnabled: body.isEnabled } : {}),
          ...(body.thresholdParams ? { thresholdParams: body.thresholdParams } : {}),
        };
        return jsonResponse({ rule: rules[1] });
      }

      return jsonResponse({ items: [] });
    });

    renderAlerts();

    expect(await screen.findByText('Disbursement Evidence Completeness')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run forensic scan' }));
    expect(await screen.findByText(/evaluated 2 active rule\(s\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Investigate & resolve/i }));
    fireEvent.change(screen.getByLabelText('Resolution explanation'), {
      target: { value: 'Verified IPFS receipt CID attached manually.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/alerts\/alert-1\/resolve$/),
        expect.objectContaining({ method: 'POST' })
      )
    );
    expect(await screen.findByText('Resolved')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Benford's Law/i }));
    expect(await screen.findByText('Within expected curve')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Disbursements' }));
    expect(await screen.findByText('Insufficient sample (< 20)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Rule tuning/i }));
    expect(await screen.findByText('Case Velocity & Split Requests')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Disable rule R04' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/v1\/alerts\/rules\/R04$/),
        expect.objectContaining({ method: 'PATCH' })
      )
    );
    expect(await screen.findByText(/Updated rule R04 \(disabled\)/i)).toBeInTheDocument();
  });
});
