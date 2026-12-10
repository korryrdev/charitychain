import { describe, expect, it, vi } from 'vitest';
import { createRpcClient } from '../../src/integrations/blockchain/web3.client.js';
import { parseEnvironment } from '../../src/config/environment.js';
import { createBlockchainConfig } from '../../src/config/blockchain.js';
import {
  CONTRACT_ABIS,
  getCaseWorkflow,
  getDonationLedger,
  getEvidenceRegistry,
  getIntegrityMonitor,
  getPeriodAnchor,
  getSignatoryRegistry
} from '../../src/integrations/blockchain/contractRegistry.js';
import {
  createBlockchainOutboxRelayer,
  encodeNeedCategory,
  idOf,
  toBytes3,
  toBytes32
} from '../../src/integrations/blockchain/outboxRelayer.js';
import { createEventHandlers } from '../../src/events/eventHandlers.js';
import {
  BLOCKCHAIN_OUTBOX_EVENTS,
  registerBlockchainHandlers
} from '../../src/events/registerBlockchainHandlers.js';
import { createBlockchainAnchorJob } from '../../src/jobs/blockchainAnchor.job.js';

const BASE_ENV = {
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:5173',
  API_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://test:test@localhost:5433/test',
  SESSION_SECRET: 's'.repeat(32),
  ENCRYPTION_KEY: 'e'.repeat(32)
};

const VALID_ADDRS = {
  evidenceRegistry: '0x1111111111111111111111111111111111111111',
  donationLedger: '0x2222222222222222222222222222222222222222',
  caseWorkflow: '0x3333333333333333333333333333333333333333',
  periodAnchor: '0x4444444444444444444444444444444444444444',
  signatoryRegistry: '0x5555555555555555555555555555555555555555',
  integrityMonitor: '0x6666666666666666666666666666666666666666'
};

const RELAYER_ACCOUNT = {
  address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
};

function createMethodMock(returnValue) {
  return vi.fn(() => ({
    call: vi.fn().mockResolvedValue(returnValue),
    send: vi.fn().mockResolvedValue(returnValue)
  }));
}

function createContractMocks() {
  const donationLedger = {
    methods: {
      isRecorded: vi.fn(() => ({ call: vi.fn().mockResolvedValue(false) })),
      recordDonation: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xdonationtx' })
      }))
    }
  };

  const caseWorkflow = {
    methods: {
      caseState: vi.fn(() => ({
        call: vi.fn().mockRejectedValue(new Error('CaseNotFound'))
      })),
      submitCase: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xsubmittx' })
      })),
      recordDecision: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xdecisiontx' })
      })),
      authorizeRelease: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xauthtx' })
      })),
      recordDisbursement: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xdisbtx' })
      }))
    }
  };

  const periodAnchor = {
    methods: {
      isDayAnchored: vi.fn(() => ({ call: vi.fn().mockResolvedValue(false) })),
      anchorDaily: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xdailytx' })
      })),
      latestReportVersion: vi.fn(() => ({ call: vi.fn().mockResolvedValue('0') })),
      anchorReport: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xreporttx' })
      }))
    }
  };

  const integrityMonitor = {
    methods: {
      dailyAlertRaised: vi.fn(() => ({ call: vi.fn().mockResolvedValue(false) })),
      requestCheck: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({
          transactionHash: '0xreqtx',
          events: { CheckRequested: { returnValues: { requestId: `0x${'ab'.repeat(32)}` } } }
        })
      })),
      ORACLE_ROLE: createMethodMock(`0x${'cd'.repeat(32)}`),
      hasRole: vi.fn(() => ({ call: vi.fn().mockResolvedValue(true) })),
      handleCheckResponse: vi.fn(() => ({
        send: vi.fn().mockResolvedValue({ transactionHash: '0xresptx' })
      }))
    }
  };

  return { donationLedger, caseWorkflow, periodAnchor, integrityMonitor };
}

