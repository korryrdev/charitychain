import { describe, expect, it } from 'vitest';
import { buildAdminReportExport } from '../../src/modules/administration/adminReportExport.service.js';

describe('Admin report export service', () => {
  const fixedDate = new Date('2026-12-09T10:00:00.000Z');

  it('generates valid PDF and CSV executive overview reports', () => {
    const data = {
      overview: {
        users: 5,
        activeStudents: 2,
        applications: 3,
        disbursements: 1,
        goodsCollections: 0,
        auditEvents: 40,
        openAnomalies: 0,
        availableInventoryUnits: 12,
        confirmedMoneyDonations: 3,
        confirmedMoneyValue: '524',
        verifiedPhysicalDonations: 1,
        malkiaCases: 0,
        donationLots: 3,
        pendingBankDeposits: 0,
      },
    };
    const pdf = buildAdminReportExport({ reportType: 'overview', format: 'pdf', data, generatedAt: fixedDate });
    expect(pdf.contentType).toBe('application/pdf');
    expect(pdf.filename).toBe('charitychain-overview-report-2026-12-09.pdf');
    expect(pdf.buffer.toString('utf8').startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.buffer.toString('utf8')).toContain('Executive System Overview Report');
    expect(pdf.buffer.toString('utf8')).toContain('CHARITYCHAIN FOUNDATION');
    expect(pdf.buffer.toString('utf8')).toContain('524');

    const csv = buildAdminReportExport({ reportType: 'overview', format: 'csv', data, generatedAt: fixedDate });
    expect(csv.contentType).toBe('text/csv; charset=utf-8');
    expect(csv.filename).toBe('charitychain-overview-report-2026-12-09.csv');
    expect(csv.buffer.toString('utf8')).toContain('Confirmed Money Value (KES),524');
  });

  it('respects donor anonymity preferences in donations CSV and PDF exports', () => {
    const data = {
      moneyDonations: [
        {
          id: '11112222-0000-0000-0000-000000000000',
          amount: '500',
          currency: 'KES',
          channel: 'MPESA_STK',
          status: 'RECONCILED',
          confirmedAt: fixedDate,
          donorProfile: {
            publicAlias: 'Radiant-Weaver-7761',
            displayNameMode: 'ALIAS',
            publicListed: true,
            user: { name: 'Private Real Name' },
          },
        },
        {
          id: '33334444-0000-0000-0000-000000000000',
          amount: '100',
          currency: 'KES',
          channel: 'MPESA_STK',
          status: 'RECONCILED',
          confirmedAt: fixedDate,
          donorProfile: {
            publicAlias: 'Hidden Alias',
            displayNameMode: 'REAL_NAME',
            publicListed: false,
            user: { name: 'Opted Out Name' },
          },
        },
      ],
      physicalDonations: [
        {
          id: '55556666-0000-0000-0000-000000000000',
          kind: 'GOODS',
          status: 'ACCEPTED',
          confirmedAt: fixedDate,
          lines: [{ lineType: 'GOODS', itemName: 'Maize flour', quantity: 1, unit: 'packet' }],
          donorProfile: {
            publicAlias: 'Open Alias',
            displayNameMode: 'REAL_NAME',
            publicListed: true,
            user: { name: 'Public Donor' },
          },
        },
      ],
    };

    const csv = buildAdminReportExport({ reportType: 'donations', format: 'csv', data, generatedAt: fixedDate });
    const text = csv.buffer.toString('utf8');
    expect(text).toContain('Radiant-Weaver-7761,ALIAS');
    expect(text).toContain('Anonymous donor,ANONYMOUS');
    expect(text).toContain('Public Donor,REAL_NAME');
    expect(text).toContain('1 packet Maize flour');
    expect(text).not.toContain('Private Real Name');
    expect(text).not.toContain('Opted Out Name');
  });

  it('rejects unsupported report types and formats', () => {
    expect(() =>
      buildAdminReportExport({ reportType: 'unknown', format: 'pdf', data: {} })
    ).toThrow(/Invalid report type/);
    expect(() =>
      buildAdminReportExport({ reportType: 'overview', format: 'xlsx', data: { overview: {} } })
    ).toThrow(/Invalid report format/);
  });
});
