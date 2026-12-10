import { describe, expect, it, vi } from 'vitest';
import { createRpcClient } from '../../src/integrations/blockchain/web3.client.js';
import {
  computeEvidenceMovementCommitment,
  createBlockchainOutboxRelayer,
  idOf
} from '../../src/integrations/blockchain/outboxRelayer.js';
import { BLOCKCHAIN_OUTBOX_EVENTS } from '../../src/events/registerBlockchainHandlers.js';
import { allocateFundsFifoTx, isPhysicalCashLot, lotsService } from '../../src/modules/lots/lots.service.js';

describe('Electronic + Cash Money pool balances & FIFO deduction', () => {
  it('classifies physical cash lots separately from electronic money lots', () => {
    expect(isPhysicalCashLot({ channel: 'CASH', receiptCode: 'PHY-ABC' })).toBe(true);
    expect(isPhysicalCashLot({ channel: 'BANK', receiptCode: 'PHY-123-CASH' })).toBe(true);
    expect(isPhysicalCashLot({ channel: 'MPESA', receiptCode: 'MLK-123' })).toBe(false);
    expect(isPhysicalCashLot({ channel: 'BANK', receiptCode: 'BNK-123' })).toBe(false);
    expect(isPhysicalCashLot({ channel: 'CRYPTO', receiptCode: 'CRY-123' })).toBe(false);
  });

  it('deducts student disbursement FIFO from KES lots and computes exact remaining balance', async () => {
    const lots = [
      { id: 'lot-elec-1', receiptCode: 'MLK-001', channel: 'MPESA', remainingAmountMinor: 1_000_000n },
      { id: 'lot-cash-1', receiptCode: 'PHY-001', channel: 'CASH', remainingAmountMinor: 400_000n }
    ];
    const updates = [];
    const createdAllocations = [];
    const tx = {
      lotAllocation: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(async ({ data }) => {
          const row = { id: `alloc-${createdAllocations.length + 1}`, ...data };
          createdAllocations.push(row);
          return row;
        })
      },
      donationLot: {
        findMany: vi.fn().mockResolvedValue(lots),
        update: vi.fn(async ({ where, data }) => {
          updates.push({ where, data });
          return { ...where, ...data };
        })
      }
    };

    // KES 10,000 electronic + KES 4,000 cash = KES 14,000; disburse KES 3,000 => KES 11,000 remaining
    const res = await allocateFundsFifoTx(tx, {
      disbursementId: 'disb-1',
      amountMinor: 300_000n,
      allowShortfall: true
    });

    expect(res.allocatedMinor).toBe(300_000n);
    expect(res.shortfallMinor).toBe(0n);
    expect(res.poolRemainingAfterMinor).toBe(1_100_000n);
    expect(updates).toEqual([
      { where: { id: 'lot-elec-1' }, data: { remainingAmountMinor: 700_000n, isExhausted: false } }
    ]);
    expect(createdAllocations).toEqual([
      { id: 'alloc-1', lotId: 'lot-elec-1', disbursementId: 'disb-1', amountMinor: 300_000n }
    ]);
  });

  it('summarizes Electronic money, Deposited Cash, Cash pending deposit, and Combined balances', async () => {
    const mockDb = {
      donationLot: {
        findMany: vi.fn().mockResolvedValue([
          { id: '1', receiptCode: 'MLK-1', channel: 'MPESA', totalAmountMinor: 1_000_000n, remainingAmountMinor: 700_000n, isExhausted: false },
          { id: '2', receiptCode: 'PHY-1', channel: 'CASH', totalAmountMinor: 500_000n, remainingAmountMinor: 500_000n, isExhausted: false }
        ])
      },
      physicalDonation: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'phy-desk-1', lines: [{ declaredValue: '2500.00', quantity: 1 }], cashDeposits: [] }
        ])
      }
    };

    const summary = await lotsService.getPoolBalanceSummary(mockDb);
    expect(summary.electronic).toEqual({
      inflowMinor: '1000000',
      disbursedMinor: '300000',
      remainingMinor: '700000',
      lotCount: 1
    });
    expect(summary.cashDeposited).toEqual({
      inflowMinor: '500000',
      disbursedMinor: '0',
      remainingMinor: '500000',
      lotCount: 1
    });
    expect(summary.cashPendingDeposit).toEqual({
      amountMinor: '250000',
      receiptCount: 1
    });
    expect(summary.combined).toEqual({
      inflowMinor: '1500000',
      disbursedMinor: '300000',
      remainingMinor: '1200000',
      totalRemainingIncludingCashOnHandMinor: '1450000'
    });
  });
});

