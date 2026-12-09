'use strict';

import { prisma } from '@charitychain/database';
export function createTransparencyRepository(database = prisma) {
  return {
    dashboardData() {
      return Promise.all([
        database.moneyDonation.aggregate({ where: { status: { in: ['CONFIRMED', 'RECONCILED'] } }, _sum: { amount: true }, _count: { id: true } }),
        database.disbursement.aggregate({ where: { status: 'SUCCEEDED' }, _sum: { amount: true }, _count: { id: true } }),
        database.inventoryBatch.findMany({ where: { status: 'AVAILABLE' }, select: { availableQuantity: true, item: { select: { category: { select: { name: true } } } } } }),
        database.donorProfile.findMany({ where: { publicListed: true }, take: 100, orderBy: { totalContribution: 'desc' }, select: { publicAlias: true, displayNameMode: true, showContributionTotal: true, showRecognitionTier: true, totalContribution: true, recognitionTier: true, user: { select: { name: true } } } }),
        database.auditEvent.groupBy({ by: ['action', 'outcome'], _count: { id: true }, orderBy: { _count: { id: 'desc' } }, take: 25 }),
        database.moneyDonation.findMany({
          where: { status: { in: ['CONFIRMED', 'RECONCILED'] } },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            amount: true,
            currency: true,
            channel: true,
            status: true,
            confirmedAt: true,
            createdAt: true,
            donorProfile: {
              select: {
                publicAlias: true,
                displayNameMode: true,
                publicListed: true,
                showRecognitionTier: true,
                recognitionTier: true,
                user: { select: { name: true } }
              }
            }
          }
        }),
        database.physicalDonation.findMany({
          where: { status: { in: ['CONFIRMED', 'ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED', 'RECONCILED'] } },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            kind: true,
            status: true,
            confirmedAt: true,
            createdAt: true,
            lines: {
              select: {
                lineType: true,
                itemName: true,
                quantity: true,
                unit: true,
                declaredValue: true
              }
            },
            donorProfile: {
              select: {
                publicAlias: true,
                displayNameMode: true,
                publicListed: true,
                showRecognitionTier: true,
                recognitionTier: true,
                user: { select: { name: true } }
              }
            }
          }
        })
      ]).then(([donations, disbursements, inventory, recognition, audit, recentMoneyDonations, recentPhysicalDonations]) => ({
        donations,
        disbursements,
        inventory,
        recognition,
        audit,
        recentMoneyDonations,
        recentPhysicalDonations
      }));
    }
  };
}
export const transparencyRepository = createTransparencyRepository();
