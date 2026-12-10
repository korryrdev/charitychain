import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { encryptString } from '../../src/security/encryption.js';
import { buildClerkReportExport } from '../../src/modules/clerkOverview/clerkReportExport.service.js';
import { createPhysicalDeclarationsService } from '../../src/modules/physicalDeclarations/physicalDeclarations.service.js';

describe('buildClerkReportExport', () => {
  it('generates PDF and CSV exports for all four clerk report types', () => {
    const cases = [
      {
        reportType: 'intake',
        data: [
          {
            id: 'phy-12345678',
            donorName: 'Amina Wanjiru',
            kind: 'GOODS',
            status: 'CONFIRMED',
            createdAt: '2026-12-10T08:00:00.000Z',
            clerk: { name: 'Desk Clerk' },
            lines: [{ lineType: 'GOODS', itemName: 'Bar soap', quantity: 6, unit: 'bar' }],
          },
        ],
        csvSnippet: 'Amina Wanjiru',
      },
      {
        reportType: 'declarations',
        data: [
          {
            id: 'dec-1',
            referenceCode: 'DEC-ABC234',
            donorName: 'Amina Wanjiru',
            kind: 'GOODS',
            status: 'REJECTED',
            rejectionReason: 'Brought 4 instead of 6.',
            rejectedBy: { name: 'Desk Clerk' },
            createdAt: '2026-12-10T07:00:00.000Z',
            rejectedAt: '2026-12-10T07:30:00.000Z',
            lines: [{ lineType: 'GOODS', itemName: 'Bar soap', quantity: 6, unit: 'bar' }],
          },
        ],
        csvSnippet: 'DEC-ABC234',
      },
      {
        reportType: 'inventory',
        data: [
          {
            id: 'batch-1',
            batchCode: 'B-001',
            status: 'AVAILABLE',
            receivedQuantity: 30,
            availableQuantity: 24,
            reservedQuantity: 2,
            issuedQuantity: 4,
            expiresAt: '2027-01-15T00:00:00.000Z',
            item: { name: 'Bar soap', category: { name: 'Hygiene' } },
          },
        ],
        csvSnippet: 'B-001',
      },
      {
        reportType: 'collections',
        data: [
          {
            id: 'col-1',
            reference: 'COL-001',
            status: 'RELEASED',
            createdAt: '2026-12-10T09:00:00.000Z',
            releasedAt: '2026-12-10T10:00:00.000Z',
            student: { fullName: 'Adero Student', registrationNumber: 'CT206/119962/24' },
            lines: [{ quantity: 2, item: { name: 'Bar soap', unit: 'bar' } }],
          },
        ],
        csvSnippet: 'Adero Student',
      },
    ];

    for (const entry of cases) {
      const pdf = buildClerkReportExport({
        reportType: entry.reportType,
        format: 'pdf',
        actorName: 'Desk Clerk',
        data: entry.data,
      });
      expect(pdf.contentType).toBe('application/pdf');
      expect(pdf.filename).toMatch(new RegExp(`^charitychain-clerk-${entry.reportType}-report-.*\\.pdf$`));
      expect(pdf.buffer.subarray(0, 8).toString('utf8')).toBe('%PDF-1.4');

      const csv = buildClerkReportExport({
        reportType: entry.reportType,
        format: 'csv',
        actorName: 'Desk Clerk',
        data: entry.data,
      });
      expect(csv.contentType).toBe('text/csv; charset=utf-8');
      expect(csv.filename).toMatch(new RegExp(`^charitychain-clerk-${entry.reportType}-report-.*\\.csv$`));
      expect(csv.buffer.toString('utf8')).toContain(entry.csvSnippet);
    }
  });

  it('rejects unsupported report types or formats', () => {
    expect(() =>
      buildClerkReportExport({ reportType: 'unknown', format: 'pdf', actorName: 'Desk Clerk', data: [] })
    ).toThrow(/Invalid clerk report type/);
    expect(() =>
      buildClerkReportExport({ reportType: 'intake', format: 'xlsx', actorName: 'Desk Clerk', data: [] })
    ).toThrow(/Invalid export format/);
  });
});

