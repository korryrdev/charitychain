'use strict';

import { ValidationError } from '../../errors/ValidationError.js';
import { createPdfDocument, fitPdfText } from '../../utils/pdfBuilder.js';

const ALLOWED_TYPES = new Set(['intake', 'declarations', 'inventory', 'collections']);
const ALLOWED_FORMATS = new Set(['pdf', 'csv']);

const PALETTE = {
  brandDark: [14, 54, 38],
  brandMid: [23, 97, 61],
  brandTint: [244, 249, 246],
  ink: [17, 34, 25],
  muted: [92, 110, 100],
  border: [211, 224, 216],
  rowLine: [233, 240, 236],
  white: [255, 255, 255]
};

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function renderCsv(headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(','))
  ];
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

function isoDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function formatDateTime(value) {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function summarizeLines(lines = []) {
  return (Array.isArray(lines) ? lines : [])
    .map((line) => {
      if (line.lineType === 'CASH') {
        return `KES ${Number(line.declaredValue ?? 0).toLocaleString()} cash`;
      }
      const qty = line.acceptedQuantity ?? line.quantity ?? 0;
      const unit = line.unit || 'unit';
      return `${qty} ${unit} ${line.itemName ?? ''}`.trim();
    })
    .join('; ');
}

function renderTablePdf({ title, subtitle, generatedBy, columns, rows, summaryCards }) {
  const doc = createPdfDocument();
  const marginX = 36;
  const contentW = doc.width - marginX * 2;
  const now = new Date();

  const drawHeader = (pageNumber) => {
    doc.drawFilledRect(0, doc.height - 78, doc.width, 78, PALETTE.brandDark);
    doc.drawText('CHARITYCHAIN CLERK OPERATIONS REPORT', {
      x: marginX,
      y: doc.height - 26,
      font: 'F1',
      size: 8,
      color: [178, 229, 198]
    });
    doc.drawText(fitPdfText(title, contentW - 110, 'F1', 15), {
      x: marginX,
      y: doc.height - 46,
      font: 'F1',
      size: 15,
      color: PALETTE.white
    });
    doc.drawText(fitPdfText(subtitle, contentW - 110, 'F3', 8.5), {
      x: marginX,
      y: doc.height - 62,
      font: 'F3',
      size: 8.5,
      color: [220, 236, 226]
    });
    doc.drawRightText(`Page ${pageNumber}`, {
      rightX: doc.width - marginX,
      y: doc.height - 26,
      font: 'F1',
      size: 8.5,
      color: [178, 229, 198]
    });
    doc.drawRightText(formatDateTime(now), {
      rightX: doc.width - marginX,
      y: doc.height - 44,
      font: 'F3',
      size: 8,
      color: PALETTE.white
    });
    if (generatedBy) {
      doc.drawRightText(`Prepared by: ${fitPdfText(generatedBy, 160, 'F3', 7.5)}`, {
        rightX: doc.width - marginX,
        y: doc.height - 60,
        font: 'F3',
        size: 7.5,
        color: [200, 224, 210]
      });
    }
  };

  let pageNumber = 1;
  drawHeader(pageNumber);
  let y = doc.height - 96;

  if (summaryCards.length > 0) {
    const gap = 8;
    const cardW = (contentW - gap * (summaryCards.length - 1)) / summaryCards.length;
    summaryCards.forEach((card, index) => {
      const cx = marginX + index * (cardW + gap);
      doc.drawRoundedRect(cx, y - 36, cardW, 38, 6, {
        fill: PALETTE.brandTint,
        stroke: PALETTE.border,
        lineWidth: 0.6
      });
      doc.drawText(fitPdfText(card.label, cardW - 14, 'F3', 7.5), {
        x: cx + 7,
        y: y - 12,
        font: 'F3',
        size: 7.5,
        color: PALETTE.muted
      });
      doc.drawText(fitPdfText(String(card.value), cardW - 14, 'F1', 12), {
        x: cx + 7,
        y: y - 28,
        font: 'F1',
        size: 12,
        color: PALETTE.brandDark
      });
    });
    y -= 52;
  }

  const drawTableHeader = () => {
    doc.drawFilledRect(marginX, y - 16, contentW, 18, PALETTE.brandMid);
    let x = marginX + 5;
    for (const col of columns) {
      doc.drawText(fitPdfText(col.label, col.width - 6, 'F1', 7.8), {
        x,
        y: y - 10,
        font: 'F1',
        size: 7.8,
        color: PALETTE.white
      });
      x += col.width;
    }
    y -= 22;
  };

  drawTableHeader();

  if (rows.length === 0) {
    doc.drawText('No records available for this report yet.', {
      x: marginX + 6,
      y: y - 8,
      font: 'F3',
      size: 9,
      color: PALETTE.muted
    });
  } else {
    rows.forEach((row, idx) => {
      if (y < 52) {
        doc.newPage();
        pageNumber += 1;
        drawHeader(pageNumber);
        y = doc.height - 96;
        drawTableHeader();
      }
      if (idx % 2 === 1) {
        doc.drawFilledRect(marginX, y - 13, contentW, 16, PALETTE.brandTint);
      }
      let x = marginX + 5;
      columns.forEach((col, colIdx) => {
        doc.drawText(fitPdfText(row[colIdx] ?? '-', col.width - 8, 'F3', 7.5), {
          x,
          y: y - 8,
          font: 'F3',
          size: 7.5,
          color: PALETTE.ink
        });
        x += col.width;
      });
      doc.drawLine(marginX, y - 14, marginX + contentW, y - 14, PALETTE.rowLine, 0.4);
      y -= 17;
    });
  }

  return doc.toBuffer();
}

export function buildClerkReportExport({ reportType, format = 'pdf', data = [], actorName = '' }) {
  const type = String(reportType || '').trim().toLowerCase();
  const fmt = String(format || 'pdf').trim().toLowerCase();
  if (!ALLOWED_TYPES.has(type)) {
    throw new ValidationError('Invalid clerk report type. Use intake, declarations, inventory, or collections.');
  }
  if (!ALLOWED_FORMATS.has(fmt)) {
    throw new ValidationError('Invalid export format. Use pdf or csv.');
  }

  const stamp = isoDate(new Date());
  let title = '';
  let subtitle = '';
  let headers = [];
  let columns = [];
  let rows = [];
  let summaryCards = [];

  if (type === 'intake') {
    title = 'Physical Donations & Intake Report';
    subtitle = 'Clerk-recorded physical goods and cash receipts with confirmation and inspection status.';
    headers = ['Receipt ID', 'Donor', 'Kind', 'Status', 'Items / Amounts', 'Recorded By', 'Created At'];
    columns = [
      { label: 'Receipt ID', width: 66 },
      { label: 'Donor', width: 90 },
      { label: 'Kind', width: 44 },
      { label: 'Status', width: 82 },
      { label: 'Items / Amounts', width: 132 },
      { label: 'Clerk', width: 64 },
      { label: 'Recorded', width: 62 }
    ];
    rows = data.map((row) => [
      `PHY-${String(row.id).slice(0, 8).toUpperCase()}`,
      row.donorName || '-',
      row.kind || '-',
      row.status || '-',
      summarizeLines(row.lines),
      row.clerk?.name || '-',
      isoDate(row.createdAt)
    ]);
    const confirmed = data.filter((r) => ['CONFIRMED', 'ACCEPTED', 'RECONCILED', 'DEPOSIT_MATCHED'].includes(r.status)).length;
    const rejected = data.filter((r) => r.status === 'REJECTED').length;
    const pending = data.filter((r) => r.status === 'AWAITING_DONOR_CONFIRMATION').length;
    summaryCards = [
      { label: 'Total Receipts', value: data.length },
      { label: 'Confirmed / Accepted', value: confirmed },
      { label: 'Awaiting Confirmation', value: pending },
      { label: 'Rejected', value: rejected }
    ];
  } else if (type === 'declarations') {
    title = 'Donor Declarations & Discrepancy Report';
    subtitle = 'Donor-declared drop-offs verified at the desk or rejected and escalated to administration.';
    headers = ['Reference', 'Donor', 'Kind', 'Status', 'Declared Items', 'Rejection Reason', 'Rejected By', 'Updated'];
    columns = [
      { label: 'Ref', width: 58 },
      { label: 'Donor', width: 76 },
      { label: 'Kind', width: 38 },
      { label: 'Status', width: 54 },
      { label: 'Declared Items', width: 112 },
      { label: 'Rejection Reason', width: 100 },
      { label: 'Clerk', width: 50 },
      { label: 'Date', width: 52 }
    ];
    rows = data.map((row) => [
      row.referenceCode || '-',
      row.donorName || '-',
      row.kind || '-',
      row.status || '-',
      summarizeLines(row.lines),
      row.rejectionReason || '-',
      row.rejectedBy?.name || '-',
      isoDate(row.rejectedAt || row.verifiedAt || row.createdAt)
    ]);
    const openCount = data.filter((r) => r.status === 'OPEN').length;
    const verifiedCount = data.filter((r) => r.status === 'VERIFIED').length;
    const rejectedCount = data.filter((r) => r.status === 'REJECTED').length;
    summaryCards = [
      { label: 'Total Declarations', value: data.length },
      { label: 'Open Pending', value: openCount },
      { label: 'Verified Match', value: verifiedCount },
      { label: 'Rejected -> Admin', value: rejectedCount }
    ];
  } else if (type === 'inventory') {
    title = 'Clerk Inventory & Stock Batches Report';
    subtitle = 'Live warehouse stock balances, reserved allocations, issued totals, and expiry tracking.';
    headers = ['Batch Code', 'Item', 'Category', 'Status', 'Received', 'Available', 'Reserved', 'Issued', 'Expires'];
    columns = [
      { label: 'Batch', width: 68 },
      { label: 'Item', width: 102 },
      { label: 'Category', width: 72 },
      { label: 'Status', width: 62 },
      { label: 'Recv', width: 42 },
      { label: 'Avail', width: 44 },
      { label: 'Resv', width: 42 },
      { label: 'Iss', width: 42 },
      { label: 'Expires', width: 66 }
    ];
    rows = data.map((row) => [
      row.batchCode || String(row.id).slice(0, 8),
      row.item?.name || '-',
      row.item?.category?.name || '-',
      row.status || '-',
      row.receivedQuantity ?? 0,
      row.availableQuantity ?? 0,
      row.reservedQuantity ?? 0,
      row.issuedQuantity ?? 0,
      isoDate(row.expiresAt) || '-'
    ]);
    const totalAvail = data.reduce((s, r) => s + Number(r.availableQuantity ?? 0), 0);
    const totalIssued = data.reduce((s, r) => s + Number(r.issuedQuantity ?? 0), 0);
    const activeCount = data.filter((r) => ['AVAILABLE', 'RESERVED'].includes(r.status)).length;
    summaryCards = [
      { label: 'Total Batches', value: data.length },
      { label: 'Active Batches', value: activeCount },
      { label: 'Available Units', value: totalAvail },
      { label: 'Issued Units', value: totalIssued }
    ];
  } else {
    title = 'Student Goods Collections Report';
    subtitle = 'Reserved, confirmed, and released student assistance goods handovers.';
    headers = ['Reference', 'Student', 'Reg No.', 'Status', 'Items', 'Released At', 'Created At'];
    columns = [
      { label: 'Reference', width: 72 },
      { label: 'Student', width: 92 },
      { label: 'Reg No.', width: 72 },
      { label: 'Status', width: 76 },
      { label: 'Items', width: 116 },
      { label: 'Released', width: 56 },
      { label: 'Created', width: 56 }
    ];
    rows = data.map((row) => [
      row.reference || String(row.id).slice(0, 8),
      row.student?.fullName || '-',
      row.student?.registrationNumber || '-',
      row.status || '-',
      (row.lines ?? []).map((l) => `${l.quantity} ${l.item?.unit ?? 'unit'} ${l.item?.name ?? ''}`.trim()).join('; '),
      isoDate(row.releasedAt) || '-',
      isoDate(row.createdAt)
    ]);
    const released = data.filter((r) => r.status === 'RELEASED').length;
    const confirmed = data.filter((r) => r.status === 'CONFIRMED').length;
    const pending = data.filter((r) => r.status === 'PENDING_CONFIRMATION').length;
    summaryCards = [
      { label: 'Total Collections', value: data.length },
      { label: 'Released', value: released },
      { label: 'Ready to Release', value: confirmed },
      { label: 'Awaiting Student', value: pending }
    ];
  }

  const filename = `charitychain-clerk-${type}-report-${stamp}.${fmt}`;
  if (fmt === 'csv') {
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      buffer: renderCsv(headers, rows)
    };
  }

  return {
    filename,
    contentType: 'application/pdf',
    buffer: renderTablePdf({
      title,
      subtitle,
      generatedBy: actorName,
      columns,
      rows,
      summaryCards
    })
  };
}