function createEnabledRelayer({ database = {}, contracts = createContractMocks() } = {}) {
  const createWeb3 = vi.fn(() => ({ utils: createRpcClient().utils }));
  const attachSigner = vi.fn(() => RELAYER_ACCOUNT);
  const relayer = createBlockchainOutboxRelayer({
    database,
    config: {
      enabled: true,
      servicePrivateKey: `0x${'1'.repeat(64)}`,
      contracts: VALID_ADDRS
    },
    createWeb3,
    attachSigner,
    contractFactories: {
      donationLedger: () => contracts.donationLedger,
      caseWorkflow: () => contracts.caseWorkflow,
      periodAnchor: () => contracts.periodAnchor,
      integrityMonitor: () => contracts.integrityMonitor
    },
    logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn() }
  });
  return { relayer, contracts, createWeb3, attachSigner };
}

describe('Blockchain config, contract registry, outbox relayer, and anchor job', () => {
  it('parses per-contract addresses and resolves shared ABIs from registry', () => {
    const parsed = parseEnvironment({
      ...BASE_ENV,
      FEATURE_BLOCKCHAIN_ANCHORING_ENABLED: 'true',
      POLYGON_RPC_URL: 'http://127.0.0.1:8545',
      BLOCKCHAIN_SERVICE_PRIVATE_KEY: `0x${'1'.repeat(64)}`,
      DONATION_LEDGER_ADDRESS: VALID_ADDRS.donationLedger,
      CASE_WORKFLOW_ADDRESS: VALID_ADDRS.caseWorkflow,
      PERIOD_ANCHOR_ADDRESS: VALID_ADDRS.periodAnchor,
      SIGNATORY_REGISTRY_ADDRESS: VALID_ADDRS.signatoryRegistry,
      INTEGRITY_MONITOR_ADDRESS: VALID_ADDRS.integrityMonitor,
      EVIDENCE_REGISTRY_ADDRESS: VALID_ADDRS.evidenceRegistry
    });

    const config = createBlockchainConfig(parsed);
    expect(config.enabled).toBe(true);
    expect(config.contracts).toMatchObject(VALID_ADDRS);
    expect(Object.keys(CONTRACT_ABIS)).toEqual([
      'EvidenceRegistry',
      'DonationLedger',
      'CaseWorkflow',
      'PeriodAnchor',
      'SignatoryRegistry',
      'IntegrityMonitor',
      'ChainlinkFxAndAutomation'
    ]);

    const web3 = createRpcClient();
    expect(getEvidenceRegistry(web3, VALID_ADDRS.evidenceRegistry).options.address).toBe(
      VALID_ADDRS.evidenceRegistry
    );
    expect(getDonationLedger(web3, VALID_ADDRS.donationLedger).options.address).toBe(
      VALID_ADDRS.donationLedger
    );
    expect(getCaseWorkflow(web3, VALID_ADDRS.caseWorkflow).options.address).toBe(
      VALID_ADDRS.caseWorkflow
    );
    expect(getPeriodAnchor(web3, VALID_ADDRS.periodAnchor).options.address).toBe(
      VALID_ADDRS.periodAnchor
    );
    expect(getSignatoryRegistry(web3, VALID_ADDRS.signatoryRegistry).options.address).toBe(
      VALID_ADDRS.signatoryRegistry
    );
    expect(getIntegrityMonitor(web3, VALID_ADDRS.integrityMonitor).options.address).toBe(
      VALID_ADDRS.integrityMonitor
    );
  });

  it('acts as a zero-RPC no-op for all events when blockchain anchoring is disabled', async () => {
    const createWeb3 = vi.fn();
    const relayer = createBlockchainOutboxRelayer({
      config: { enabled: false, contracts: {} },
      createWeb3
    });

    for (const eventName of BLOCKCHAIN_OUTBOX_EVENTS) {
      await expect(
        relayer.handleEvent({ id: 'evt-1', eventName, aggregateId: 'agg-1', payload: {} })
      ).resolves.toEqual({ skipped: true, reason: 'blockchain_disabled' });
    }
    expect(createWeb3).not.toHaveBeenCalled();
  });

  it('relays donation.recorded events with DB hydration for bank deposits and skips already recorded lots', async () => {
    const lotCreatedAt = new Date('2026-12-01T08:00:00.000Z');
    const database = {
      donationLot: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lot-bank-1',
          receiptCode: 'BNK-001',
          sourceRefHash: `0x${'2'.repeat(64)}`,
          donorRef: `0x${'3'.repeat(64)}`,
          totalAmountMinor: 250000n,
          currency: 'KES',
          channel: 'BANK',
          createdAt: lotCreatedAt
        })
      }
    };

    const { relayer, contracts } = createEnabledRelayer({ database });
    const result = await relayer.handleEvent({
      id: 'evt-bank-1',
      eventName: 'donation.recorded',
      aggregateType: 'DonationLot',
      aggregateId: 'deposit-99',
      payload: {
        depositId: 'deposit-99',
        receiptCode: 'BNK-001',
        amountMinor: '250000',
        sourceRefHash: `0x${'2'.repeat(64)}`
      }
    });

    expect(result).toEqual({
      skipped: false,
      donationId: idOf('donation', 'lot-bank-1'),
      transactionHash: '0xdonationtx'
    });
    expect(contracts.donationLedger.methods.recordDonation).toHaveBeenCalledWith(
      idOf('donation', 'lot-bank-1'),
      {
        sourceRefHash: `0x${'2'.repeat(64)}`,
        donorRef: `0x${'3'.repeat(64)}`,
        amountMinor: '250000',
        currency: toBytes3('KES'),
        channel: 1,
        recordedAt: String(Math.floor(lotCreatedAt.getTime() / 1000)),
        evidenceCid: '',
        evidenceHash: toBytes32(null)
      }
    );

    contracts.donationLedger.methods.isRecorded = vi.fn(() => ({
      call: vi.fn().mockResolvedValue(true)
    }));
    await expect(
      relayer.handleEvent({
        id: 'evt-bank-dup',
        eventName: 'donation.recorded',
        aggregateId: 'lot-bank-1',
        payload: { lotId: 'lot-bank-1', donorRef: 'donor', recordedAt: 1700000000, channel: 0 }
      })
    ).resolves.toMatchObject({ skipped: true, reason: 'already_recorded' });
  });

  it('relays case lifecycle events and skips NEEDS_INFO or already-progressed states safely', async () => {
    const { relayer, contracts } = createEnabledRelayer();

    await expect(
      relayer.handleEvent({
        id: 'evt-sub',
        eventName: 'case.submitted',
        aggregateId: 'case-1',
        payload: {
          caseId: 'case-1',
          caseNumber: 'C-0001',
          subGroupId: 'sub-1',
          needCategory: 'FEES',
          requestedAmountMinor: '500000'
        }
      })
    ).resolves.toMatchObject({ skipped: false, transactionHash: '0xsubmittx' });

    expect(contracts.caseWorkflow.methods.submitCase).toHaveBeenCalledWith(
      idOf('case', 'case-1'),
      idOf('subgroup', 'sub-1'),
      expect.stringMatching(/^0x[0-9a-f]{64}$/),
      encodeNeedCategory('FEES'),
      '500000'
    );

    await expect(
      relayer.handleEvent({
        id: 'evt-needs-info',
        eventName: 'case.decided',
        aggregateId: 'case-1',
        payload: { caseId: 'case-1', state: 'NEEDS_INFO' }
      })
    ).resolves.toEqual({ skipped: true, reason: 'offchain_only_state', state: 'NEEDS_INFO' });

    contracts.caseWorkflow.methods.caseState = vi.fn(() => ({
      call: vi.fn().mockResolvedValue('0')
    }));
    await expect(
      relayer.handleEvent({
        id: 'evt-approve',
        eventName: 'case.decided',
        aggregateId: 'case-1',
        payload: {
          caseId: 'case-1',
          state: 'APPROVED',
          approvedAmountMinor: '400000',
          decidedAt: 1700000100
        }
      })
    ).resolves.toMatchObject({ skipped: false, state: 'APPROVED', transactionHash: '0xdecisiontx' });

    contracts.caseWorkflow.methods.caseState = vi.fn(() => ({
      call: vi.fn().mockResolvedValue('2')
    }));
    await expect(
      relayer.handleEvent({
        id: 'evt-auth',
        eventName: 'case.authorized',
        aggregateId: 'case-1',
        payload: {
          caseId: 'case-1',
          amountMinor: '400000',
          nonce: 0,
          deadline: 1800000000,
          signatures: ['0xsig1', '0xsig2']
        }
      })
    ).resolves.toMatchObject({ skipped: false, transactionHash: '0xauthtx' });

    contracts.caseWorkflow.methods.caseState = vi.fn(() => ({
      call: vi.fn().mockResolvedValue('4')
    }));
    await expect(
      relayer.handleEvent({
        id: 'evt-disb',
        eventName: 'disbursement.recorded',
        aggregateId: 'case-1',
        payload: {
          caseId: 'case-1',
          amountMinor: '400000',
          method: 'MPESA_B2B',
          methodReference: 'REF-888',
          evidenceCid: 'bafy123',
          evidenceHash: `0x${'5'.repeat(64)}`
        }
      })
    ).resolves.toMatchObject({ skipped: false, transactionHash: '0xdisbtx' });
  });

  it('relays quarterly reports and daily digests to PeriodAnchor with idempotency checks', async () => {
    const { relayer, contracts } = createEnabledRelayer();

    await expect(
      relayer.handleEvent({
        id: 'evt-rep',
        eventName: 'report.generated',
        aggregateId: 'rep-1',
        payload: {
          reportId: 'rep-1',
          year: 2026,
          quarter: 4,
          version: 1,
          reportHash: `0x${'6'.repeat(64)}`,
          periodRoot: `0x${'7'.repeat(64)}`
        }
      })
    ).resolves.toMatchObject({ skipped: false, transactionHash: '0xreporttx' });

    await expect(
      relayer.handleEvent({
        id: 'evt-day',
        eventName: 'daily_digest.anchored',
        aggregateId: '20261202',
        payload: {
          day: 20261202,
          merkleRoot: `0x${'8'.repeat(64)}`
        }
      })
    ).resolves.toMatchObject({ skipped: false, day: 20261202, transactionHash: '0xdailytx' });

    contracts.periodAnchor.methods.isDayAnchored = vi.fn(() => ({
      call: vi.fn().mockResolvedValue(true)
    }));
    await expect(
      relayer.handleEvent({
        id: 'evt-day-dup',
        eventName: 'daily_digest.anchored',
        aggregateId: '20261202',
        payload: { day: 20261202, merkleRoot: `0x${'8'.repeat(64)}` }
      })
    ).resolves.toMatchObject({ skipped: true, reason: 'already_anchored', day: 20261202 });
  });

  it('registers and unregisters handlers cleanly and runs the daily anchor + IntegrityMonitor job', async () => {
    const registry = createEventHandlers();
    const { relayer, contracts } = createEnabledRelayer();
    contracts.periodAnchor.methods.isDayAnchored = vi.fn(() => ({
      call: vi.fn().mockResolvedValue(true)
    }));

    const unregister = registerBlockchainHandlers({ handlers: registry, relayer });
    for (const eventName of BLOCKCHAIN_OUTBOX_EVENTS) {
      expect(registry.handlersFor(eventName)).toHaveLength(1);
    }

    const digestService = {
      anchorDay: vi.fn().mockResolvedValue({
        day: 20261202,
        date: '2026-12-02',
        entryCount: 4,
        merkleRoot: `0x${'9'.repeat(64)}`,
        anchored: true
      })
    };

    const job = createBlockchainAnchorJob({
      digestService,
      relayer,
      clock: () => new Date('2026-12-03T01:00:00.000Z'),
      logger: { debug: vi.fn() }
    });

    const outcome = await job.run({ startedAt: new Date() });
    expect(digestService.anchorDay).toHaveBeenCalledWith(
      new Date('2026-12-02T01:00:00.000Z'),
      'system-scheduler'
    );
    expect(contracts.integrityMonitor.methods.requestCheck).toHaveBeenCalledWith(20261202);
    expect(contracts.integrityMonitor.methods.handleCheckResponse).toHaveBeenCalledWith(
      `0x${'ab'.repeat(32)}`,
      20261202,
      `0x${'9'.repeat(64)}`
    );
    expect(outcome.integrity).toMatchObject({
      skipped: false,
      day: 20261202,
      verified: true
    });

    unregister();
    for (const eventName of BLOCKCHAIN_OUTBOX_EVENTS) {
      expect(registry.handlersFor(eventName)).toHaveLength(0);
    }
  });
});