describe('createPhysicalDeclarationsService strict verify & reject', () => {
  const clerkAuth = {
    user: { id: 'clerk-1', name: 'Desk Clerk', email: 'clerk@example.test' },
    permissions: [PERMISSIONS.PHYSICAL_DONATION_RECORD],
  };

  const makeRow = () => ({
    id: 'dec-1',
    referenceCode: 'DEC-ABC234',
    donorUserId: 'donor-1',
    donorName: 'Amina Wanjiru',
    donorPhoneEncrypted: encryptString('254712345678'),
    donorPhoneLast4: '5678',
    kind: 'GOODS',
    lines: [{ lineType: 'GOODS', itemId: 'item-1', itemName: 'Bar soap', quantity: 6, unit: 'bar' }],
    status: 'OPEN',
    expiresAt: new Date(Date.now() + 86_400_000),
    createdAt: new Date('2026-12-10T08:00:00.000Z'),
  });

  it('rejects verify attempts that alter donor-declared items or quantities with 422', async () => {
    const row = makeRow();
    const updateMany = vi.fn();
    const transaction = {
      physicalDonationDeclaration: {
        findUnique: vi.fn().mockResolvedValue(row),
        updateMany,
      },
      donorProfile: { findUnique: vi.fn() },
    };
    const database = { $transaction: vi.fn(async (fn) => fn(transaction)) };
    const service = createPhysicalDeclarationsService({
      database,
      audit: { recordFromContext: vi.fn() },
    });

    await expect(
      service.verify(
        clerkAuth,
        'dec-1',
        { kind: 'GOODS', lines: [{ lineType: 'GOODS', itemName: 'Bar soap', quantity: 4, unit: 'bar' }] },
        { actorId: 'clerk-1' }
      )
    ).rejects.toMatchObject({ statusCode: 422 });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('verifies strictly from donor-declared lines when input is empty', async () => {
    const row = makeRow();
    const createdPhysical = {
      id: 'phy-1',
      donorName: 'Amina Wanjiru',
      donorPhoneLast4: '5678',
      kind: 'GOODS',
      status: 'DRAFT',
      clerkUserId: 'clerk-1',
      createdAt: new Date('2026-12-10T09:00:00.000Z'),
      lines: [{ id: 'l-1', lineType: 'GOODS', itemName: 'Bar soap', quantity: 6, unit: 'bar', declaredValue: null }],
      cashDeposits: [],
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const createDonation = vi.fn().mockResolvedValue(createdPhysical);
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const transaction = {
      physicalDonationDeclaration: {
        findUnique: vi.fn().mockResolvedValue(row),
        updateMany,
      },
      donorProfile: { findUnique: vi.fn().mockResolvedValue({ id: 'dp-1' }) },
      physicalDonation: { create: createDonation },
    };
    const database = { $transaction: vi.fn(async (fn) => fn(transaction)) };
    const service = createPhysicalDeclarationsService({
      database,
      audit: { recordFromContext: auditRecord },
    });

    const result = await service.verify(clerkAuth, 'dec-1', {}, { actorId: 'clerk-1' });
    expect(result.id).toBe('phy-1');
    expect(createDonation).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          donorName: 'Amina Wanjiru',
          kind: 'GOODS',
          lines: {
            create: [
              expect.objectContaining({
                lineType: 'GOODS',
                itemName: 'Bar soap',
                quantity: 6,
                unit: 'bar',
              }),
            ],
          },
        }),
      })
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'dec-1', status: 'OPEN' },
        data: expect.objectContaining({ status: 'VERIFIED', physicalDonationId: 'phy-1' }),
      })
    );
    expect(auditRecord).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'PHYSICAL_DECLARATION_VERIFIED',
        entityType: 'PHYSICAL_DONATION_DECLARATION',
        entityId: 'dec-1',
      })
    );
  });

  it('rejects a declaration with a reason, audits it for Admin, and returns replacement context', async () => {
    const row = makeRow();
    const rejectedRow = {
      ...row,
      status: 'REJECTED',
      rejectionReason: 'Donor brought 4 bars instead of 6.',
      rejectedAt: new Date('2026-12-10T09:00:00.000Z'),
      rejectedByUserId: 'clerk-1',
      rejectedBy: { id: 'clerk-1', name: 'Desk Clerk', email: 'clerk@example.test' },
    };
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = {
      physicalDonationDeclaration: {
        findUnique: vi.fn().mockResolvedValueOnce(row).mockResolvedValueOnce(rejectedRow),
        updateMany,
      },
    };
    const database = { $transaction: vi.fn(async (fn) => fn(transaction)) };
    const service = createPhysicalDeclarationsService({
      database,
      audit: { recordFromContext: auditRecord },
    });

    const res = await service.reject(
      clerkAuth,
      'dec-1',
      { reason: 'Donor brought 4 bars instead of 6.' },
      { actorId: 'clerk-1' }
    );

    expect(res.declaration.status).toBe('REJECTED');
    expect(res.declaration.rejectionReason).toBe('Donor brought 4 bars instead of 6.');
    expect(res.replacementContext).toEqual({
      declarationId: 'dec-1',
      referenceCode: 'DEC-ABC234',
      donorName: 'Amina Wanjiru',
      donorPhone: '254712345678',
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'dec-1', status: 'OPEN' },
        data: expect.objectContaining({
          status: 'REJECTED',
          rejectionReason: 'Donor brought 4 bars instead of 6.',
          rejectedByUserId: 'clerk-1',
        }),
      })
    );
    expect(auditRecord).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'PHYSICAL_DECLARATION_REJECTED',
        entityType: 'PHYSICAL_DONATION_DECLARATION',
        entityId: 'dec-1',
        reason: 'Donor brought 4 bars instead of 6.',
      })
    );
  });
});
