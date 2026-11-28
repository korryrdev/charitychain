import { describe, expect, it, vi } from 'vitest';
import { createDonorPortalService } from '../../src/modules/donors/donorPortal.service.js';

describe('donorPortalService.getDashboard', () => {
  it('returns money/goods contribution totals, active tracking counts, verified receipts, and matched portal lots', async () => {
    const mockDb = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'user-1',
          name: 'Aldo Kipyegon',
          email: 'aldo@example.com',
          donorProfile: {
            id: 'profile-1',
            publicAlias: 'Aldo K.',
            displayNameMode: 'ALIAS',
            publicListed: false,
            showContributionTotal: false,
            showRecognitionTier: true,
            recognitionTier: 'SILVER',
            moneyContribution: { toString: () => '2500.00' },
            goodsContribution: { toString: () => '500.00' },
            totalContribution: { toString: () => '3000.00' }
          }
        })
      },
      moneyDonation: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'don-1',
            status: 'RECONCILED',
            trackingId: 'TRK-1',
            providerReceipt: 'MPE123',
            receipt: { receiptNumber: 'MRC-C18CC465' }
          },
          {
            id: 'don-2',
            status: 'PAYMENT_REQUESTED',
            trackingId: 'TRK-2',
            providerReceipt: null,
            receipt: null
          }
        ])
      },
      donationLot: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'lot-1',
            receiptCode: 'MRC-C18CC465',
            channel: 'MPESA',
            currency: 'KES',
            totalAmountMinor: 250000n,
            remainingAmountMinor: 100000n,
            isExhausted: false,
            earmark: null,
            createdAt: new Date('2026-11-28T09:00:00Z'),
            allocations: [
              {
                id: 'alloc-1',
                amountMinor: 150000n,
                allocatedAt: new Date('2026-11-28T10:00:00Z'),
                case: {
                  id: 'case-1',
                  caseNumber: 'C-0142',
                  needCategory: 'TUITION',
                  state: 'DISBURSED',
                  justification: 'Semester tuition balance'
                }
              }
            ]
          }
        ])
      },
      donorBadgeAward: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'badge-1',
            tier: 'BRONZE',
            academicYear: '2025/2026',
            awardedAt: new Date('2026-11-28T10:00:00Z')
          }
        ])
      },
      forensicRuleConfig: {
        findUnique: vi.fn().mockResolvedValue(null)
      },
      donorPreferenceEvent: {
        findFirst: vi.fn().mockResolvedValue(null)
      }
    };

    const service = createDonorPortalService({ database: mockDb });
    const dashboard = await service.getDashboard('user-1');

    expect(dashboard.profile.moneyContribution).toBe('2500.00');
    expect(dashboard.profile.goodsContribution).toBe('500.00');
    expect(dashboard.profile.totalContribution).toBe('3000.00');
    expect(dashboard.summary.activeTrackingCount).toBe(1);
    expect(dashboard.summary.verifiedReceiptsCount).toBe(1);
    expect(dashboard.summary.casesSupportedCount).toBe(1);
    expect(dashboard.summary.totalAllocatedMinor).toBe('150000');
    expect(mockDb.donationLot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            {
              receiptCode: {
                in: expect.arrayContaining(['MRC-C18CC465', 'MPE123', 'TRK-1', 'TRK-2'])
              }
            }
          ])
        })
      })
    );
  });
});
