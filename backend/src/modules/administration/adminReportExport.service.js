'use strict';

import { createHash } from 'node:crypto';
import { ValidationError } from '../../errors/ValidationError.js';
import { createPdfDocument, fitPdfText, wrapPdfText } from '../../utils/pdfBuilder.js';

const ALLOWED_TYPES = new Set(['overview', 'donations', 'applications', 'inventory']);
const ALLOWED_FORMATS = new Set(['pdf', 'csv']);

const MARGIN_X = 36;
const CONTENT_W = 540;
const RIGHT_X = MARGIN_X + CONTENT_W;

const PALETTE = {
  brandDark: [14, 54, 38],
  brandMid: [23, 97, 61],
  brandMint: [178, 229, 198],
  brandTint: [244, 249, 246],
  brandSoft: [229, 241, 234],
  gold: [198, 156, 72],
  ink: [17, 34, 25],
  muted: [92, 110, 100],
  border: [211, 224, 216],
  rowLine: [233, 240, 236],
  white: [255, 255, 255],
  headerBadgeBg: [24, 78, 56],
};

function statusStyle(value) {
  const key = String(value ?? '').toUpperCase();
  if (['RECONCILED', 'CONFIRMED', 'ACCEPTED', 'APPROVED', 'FUNDED', 'AVAILABLE', 'REAL_NAME', 'SUCCEEDED', 'ACTIVE'].includes(key)) {
    return { bg: [220, 245, 230], color: [17, 94, 52] };
  }
  if (['MANUAL_REVIEW', 'PENDING', 'SUBMITTED', 'VETTING', 'AWAITING_APPROVALS', 'DEPOSIT_PENDING', 'RESERVED', 'PARTIALLY_ACCEPTED'].includes(key)) {
    return { bg: [254, 243, 206], color: [146, 64, 14] };
  }
  if (['REJECTED', 'DECLINED', 'EXPIRED', 'FAILED', 'DISPOSED', 'QUARANTINED', 'CANCELLED'].includes(key)) {
    return { bg: [253, 226, 226], color: [153, 27, 27] };
  }
  if (['ALIAS', 'VERIFIED', 'DISBURSEMENT_PENDING', 'DEPOSIT_MATCHED'].includes(key)) {
    return { bg: [224, 242, 254], color: [7, 89, 133] };
  }
  return { bg: [238, 242, 246], color: [71, 85, 105] };
}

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
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

function isoDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function humanDate(value) {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getUTCDate()).padStart(2, '0')} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function humanTimestamp(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${humanDate(d)}, ${hh}:${mm} UTC`;
}

function fmtKes(value, decimals = 0) {
  const num = Number(value ?? 0);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : '0';
  return `KES ${formatted}`;
}

function fmtInt(value) {
  return Number(value ?? 0).toLocaleString('en-US');
}

function formatLabel(value) {
  const key = String(value ?? '').toUpperCase();
  if (key === 'MPESA_STK') return 'M-Pesa STK';
  if (key === 'MPESA_PAYBILL') return 'M-Pesa Paybill';
  if (key === 'BANK') return 'Bank / Card';
  return String(value ?? '-')
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${fmtInt(count)} ${Number(count) === 1 ? singular : plural}`;
}

function donorDisplay(profile, fallbackName = 'Anonymous donor') {
  if (!profile) return { name: fallbackName, mode: 'ANONYMOUS' };
  if (!profile.publicListed || profile.displayNameMode === 'ANONYMOUS') {
    return { name: 'Anonymous donor', mode: 'ANONYMOUS' };
  }
  if (['REAL', 'REAL_NAME'].includes(profile.displayNameMode)) {
    return { name: profile.user?.name || profile.publicAlias || fallbackName, mode: 'REAL_NAME' };
  }
  return { name: profile.publicAlias || fallbackName, mode: 'ALIAS' };
}

