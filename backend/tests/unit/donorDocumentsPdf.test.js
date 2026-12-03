import { describe, expect, it, vi } from 'vitest';
import {
  renderCertificatePdf,
  renderDonationReceiptPdf,
  renderDonorStatementPdf,
} from '../../src/modules/moneyDonations/donorDocumentsPdf.service.js';
import { createMoneyDonationsController } from '../../src/modules/moneyDonations/moneyDonations.controller.js';

describe('Donor PDF documents (Receipt, Statement, Certificate)', () => {
  it('renders a standards-compliant Receipt PDF containing cryptographic evidence', () => {
    const buffer = renderDonationReceiptPdf({
      receiptNumber: 'MRC-AABBCCDD11223344',
      issuedAt: '2026-12-03T12:00:00Z',
      voidedAt: null,
      evidenceDigest: 'ab'.repeat(32),
      ipfsCid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
      donation: {
        trackingId: 'MAL-TRK998877',
        amount: '50',
        currency: 'USD',
        channel: 'BANK',
        purpose: 'UNRESTRICTED',
        providerReference: 'MAL-TRK998877',
        providerReceipt: '778899',
        confirmedAt: '2026-12-03T11:59:00Z',
        reconciledAt: '2026-12-03T12:00:00Z',
        status: 'RECONCILED',
      },
    });

    const pdfText = buffer.toString('utf8');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdfText).toContain('MRC-AABBCCDD11223344');
    expect(pdfText).toContain('MAL-TRK998877');
    expect(pdfText).toContain('USD 50.00');
    expect(pdfText).toContain('Paystack / Bank Card');
    expect(pdfText).toContain('ab'.repeat(32));
  });

  it('renders a multi-page Donor Statement PDF when entries exceed one page', () => {
    const items = Array.from({ length: 40 }, (_, index) => ({
      id: `don-${index + 1}`,
      createdAt: '2026-12-03T10:00:00Z',
      amount: '1500',
      currency: 'KES',
      channel: index % 2 === 0 ? 'MPESA_STK' : 'BANK',
      status: 'RECONCILED',
      trackingId: `MAL-ITEM-${String(index + 1).padStart(4, '0')}`,
      receipt: { receiptNumber: `MRC-${String(index + 1).padStart(8, '0')}` },
    }));

    const buffer = renderDonorStatementPdf({
      donorName: 'Aldo Kipyegon',
      donorEmail: 'aldo@example.org',
      statusFilter: 'RECONCILED',
      items,
      generatedAt: '2026-12-03T18:00:00Z',
    });

    const pdfText = buffer.toString('utf8');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('/Count 2');
    expect(pdfText).toContain('Aldo Kipyegon');
    expect(pdfText).toContain('KES 60,000.00');
    expect(pdfText).toContain('MAL-ITEM-0001');
    expect(pdfText).toContain('MAL-ITEM-0040');
  });

  it('renders a landscape Certificate of Appreciation PDF', () => {
    const buffer = renderCertificatePdf({
      receiptCode: 'MRC-C18CC465C2E10C03',
      recipientName: 'Amina Wangari',
      amount: 'KES 15,000.00',
      date: '2026-12-03',
      impactText: 'Directly aiding student cases: AID-1001',
      signature: 'cd'.repeat(32),
    });

    const pdfText = buffer.toString('utf8');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('/MediaBox [0 0 792 612]');
    expect(pdfText).toContain('Certificate of Appreciation');
    expect(pdfText).toContain('Amina Wangari');
    expect(pdfText).toContain('KES 15,000.00');
    expect(pdfText).toContain('MRC-C18CC465C2E10C03');
  });

  it('serves PDF buffers with attachment headers from moneyDonationsController', async () => {
    const receiptDoc = {
      receiptNumber: 'MRC-12345678',
      issuedAt: '2026-12-03T10:00:00Z',
      voidedAt: null,
      evidenceDigest: 'ef'.repeat(32),
      donation: {
        trackingId: 'MAL-1234',
        amount: '100',
        currency: 'KES',
        channel: 'MPESA_STK',
        purpose: 'UNRESTRICTED',
        status: 'RECONCILED',
      },
    };
    const controller = createMoneyDonationsController({
      receiptDocument: vi.fn().mockResolvedValue(receiptDoc),
      statementDocument: vi.fn().mockResolvedValue({
        donorName: 'Test Donor',
        statusFilter: 'ALL',
        generatedAt: '2026-12-03T10:00:00Z',
        items: [],
      }),
    });

    const makeRes = () => {
      const headers = {};
      return {
        headers,
        statusCode: 200,
        body: null,
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        send(payload) {
          this.body = payload;
          return this;
        },
        json(payload) {
          this.body = payload;
          return this;
        },
      };
    };

    const receiptRes = makeRes();
    await controller.receiptDocument(
      { auth: { user: { id: 'u1' } }, params: { donationId: 'd1' }, query: { format: 'pdf' } },
      receiptRes,
      vi.fn()
    );
    expect(receiptRes.headers['content-type']).toBe('application/pdf');
    expect(receiptRes.headers['content-disposition']).toBe('attachment; filename="MRC-12345678.pdf"');
    expect(Buffer.isBuffer(receiptRes.body)).toBe(true);

    const statementRes = makeRes();
    await controller.statementDocument(
      { auth: { user: { id: 'u1' } }, query: { format: 'pdf' } },
      statementRes,
      vi.fn()
    );
    expect(statementRes.headers['content-type']).toBe('application/pdf');
    expect(statementRes.headers['content-disposition']).toContain('charitychain-donor-statement-2026-12-03.pdf');
    expect(Buffer.isBuffer(statementRes.body)).toBe(true);
  });
});