describe('EvidenceRegistry hash-chained anchoring for goods & money movements', () => {
  it('registers all goods, physical cash, and student disbursement events in BLOCKCHAIN_OUTBOX_EVENTS', () => {
    expect(BLOCKCHAIN_OUTBOX_EVENTS).toEqual(
      expect.arrayContaining([
        'donation.recorded',
        'student_disbursement.completed',
        'physical_cash.received',
        'inventory.batch_received',
        'goods.released',
        'inventory.stock_moved',
        'items.issued'
      ])
    );
  });

  it('chains batch receipt (10 soaps) -> release 3 (7 left) -> release 5 (2 left) on EvidenceRegistry', async () => {
    const latestBySubject = new Map();
    const anchoredSet = new Set();
    const anchorCalls = [];

    const evidenceRegistry = {
      methods: {
        isAnchored: vi.fn((commitment) => ({
          call: vi.fn(async () => anchoredSet.has(commitment))
        })),
        latestCommitment: vi.fn((subjectKey) => ({
          call: vi.fn(async () => latestBySubject.get(subjectKey) ?? `0x${'0'.repeat(64)}`)
        })),
        anchor: vi.fn((commitment, subjectKey, previousCommitment) => ({
          send: vi.fn(async () => {
            anchorCalls.push({ commitment, subjectKey, previousCommitment });
            anchoredSet.add(commitment);
            latestBySubject.set(subjectKey, commitment);
            return { transactionHash: `0xtx${anchorCalls.length}` };
          })
        }))
      }
    };

    const relayer = createBlockchainOutboxRelayer({
      config: {
        enabled: true,
        servicePrivateKey: `0x${'1'.repeat(64)}`,
        contracts: {
          evidenceRegistry: '0x1111111111111111111111111111111111111111',
          donationLedger: '0x2222222222222222222222222222222222222222',
          caseWorkflow: '0x3333333333333333333333333333333333333333',
          periodAnchor: '0x4444444444444444444444444444444444444444'
        }
      },
      createWeb3: () => ({ utils: createRpcClient().utils }),
      attachSigner: () => ({ address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }),
      contractFactories: {
        evidenceRegistry: () => evidenceRegistry,
        donationLedger: () => ({ methods: {} }),
        caseWorkflow: () => ({ methods: {} }),
        periodAnchor: () => ({ methods: {} })
      },
      logger: { debug: vi.fn(), info: vi.fn(), error: vi.fn() }
    });

    const batchId = 'batch-soap-1';
    const expectedSubject = idOf('inventory_batch', batchId);

    // 1) 10 bar soaps received into stock
    const r1 = await relayer.handleEvent({
      eventName: 'inventory.batch_received',
      aggregateId: batchId,
      payload: { batchId, itemName: 'Bar soap', unit: 'bar', receivedQuantity: 10, availableAfter: 10, issuedAfter: 0 }
    });
    expect(r1.skipped).toBe(false);
    expect(r1.subjectKey).toBe(expectedSubject);
    expect(r1.previousCommitment).toBe(`0x${'0'.repeat(64)}`);

    // 2) 3 bar soaps released => 7 left
    const r2 = await relayer.handleEvent({
      eventName: 'goods.released',
      aggregateId: batchId,
      payload: { batchId, itemName: 'Bar soap', unit: 'bar', quantityIssued: 3, availableAfter: 7, issuedAfter: 3 }
    });
    expect(r2.skipped).toBe(false);
    expect(r2.previousCommitment).toBe(r1.commitment);

    // 3) 5 bar soaps released => 2 left
    const r3 = await relayer.handleEvent({
      eventName: 'goods.released',
      aggregateId: batchId,
      payload: { batchId, itemName: 'Bar soap', unit: 'bar', quantityIssued: 5, availableAfter: 2, issuedAfter: 8 }
    });
    expect(r3.skipped).toBe(false);
    expect(r3.previousCommitment).toBe(r2.commitment);

    // Replaying event 3 is idempotently skipped
    const replay = await relayer.handleEvent({
      eventName: 'goods.released',
      aggregateId: batchId,
      payload: { batchId, itemName: 'Bar soap', unit: 'bar', quantityIssued: 5, availableAfter: 2, issuedAfter: 8 }
    });
    expect(replay.skipped).toBe(true);
    expect(replay.reason).toBe('already_anchored');

    // 4) Physical cash desk receipt + student disbursement anchor cleanly
    const cashPayload = { physicalDonationId: 'phy-cash-1', amountMinor: '500000', currency: 'KES', channel: 'CASH' };
    const rCash = await relayer.handleEvent({
      eventName: 'physical_cash.received',
      aggregateId: 'phy-cash-1',
      payload: cashPayload
    });
    expect(rCash.skipped).toBe(false);
    expect(rCash.commitment).toBe(
      computeEvidenceMovementCommitment({
        eventName: 'physical_cash.received',
        subjectKind: 'physical_cash',
        subjectId: 'phy-cash-1',
        payload: cashPayload
      })
    );

    const rDisb = await relayer.handleEvent({
      eventName: 'student_disbursement.completed',
      aggregateId: 'disb-1',
      payload: { disbursementId: 'disb-1', amountMinor: '300000', currency: 'KES', poolRemainingAfterMinor: '700000' }
    });
    expect(rDisb.skipped).toBe(false);
    expect(anchorCalls).toHaveLength(5);
  });
});