function computeDigest(payload) {
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

/**
 * Shared executive report canvas with branded letterhead, KPI strips, proportion bars,
 * zebra tables with color-coded status pills, governance sign-off, and running page footers.
 */
function createExecutiveReportCanvas({ title, subtitle, docRef, generatedAt, classification = 'CONFIDENTIAL - ADMIN' }) {
  const doc = createPdfDocument({ width: 612, height: 792 });
  let y = 660;

  function drawCoverHeader() {
    doc.drawFilledRect(0, 682, 612, 110, PALETTE.brandDark);
    doc.drawFilledRect(0, 678.5, 612, 3.5, PALETTE.gold);

    // Emblem badge
    doc.drawRoundedRect(MARGIN_X, 740, 30, 30, 6, {
      fill: PALETTE.headerBadgeBg,
      stroke: PALETTE.gold,
      lineWidth: 1.2,
    });
    doc.drawText('CC', { x: MARGIN_X + 7, y: 751, font: 'F1', size: 11, color: PALETTE.gold });

    // Institutional brand title
    doc.drawText('CHARITYCHAIN FOUNDATION', { x: MARGIN_X + 39, y: 757, font: 'F1', size: 11.5, color: PALETTE.white });
    doc.drawText('MERU UNIVERSITY STUDENT SUPPORT & GOVERNANCE LEDGER', {
      x: MARGIN_X + 39,
      y: 744,
      font: 'F3',
      size: 7.5,
      color: PALETTE.brandMint,
    });

    // Report title & subtitle
    doc.drawText(fitPdfText(title, 360, 'F1', 15.5), {
      x: MARGIN_X,
      y: 712,
      font: 'F1',
      size: 15.5,
      color: PALETTE.white,
    });
    doc.drawText(fitPdfText(subtitle, 375, 'F3', 8.5), {
      x: MARGIN_X,
      y: 696,
      font: 'F3',
      size: 8.5,
      color: PALETTE.brandMint,
    });

    // Right metadata block
    const pillW = 112;
    doc.drawRoundedRect(RIGHT_X - pillW, 754, pillW, 15, 7.5, {
      fill: PALETTE.headerBadgeBg,
      stroke: PALETTE.gold,
      lineWidth: 0.6,
    });
    doc.drawRightText(classification, {
      rightX: RIGHT_X - 8,
      y: 758.5,
      font: 'F1',
      size: 6.8,
      color: PALETTE.gold,
    });
    doc.drawRightText(`Ref: ${docRef}`, { rightX: RIGHT_X, y: 734, font: 'F2', size: 8, color: PALETTE.white });
    doc.drawRightText(`Generated: ${humanTimestamp(generatedAt)}`, {
      rightX: RIGHT_X,
      y: 720,
      font: 'F3',
      size: 7.8,
      color: PALETTE.brandMint,
    });
    doc.drawRightText('Reporting Currency: KES', {
      rightX: RIGHT_X,
      y: 706,
      font: 'F3',
      size: 7.8,
      color: PALETTE.brandMint,
    });

    y = 656;
  }

  function drawContinuationHeader() {
    doc.drawFilledRect(0, 746, 612, 46, PALETTE.brandDark);
    doc.drawFilledRect(0, 743.5, 612, 2.5, PALETTE.gold);
    doc.drawText(`CHARITYCHAIN FOUNDATION  |  ${fitPdfText(title, 330, 'F1', 9.5)} (Continued)`, {
      x: MARGIN_X,
      y: 764,
      font: 'F1',
      size: 9.5,
      color: PALETTE.white,
    });
    doc.drawRightText(`Ref: ${docRef}`, { rightX: RIGHT_X, y: 764, font: 'F2', size: 8, color: PALETTE.brandMint });
    y = 724;
  }

  function ensureSpace(requiredHeight, onNewPage) {
    if (y - requiredHeight < 58) {
      doc.newPage();
      drawContinuationHeader();
      if (typeof onNewPage === 'function') onNewPage();
    }
  }

  function drawSectionHeading(heading, note = null) {
    ensureSpace(note ? 42 : 28);
    doc.drawFilledRect(MARGIN_X, y - 2, 3.5, 13, PALETTE.brandMid);
    doc.drawText(heading.toUpperCase(), { x: MARGIN_X + 10, y: y + 1, font: 'F1', size: 9.5, color: PALETTE.brandDark });
    doc.drawLine(MARGIN_X, y - 6, RIGHT_X, y - 6, PALETTE.border, 0.75);
    y -= 18;
    if (note) {
      for (const seg of wrapPdfText(note, 102)) {
        doc.drawText(seg, { x: MARGIN_X, y, font: 'F3', size: 8.3, color: PALETTE.muted });
        y -= 12;
      }
      y -= 4;
    }
  }

  function drawKpiCards(cards) {
    const gap = 10;
    const count = cards.length;
    const cardW = (CONTENT_W - gap * (count - 1)) / count;
    const cardH = 64;
    ensureSpace(cardH + 14);
    const cardBottom = y - cardH;

    cards.forEach((card, index) => {
      const cx = MARGIN_X + index * (cardW + gap);
      const accent = card.accent ?? (index === 0 ? PALETTE.brandMid : PALETTE.gold);
      doc.drawRoundedRect(cx, cardBottom, cardW, cardH, 6, {
        fill: index === 0 ? PALETTE.brandTint : PALETTE.white,
        stroke: PALETTE.border,
        lineWidth: 0.75,
      });
      doc.drawFilledRect(cx + 10, cardBottom + cardH - 3.5, cardW - 20, 2.5, accent);

      doc.drawText(fitPdfText(card.label.toUpperCase(), cardW - 18, 'F1', 6.8), {
        x: cx + 10,
        y: cardBottom + cardH - 16,
        font: 'F1',
        size: 6.8,
        color: PALETTE.muted,
      });
      doc.drawText(fitPdfText(String(card.value), cardW - 18, 'F1', 13.5), {
        x: cx + 10,
        y: cardBottom + 24,
        font: 'F1',
        size: 13.5,
        color: index === 0 ? PALETTE.brandDark : PALETTE.ink,
      });
      if (card.caption) {
        doc.drawText(fitPdfText(card.caption, cardW - 18, 'F3', 7.3), {
          x: cx + 10,
          y: cardBottom + 10,
          font: 'F3',
          size: 7.3,
          color: PALETTE.muted,
        });
      }
    });

    y = cardBottom - 20;
  }

  function drawMetricGrid(items) {
    const cols = 2;
    const gap = 14;
    const colW = (CONTENT_W - gap) / cols;
    const rowH = 22;
    y -= 6;

    for (let i = 0; i < items.length; i += cols) {
      ensureSpace(rowH + 6);
      for (let c = 0; c < cols; c += 1) {
        const item = items[i + c];
        if (!item) continue;
        const x = MARGIN_X + c * (colW + gap);
        if (Math.floor(i / cols) % 2 === 0) {
          doc.drawFilledRect(x, y - 6, colW, rowH, PALETTE.brandTint);
        }
        doc.drawText(fitPdfText(item.label, colW - 88, 'F3', 8.5), {
          x: x + 8,
          y: y + 2,
          font: 'F3',
          size: 8.5,
          color: PALETTE.muted,
        });
        doc.drawRightText(fitPdfText(String(item.value), 82, 'F1', 9), {
          rightX: x + colW - 8,
          y: y + 2,
          font: 'F1',
          size: 9,
          color: PALETTE.ink,
        });
        doc.drawLine(x, y - 6, x + colW, y - 6, PALETTE.rowLine, 0.5);
      }
      y -= rowH;
    }
    y -= 14;
  }

  function drawBreakdownBars(items) {
    const maxVal = Math.max(1, ...items.map((item) => Number(item.value || 0)));
    const total = items.reduce((sum, item) => sum + Number(item.value || 0), 0) || 1;
    const labelW = 155;
    const valueW = 92;
    const trackX = MARGIN_X + labelW;
    const trackW = CONTENT_W - labelW - valueW - 10;

    for (const item of items) {
      ensureSpace(22);
      const val = Number(item.value || 0);
      const pct = Math.round((val / total) * 100);
      const fillW = val > 0 ? Math.max(6, Math.round((val / maxVal) * trackW)) : 0;

      doc.drawText(fitPdfText(item.label, labelW - 8, 'F3', 8.5), {
        x: MARGIN_X,
        y: y + 1,
        font: 'F3',
        size: 8.5,
        color: PALETTE.ink,
      });
      doc.drawRoundedRect(trackX, y - 1.5, trackW, 9.5, 4.5, { fill: PALETTE.brandSoft });
      if (fillW > 0) {
        doc.drawRoundedRect(trackX, y - 1.5, fillW, 9.5, 4.5, { fill: item.color ?? PALETTE.brandMid });
      }
      doc.drawRightText(item.displayValue ?? `${fmtInt(val)} (${pct}%)`, {
        rightX: RIGHT_X,
        y: y + 1,
        font: 'F1',
        size: 8.2,
        color: PALETTE.ink,
      });
      y -= 19;
    }
    y -= 10;
  }

  function drawTable(columns, rows, { emptyText = 'No records available for this report.', summaryRow = null } = {}) {
    const headerH = 22;
    const rowH = 22;

    const renderHeader = () => {
      doc.drawRoundedRect(MARGIN_X, y - headerH + 6, CONTENT_W, headerH, 4, { fill: PALETTE.brandDark });
      let cx = MARGIN_X;
      for (const col of columns) {
        if (col.align === 'right') {
          doc.drawRightText(col.header.toUpperCase(), {
            rightX: cx + col.width - 6,
            y: y - 9,
            font: 'F1',
            size: 7.2,
            color: PALETTE.white,
          });
        } else {
          doc.drawText(col.header.toUpperCase(), {
            x: cx + 6,
            y: y - 9,
            font: 'F1',
            size: 7.2,
            color: PALETTE.white,
          });
        }
        cx += col.width;
      }
      y -= headerH + 2;
    };

    ensureSpace(headerH + rowH + 10);
    renderHeader();

    if (!rows.length) {
      doc.drawRoundedRect(MARGIN_X, y - 24, CONTENT_W, 28, 4, { fill: PALETTE.brandTint, stroke: PALETTE.border, lineWidth: 0.5 });
      doc.drawText(emptyText, { x: MARGIN_X + 12, y: y - 13, font: 'F3', size: 8.5, color: PALETTE.muted });
      y -= 38;
      return;
    }

    rows.forEach((row, rowIndex) => {
      ensureSpace(rowH + 6, renderHeader);
      const rowBottom = y - rowH + 6;
      if (rowIndex % 2 === 1) {
        doc.drawFilledRect(MARGIN_X, rowBottom, CONTENT_W, rowH, PALETTE.brandTint);
      }

      let cx = MARGIN_X;
      for (const col of columns) {
        const raw = row[col.key];
        const text = raw === null || raw === undefined || raw === '' ? '-' : String(raw);
        const font = col.font ?? 'F3';
        const size = col.size ?? 8;
        const textY = rowBottom + 7.5;

        if (col.pill) {
          const style = statusStyle(text);
          const pillLabel = fitPdfText(formatLabel(text).toUpperCase(), col.width - 16, 'F1', 6.5);
          doc.drawPill(pillLabel, {
            x: cx + 5,
            y: textY - 0.5,
            font: 'F1',
            size: 6.5,
            bg: style.bg,
            color: style.color,
            padX: 5,
            height: 12.5,
          });
        } else if (col.align === 'right') {
          doc.drawRightText(fitPdfText(text, col.width - 10, font, size), {
            rightX: cx + col.width - 6,
            y: textY,
            font,
            size,
            color: col.color ?? PALETTE.ink,
          });
        } else {
          doc.drawText(fitPdfText(text, col.width - 10, font, size), {
            x: cx + 6,
            y: textY,
            font,
            size,
            color: col.color ?? PALETTE.ink,
          });
        }
        cx += col.width;
      }

      doc.drawLine(MARGIN_X, rowBottom, RIGHT_X, rowBottom, PALETTE.rowLine, 0.5);
      y -= rowH;
    });

    if (summaryRow) {
      ensureSpace(26);
      const sumBottom = y - 22 + 6;
      doc.drawFilledRect(MARGIN_X, sumBottom, CONTENT_W, 22, PALETTE.brandSoft);
      doc.drawLine(MARGIN_X, sumBottom + 22, RIGHT_X, sumBottom + 22, PALETTE.brandMid, 0.9);
      let cx = MARGIN_X;
      for (const col of columns) {
        const text = summaryRow[col.key];
        if (text !== undefined && text !== null && text !== '') {
          if (col.align === 'right') {
            doc.drawRightText(fitPdfText(String(text), col.width - 10, 'F1', 8.2), {
              rightX: cx + col.width - 6,
              y: sumBottom + 7.5,
              font: 'F1',
              size: 8.2,
              color: PALETTE.brandDark,
            });
          } else {
            doc.drawText(fitPdfText(String(text), col.width - 10, 'F1', 8.2), {
              x: cx + 6,
              y: sumBottom + 7.5,
              font: 'F1',
              size: 8.2,
              color: PALETTE.brandDark,
            });
          }
        }
        cx += col.width;
      }
      y -= 26;
    }

    y -= 12;
  }

  function drawGovernanceSignOff(digestHex) {
    ensureSpace(108);
    const boxH = 92;
    const boxBottom = y - boxH;
    doc.drawRoundedRect(MARGIN_X, boxBottom, CONTENT_W, boxH, 6, {
      fill: PALETTE.brandTint,
      stroke: PALETTE.border,
      lineWidth: 0.75,
    });
    doc.drawFilledRect(MARGIN_X, boxBottom + 6, 3.5, boxH - 12, PALETTE.gold);

    doc.drawText('GOVERNANCE ATTESTATION & DOCUMENT INTEGRITY', {
      x: MARGIN_X + 12,
      y: boxBottom + boxH - 16,
      font: 'F1',
      size: 8,
      color: PALETTE.brandDark,
    });
    doc.drawText(`SHA-256 Digest: ${digestHex}`, {
      x: MARGIN_X + 12,
      y: boxBottom + boxH - 29,
      font: 'F2',
      size: 7,
      color: PALETTE.muted,
    });
    doc.drawText(
      'Generated directly from CharityChain verified ledger tables. Donor anonymity preferences are enforced per KDPA 2019.',
      {
        x: MARGIN_X + 12,
        y: boxBottom + boxH - 41,
        font: 'F3',
        size: 7.5,
        color: PALETTE.muted,
      }
    );

    const sigs = ['Prepared By (Administrator)', 'Reviewed By (Committee Chair)', 'Verified By (Finance Officer)'];
    const sigW = (CONTENT_W - 44) / 3;
    sigs.forEach((label, idx) => {
      const sx = MARGIN_X + 12 + idx * (sigW + 10);
      doc.drawLine(sx, boxBottom + 22, sx + sigW, boxBottom + 22, PALETTE.border, 0.75);
      doc.drawText(label, { x: sx, y: boxBottom + 10, font: 'F3', size: 7, color: PALETTE.muted });
    });

    y = boxBottom - 12;
  }

  function finalize() {
    doc.forEachPage((pageNumber, totalPages) => {
      doc.drawLine(MARGIN_X, 44, RIGHT_X, 44, PALETTE.border, 0.75);
      doc.drawText(
        `CharityChain Institutional Governance Portal  |  ${docRef}  |  Generated ${humanTimestamp(generatedAt)}`,
        { x: MARGIN_X, y: 30, font: 'F3', size: 7.4, color: PALETTE.muted }
      );
      doc.drawRightText(`Page ${pageNumber} of ${totalPages}`, {
        rightX: RIGHT_X,
        y: 30,
        font: 'F1',
        size: 7.5,
        color: PALETTE.brandDark,
      });
    });
    return doc.toBuffer();
  }

  drawCoverHeader();

  return {
    drawSectionHeading,
    drawKpiCards,
    drawMetricGrid,
    drawBreakdownBars,
    drawTable,
    drawGovernanceSignOff,
    finalize,
  };
}

export function buildAdminReportExport({ reportType, format, data, generatedAt = new Date() }) {
  const normalizedType = String(reportType || '').trim().toLowerCase();
  const normalizedFormat = String(format || 'pdf').trim().toLowerCase();

  if (!ALLOWED_TYPES.has(normalizedType)) {
    throw new ValidationError(
      `Invalid report type "${reportType}". Choose one of: overview, donations, applications, inventory.`
    );
  }
  if (!ALLOWED_FORMATS.has(normalizedFormat)) {
    throw new ValidationError(`Invalid report format "${format}". Choose pdf or csv.`);
  }

  const dateStamp = isoDate(generatedAt);
  const compactDate = dateStamp.replaceAll('-', '');
  const timestamp = generatedAt.toISOString();
  const filename = `charitychain-${normalizedType}-report-${dateStamp}.${normalizedFormat}`;
  const contentType = normalizedFormat === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8';

  if (normalizedType === 'overview') {
    const o = data.overview ?? {};
    const metrics = [
      ['Confirmed Money Value (KES)', String(o.confirmedMoneyValue ?? '0')],
      ['Confirmed Money Donations', String(o.confirmedMoneyDonations ?? 0)],
      ['Verified Physical Donations', String(o.verifiedPhysicalDonations ?? 0)],
      ['Donation Lots', String(o.donationLots ?? 0)],
      ['Active Students', String(o.activeStudents ?? 0)],
      ['Assistance Applications', String(o.applications ?? 0)],
      ['Disbursements', String(o.disbursements ?? 0)],
      ['Malkia Web3 Cases', String(o.malkiaCases ?? 0)],
      ['Available Inventory Units', String(o.availableInventoryUnits ?? 0)],
      ['Completed Goods Collections', String(o.goodsCollections ?? 0)],
      ['Registered Accounts', String(o.users ?? 0)],
      ['Pending Bank Deposits', String(o.pendingBankDeposits ?? 0)],
      ['Open Anomalies / Alerts', String(o.openAnomalies ?? 0)],
      ['Retained Audit Events', String(o.auditEvents ?? 0)],
    ];

    if (normalizedFormat === 'csv') {
      return {
        buffer: renderCsv(['Metric', 'Value', 'Generated At'], metrics.map(([k, v]) => [k, v, timestamp])),
        filename,
        contentType,
      };
    }

    const canvas = createExecutiveReportCanvas({
      title: 'Executive System Overview Report',
      subtitle: 'Live financial, student support, inventory, and governance posture across CharityChain.',
      docRef: `DOC-OVR-${compactDate}`,
      generatedAt,
    });

    canvas.drawKpiCards([
      {
        label: 'Confirmed Contributions',
        value: fmtKes(o.confirmedMoneyValue),
        caption: `${fmtInt(o.confirmedMoneyDonations)} money | ${fmtInt(o.verifiedPhysicalDonations)} goods`,
        accent: PALETTE.brandMid,
      },
      {
        label: 'Student Support',
        value: pluralize(o.applications, 'case'),
        caption: `${fmtInt(o.disbursements)} paid | ${fmtInt(o.activeStudents)} students`,
        accent: PALETTE.gold,
      },
      {
        label: 'Available Inventory',
        value: pluralize(o.availableInventoryUnits, 'unit'),
        caption: `${pluralize(o.goodsCollections, 'collection')} completed`,
        accent: [29, 111, 165],
      },
      {
        label: 'Governance & Audit',
        value: `${fmtInt(o.openAnomalies)} open`,
        caption: `${pluralize(o.auditEvents, 'audit event')} retained`,
        accent: Number(o.openAnomalies || 0) > 0 ? [185, 28, 28] : PALETTE.brandMid,
      },
    ]);

    canvas.drawSectionHeading(
      'Operational Metrics Breakdown',
      'Comprehensive figures aggregated from live transactional, inventory, and audit ledger tables.'
    );
    canvas.drawMetricGrid([
      { label: 'Confirmed Money Value', value: fmtKes(o.confirmedMoneyValue, 2) },
      { label: 'Confirmed Money Donations', value: fmtInt(o.confirmedMoneyDonations) },
      { label: 'Verified Physical Donations', value: fmtInt(o.verifiedPhysicalDonations) },
      { label: 'Tracked Donation Lots', value: fmtInt(o.donationLots) },
      { label: 'Active Verified Students', value: fmtInt(o.activeStudents) },
      { label: 'Assistance Applications', value: fmtInt(o.applications) },
      { label: 'Completed Disbursements', value: fmtInt(o.disbursements) },
      { label: 'Malkia Web3 Aid Cases', value: fmtInt(o.malkiaCases) },
      { label: 'Available Stock Units', value: fmtInt(o.availableInventoryUnits) },
      { label: 'Completed Goods Collections', value: fmtInt(o.goodsCollections) },
      { label: 'Registered Portal Accounts', value: fmtInt(o.users) },
      { label: 'Pending Bank Deposits', value: fmtInt(o.pendingBankDeposits) },
      { label: 'Open Anomalies & Alerts', value: fmtInt(o.openAnomalies) },
      { label: 'Retained Audit Events', value: fmtInt(o.auditEvents) },
    ]);

    canvas.drawSectionHeading('Program Activity Distribution');
    canvas.drawBreakdownBars([
      { label: 'Confirmed Money Donations', value: Number(o.confirmedMoneyDonations || 0), color: PALETTE.brandMid },
      { label: 'Verified Physical Donations', value: Number(o.verifiedPhysicalDonations || 0), color: PALETTE.gold },
      { label: 'Student Assistance Applications', value: Number(o.applications || 0), color: [29, 111, 165] },
      { label: 'Disbursements Executed', value: Number(o.disbursements || 0), color: [21, 128, 61] },
      { label: 'Goods Collections Completed', value: Number(o.goodsCollections || 0), color: [100, 116, 139] },
    ]);

    canvas.drawGovernanceSignOff(computeDigest({ reportType: normalizedType, overview: o, dateStamp }));
    return { buffer: canvas.finalize(), filename, contentType };
  }

  if (normalizedType === 'donations') {
    const entries = [];
    let totalMoneyKes = 0;
    let moneyCount = 0;
    let physicalCount = 0;
    let anonCount = 0;
    let aliasCount = 0;
    let namedCount = 0;

    for (const m of data.moneyDonations ?? []) {
      const donor = donorDisplay(m.donorProfile);
      const amountNum = Number(m.amount ?? 0);
      totalMoneyKes += amountNum;
      moneyCount += 1;
      if (donor.mode === 'REAL_NAME') namedCount += 1;
      else if (donor.mode === 'ALIAS') aliasCount += 1;
      else anonCount += 1;
      entries.push({
        reference: `MNY-${String(m.id).slice(0, 8).toUpperCase()}`,
        category: 'MONEY',
        donorDisplay: donor.name,
        privacyMode: donor.mode,
        contribution: fmtKes(amountNum, 2),
        channel: formatLabel(m.channel ?? 'MPESA'),
        status: m.status,
        date: humanDate(m.confirmedAt ?? m.createdAt),
        isoDate: isoDate(m.confirmedAt ?? m.createdAt),
        sortTs: new Date(m.confirmedAt ?? m.createdAt ?? 0).getTime(),
      });
    }
    for (const p of data.physicalDonations ?? []) {
      const donor = donorDisplay(p.donorProfile);
      physicalCount += 1;
      if (donor.mode === 'REAL_NAME') namedCount += 1;
      else if (donor.mode === 'ALIAS') aliasCount += 1;
      else anonCount += 1;
      const summary = (p.lines ?? [])
        .map((l) =>
          l.lineType === 'CASH' && l.declaredValue
            ? `${fmtKes(l.declaredValue)} cash`
            : `${l.quantity} ${l.unit} ${l.itemName}`
        )
        .join('; ');
      entries.push({
        reference: `PHY-${String(p.id).slice(0, 8).toUpperCase()}`,
        category: p.kind ?? 'GOODS',
        donorDisplay: donor.name,
        privacyMode: donor.mode,
        contribution: summary || p.kind || 'GOODS',
        channel: 'Physical Desk',
        status: p.status,
        date: humanDate(p.confirmedAt ?? p.createdAt),
        isoDate: isoDate(p.confirmedAt ?? p.createdAt),
        sortTs: new Date(p.confirmedAt ?? p.createdAt ?? 0).getTime(),
      });
    }
    entries.sort((a, b) => b.sortTs - a.sortTs);

    if (normalizedFormat === 'csv') {
      const headers = ['Reference', 'Category', 'Donor Display', 'Privacy Mode', 'Contribution', 'Channel', 'Status', 'Date'];
      const rows = entries.map((e) => [
        e.reference,
        e.category,
        e.donorDisplay,
        e.privacyMode,
        e.contribution,
        e.channel,
        e.status,
        e.isoDate,
      ]);
      return { buffer: renderCsv(headers, rows), filename, contentType };
    }

    const canvas = createExecutiveReportCanvas({
      title: 'Donations Ledger Report',
      subtitle: 'Confirmed monetary contributions and verified physical goods handovers with privacy compliance.',
      docRef: `DOC-DON-${compactDate}`,
      generatedAt,
    });

    canvas.drawKpiCards([
      { label: 'Total Monetary Inflow', value: fmtKes(totalMoneyKes, 2), caption: `${fmtInt(moneyCount)} confirmed payments`, accent: PALETTE.brandMid },
      { label: 'Physical Handovers', value: fmtInt(physicalCount), caption: 'Verified desk receipts', accent: PALETTE.gold },
      { label: 'Total Contributions', value: fmtInt(entries.length), caption: 'Money & in-kind combined', accent: [29, 111, 165] },
      { label: 'Donor Privacy Split', value: `${aliasCount + anonCount} private`, caption: `${anonCount} anon | ${aliasCount} alias | ${namedCount} named`, accent: [71, 85, 105] },
    ]);

    canvas.drawSectionHeading(
      'Confirmed Money & Physical Donations',
      'Each donor identity is rendered strictly according to the privacy mode selected in their donor dashboard.'
    );
    canvas.drawTable(
      [
        { key: 'reference', header: 'Reference', width: 70, font: 'F2', size: 7.5 },
        { key: 'donorDisplay', header: 'Donor Display', width: 110, font: 'F1', size: 7.8 },
        { key: 'privacyMode', header: 'Privacy', width: 64, pill: true },
        { key: 'contribution', header: 'Contribution', width: 102, font: 'F1', size: 7.8, align: 'right' },
        { key: 'channel', header: 'Channel', width: 68, size: 7.6 },
        { key: 'status', header: 'Status', width: 68, pill: true },
        { key: 'date', header: 'Date', width: 58, size: 7.4, align: 'right', color: PALETTE.muted },
      ],
      entries,
      {
        emptyText: 'No confirmed money or physical donations have been recorded yet.',
        summaryRow: {
          reference: 'TOTAL',
          donorDisplay: pluralize(entries.length, 'confirmed entry', 'confirmed entries'),
          contribution: fmtKes(totalMoneyKes, 2),
        },
      }
    );

    canvas.drawGovernanceSignOff(computeDigest({ reportType: normalizedType, count: entries.length, totalMoneyKes, dateStamp }));
    return { buffer: canvas.finalize(), filename, contentType };
  }

  if (normalizedType === 'applications') {
    const apps = data.applications ?? [];
    let totalRequested = 0;
    let approvedCount = 0;
    let pendingCount = 0;
    let declinedCount = 0;

    const entries = apps.map((app) => {
      const reqAmt = Number(app.requestedAmount ?? 0);
      totalRequested += reqAmt;
      if (['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(app.status)) approvedCount += 1;
      else if (['REJECTED', 'DECLINED', 'CANCELLED'].includes(app.status)) declinedCount += 1;
      else pendingCount += 1;

      return {
        reference: app.reference,
        regNo: app.student?.registrationNumber ?? '-',
        studentName: app.student?.fullName ?? '-',
        semester: app.semester?.code ?? '-',
        type: app.type,
        requested: fmtKes(reqAmt),
        requestedRaw: String(app.requestedAmount ?? '0'),
        status: app.status,
        disbursement: app.disbursement?.status ?? 'NONE',
        date: humanDate(app.submittedAt ?? app.createdAt),
        isoDate: isoDate(app.submittedAt ?? app.createdAt),
      };
    });

    if (normalizedFormat === 'csv') {
      const headers = [
        'Reference',
        'Registration No',
        'Student Name',
        'Semester',
        'Type',
        'Requested (KES)',
        'Status',
        'Disbursement',
        'Submitted Date',
      ];
      const rows = entries.map((e) => [
        e.reference,
        e.regNo,
        e.studentName,
        e.semester,
        e.type,
        e.requestedRaw,
        e.status,
        e.disbursement,
        e.isoDate,
      ]);
      return { buffer: renderCsv(headers, rows), filename, contentType };
    }

    const canvas = createExecutiveReportCanvas({
      title: 'Student Applications & Disbursements Report',
      subtitle: 'Audit register of student assistance requests, committee vetting outcomes, and payout status.',
      docRef: `DOC-APP-${compactDate}`,
      generatedAt,
    });

    canvas.drawKpiCards([
      { label: 'Total Applications', value: fmtInt(entries.length), caption: 'All recorded semesters', accent: PALETTE.brandMid },
      { label: 'Total Requested', value: fmtKes(totalRequested), caption: 'Tuition & upkeep combined', accent: PALETTE.gold },
      { label: 'Approved / Funded', value: fmtInt(approvedCount), caption: 'Cleared 2-of-3 quorum', accent: [21, 128, 61] },
      { label: 'Pending / Declined', value: `${fmtInt(pendingCount)} / ${fmtInt(declinedCount)}`, caption: 'Active review vs closed', accent: [146, 64, 14] },
    ]);

    canvas.drawSectionHeading(
      'Application & Payout Register',
      'Confidential administrative view for committee oversight and financial reconciliation.'
    );
    canvas.drawTable(
      [
        { key: 'caseCode', header: 'Case Ref', width: 68, font: 'F2', size: 7.4 },
        { key: 'studentName', header: 'Student', width: 88, font: 'F1', size: 7.8 },
        { key: 'regNo', header: 'Reg No.', width: 86, font: 'F2', size: 7.3 },
        { key: 'type', header: 'Type', width: 46, size: 7.5 },
        { key: 'requested', header: 'Requested', width: 62, font: 'F1', size: 7.8, align: 'right' },
        { key: 'status', header: 'Status', width: 88, pill: true },
        { key: 'disbursement', header: 'Payout', width: 46, size: 7.2 },
        { key: 'date', header: 'Date', width: 56, size: 7.3, align: 'right', color: PALETTE.muted },
      ],
      entries.map((e) => ({ ...e, caseCode: `CASE-${String(e.reference).slice(-8)}` })),
      {
        emptyText: 'No student assistance applications have been recorded yet.',
        summaryRow: {
          caseCode: 'TOTAL',
          studentName: pluralize(entries.length, 'application'),
          requested: fmtKes(totalRequested),
        },
      }
    );

    canvas.drawGovernanceSignOff(computeDigest({ reportType: normalizedType, count: entries.length, totalRequested, dateStamp }));
    return { buffer: canvas.finalize(), filename, contentType };
  }

  // inventory
  const batches = data.inventoryBatches ?? [];
  let totalAvail = 0;
  let totalReserved = 0;
  let totalIssued = 0;
  let totalReceived = 0;

  const entries = batches.map((batch) => {
    const rec = Number(batch.receivedQuantity ?? 0);
    const avail = Number(batch.availableQuantity ?? 0);
    const resv = Number(batch.reservedQuantity ?? 0);
    const iss = Number(batch.issuedQuantity ?? 0);
    totalReceived += rec;
    totalAvail += avail;
    totalReserved += resv;
    totalIssued += iss;
    return {
      batchNumber: batch.batchNumber,
      item: batch.item?.name ?? '-',
      category: batch.item?.category?.name ?? '-',
      unit: batch.item?.unit ?? '',
      location: batch.location?.name ?? '-',
      received: String(rec),
      available: `${avail} ${batch.item?.unit ?? ''}`.trim(),
      availableRaw: String(avail),
      reserved: String(resv),
      issued: String(iss),
      status: batch.status,
      expiry: batch.expiresAt ? humanDate(batch.expiresAt) : 'No expiry',
      expiryIso: isoDate(batch.expiresAt),
    };
  });

  if (normalizedFormat === 'csv') {
    const headers = [
      'Batch Number',
      'Item',
      'Category',
      'Unit',
      'Location',
      'Received',
      'Available',
      'Reserved',
      'Issued',
      'Status',
      'Expiry Date',
    ];
    const rows = entries.map((e) => [
      e.batchNumber,
      e.item,
      e.category,
      e.unit,
      e.location,
      e.received,
      e.availableRaw,
      e.reserved,
      e.issued,
      e.status,
      e.expiryIso,
    ]);
    return { buffer: renderCsv(headers, rows), filename, contentType };
  }

  const canvas = createExecutiveReportCanvas({
    title: 'Inventory & Stock Balances Report',
    subtitle: 'Batch-level ledger of received, available, reserved, and issued essentials across store locations.',
    docRef: `DOC-INV-${compactDate}`,
    generatedAt,
  });

  canvas.drawKpiCards([
    { label: 'Total Batches', value: fmtInt(entries.length), caption: `${pluralize(totalReceived, 'unit')} received`, accent: PALETTE.brandMid },
    { label: 'Available Stock', value: pluralize(totalAvail, 'unit'), caption: 'Ready for student collection', accent: [21, 128, 61] },
    { label: 'Reserved Stock', value: pluralize(totalReserved, 'unit'), caption: 'Allocated awaiting handover', accent: PALETTE.gold },
    { label: 'Issued to Students', value: pluralize(totalIssued, 'unit'), caption: 'Verified desk collections', accent: [29, 111, 165] },
  ]);

  canvas.drawSectionHeading(
    'Batch Stock Ledger',
    'Balances reflect live stock movements including confirmed receipts, reservations, issues, and audited adjustments.'
  );
  canvas.drawTable(
    [
      { key: 'batchNumber', header: 'Batch No.', width: 72, font: 'F2', size: 7.4 },
      { key: 'item', header: 'Item', width: 86, font: 'F1', size: 7.8 },
      { key: 'category', header: 'Category', width: 68, size: 7.5 },
      { key: 'location', header: 'Location', width: 62, size: 7.5 },
      { key: 'available', header: 'Available', width: 58, font: 'F1', size: 7.8, align: 'right' },
      { key: 'reserved', header: 'Res.', width: 28, size: 7.5, align: 'right' },
      { key: 'issued', header: 'Iss.', width: 28, size: 7.5, align: 'right' },
      { key: 'status', header: 'Status', width: 78, pill: true },
      { key: 'expiry', header: 'Expiry', width: 60, size: 7.3, align: 'right', color: PALETTE.muted },
    ],
    entries,
    {
      emptyText: 'No inventory batches are currently booked in store locations.',
      summaryRow: {
        batchNumber: 'TOTAL',
        item: pluralize(entries.length, 'batch', 'batches'),
        available: pluralize(totalAvail, 'unit'),
        reserved: fmtInt(totalReserved),
        issued: fmtInt(totalIssued),
      },
    }
  );

  canvas.drawGovernanceSignOff(computeDigest({ reportType: normalizedType, count: entries.length, totalAvail, dateStamp }));
  return { buffer: canvas.finalize(), filename, contentType };
}
