'use strict';

import { createPdfDocument, wrapPdfText } from '../../utils/pdfBuilder.js';

const EMERALD_DARK = [16, 63, 44];
const EMERALD_LIGHT = [237, 246, 235];
const GOLD = [197, 160, 89];
const GOLD_LIGHT = [229, 193, 88];
const INK = [18, 37, 28];
const MUTED = [95, 112, 103];
const LINE = [215, 228, 219];
const DANGER = [158, 38, 53];
const DARK_BG = [13, 17, 23];

const CHANNEL_LABELS = {
  MPESA_STK: 'M-Pesa STK Push',
  MPESA_PAYBILL: 'M-Pesa Paybill',
  BANK: 'Paystack / Bank Card',
  CRYPTO: 'Crypto',
};

const PURPOSE_LABELS = {
  UNRESTRICTED: 'Unrestricted Central Pool',
  TUITION: 'Student Tuition Support',
  UPKEEP: 'Student Upkeep Support',
  EMERGENCY: 'Emergency Aid',
};

function fmtIso(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${d.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

function fmtAmount(amount, currency = 'KES') {
  const num = Number(amount);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(amount ?? '0.00');
  return `${String(currency || 'KES').toUpperCase()} ${formatted}`;
}

/**
 * Render an official human-readable donation receipt PDF including cryptographic verification fields.
 */
export function renderDonationReceiptPdf(receipt) {
  const doc = createPdfDocument({ width: 612, height: 792 });
  const d = receipt?.donation || {};

  // Top emerald header banner
  doc.drawFilledRect(0, 694, 612, 98, EMERALD_DARK);
  doc.drawText('CHARITYCHAIN FOUNDATION', { x: 44, y: 752, font: 'F1', size: 15, color: [255, 255, 255] });
  doc.drawText('OFFICIAL CRYPTOGRAPHIC DONATION RECEIPT', { x: 44, y: 732, font: 'F3', size: 10, color: [199, 239, 156] });
  doc.drawText(`Receipt No: ${receipt?.receiptNumber || '-'}`, { x: 44, y: 710, font: 'F2', size: 10, color: [255, 255, 255] });

  let y = 664;

  // Void or verified highlight banner
  if (receipt?.voidedAt) {
    doc.drawFilledRect(44, y - 8, 524, 28, [249, 218, 221]);
    doc.drawText(`STATUS: VOIDED (${fmtIso(receipt.voidedAt)})`, { x: 56, y: y + 2, font: 'F1', size: 10, color: DANGER });
  } else {
    doc.drawFilledRect(44, y - 8, 524, 28, EMERALD_LIGHT);
    doc.drawText(`STATUS: VERIFIED & RECONCILED (${d.status || 'RECONCILED'})`, { x: 56, y: y + 2, font: 'F1', size: 10, color: EMERALD_DARK });
  }

  y -= 44;
  doc.drawText('CONTRIBUTION DETAILS', { x: 44, y, font: 'F1', size: 11, color: EMERALD_DARK });
  doc.drawLine(44, y - 6, 568, y - 6, LINE, 1);
  y -= 26;

  const rows = [
    ['Receipt Number', receipt?.receiptNumber || '-'],
    ['Tracking Reference', d.trackingId || '-'],
    ['Contribution Amount', fmtAmount(d.amount, d.currency)],
    ['Payment Method', CHANNEL_LABELS[d.channel] || d.channel || '-'],
    ['Purpose / Fund', PURPOSE_LABELS[d.purpose] || d.purpose || '-'],
    ['Provider Reference', d.providerReference || '-'],
    ['Provider Receipt ID', d.providerReceipt || '-'],
    ['Confirmed Timestamp', fmtIso(d.confirmedAt)],
    ['Reconciled Timestamp', fmtIso(d.reconciledAt)],
    ['Receipt Issued At', fmtIso(receipt?.issuedAt)],
  ];

  for (const [label, value] of rows) {
    doc.drawText(label, { x: 44, y, font: 'F3', size: 9.5, color: MUTED });
    doc.drawText(String(value), { x: 208, y, font: 'F1', size: 9.5, color: INK });
    doc.drawLine(44, y - 7, 568, y - 7, [238, 243, 240], 0.5);
    y -= 22;
  }

  y -= 14;
  doc.drawText('CRYPTOGRAPHIC AUDIT PROOF', { x: 44, y, font: 'F1', size: 11, color: EMERALD_DARK });
  doc.drawLine(44, y - 6, 568, y - 6, LINE, 1);
  y -= 22;

  doc.drawText('SHA-256 Evidence Digest:', { x: 44, y, font: 'F3', size: 9, color: MUTED });
  y -= 14;
  for (const seg of wrapPdfText(receipt?.evidenceDigest || '-', 76)) {
    doc.drawText(seg, { x: 44, y, font: 'F2', size: 8.5, color: INK });
    y -= 13;
  }

  if (receipt?.ipfsCid) {
    y -= 4;
    doc.drawText('IPFS Evidence CID:', { x: 44, y, font: 'F3', size: 9, color: MUTED });
    y -= 14;
    doc.drawText(receipt.ipfsCid, { x: 44, y, font: 'F2', size: 8.5, color: INK });
    y -= 14;
  }

  y -= 8;
  doc.drawText(
    'Verify this receipt publicly at /trace using the receipt number above.',
    { x: 44, y, font: 'F3', size: 8.5, color: MUTED }
  );

  doc.drawLine(44, 54, 568, 54, LINE, 0.75);
  doc.drawText(
    `CharityChain | Generated ${fmtIso(new Date())} | Tamper-evident audit record`,
    { x: 44, y: 38, font: 'F3', size: 8, color: MUTED }
  );

  return doc.toBuffer();
}

/**
 * Render a multi-page donor contribution statement PDF summarizing filtered or full history.
 */
export function renderDonorStatementPdf({
  donorName,
  donorEmail,
  statusFilter = 'ALL',
  items = [],
  generatedAt = new Date(),
}) {
  const doc = createPdfDocument({ width: 612, height: 792 });

  const drawHeader = (isContinuation = false) => {
    doc.drawFilledRect(0, 712, 612, 80, EMERALD_DARK);
    doc.drawText('CHARITYCHAIN FOUNDATION', { x: 40, y: 758, font: 'F1', size: 14, color: [255, 255, 255] });
    doc.drawText(
      isContinuation ? 'DONOR CONTRIBUTION STATEMENT (CONTINUED)' : 'DONOR CONTRIBUTION STATEMENT',
      { x: 40, y: 738, font: 'F3', size: 10, color: [199, 239, 156] }
    );
    doc.drawText(`Generated: ${fmtIso(generatedAt)}`, { x: 370, y: 738, font: 'F2', size: 8.5, color: [220, 236, 224] });
  };

  const drawTableHeader = (yPos) => {
    doc.drawFilledRect(40, yPos - 6, 532, 20, EMERALD_LIGHT);
    doc.drawText('DATE', { x: 46, y: yPos, font: 'F1', size: 8, color: EMERALD_DARK });
    doc.drawText('TRACKING ID', { x: 112, y: yPos, font: 'F1', size: 8, color: EMERALD_DARK });
    doc.drawText('METHOD', { x: 224, y: yPos, font: 'F1', size: 8, color: EMERALD_DARK });
    doc.drawText('AMOUNT', { x: 318, y: yPos, font: 'F1', size: 8, color: EMERALD_DARK });
    doc.drawText('STATUS', { x: 406, y: yPos, font: 'F1', size: 8, color: EMERALD_DARK });
    doc.drawText('RECEIPT NO.', { x: 482, y: yPos, font: 'F1', size: 8, color: EMERALD_DARK });
    return yPos - 22;
  };

  drawHeader(false);

  // Account + summary metadata
  let y = 688;
  const accountLabel = donorName || donorEmail || 'Authenticated Donor';
  doc.drawText(`Supporter: ${accountLabel}`, { x: 40, y, font: 'F1', size: 10, color: INK });
  doc.drawText(`Filter Scope: ${statusFilter === 'ALL' ? 'All statuses' : statusFilter}`, { x: 370, y, font: 'F3', size: 9, color: MUTED });
  y -= 18;

  const totalsByCurrency = new Map();
  let receiptsCount = 0;
  for (const item of items) {
    if (item.receipt?.receiptNumber) receiptsCount += 1;
    if (item.status === 'RECONCILED' || item.status === 'CONFIRMED') {
      const cur = String(item.currency || 'KES').toUpperCase();
      totalsByCurrency.set(cur, (totalsByCurrency.get(cur) || 0) + Number(item.amount || 0));
    }
  }
  const reconciledSummary =
    totalsByCurrency.size > 0
      ? Array.from(totalsByCurrency.entries())
          .map(([c, v]) => fmtAmount(v, c))
          .join(' | ')
      : 'KES 0.00';

  doc.drawFilledRect(40, y - 24, 532, 32, [246, 250, 247]);
  doc.drawStrokeRect(40, y - 24, 532, 32, LINE, 0.75);
  doc.drawText(`Entries: ${items.length}`, { x: 52, y: y - 11, font: 'F1', size: 9, color: INK });
  doc.drawText(`Receipts Issued: ${receiptsCount}`, { x: 148, y: y - 11, font: 'F1', size: 9, color: INK });
  doc.drawText(`Settled Totals: ${reconciledSummary}`, { x: 278, y: y - 11, font: 'F1', size: 9, color: EMERALD_DARK });

  y -= 48;
  y = drawTableHeader(y);

  if (items.length === 0) {
    doc.drawText('No contributions matched the selected statement scope.', { x: 46, y, font: 'F3', size: 9.5, color: MUTED });
  } else {
    for (const item of items) {
      if (y < 76) {
        doc.newPage();
        drawHeader(true);
        y = drawTableHeader(686);
      }

      const dateStr = item.createdAt ? new Date(item.createdAt).toISOString().slice(0, 10) : '-';
      const methodShort =
        item.channel === 'MPESA_STK'
          ? 'M-Pesa STK'
          : item.channel === 'MPESA_PAYBILL'
            ? 'Paybill'
            : item.channel === 'BANK'
              ? 'Paystack/Card'
              : String(item.channel || '-');
      const amtStr = fmtAmount(item.amount, item.currency);
      const statusStr = String(item.status || '-');
      const receiptStr = item.receipt?.receiptNumber || '-';

      doc.drawText(dateStr, { x: 46, y, font: 'F2', size: 8, color: INK });
      doc.drawText(String(item.trackingId || '-').slice(0, 18), { x: 112, y, font: 'F2', size: 8, color: INK });
      doc.drawText(methodShort.slice(0, 15), { x: 224, y, font: 'F3', size: 8, color: INK });
      doc.drawText(amtStr.slice(0, 16), { x: 318, y, font: 'F1', size: 8, color: INK });
      doc.drawText(statusStr.slice(0, 14), { x: 406, y, font: 'F3', size: 7.5, color: statusStr === 'FAILED' ? DANGER : EMERALD_DARK });
      doc.drawText(receiptStr.slice(0, 20), { x: 482, y, font: 'F2', size: 7.5, color: MUTED });
      doc.drawLine(40, y - 6, 572, y - 6, [238, 243, 240], 0.5);
      y -= 18;
    }
  }

  doc.drawLine(40, 48, 572, 48, LINE, 0.75);
  doc.drawText('CharityChain | Official Donor Contribution Statement', { x: 40, y: 34, font: 'F3', size: 8, color: MUTED });
  doc.drawText(`Total Pages: ${doc.pageCount()}`, { x: 506, y: 34, font: 'F3', size: 8, color: MUTED });

  return doc.toBuffer();
}

/**
 * Render a landscape CharityChain Certificate of Appreciation PDF matching the verifiable digest.
 */
export function renderCertificatePdf(cert) {
  const doc = createPdfDocument({ width: 792, height: 612 });

  // Deep obsidian background with gold ceremonial borders
  doc.drawFilledRect(0, 0, 792, 612, DARK_BG);
  doc.drawStrokeRect(24, 24, 744, 564, GOLD, 3.5);
  doc.drawStrokeRect(36, 36, 720, 540, [48, 54, 61], 1);

  doc.drawCenteredText('CHARITYCHAIN FOUNDATION', {
    y: 492,
    font: 'F1',
    size: 24,
    color: GOLD_LIGHT,
  });
  doc.drawCenteredText('Certificate of Appreciation', {
    y: 454,
    font: 'F3',
    size: 16,
    color: [169, 178, 189],
  });

  doc.drawLine(240, 434, 552, 434, GOLD, 0.9);

  doc.drawCenteredText('This certificate is proudly presented to', {
    y: 386,
    font: 'F3',
    size: 12,
    color: [201, 209, 217],
  });
  doc.drawCenteredText(cert?.recipientName || 'Generous Supporter', {
    y: 338,
    font: 'F1',
    size: 28,
    color: [240, 246, 252],
  });

  doc.drawCenteredText('in gratitude for the verified charitable contribution of', {
    y: 288,
    font: 'F3',
    size: 13,
    color: [201, 209, 217],
  });
  doc.drawCenteredText(cert?.amount || 'KES 0.00', {
    y: 244,
    font: 'F1',
    size: 24,
    color: GOLD_LIGHT,
  });

  const impactLines = wrapPdfText(
    cert?.impactText || 'Dedicated to student education and health support',
    72
  );
  let iy = 200;
  for (const line of impactLines.slice(0, 2)) {
    doc.drawCenteredText(line, { y: iy, font: 'F3', size: 12, color: [169, 178, 189] });
    iy -= 18;
  }

  doc.drawLine(110, 126, 682, 126, [48, 54, 61], 1);

  doc.drawText(`Receipt: ${cert?.receiptCode || '-'}`, {
    x: 110,
    y: 96,
    font: 'F2',
    size: 10,
    color: [169, 178, 189],
  });
  doc.drawText(`Digest: ${String(cert?.signature || '').slice(0, 40)}...`, {
    x: 110,
    y: 78,
    font: 'F2',
    size: 9,
    color: [120, 130, 142],
  });

  doc.drawText(`Date: ${cert?.date || '-'}`, {
    x: 540,
    y: 96,
    font: 'F2',
    size: 10,
    color: [169, 178, 189],
  });
  doc.drawText('Status: On-Chain Verified', {
    x: 540,
    y: 78,
    font: 'F2',
    size: 9,
    color: [120, 130, 142],
  });

  return doc.toBuffer();
}
