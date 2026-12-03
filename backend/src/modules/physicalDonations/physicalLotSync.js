import { Prisma } from '@prisma/client';
import { computeDonorRef, computeSourceRefHash } from '../../security/donorReference.js';

/**
 * Syncs accepted goods and/or matched cash deposits for a PhysicalDonation into
 * DonationLot + OutboxEvent('donation.recorded') so the blockchain outbox relayer
 * can anchor them on-chain when enabled.
 */
export async function syncPhysicalDonationLots(repository, { donation, lines = null, cashDeposit = null } = {}) {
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
        channel: 'BANK',
        recordedAt: cashDeposit.matchedAt
          ? Math.floor(new Date(cashDeposit.matchedAt).getTime() / 1000)
          : undefined
      });
    }
  }

  const goodsLines = lines ?? donation.lines ?? [];
  const goodsTotal = goodsLines
    .filter((line) => !line.lineType || line.lineType === 'GOODS')
    .filter((line) => (line.acceptedQuantity ?? 0) > 0)
    .reduce(
      (sum, line) => sum.plus(new Prisma.Decimal(line.approvedUnitValue ?? 0).times(line.acceptedQuantity ?? 0)),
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
  }
}
