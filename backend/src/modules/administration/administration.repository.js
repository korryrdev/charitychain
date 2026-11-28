import { prisma } from '@charitychain/database';

export function createAdministrationRepository(database = prisma) {
  return {
    async overview() {
      const [
        users,
        students,
        applications,
        disbursements,
        collections,
        auditEvents,
        anomalies,
        openForensicAlerts,
        inventory,
        money,
        physical,
        malkiaCases,
        donationLots,
        pendingBankDeposits,
      ] = await database.$transaction([
        database.user.count(),
        database.student.count({ where: { academicStatus: 'ACTIVE' } }),
        database.assistanceApplication.count(),
        database.disbursement.count(),
        database.goodsCollection.count(),
        database.auditEvent.count(),
        database.forensicAnomaly.count({ where: { status: { not: 'RESOLVED' } } }),
        database.forensicAlert.count({ where: { status: { in: ['OPEN', 'INVESTIGATING'] } } }),
        database.inventoryBatch.aggregate({ _sum: { availableQuantity: true } }),
        database.moneyDonation.aggregate({
          where: { status: { in: ['CONFIRMED', 'RECONCILED'] } },
          _sum: { amount: true },
          _count: true,
        }),
        database.physicalDonation.count({
          where: { status: { in: ['CONFIRMED', 'ACCEPTED', 'RECONCILED'] } },
        }),
        database.malkiaCase.count(),
        database.donationLot.count(),
        database.bankDeposit.count({ where: { status: 'PENDING_VERIFICATION' } }),
      ]);

      return {
        users,
        activeStudents: students,
        applications,
        disbursements,
        goodsCollections: collections,
        auditEvents,
        openAnomalies: anomalies + openForensicAlerts,
        availableInventoryUnits: inventory._sum.availableQuantity ?? 0,
        confirmedMoneyDonations: money._count,
        confirmedMoneyValue: money._sum.amount?.toString() ?? '0',
        verifiedPhysicalDonations: physical,
        malkiaCases,
        donationLots,
        pendingBankDeposits,
      };
    },
  };
}

export const administrationRepository = createAdministrationRepository();
