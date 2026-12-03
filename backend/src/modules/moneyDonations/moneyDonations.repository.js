import { prisma } from '@charitychain/database';
import { DonationStateError } from './moneyDonations.errors.js';

const includeDetails = {
  donorProfile: true,
  allocations: { orderBy: { createdAt: 'asc' } },
  receipt: true
};

export function createMoneyDonationsRepository(database = prisma) {
  return {
    findDonorProfile(userId) {
      return database.donorProfile.findUnique({
        where: { userId },
        include: { user: { select: { name: true, email: true } } }
      });
    },
    create(data) {
      return database.moneyDonation.create({ data, include: includeDetails });
    },
    findById(id) {
      return database.moneyDonation.findUnique({ where: { id }, include: includeDetails });
    },
    findByTrackingId(trackingId) {
      return database.moneyDonation.findUnique({ where: { trackingId }, include: includeDetails });
    },
    findByIdempotency(donorProfileId, idempotencyKey) {
      return database.moneyDonation.findUnique({
        where: { donorProfileId_idempotencyKey: { donorProfileId, idempotencyKey } },
        include: includeDetails
      });
    },
    async listForDonor(donorProfileId, { page, pageSize, status }) {
      const where = { donorProfileId, ...(status ? { status } : {}) };
      const [items, total] = await database.$transaction([
        database.moneyDonation.findMany({
          where,
          include: includeDetails,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize
        }),
        database.moneyDonation.count({ where })
      ]);
      return { items, total, page, pageSize };
    },
    listAllForDonor(donorProfileId, { status, take = 500 } = {}) {
      const where = { donorProfileId, ...(status ? { status } : {}) };
      return database.moneyDonation.findMany({
        where,
        include: includeDetails,
        orderBy: { createdAt: 'desc' },
        take
      });
    },
    replaceTrackingSecretHash(id, trackingSecretHash) {
      return database.moneyDonation.update({
        where: { id },
        data: { trackingSecretHash },
        select: { id: true }
      });
    },
    async transition(id, currentStatus, nextStatus, data = {}) {
      const result = await database.moneyDonation.updateMany({
        where: { id, status: currentStatus },
        data: { ...data, status: nextStatus }
      });
      if (result.count !== 1) throw new DonationStateError('Donation state changed concurrently.');
      return database.moneyDonation.findUniqueOrThrow({ where: { id }, include: includeDetails });
    },
    createAllocation(data) {
      return database.donationAllocation.create({ data });
    },
    findAllocation(donationId, allocationType, targetReference) {
      return database.donationAllocation.findFirst({
        where: { donationId, allocationType, targetReference }
      });
    },
    reverseAllocations(donationId) {
      return database.donationAllocation.updateMany({
        where: { donationId, status: { not: 'REVERSED' } },
        data: { status: 'REVERSED' }
      });
    },
    allocationTotal(donationId) {
      return database.donationAllocation.aggregate({
        where: { donationId, status: { not: 'REVERSED' } },
        _sum: { amount: true }
      });
    },
    createReceipt(data) {
      return database.donationReceipt.upsert({
        where: { donationId: data.donationId },
        update: {},
        create: data
      });
    },
    voidReceipt(donationId, voidedAt = new Date()) {
      return database.donationReceipt.updateMany({ where: { donationId }, data: { voidedAt } });
    },
    async syncPoolLot({ receiptCode, sourceRefHash, donorRef, totalAmountMinor, channel, recordedAt }) {
      if (!database.donationLot || !database.outboxEvent) return null;
      const existing = await database.donationLot.findFirst({ where: { receiptCode } });
      if (existing) return existing;

      const lotChannel = channel === 'BANK' ? 'BANK' : 'MPESA';
      return database.$transaction(async (tx) => {
        const lot = await tx.donationLot.create({
          data: {
            receiptCode,
            sourceRefHash,
            donorRef,
            totalAmountMinor,
            remainingAmountMinor: totalAmountMinor,
            currency: 'KES',
            channel: lotChannel
          }
        });
        await tx.outboxEvent.create({
          data: {
            eventName: 'donation.recorded',
            aggregateType: 'DONATION',
            aggregateId: lot.id,
            idempotencyKey: `donation-recorded-${lot.id}`,
            payload: {
              lotId: lot.id,
              receiptCode: lot.receiptCode,
              sourceRefHash: lot.sourceRefHash,
              donorRef: lot.donorRef,
              amountMinor: lot.totalAmountMinor.toString(),
              currency: 'KES',
              channel: lotChannel === 'BANK' ? 1 : 0,
              recordedAt: recordedAt ?? Math.floor(Date.now() / 1000)
            }
          }
        });
        return lot;
      });
    },
    async removeUnallocatedPoolLot(receiptCode) {
      if (!database.donationLot || !receiptCode) return;
      const lot = await database.donationLot.findFirst({ where: { receiptCode } });
      if (!lot || lot.remainingAmountMinor !== lot.totalAmountMinor) return;
      await database.outboxEvent.deleteMany({ where: { aggregateId: lot.id } });
      await database.donationLot.delete({ where: { id: lot.id } });
    }
  };
}

export const moneyDonationsRepository = createMoneyDonationsRepository();
