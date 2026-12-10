'use strict';

import { prisma } from '@charitychain/database';
import { ConflictError } from '../../errors/ConflictError.js';
import { logger } from '../../observability/logger.js';

export function isPhysicalCashLot(lot) {
  if (!lot) return false;
  const channel = String(lot.channel || '').toUpperCase();
  if (channel === 'CASH') return true;
  return channel === 'BANK' && String(lot.receiptCode || '').toUpperCase().startsWith('PHY-');
}

/**
 * Transactional FIFO allocation helper shared by MalkiaCase disbursements
 * and student AssistanceApplication disbursements.
 */
export async function allocateFundsFifoTx(
  tx,
  { caseId = null, disbursementId = null, amountMinor, earmark = null, allowShortfall = false } = {}
) {
  const required = BigInt(amountMinor);
  if (required <= 0n) {
    throw new ConflictError('Allocation amount must be greater than zero.');
  }
  if (!caseId && !disbursementId) {
    throw new ConflictError('Either caseId or disbursementId is required for FIFO allocation.');
  }

  if (disbursementId && typeof tx?.lotAllocation?.findMany === 'function') {
    const existing = await tx.lotAllocation.findMany({ where: { disbursementId } });
    if (existing.length > 0) {
      const remainingAgg = await tx.donationLot.aggregate({
        where: { currency: 'KES', channel: { not: 'IN_KIND' }, isExhausted: false },
        _sum: { remainingAmountMinor: true },
      });
      return {
        allocatedMinor: existing.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n),
        shortfallMinor: 0n,
        allocations: existing,
        poolRemainingAfterMinor: remainingAgg._sum?.remainingAmountMinor ?? 0n,
        alreadyAllocated: true,
      };
    }
  }

  const matchingLots = await tx.donationLot.findMany({
    where: {
      currency: 'KES',
      channel: { not: 'IN_KIND' },
      isExhausted: false,
      remainingAmountMinor: { gt: 0n },
      ...(earmark ? { earmark } : {}),
    },
    orderBy: { createdAt: 'asc' },
  });

  let generalLots = [];
  if (earmark) {
    generalLots = await tx.donationLot.findMany({
      where: {
        currency: 'KES',
        channel: { not: 'IN_KIND' },
        isExhausted: false,
        remainingAmountMinor: { gt: 0n },
        earmark: null,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  const lotsToConsume = [...matchingLots, ...generalLots];
  const totalAvailable = lotsToConsume.reduce((sum, l) => sum + BigInt(l.remainingAmountMinor), 0n);

  if (totalAvailable < required && !allowShortfall) {
    throw new ConflictError(
      `Insufficient pool balance. Required: ${required.toString()}, Available: ${totalAvailable.toString()}`
    );
  }

  let remainingNeeded = required;
  let allocatedMinor = 0n;
  const allocations = [];

  for (const lot of lotsToConsume) {
    if (remainingNeeded <= 0n) break;

    const lotRemaining = BigInt(lot.remainingAmountMinor);
    const consume = lotRemaining < remainingNeeded ? lotRemaining : remainingNeeded;
    const newRemaining = lotRemaining - consume;

    await tx.donationLot.update({
      where: { id: lot.id },
      data: {
        remainingAmountMinor: newRemaining,
        isExhausted: newRemaining === 0n,
      },
    });

    const allocation = await tx.lotAllocation.create({
      data: {
        lotId: lot.id,
        ...(caseId ? { caseId } : {}),
        ...(disbursementId ? { disbursementId } : {}),
        amountMinor: consume,
      },
    });

    allocations.push({
      ...allocation,
      sourceType: isPhysicalCashLot(lot) ? 'CASH' : 'ELECTRONIC',
      receiptCode: lot.receiptCode,
      lotRemainingAfterMinor: newRemaining,
    });
    allocatedMinor += consume;
    remainingNeeded -= consume;
  }

  const poolRemainingAfterMinor = totalAvailable > allocatedMinor ? totalAvailable - allocatedMinor : 0n;

  return {
    allocatedMinor,
    shortfallMinor: remainingNeeded,
    allocations,
    poolRemainingAfterMinor,
    alreadyAllocated: false,
  };
}

export class LotsService {
  async allocateFundsFifo(caseId, amountMinor, earmark = null) {
    const result = await prisma.$transaction(async (tx) =>
      allocateFundsFifoTx(tx, { caseId, amountMinor, earmark, allowShortfall: false })
    );

    logger.info(
      {
        caseId,
        amountMinor: String(amountMinor),
        allocationsCount: result.allocations.length,
        poolRemainingAfterMinor: result.poolRemainingAfterMinor.toString(),
      },
      'FIFO lot allocation completed.'
    );

    return {
      allocatedMinor: result.allocatedMinor,
      allocations: result.allocations,
      poolRemainingAfterMinor: result.poolRemainingAfterMinor,
    };
  }

  async getPoolBalanceSummary(database = prisma) {
    const lots =
      typeof database?.donationLot?.findMany === 'function'
        ? await database.donationLot.findMany({
            where: { currency: 'KES', channel: { not: 'IN_KIND' } },
            select: {
              id: true,
              receiptCode: true,
              channel: true,
              totalAmountMinor: true,
              remainingAmountMinor: true,
              isExhausted: true,
            },
          })
        : [];

    let electronicInflow = 0n;
    let electronicRemaining = 0n;
    let electronicLots = 0;
    let cashInflow = 0n;
    let cashRemaining = 0n;
    let cashLots = 0;

    for (const lot of lots) {
      const total = BigInt(lot.totalAmountMinor ?? 0);
      const remaining = BigInt(lot.remainingAmountMinor ?? 0);
      if (isPhysicalCashLot(lot)) {
        cashInflow += total;
        cashRemaining += remaining;
        cashLots += 1;
      } else {
        electronicInflow += total;
        electronicRemaining += remaining;
        electronicLots += 1;
      }
    }

    // Also include confirmed physical cash sitting at clerk desk awaiting bank deposit match
    let cashOnHandMinor = 0n;
    let cashOnHandReceipts = 0;
    if (typeof database?.physicalDonation?.findMany === 'function') {
      const undeposited = await database.physicalDonation.findMany({
        where: {
          kind: { in: ['CASH', 'MIXED'] },
          status: { in: ['CONFIRMED', 'DEPOSIT_PENDING', 'ACCEPTED'] },
        },
        select: {
          id: true,
          lines: {
            where: { lineType: 'CASH' },
            select: { declaredValue: true, quantity: true },
          },
          cashDeposits: {
            where: { status: 'MATCHED' },
            select: { id: true },
          },
        },
      });
      for (const donation of undeposited) {
        if ((donation.cashDeposits?.length ?? 0) > 0) continue;
        let receiptCashMinor = 0n;
        for (const line of donation.lines ?? []) {
          const val = Number(line.declaredValue ?? 0);
          const qty = Number(line.quantity ?? 1);
          if (Number.isFinite(val) && val > 0 && qty > 0) {
            receiptCashMinor += BigInt(Math.round(val * qty * 100));
          }
        }
        if (receiptCashMinor > 0n) {
          cashOnHandMinor += receiptCashMinor;
          cashOnHandReceipts += 1;
        }
      }
    }

    const combinedInflow = electronicInflow + cashInflow;
    const combinedRemaining = electronicRemaining + cashRemaining;
    const combinedDisbursed = combinedInflow - combinedRemaining;

    return {
      currency: 'KES',
      electronic: {
        inflowMinor: electronicInflow.toString(),
        disbursedMinor: (electronicInflow - electronicRemaining).toString(),
        remainingMinor: electronicRemaining.toString(),
        lotCount: electronicLots,
      },
      cashDeposited: {
        inflowMinor: cashInflow.toString(),
        disbursedMinor: (cashInflow - cashRemaining).toString(),
        remainingMinor: cashRemaining.toString(),
        lotCount: cashLots,
      },
      cashPendingDeposit: {
        amountMinor: cashOnHandMinor.toString(),
        receiptCount: cashOnHandReceipts,
      },
      combined: {
        inflowMinor: combinedInflow.toString(),
        disbursedMinor: combinedDisbursed.toString(),
        remainingMinor: combinedRemaining.toString(),
        totalRemainingIncludingCashOnHandMinor: (combinedRemaining + cashOnHandMinor).toString(),
      },
    };
  }

  async checkPoolDrift() {
    const lots = await prisma.donationLot.findMany({
      where: { currency: 'KES', channel: { not: 'IN_KIND' } },
      select: { totalAmountMinor: true, remainingAmountMinor: true },
    });

    const totalInflow = lots.reduce((sum, l) => sum + BigInt(l.totalAmountMinor), 0n);
    const totalRemaining = lots.reduce((sum, l) => sum + BigInt(l.remainingAmountMinor), 0n);

    const allocations = await prisma.lotAllocation.findMany({
      where: { lot: { currency: 'KES', channel: { not: 'IN_KIND' } } },
      select: { amountMinor: true },
    });
    const totalAllocated = allocations.reduce((sum, a) => sum + BigInt(a.amountMinor), 0n);

    const expectedRemaining = totalInflow - totalAllocated;
    const driftMinor = totalRemaining - expectedRemaining;
    const isBalanced = driftMinor === 0n;

    if (!isBalanced) {
      logger.error(
        {
          totalInflow: totalInflow.toString(),
          totalAllocated: totalAllocated.toString(),
          totalRemaining: totalRemaining.toString(),
          driftMinor: driftMinor.toString(),
        },
        'CRITICAL: Pool balance drift detected (Rule R16).'
      );

      await prisma.forensicAlert.create({
        data: {
          ruleId: 'R16',
          severity: 'CRITICAL',
          riskScore: 100,
          description: `Pool balance drift: remaining (${totalRemaining}) does not match inflow (${totalInflow}) minus outflow (${totalAllocated}). Drift: ${driftMinor}.`,
          entityType: 'LOT_POOL',
          status: 'OPEN',
        },
      });
    }

    return {
      isBalanced,
      totalInflow,
      totalAllocated,
      totalRemaining,
      driftMinor,
    };
  }
}

export const lotsService = new LotsService();
export default lotsService;
