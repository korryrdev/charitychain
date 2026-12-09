import { describe, expect, it } from 'vitest';
import { createAdministrationService } from '../../src/modules/administration/administration.service.js';

describe('administration activityLedger', () => {
  it('computes money flows, student disbursements, live store stock, goods issued out, and donor totals accurately', async () => {
    const repository = {
      activityLedgerData: async () => ({
        moneyDonations: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            donorProfileId: 'donor-1',
            amount: '500.00',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'UNRESTRICTED',
            status: 'RECONCILED',
            trackingId: 'MAL-AAA',
            providerReceipt: 'QWE12345',
            failureReason: null,
            confirmedAt: new Date('2026-12-09T08:00:00Z'),
            reconciledAt: new Date('2026-12-09T08:01:00Z'),
            createdAt: new Date('2026-12-09T07:59:00Z'),
            donorProfile: {
              publicAlias: 'Radiant-Weaver-7761',
              displayNameMode: 'ALIAS',
              user: { name: 'Aldo Kipyegon', email: 'aldo@example.test' },
            },
          },
          {
            id: '22222222-2222-4222-8222-222222222222',
            donorProfileId: 'donor-2',
            amount: '250.00',
            currency: 'KES',
            channel: 'MPESA_STK',
            purpose: 'UNRESTRICTED',
            status: 'FAILED',
            trackingId: 'MAL-BBB',
            providerReceipt: null,
            failureReason: 'Cancelled by user',
            confirmedAt: null,
            reconciledAt: null,
            createdAt: new Date('2026-12-09T07:50:00Z'),
            donorProfile: {
              publicAlias: 'Wise-Flame-5301',
              displayNameMode: 'ALIAS',
              user: { name: 'Dorothy Bundi', email: 'dorothy@example.test' },
            },
          },
        ],
        physicalDonations: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            donorProfileId: 'donor-1',
            donorName: 'Aldo Kipyegon',
            kind: 'GOODS',
            status: 'ACCEPTED',
            confirmedAt: new Date('2026-12-09T09:00:00Z'),
            inspectedAt: new Date('2026-12-09T09:00:00Z'),
            createdAt: new Date('2026-12-09T08:55:00Z'),
            clerk: { name: 'Clerk Korryr' },
            donorProfile: {
              publicAlias: 'Radiant-Weaver-7761',
              displayNameMode: 'ALIAS',
              user: { name: 'Aldo Kipyegon', email: 'aldo@example.test' },
            },
            lines: [
              {
                id: 'line-1',
                lineType: 'GOODS',
                itemName: 'Maize flour',
                quantity: 5,
                acceptedQuantity: 5,
                unit: 'packet',
                declaredValue: null,
                inspectionStatus: 'ACCEPTED',
              },
            ],
          },
        ],
        disbursements: [
          {
            id: '44444444-4444-4444-8444-444444444444',
            type: 'UPKEEP',
            status: 'SUCCEEDED',
            amount: '200.00',
            currency: 'KES',
            destination: '254712345678',
            destinationReference: 'CT206/204483/24',
            provider: 'MPESA',
            providerTransactionId: 'TX-9988',
            failureMessage: null,
            initiatedAt: new Date('2026-12-09T09:30:00Z'),
            completedAt: new Date('2026-12-09T09:31:00Z'),
            createdAt: new Date('2026-12-09T09:30:00Z'),
            application: {
              id: 'app-1',
              reference: 'APP-2026-001',
              type: 'UPKEEP',
              studentId: 'student-1',
              student: { fullName: 'Jane Wanjiku', registrationNumber: 'CT206/204483/24', programme: 'BSc CS' },
              semester: { code: '2026-2027-S1', name: 'Semester 1' },
            },
          },
        ],
        applications: [
          {
            id: 'app-1',
            reference: 'APP-2026-001',
            studentId: 'student-1',
            type: 'UPKEEP',
            requestedAmount: '200.00',
            currency: 'KES',
            reason: 'Monthly upkeep support',
            status: 'FUNDED',
            submittedAt: new Date('2026-12-09T09:10:00Z'),
            createdAt: new Date('2026-12-09T09:10:00Z'),
            student: { fullName: 'Jane Wanjiku', registrationNumber: 'CT206/204483/24', programme: 'BSc CS' },
            semester: { code: '2026-2027-S1', name: 'Semester 1' },
            disbursement: { id: '44444444-4444-4444-8444-444444444444', status: 'SUCCEEDED', amount: '200.00', completedAt: new Date('2026-12-09T09:31:00Z') },
          },
        ],
        inventoryBatches: [
          {
            id: 'batch-1',
            batchNumber: 'B-33333333-1',
            itemId: 'item-maize',
            receivedQuantity: 5,
            availableQuantity: 3,
            reservedQuantity: 0,
            issuedQuantity: 2,
            damagedQuantity: 0,
            status: 'AVAILABLE',
            expiresAt: null,
            receivedAt: new Date('2026-12-09T09:00:00Z'),
            item: {
              id: 'item-maize',
              sku: 'ITEM-MAIZE',
              name: 'Maize flour',
              unit: 'packet',
              category: { code: 'FOOD_DRINK', name: 'Food & drinks' },
            },
            location: { code: 'MAIN', name: 'Main store' },
            sourcePhysicalDonationLine: {
              donation: { id: '33333333-3333-4333-8333-333333333333', donorName: 'Aldo Kipyegon' },
            },
          },
        ],
        goodsCollections: [
          {
            id: 'col-1',
            reference: 'COL-2026-001',
            studentId: 'student-1',
            status: 'RELEASED',
            reservedAt: new Date('2026-12-09T09:40:00Z'),
            confirmedAt: new Date('2026-12-09T09:42:00Z'),
            releasedAt: new Date('2026-12-09T09:45:00Z'),
            createdAt: new Date('2026-12-09T09:40:00Z'),
            student: { fullName: 'Jane Wanjiku', registrationNumber: 'CT206/204483/24', programme: 'BSc CS' },
            semester: { code: '2026-2027-S1', name: 'Semester 1' },
            clerk: { name: 'Clerk Korryr' },
            releasedBy: { name: 'Clerk Korryr' },
            lines: [
              {
                id: 'col-line-1',
                categoryCode: 'FOOD_DRINK',
                itemName: 'Maize flour',
                unit: 'packet',
                quantity: 2,
                batch: { batchNumber: 'B-33333333-1' },
              },
            ],
          },
        ],
        stockMovements: [
          {
            id: 'mov-1',
            type: 'ISSUE',
            quantity: 2,
            availableAfter: 3,
            reservedAfter: 0,
            referenceType: 'RESERVATION',
            referenceId: 'res-1',
            reason: 'Issued to Jane Wanjiku',
            createdAt: new Date('2026-12-09T09:45:00Z'),
            batch: {
              batchNumber: 'B-33333333-1',
              item: { name: 'Maize flour', unit: 'packet' },
              location: { name: 'Main store' },
            },
          },
        ],
      }),
    };

    const service = createAdministrationService(repository);
    const ledger = await service.activityLedger();

    expect(ledger.summary).toMatchObject({
      totalMoneyReceived: 500,
      confirmedMoneyCount: 1,
      failedMoneyCount: 1,
      uniqueMoneyDonors: 1,
      totalFundsDisbursed: 200,
      succeededDisbursementCount: 1,
      studentsFundedCount: 1,
      netPoolBalance: 300,
      storeAvailableUnits: 3,
      storeIssuedUnits: 2,
      storeReceivedUnits: 5,
      goodsDonationsConfirmedCount: 1,
      goodsIssuedCollectionsCount: 1,
      studentsIssuedGoodsCount: 1,
    });

    expect(ledger.donorSummaries).toHaveLength(1);
    expect(ledger.donorSummaries[0]).toMatchObject({
      donorName: 'Aldo Kipyegon',
      confirmedMoneyTotal: 500,
      confirmedGoodsDonations: 1,
      confirmedGoodsUnits: 5,
    });
    expect(ledger.moneyOut.disbursements[0]).toMatchObject({
      studentName: 'Jane Wanjiku',
      registrationNumber: 'CT206/204483/24',
      amount: 200,
    });
    expect(ledger.storeStock.byItem[0]).toMatchObject({
      itemName: 'Maize flour',
      availableQuantity: 3,
      issuedQuantity: 2,
    });
    expect(ledger.goodsOut[0]).toMatchObject({
      studentName: 'Jane Wanjiku',
      itemsSummary: '2 packet Maize flour',
      status: 'RELEASED',
    });
    expect(ledger.timeline.length).toBe(6);
  });
});
