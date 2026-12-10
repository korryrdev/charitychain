import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuditorDashboardPage } from '../../../pages/auditor/AuditorDashboardPage';
import { AnomalyCasesPage } from '../../../pages/auditor/AnomalyCasesPage';

const mocks = vi.hoisted(() => ({
  anomalies: vi.fn(),
  liveStatus: vi.fn(),
  scan: vi.fn(),
  getForensicSummary: vi.fn(),
  getForensicAlerts: vi.fn(),
  runForensicScan: vi.fn(),
  verifyDailyDigestAndIntegrityOnChain: vi.fn(),
  verifyEvidenceCommitmentOnChain: vi.fn(),
}));

vi.mock('../services/forensics.api', () => ({
  forensicsApi: {
    anomalies: mocks.anomalies,
    liveStatus: mocks.liveStatus,
    scan: mocks.scan,
  },
}));

vi.mock('@/lib/api', () => ({
  api: {
    getForensicSummary: mocks.getForensicSummary,
    getForensicAlerts: mocks.getForensicAlerts,
    runForensicScan: mocks.runForensicScan,
  },
}));

vi.mock('@/lib/web3Verify', () => ({
  resolveBrowserRpcUrl: () => 'http://localhost:5173/rpc',
  verifyDailyDigestAndIntegrityOnChain: mocks.verifyDailyDigestAndIntegrityOnChain,
  verifyEvidenceCommitmentOnChain: mocks.verifyEvidenceCommitmentOnChain,
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Auditor live backend & blockchain pages', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.anomalies.mockResolvedValue({
      items: [
        {
          id: 'anom-1',
          ruleCode: 'UNRECONCILED_MONEY',
          title: 'Unreconciled donation over 24h',
          summary: 'Donation KES 5,000 confirmed without reconciliation.',
          severity: 'HIGH',
          status: 'DETECTED',
          occurrenceCount: 2,
          lastSeenAt: '2026-12-10T02:00:00.000Z',
          blockchainAnchor: {
            id: 'anc-1',
            reference: 'ANC-2026-0001',
            status: 'CONFIRMED',
            network: 'localhost',
            commitment: '0x' + 'a'.repeat(64),
            blockNumber: '128',
          },
        },
      ],
      total: 1,
    });

    mocks.getForensicSummary.mockResolvedValue({
      alerts: { total: 3, open: 2, resolved: 1, bySeverity: { CRITICAL: 1, HIGH: 1 } },
      anomalies: { total: 1, open: 1 },
      rulesCount: 17,
      benford: { combined: { isAnomalous: false, sampleSize: 25, chiSquare: 3.12 } },
    });

    mocks.getForensicAlerts.mockResolvedValue([
      {
        id: 'alert-1',
        ruleId: 'R17',
        ruleTitle: 'Rule R17',
        severity: 'CRITICAL',
        riskScore: 95,
        why: 'Daily digest mismatch detected.',
        subjectKind: 'system',
        subjectId: '20261209',
        status: 'OPEN',
        createdAt: '2026-12-10T01:30:00.000Z',
      },
    ]);

    mocks.liveStatus.mockResolvedValue({
      checkedAt: '2026-12-10T02:30:00.000Z',
      auditIntegrity: { valid: true, checked: 44, headHash: '0xhead' },
      blockchain: {
        enabled: true,
        network: 'localhost',
        checkedAt: '2026-12-10T02:30:00.000Z',
        anchors: {
          counts: { queued: 0, submitted: 0, confirmed: 12, failed: 1, total: 13 },
          recentFailed: [],
          latestConfirmed: {
            reference: 'ANC-2026-0012',
            commitment: '0x' + 'c'.repeat(64),
            transactionHash: '0x' + 'd'.repeat(64),
            blockNumber: '128',
          },
        },
        outbox: { pending: 0, failed: 0 },
        automation: { needsDailyDigest: false, poolDrift: false },
        onChain: {
          reachable: true,
          blockNumber: 128,
          today: 20261210,
          yesterday: 20261209,
          todayAnchored: false,
          yesterdayAnchored: true,
          yesterdayAlertRaised: true,
          yesterdayOnChainRoot: '0x' + '1'.repeat(64),
          yesterdayLocalRoot: '0x' + '2'.repeat(64),
          yesterdayRootMatches: false,
        },
        discrepancies: [],
      },
      discrepancies: [
        {
          id: 'onchain-alert-20261209',
          code: 'ONCHAIN_INTEGRITY_ALERT',
          severity: 'CRITICAL',
          source: 'BLOCKCHAIN',
          title: 'IntegrityMonitor raised alert for day 20261209',
          summary: 'On-chain alert active on localhost.',
          commitment: '0x' + '1'.repeat(64),
          detectedAt: '2026-12-10T02:30:00.000Z',
        },
      ],
    });

    mocks.runForensicScan.mockResolvedValue({
      rulesRun: 17,
      alertsGeneratedCount: 1,
      anomaliesScanned: 2,
      alerts: [],
    });

    mocks.verifyDailyDigestAndIntegrityOnChain.mockResolvedValue({
      status: 'VERIFIED',
      message: 'Verified daily Merkle root on PeriodAnchor.',
      alertRaised: false,
    });

    mocks.verifyEvidenceCommitmentOnChain.mockResolvedValue({
      status: 'VERIFIED',
      message: 'Verified on EvidenceRegistry.',
    });
  });

  it('renders live blockchain & audit status on AuditorDashboardPage and runs scan + direct RPC verify', async () => {
    const user = userEvent.setup();
    renderWithQuery(<AuditorDashboardPage />);

    expect(await screen.findByText(/localhost · Block #128/i)).toBeInTheDocument();
    expect(screen.getByText(/Audit chain valid \(44 events\)/i)).toBeInTheDocument();
    expect(screen.getByText(/IntegrityMonitor raised alert for day 20261209/i)).toBeInTheDocument();
    expect(screen.getByText('MISMATCH DETECTED')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Verify directly via RPC/i }));
    await waitFor(() => {
      expect(mocks.verifyDailyDigestAndIntegrityOnChain).toHaveBeenCalledWith(
        expect.objectContaining({ day: 20261209 }),
        expect.anything()
      );
    });
    expect(await screen.findByText(/Direct Web3 RPC check/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Run full forensic scan/i }));
    await waitFor(() => expect(mocks.runForensicScan).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Scanned 17 rules/i)).toBeInTheDocument();
  });

  it('renders unified anomalies, blockchain signals, and on-chain verification on AnomalyCasesPage', async () => {
    const user = userEvent.setup();
    renderWithQuery(<AnomalyCasesPage />);

    expect(await screen.findByText('UNRECONCILED_MONEY')).toBeInTheDocument();
    expect(screen.getByText(/On-chain: CONFIRMED \(#128\)/i)).toBeInTheDocument();
    expect(screen.getByText(/IntegrityMonitor raised alert for day 20261209/i)).toBeInTheDocument();
    expect(screen.getByText('R17')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Verify chain/i }));
    await waitFor(() => {
      expect(mocks.verifyEvidenceCommitmentOnChain).toHaveBeenCalledWith(
        { commitment: '0x' + 'a'.repeat(64) },
        expect.anything()
      );
    });
    expect(await screen.findByText(/Verified on EvidenceRegistry/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Run controlled scan/i }));
    await waitFor(() => expect(mocks.runForensicScan).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Unified scan complete/i)).toBeInTheDocument();
  });
});
