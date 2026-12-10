import { Prisma } from '@prisma/client';
import { prisma as defaultDatabase } from '@charitychain/database';
import { computeDonorRef, computeSourceRefHash } from '../../security/donorReference.js';

/**
 * Syncs accepted goods and/or matched cash deposits for a PhysicalDonation into
 * DonationLot + OutboxEvent('donation.recorded') so the blockchain outbox relayer
 * can anchor them on-chain when enabled.
 */
export async function syncPhysicalDonationLots(
  repository,
  { donation, lines = null, cashDeposit = null } = {}
) {
  if (!donation || typeof repository?.syncPoolLot !== 'function') return;

  const short = donation.id.replace(/-/g, '').slice(0, 12).toUpperCase();
  const donorIdentity = donation.donorProfile?.userId ?? donation.donorPhoneHash ?? donation.id;
  const donorRef = computeDonorRef(donorIdentity, 'bank');

  if (cashDeposit) {
    const cashAmount = new Prisma.Decimal(cashDeposit.amount ?? 0);
    if (cashAmount.gt(0)) {
      await repository.syncPoolLot({
        receiptCode: donation.kind === 'MIXED' ? `PHY-${short}-CASH` : `PHY-${short}`,
        sourceRefHash: computeSourceRefHash(cashDeposit.depositReference),
        donorRef,
        totalAmountMinor: BigInt(cashAmount.mul(100).toFixed(0)),
        currency: 'KES',
        channel: 'CASH',
        recordedAt: cashDeposit.matchedAt
          ? Math.floor(new Date(cashDeposit.matchedAt).getTime() / 1000)
          : undefined
      });
    }
  }

  const goodsLines = (lines ?? donation.lines ?? []).filter(
    (line) => !line.lineType || line.lineType === 'GOODS'
  );
  const acceptedGoods = goodsLines.filter((line) => Number(line.acceptedQuantity ?? line.quantity ?? 0) > 0);
  const goodsTotal = acceptedGoods.reduce(
    (sum, line) =>
      sum.plus(new Prisma.Decimal(line.approvedUnitValue ?? 0).times(line.acceptedQuantity ?? 0)),
    new Prisma.Decimal(0)
  );

  if (goodsTotal.gt(0)) {
    const receiptCode = donation.kind === 'MIXED' ? `PHY-${short}-GOODS` : `PHY-${short}`;
    const timestamp = donation.finalizedAt ?? donation.inspectedAt;
    await repository.syncPoolLot({
      receiptCode,
      sourceRefHash: computeSourceRefHash(donation.id),
      donorRef,
      totalAmountMinor: BigInt(goodsTotal.mul(100).toFixed(0)),
      currency: 'KES',
      channel: 'IN_KIND',
      recordedAt: timestamp ? Math.floor(new Date(timestamp).getTime() / 1000) : undefined
    });
  } else if (acceptedGoods.length > 0) {
    // Unit-tracked physical goods confirmed directly into stock without a KES valuation
    const totalUnits = acceptedGoods.reduce(
      (sum, line) => sum + Math.max(0, Math.round(Number(line.acceptedQuantity ?? line.quantity ?? 0))),
      0
    );
    if (totalUnits > 0) {
      const receiptCode = donation.kind === 'MIXED' ? `PHY-${short}-GOODS` : `PHY-${short}`;
      const timestamp = donation.finalizedAt ?? donation.inspectedAt ?? donation.confirmedAt;
      await repository.syncPoolLot({
        receiptCode,
        sourceRefHash: computeSourceRefHash(donation.id),
        donorRef,
        totalAmountMinor: BigInt(totalUnits),
        currency: 'ITM',
        channel: 'IN_KIND',
        recordedAt: timestamp ? Math.floor(new Date(timestamp).getTime() / 1000) : undefined
      });
    }
  }
}

/**
 * Anchors confirmed physical cash-in-hand at the clerk desk immediately on EvidenceRegistry
 * (before the bank deposit slip is even matched) so physical cash cannot disappear off-ledger.
 */
export async function emitPhysicalCashDeskReceipt(
  donation,
  { database = defaultDatabase } = {}
) {
  if (!donation || typeof database?.outboxEvent?.upsert !== 'function') return null;
  const cashLines = (donation.lines ?? []).filter((line) => line.lineType === 'CASH');
  if (cashLines.length === 0) return null;

  const cashTotal = cashLines.reduce(
    (sum, line) =>
      sum.plus(new Prisma.Decimal(line.declaredValue ?? 0).times(line.quantity ?? 1)),
    new Prisma.Decimal(0)
  );
  if (cashTotal.lte(0)) return null;

  const amountMinor = BigInt(cashTotal.mul(100).toFixed(0));
  const short = donation.id.replace(/-/g, '').slice(0, 12).toUpperCase();
  const receiptCode = `PHY-${short}-CASH`;

  return database.outboxEvent.upsert({
    where: { idempotencyKey: `physical-cash-received-${donation.id}` },
    update: {},
    create: {
      eventName: 'physical_cash.received',
      aggregateType: 'PHYSICAL_DONATION',
      aggregateId: donation.id,
      idempotencyKey: `physical-cash-received-${donation.id}`,
      payload: {
        physicalDonationId: donation.id,
        receiptCode,
        amountMinor: amountMinor.toString(),
        currency: 'KES',
        channel: 'CASH',
        stage: 'AWAITING_BANK_DEPOSIT',
        confirmedAt: (donation.confirmedAt ?? new Date()).toISOString()
      }
    }
  });
}
