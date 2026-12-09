'use strict';

import { createHash } from 'node:crypto';
import { prisma } from '@charitychain/database';
import { ValidationError } from '../../errors/ValidationError.js';
import { createPdfDocument, fitPdfText, wrapPdfText } from '../../utils/pdfBuilder.js';
import { assertCanReadCommittee } from './committee.policy.js';

const ALLOWED_TYPES = new Set(['activity', 'decisions', 'commitments', 'members']);
const ALLOWED_FORMATS = new Set(['pdf', 'csv']);
const ALLOWED_CATEGORIES = new Set(['ALL', 'CASH', 'GOODS']);

const SEAT_SLOTS = [
  { seat: 'CHAIRPERSON', label: 'Committee member 1' },
  { seat: 'TREASURER', label: 'Committee member 2' },
  { seat: 'SECRETARY', label: 'Committee member 3' },
];

const SEAT_LABEL_BY_CODE = Object.fromEntries(SEAT_SLOTS.map((s) => [s.seat, s.label]));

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
  if (['APPROVE', 'APPROVED', 'FUNDED', 'ACTIVE', 'COMPLETED', 'VERIFIED'].includes(key)) {
    return { bg: [220, 245, 230], color: [17, 94, 52] };
  }
  if (['SUBMITTED', 'MANUAL_REVIEW', 'VETTING', 'AWAITING_APPROVALS', 'PENDING'].includes(key)) {
    return { bg: [254, 243, 206], color: [146, 64, 14] };
  }
  if (['DECLINE', 'DECLINED', 'REJECTED', 'SUSPENDED', 'ENDED'].includes(key)) {
    return { bg: [253, 226, 226], color: [153, 27, 27] };
  }
  if (['DISBURSEMENT_PENDING', 'GOODS'].includes(key)) {
    return { bg: [224, 242, 254], color: [7, 89, 133] };
  }
  return { bg: [238, 242, 246], color: [71, 85, 105] };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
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

function fmtKes(value) {
  const num = Number(value ?? 0);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { maximumFractionDigits: 0 })
    : '0';
  return `KES ${formatted}`;
}

function fmtInt(value) {
  return Number(value ?? 0).toLocaleString('en-US');
}

function formatLabel(value) {
  const key = String(value ?? '').toUpperCase();
  if (key === 'APPROVE') return 'Approved';
  if (key === 'DECLINE') return 'Rejected';
  if (key === 'GOODS') return 'Physical Goods';
  return String(value ?? '-')
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatRequestedGoods(items) {
  if (!Array.isArray(items) || items.length === 0) return 'Physical goods';
  return items
    .map((entry) => `${Number(entry.quantity ?? 1)}${entry.unit ? ` ${entry.unit}` : ''} ${entry.itemName ?? 'Item'}`)
    .join(', ');
}

function formatRequestedValue(app) {
  if (String(app.type).toUpperCase() === 'GOODS') {
    return formatRequestedGoods(app.requestedItems);
  }
  return fmtKes(app.requestedAmount);
}

function computeDigest(payload) {
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

function createCommitteePdfCanvas({ title, subtitle, docRef, generatedAt, generatedBy }) {
  const doc = createPdfDocument({ width: 612, height: 792 });
  let y = 660;

  function drawCoverHeader() {
    doc.drawFilledRect(0, 682, 612, 110, PALETTE.brandDark);
    doc.drawFilledRect(0, 678.5, 612, 3.5, PALETTE.gold);

    doc.drawRoundedRect(MARGIN_X, 740, 30, 30, 6, {
      fill: PALETTE.headerBadgeBg,
      stroke: PALETTE.gold,
      lineWidth: 1.2,
    });
    doc.drawText('CC', { x: MARGIN_X + 7, y: 751, font: 'F1', size: 11, color: PALETTE.gold });

    doc.drawText('CHARITYCHAIN FOUNDATION', { x: MARGIN_X + 39, y: 757, font: 'F1', size: 11.5, color: PALETTE.white });
    doc.drawText('COMMITTEE GOVERNANCE & 2-OF-3 DECISIONS LEDGER', {
      x: MARGIN_X + 39,
      y: 744,
      font: 'F3',
      size: 7.5,
      color: PALETTE.brandMint,
    });

    doc.drawText(fitPdfText(title, 360, 'F1', 15), {
      x: MARGIN_X,
      y: 712,
      font: 'F1',
      size: 15,
      color: PALETTE.white,
    });
    doc.drawText(fitPdfText(subtitle, 375, 'F3', 8.5), {
      x: MARGIN_X,
      y: 696,
      font: 'F3',
      size: 8.5,
      color: PALETTE.brandMint,
    });

    const pillW = 120;
    doc.drawRoundedRect(RIGHT_X - pillW, 754, pillW, 15, 7.5, {
      fill: PALETTE.headerBadgeBg,
      stroke: PALETTE.gold,
      lineWidth: 0.6,
    });
    doc.drawRightText('COMMITTEE REPORT', {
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
    doc.drawRightText(`Prepared by: ${fitPdfText(generatedBy || 'Committee', 140, 'F3', 7.8)}`, {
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
    doc.drawText(`CHARITYCHAIN COMMITTEE  |  ${fitPdfText(title, 330, 'F1', 9.5)} (Continued)`, {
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
      doc.drawText(fitPdfText(String(card.value), cardW - 18, 'F1', 13), {
        x: cx + 10,
        y: cardBottom + 24,
        font: 'F1',
        size: 13,
        color: index === 0 ? PALETTE.brandDark : PALETTE.ink,
      });
      if (card.caption) {
        doc.drawText(fitPdfText(card.caption, cardW - 18, 'F3', 7.2), {
          x: cx + 10,
          y: cardBottom + 10,
          font: 'F3',
          size: 7.2,
          color: PALETTE.muted,
        });
      }
    });

    y = cardBottom - 20;
  }

  function drawBreakdownBars(items) {
    const maxVal = Math.max(1, ...items.map((item) => Number(item.value || 0)));
    const total = items.reduce((sum, item) => sum + Number(item.value || 0), 0) || 1;
    const labelW = 165;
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

  function drawTable(columns, rows, { emptyText = 'No committee records available for this view.', summaryRow = null } = {}) {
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
            size: 7,
            color: PALETTE.white,
          });
        } else {
          doc.drawText(col.header.toUpperCase(), {
            x: cx + 6,
            y: y - 9,
            font: 'F1',
            size: 7,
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
      doc.drawRoundedRect(MARGIN_X, y - 24, CONTENT_W, 28, 4, {
        fill: PALETTE.brandTint,
        stroke: PALETTE.border,
        lineWidth: 0.5,
      });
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
        const size = col.size ?? 7.9;
        const textY = rowBottom + 7.5;

        if (col.pill) {
          const style = statusStyle(text);
          const pillLabel = fitPdfText(formatLabel(text).toUpperCase(), col.width - 14, 'F1', 6.3);
          doc.drawPill(pillLabel, {
            x: cx + 5,
            y: textY - 0.5,
            font: 'F1',
            size: 6.3,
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
            doc.drawRightText(fitPdfText(String(text), col.width - 10, 'F1', 8), {
              rightX: cx + col.width - 6,
              y: sumBottom + 7.5,
              font: 'F1',
              size: 8,
              color: PALETTE.brandDark,
            });
          } else {
            doc.drawText(fitPdfText(String(text), col.width - 10, 'F1', 8), {
              x: cx + 6,
              y: sumBottom + 7.5,
              font: 'F1',
              size: 8,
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
    ensureSpace(100);
    const boxH = 84;
    const boxBottom = y - boxH;
    doc.drawRoundedRect(MARGIN_X, boxBottom, CONTENT_W, boxH, 6, {
      fill: PALETTE.brandTint,
      stroke: PALETTE.border,
      lineWidth: 0.75,
    });
    doc.drawFilledRect(MARGIN_X, boxBottom + 6, 3.5, boxH - 12, PALETTE.gold);

    doc.drawText('COMMITTEE GOVERNANCE ATTESTATION & INTEGRITY', {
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
      'Generated directly from CharityChain verified 2-of-3 committee decision and student assistance records.',
      {
        x: MARGIN_X + 12,
        y: boxBottom + boxH - 43,
        font: 'F3',
        size: 7.5,
        color: PALETTE.muted,
      }
    );
    doc.drawLine(MARGIN_X + 12, boxBottom + 20, MARGIN_X + 210, boxBottom + 20, PALETTE.border, 0.75);
    doc.drawText('Committee Reviewer Signature & Date', {
      x: MARGIN_X + 12,
      y: boxBottom + 9,
      font: 'F3',
      size: 7,
      color: PALETTE.muted,
    });
    doc.drawLine(MARGIN_X + 270, boxBottom + 20, RIGHT_X - 16, boxBottom + 20, PALETTE.border, 0.75);
    doc.drawText('Verification Counter-Signature & Stamp', {
      x: MARGIN_X + 270,
      y: boxBottom + 9,
      font: 'F3',
      size: 7,
      color: PALETTE.muted,
    });
    y = boxBottom - 12;
  }

  function finish() {
    doc.forEachPage((pageNumber, totalPages) => {
      doc.drawLine(MARGIN_X, 42, RIGHT_X, 42, PALETTE.border, 0.6);
      doc.drawText(`CharityChain Foundation  |  Committee Governance Report  |  Ref: ${docRef}`, {
        x: MARGIN_X,
        y: 28,
        font: 'F3',
        size: 7.3,
        color: PALETTE.muted,
      });
      doc.drawRightText(`Page ${pageNumber} of ${totalPages}`, {
        rightX: RIGHT_X,
        y: 28,
        font: 'F1',
        size: 7.5,
        color: PALETTE.brandDark,
      });
    });
    return doc.toBuffer();
  }

  drawCoverHeader();
  return { drawSectionHeading, drawKpiCards, drawBreakdownBars, drawTable, drawGovernanceSignOff, finish };
}

async function loadCommitteeDataset(database, category = 'ALL') {
  const now = new Date();
  const [rawApplications, memberships, allDecisions] = await Promise.all([
    database.assistanceApplication.findMany({
      where: { status: { notIn: ['DRAFT', 'CANCELLED'] } },
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: {
        student: { select: { fullName: true, registrationNumber: true, programme: true } },
        semester: { select: { code: true, name: true, academicYear: true } },
        disbursement: { select: { id: true, status: true, amount: true, completedAt: true } },
        eligibilityChecks: {
          where: { checked: true },
          include: {
            criterion: { select: { title: true, category: true, displayOrder: true } },
            checkedBy: { select: { name: true } },
          },
        },
        approvalRounds: {
          orderBy: { sequence: 'desc' },
          take: 1,
          include: {
            decisions: {
              orderBy: { signedAt: 'asc' },
              include: {
                membership: {
                  select: {
                    id: true,
                    seat: true,
                    user: { select: { id: true, name: true, email: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    database.committeeMembership.findMany({
      orderBy: { appointedAt: 'asc' },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    }),
    database.approvalDecision.findMany({
      orderBy: { signedAt: 'desc' },
      take: 500,
      include: {
        membership: {
          select: {
            id: true,
            seat: true,
            user: { select: { id: true, name: true, email: true } },
          },
        },
        round: {
          select: {
            application: {
              select: {
                id: true,
                reference: true,
                type: true,
                requestedAmount: true,
                requestedItems: true,
                status: true,
                semester: { select: { code: true } },
                student: { select: { fullName: true, registrationNumber: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const matchesCategory = (appType) => {
    const normalized = String(appType ?? '').toUpperCase();
    if (category === 'GOODS') return normalized === 'GOODS';
    if (category === 'CASH') return normalized !== 'GOODS';
    return true;
  };

  const applications = rawApplications
    .filter((app) => matchesCategory(app.type))
    .map((app) => {
      const round = app.approvalRounds[0] ?? null;
      const decisions = round?.decisions ?? [];
      const approvals = decisions.filter((d) => d.decision === 'APPROVE').length;
      const declines = decisions.filter((d) => d.decision === 'DECLINE').length;
      const threshold = round?.threshold ?? 2;
      const checkedTitles = app.eligibilityChecks
        .sort((a, b) => (a.criterion?.displayOrder ?? 0) - (b.criterion?.displayOrder ?? 0))
        .map((c) => c.criterion?.title)
        .filter(Boolean);
      const goodsItems = Array.isArray(app.requestedItems) ? app.requestedItems : [];
      const goodsUnits = goodsItems.reduce((sum, item) => sum + Number(item.quantity ?? 1), 0);

      return {
        id: app.id,
        reference: app.reference,
        caseCode: `CASE-${app.reference.slice(-8)}`,
        type: app.type,
        isGoods: String(app.type).toUpperCase() === 'GOODS',
        requestedAmount: Number(app.requestedAmount ?? 0),
        requestedItems: goodsItems,
        goodsUnits,
        requestedSummary: formatRequestedValue(app),
        status: app.status,
        studentName: app.student?.fullName ?? 'Unknown student',
        registrationNumber: app.student?.registrationNumber ?? '-',
        programme: app.student?.programme ?? '-',
        semesterCode: app.semester?.code ?? '-',
        approvals,
        declines,
        threshold,
        quorumTally: `${approvals}/${threshold} Apr, ${declines}/${threshold} Rej`,
        checkedCriteria: checkedTitles,
        disbursementStatus: app.disbursement?.status ?? null,
        disbursementAmount: app.disbursement ? Number(app.disbursement.amount ?? 0) : null,
        submittedAt: app.submittedAt ?? app.createdAt,
        completedAt: app.completedAt ?? null,
        votes: decisions.map((d) => ({
          id: d.id,
          seat: d.membership?.seat ?? '',
          slotLabel: SEAT_LABEL_BY_CODE[d.membership?.seat] ?? 'Committee member',
          reviewerName: d.membership?.user?.name ?? 'Committee member',
          decision: d.decision,
          rationale: d.rationale,
          signedAt: d.signedAt,
          criteriaChecked: Array.isArray(d.criteriaSnapshot)
            ? d.criteriaSnapshot.filter((c) => c.checked).map((c) => c.title)
            : [],
        })),
      };
    });

  const voteRecords = allDecisions
    .filter((d) => d.round?.application && matchesCategory(d.round.application.type))
    .map((d) => {
      const app = d.round.application;
      const checked = Array.isArray(d.criteriaSnapshot)
        ? d.criteriaSnapshot.filter((c) => c.checked).map((c) => c.title)
        : [];
      return {
        id: d.id,
        applicationId: app.id,
        reference: app.reference,
        caseCode: `CASE-${app.reference.slice(-8)}`,
        type: app.type,
        requestedSummary: formatRequestedValue(app),
        applicationStatus: app.status,
        semesterCode: app.semester?.code ?? '-',
        studentName: app.student?.fullName ?? 'Unknown student',
        registrationNumber: app.student?.registrationNumber ?? '-',
        seat: d.membership?.seat ?? '',
        slotLabel: SEAT_LABEL_BY_CODE[d.membership?.seat] ?? 'Committee member',
        reviewerName: d.membership?.user?.name ?? 'Committee member',
        reviewerEmail: d.membership?.user?.email ?? '-',
        decision: d.decision,
        rationale: d.rationale,
        checkedCriteria: checked,
        signedAt: d.signedAt,
      };
    });

  const activeBySeat = new Map();
  for (const m of memberships) {
    if (m.status === 'ACTIVE' && m.termStartsAt <= now && m.termEndsAt > now && !activeBySeat.has(m.seat)) {
      activeBySeat.set(m.seat, m);
    }
  }

  const memberActivity = SEAT_SLOTS.map(({ seat, label }) => {
    const holder = activeBySeat.get(seat) ?? memberships.find((m) => m.seat === seat) ?? null;
    const seatVotes = voteRecords.filter((v) => v.seat === seat);
    const approvals = seatVotes.filter((v) => v.decision === 'APPROVE').length;
    const declines = seatVotes.filter((v) => v.decision === 'DECLINE').length;
    const totalVotes = seatVotes.length;
    const approvalRate = totalVotes > 0 ? Math.round((approvals / totalVotes) * 100) : 0;
    return {
      seat,
      slotLabel: label,
      assigned: Boolean(holder),
      status: holder?.status ?? 'VACANT',
      memberName: holder?.user?.name ?? 'Unassigned slot',
      memberEmail: holder?.user?.email ?? '-',
      approvals,
      declines,
      totalVotes,
      approvalRate,
      lastVotedAt: seatVotes[0]?.signedAt ?? null,
    };
  });

  const approvedApps = applications.filter((a) =>
    ['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(a.status)
  );
  const declinedApps = applications.filter((a) => ['DECLINED', 'REJECTED'].includes(a.status));
  const awaitingVotesApps = applications.filter((a) => a.status === 'AWAITING_APPROVALS');
  const pendingReviewApps = applications.filter((a) =>
    ['SUBMITTED', 'VETTING', 'MANUAL_REVIEW', 'VERIFIED'].includes(a.status)
  );

  const cashApps = applications.filter((a) => !a.isGoods);
  const goodsApps = applications.filter((a) => a.isGoods);
  const approvedCashApps = approvedApps.filter((a) => !a.isGoods);
  const approvedGoodsApps = approvedApps.filter((a) => a.isGoods);

  const totalCashCommitted = approvedCashApps.reduce((sum, a) => sum + a.requestedAmount, 0);
  const totalCashDisbursed = approvedCashApps
    .filter((a) => a.status === 'FUNDED' || a.disbursementStatus === 'COMPLETED')
    .reduce((sum, a) => sum + (a.disbursementAmount ?? a.requestedAmount), 0);
  const totalGoodsUnitsApproved = approvedGoodsApps.reduce((sum, a) => sum + a.goodsUnits, 0);

  return {
    generatedAt: now,
    category,
    applications,
    approvedApps,
    declinedApps,
    awaitingVotesApps,
    pendingReviewApps,
    cashApps,
    goodsApps,
    approvedCashApps,
    approvedGoodsApps,
    voteRecords,
    memberActivity,
    metrics: {
      totalApplications: applications.length,
      pendingReview: pendingReviewApps.length,
      awaitingVotes: awaitingVotesApps.length,
      approvedCount: approvedApps.length,
      declinedCount: declinedApps.length,
      cashCount: cashApps.length,
      goodsCount: goodsApps.length,
      approvedCashCount: approvedCashApps.length,
      approvedGoodsCount: approvedGoodsApps.length,
      totalCashCommitted,
      totalCashDisbursed,
      totalGoodsUnitsApproved,
      totalVotesCast: voteRecords.length,
      activeMembersCount: memberActivity.filter((m) => m.status === 'ACTIVE').length,
    },
  };
}

export function createCommitteeReportsService(database = prisma) {
  return {
    async summary(auth, rawCategory = 'ALL') {
      assertCanReadCommittee(auth);
      const category = String(rawCategory || 'ALL').toUpperCase();
      if (!ALLOWED_CATEGORIES.has(category)) {
        throw new ValidationError('Category filter must be ALL, CASH, or GOODS.');
      }
      const data = await loadCommitteeDataset(database, category);
      return {
        generatedAt: data.generatedAt.toISOString(),
        category: data.category,
        metrics: data.metrics,
        memberActivity: data.memberActivity,
        recentDecisions: data.applications.slice(0, 25),
      };
    },

    async generate(auth, reportType, format = 'pdf', rawCategory = 'ALL') {
      assertCanReadCommittee(auth);
      const normalizedType = String(reportType || '').toLowerCase();
      const normalizedFormat = String(format || 'pdf').toLowerCase();
      const category = String(rawCategory || 'ALL').toUpperCase();

      if (!ALLOWED_TYPES.has(normalizedType)) {
        throw new ValidationError('Unsupported committee report type. Choose activity, decisions, commitments, or members.');
      }
      if (!ALLOWED_FORMATS.has(normalizedFormat)) {
        throw new ValidationError('Unsupported format. Choose pdf or csv.');
      }
      if (!ALLOWED_CATEGORIES.has(category)) {
        throw new ValidationError('Category filter must be ALL, CASH, or GOODS.');
      }

      const data = await loadCommitteeDataset(database, category);
      const dateStamp = isoDate(data.generatedAt);
      const scopeSuffix = category === 'ALL' ? '' : `-${category.toLowerCase()}`;
      const filename = `charitychain-committee-${normalizedType}${scopeSuffix}-${dateStamp}.${normalizedFormat}`;
      const contentType = normalizedFormat === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8';
      const scopeLabel =
        category === 'CASH'
          ? 'Cash assistance (Tuition & Upkeep)'
          : category === 'GOODS'
            ? 'Physical goods requests'
            : 'All assistance requests (Cash & Physical goods)';
      const docRef = `CC-COM-${normalizedType.slice(0, 3).toUpperCase()}-${dateStamp.replaceAll('-', '')}`;
      const preparedBy = auth.user?.name || auth.user?.email || 'Committee Reviewer';

      if (normalizedType === 'activity') {
        if (normalizedFormat === 'csv') {
          const headers = [
            'Case Code',
            'Reference',
            'Student Name',
            'Registration No',
            'Support Type',
            'Requested',
            'Semester',
            'Status',
            'Approvals',
            'Rejections',
            'Checked Criteria',
            'Submitted Date',
          ];
          const rows = data.applications.map((a) => [
            a.caseCode,
            a.reference,
            a.studentName,
            a.registrationNumber,
            formatLabel(a.type),
            a.requestedSummary,
            a.semesterCode,
            a.status,
            a.approvals,
            a.declines,
            a.checkedCriteria.join('; ') || '-',
            isoDate(a.submittedAt),
          ]);
          return { buffer: renderCsv(headers, rows), contentType, filename };
        }

        const pdf = createCommitteePdfCanvas({
          title: 'Committee Activity Executive Report',
          subtitle: `${scopeLabel} — 2-of-3 quorum outcomes, reviewer activity, and case register`,
          docRef,
          generatedAt: data.generatedAt,
          generatedBy: preparedBy,
        });

        pdf.drawSectionHeading(
          'Executive Committee Summary',
          'Live operational totals for student assistance cases reviewed under independent 2-of-3 committee governance.'
        );
        pdf.drawKpiCards([
          {
            label: 'Total Cases',
            value: fmtInt(data.metrics.totalApplications),
            caption: `${fmtInt(data.metrics.cashCount)} cash, ${fmtInt(data.metrics.goodsCount)} goods`,
            accent: PALETTE.brandMid,
          },
          {
            label: 'Approved',
            value: fmtInt(data.metrics.approvedCount),
            caption: `${fmtInt(data.metrics.declinedCount)} declined / rejected`,
            accent: [22, 163, 74],
          },
          {
            label: 'Cash Committed',
            value: fmtKes(data.metrics.totalCashCommitted),
            caption: `${fmtInt(data.metrics.approvedCashCount)} approved cash cases`,
            accent: PALETTE.gold,
          },
          {
            label: 'Votes Recorded',
            value: fmtInt(data.metrics.totalVotesCast),
            caption: `${fmtInt(data.metrics.activeMembersCount)} of 3 committee seats active`,
            accent: [30, 90, 153],
          },
        ]);

        pdf.drawSectionHeading('Decision Outcomes & Request Mix');
        pdf.drawBreakdownBars([
          { label: 'Approved / Funded', value: data.metrics.approvedCount, color: [22, 163, 74] },
          { label: 'Awaiting 2-of-3 Votes', value: data.metrics.awaitingVotes, color: [37, 99, 235] },
          { label: 'Pending Initial Review', value: data.metrics.pendingReview, color: [217, 119, 6] },
          { label: 'Declined / Rejected', value: data.metrics.declinedCount, color: [220, 38, 38] },
        ]);

        pdf.drawSectionHeading('Committee Reviewer Participation');
        pdf.drawTable(
          [
            { header: 'Slot', key: 'slotLabel', width: 112, font: 'F1' },
            { header: 'Reviewer', key: 'memberName', width: 148 },
            { header: 'Status', key: 'status', width: 78, pill: true },
            { header: 'Approved', key: 'approvals', width: 62, align: 'right', font: 'F1' },
            { header: 'Rejected', key: 'declines', width: 62, align: 'right', font: 'F1' },
            { header: 'Total Votes', key: 'totalVotes', width: 78, align: 'right', font: 'F1' },
          ],
          data.memberActivity
        );

        pdf.drawSectionHeading('Committee Decisions Register');
        pdf.drawTable(
          [
            { header: 'Case', key: 'caseCode', width: 74, font: 'F2', size: 7.3 },
            { header: 'Student', key: 'studentName', width: 112 },
            { header: 'Type', key: 'typeLabel', width: 72 },
            { header: 'Requested', key: 'requestedSummary', width: 108, font: 'F1' },
            { header: 'Quorum', key: 'quorumTally', width: 66, size: 7.3 },
            { header: 'Status', key: 'status', width: 62, pill: true },
            { header: 'Date', key: 'date', width: 46, align: 'right', size: 7.3 },
          ],
          data.applications.slice(0, 60).map((a) => ({
            ...a,
            typeLabel: formatLabel(a.type),
            date: humanDate(a.submittedAt).slice(0, 6),
          })),
          {
            emptyText: 'No submitted student applications match the selected filter.',
          }
        );

        pdf.drawGovernanceSignOff(computeDigest({ docRef, metrics: data.metrics, count: data.applications.length }));
        return { buffer: pdf.finish(), contentType, filename };
      }

      if (normalizedType === 'decisions') {
        if (normalizedFormat === 'csv') {
          const headers = [
            'Case Code',
            'Reference',
            'Student Name',
            'Registration No',
            'Type',
            'Requested',
            'Committee Slot',
            'Reviewer Name',
            'Decision',
            'Rationale',
            'Checked Criteria',
            'Application Status',
            'Signed Timestamp',
          ];
          const rows = data.voteRecords.map((v) => [
            v.caseCode,
            v.reference,
            v.studentName,
            v.registrationNumber,
            formatLabel(v.type),
            v.requestedSummary,
            v.slotLabel,
            v.reviewerName,
            formatLabel(v.decision),
            v.rationale,
            v.checkedCriteria.join('; ') || '-',
            v.applicationStatus,
            v.signedAt ? new Date(v.signedAt).toISOString() : '',
          ]);
          return { buffer: renderCsv(headers, rows), contentType, filename };
        }

        const pdf = createCommitteePdfCanvas({
          title: '2-of-3 Committee Votes & Rationales',
          subtitle: `${scopeLabel} — Individual member decisions, rationales, and checked criteria`,
          docRef,
          generatedAt: data.generatedAt,
          generatedBy: preparedBy,
        });

        const totalApproveVotes = data.voteRecords.filter((v) => v.decision === 'APPROVE').length;
        const totalDeclineVotes = data.voteRecords.filter((v) => v.decision === 'DECLINE').length;

        pdf.drawSectionHeading(
          'Individual Committee Vote Ledger',
          'Every independent vote recorded by a committee member, including their written decision rationale.'
        );
        pdf.drawKpiCards([
          { label: 'Total Votes Cast', value: fmtInt(data.voteRecords.length), caption: 'Across all open & closed rounds' },
          { label: 'Approve Votes', value: fmtInt(totalApproveVotes), caption: 'Individual approve decisions', accent: [22, 163, 74] },
          { label: 'Reject Votes', value: fmtInt(totalDeclineVotes), caption: 'Individual reject decisions', accent: [220, 38, 38] },
        ]);

        pdf.drawTable(
          [
            { header: 'Case', key: 'caseCode', width: 68, font: 'F2', size: 7.2 },
            { header: 'Student', key: 'studentName', width: 92 },
            { header: 'Reviewer', key: 'reviewerName', width: 94 },
            { header: 'Vote', key: 'decision', width: 62, pill: true },
            { header: 'Rationale', key: 'rationale', width: 170, size: 7.4 },
            { header: 'Date', key: 'date', width: 54, align: 'right', size: 7.2 },
          ],
          data.voteRecords.slice(0, 80).map((v) => ({
            ...v,
            date: humanDate(v.signedAt),
          })),
          { emptyText: 'No individual committee votes have been recorded yet.' }
        );

        pdf.drawGovernanceSignOff(computeDigest({ docRef, votes: data.voteRecords.length, totalApproveVotes, totalDeclineVotes }));
        return { buffer: pdf.finish(), contentType, filename };
      }

      if (normalizedType === 'commitments') {
        if (normalizedFormat === 'csv') {
          const headers = [
            'Case Code',
            'Reference',
            'Student Name',
            'Registration No',
            'Support Type',
            'Approved Cash (KES)',
            'Approved Physical Goods',
            'Semester',
            'Status',
            'Disbursement Status',
            'Quorum Tally',
            'Date',
          ];
          const rows = data.approvedApps.map((a) => [
            a.caseCode,
            a.reference,
            a.studentName,
            a.registrationNumber,
            formatLabel(a.type),
            a.isGoods ? 0 : a.requestedAmount,
            a.isGoods ? a.requestedSummary : '-',
            a.semesterCode,
            a.status,
            a.disbursementStatus ?? (a.isGoods ? 'STORE_HANDOVER' : 'PENDING'),
            a.quorumTally,
            isoDate(a.completedAt ?? a.submittedAt),
          ]);
          return { buffer: renderCsv(headers, rows), contentType, filename };
        }

        const pdf = createCommitteePdfCanvas({
          title: 'Approved Funding & Goods Commitments',
          subtitle: `${scopeLabel} — Committee-approved cash allocations and physical store goods`,
          docRef,
          generatedAt: data.generatedAt,
          generatedBy: preparedBy,
        });

        pdf.drawSectionHeading(
          'Approved Assistance Commitments',
          'All applications that have reached 2-of-3 committee approval for financial disbursement or physical store issue.'
        );
        pdf.drawKpiCards([
          { label: 'Approved Cases', value: fmtInt(data.approvedApps.length), caption: 'Reached 2-of-3 approval' },
          { label: 'Cash Committed', value: fmtKes(data.metrics.totalCashCommitted), caption: `${fmtInt(data.metrics.approvedCashCount)} tuition/upkeep cases`, accent: PALETTE.gold },
          { label: 'Cash Disbursed', value: fmtKes(data.metrics.totalCashDisbursed), caption: 'Completed payouts', accent: [22, 163, 74] },
          { label: 'Goods Approved', value: fmtInt(data.metrics.totalGoodsUnitsApproved), caption: `${fmtInt(data.metrics.approvedGoodsCount)} physical goods requests`, accent: [30, 90, 153] },
        ]);

        pdf.drawSectionHeading('Approved Cash Commitments (Tuition & Upkeep)');
        pdf.drawTable(
          [
            { header: 'Case', key: 'caseCode', width: 76, font: 'F2', size: 7.3 },
            { header: 'Student', key: 'studentName', width: 126 },
            { header: 'Reg No', key: 'registrationNumber', width: 88, size: 7.4 },
            { header: 'Type', key: 'typeLabel', width: 64 },
            { header: 'Amount', key: 'amount', width: 84, align: 'right', font: 'F1' },
            { header: 'Status', key: 'status', width: 102, pill: true },
          ],
          data.approvedCashApps.map((a) => ({
            ...a,
            typeLabel: formatLabel(a.type),
            amount: fmtKes(a.requestedAmount),
          })),
          {
            emptyText: 'No approved cash commitments recorded yet.',
            summaryRow: data.approvedCashApps.length
              ? {
                  caseCode: 'TOTAL',
                  studentName: `${fmtInt(data.approvedCashApps.length)} approved cash requests`,
                  amount: fmtKes(data.metrics.totalCashCommitted),
                }
              : null,
          }
        );

        pdf.drawSectionHeading('Approved Physical Goods Commitments');
        pdf.drawTable(
          [
            { header: 'Case', key: 'caseCode', width: 76, font: 'F2', size: 7.3 },
            { header: 'Student', key: 'studentName', width: 120 },
            { header: 'Approved Items', key: 'requestedSummary', width: 190, font: 'F1' },
            { header: 'Units', key: 'goodsUnits', width: 52, align: 'right', font: 'F1' },
            { header: 'Status', key: 'status', width: 102, pill: true },
          ],
          data.approvedGoodsApps,
          {
            emptyText: 'No approved physical goods requests recorded yet.',
            summaryRow: data.approvedGoodsApps.length
              ? {
                  caseCode: 'TOTAL',
                  studentName: `${fmtInt(data.approvedGoodsApps.length)} goods requests`,
                  goodsUnits: fmtInt(data.metrics.totalGoodsUnitsApproved),
                }
              : null,
          }
        );

        pdf.drawGovernanceSignOff(computeDigest({ docRef, approved: data.approvedApps.length, totalCashCommitted: data.metrics.totalCashCommitted }));
        return { buffer: pdf.finish(), contentType, filename };
      }

      // members report
      if (normalizedFormat === 'csv') {
        const headers = [
          'Committee Slot',
          'Reviewer Name',
          'Email',
          'Status',
          'Total Votes Cast',
          'Approvals',
          'Rejections',
          'Approval Rate (%)',
          'Last Vote Date',
        ];
        const rows = data.memberActivity.map((m) => [
          m.slotLabel,
          m.memberName,
          m.memberEmail,
          m.status,
          m.totalVotes,
          m.approvals,
          m.declines,
          m.approvalRate,
          isoDate(m.lastVotedAt),
        ]);
        return { buffer: renderCsv(headers, rows), contentType, filename };
      }

      const pdf = createCommitteePdfCanvas({
        title: 'Committee Member Participation Report',
        subtitle: 'Seat occupancy, independent voting participation, and approval distribution across the 3-member committee',
        docRef,
        generatedAt: data.generatedAt,
        generatedBy: preparedBy,
      });

      pdf.drawSectionHeading(
        '3-Member Committee Roster & Participation',
        'Summary of active committee reviewers and their independent decision record.'
      );
      pdf.drawKpiCards([
        { label: 'Active Seats', value: `${data.metrics.activeMembersCount} / 3`, caption: '2-of-3 quorum requirement' },
        { label: 'Total Votes Cast', value: fmtInt(data.metrics.totalVotesCast), caption: 'Recorded independent decisions' },
        { label: 'Cases Finalized', value: fmtInt(data.metrics.approvedCount + data.metrics.declinedCount), caption: 'Reached 2-of-3 majority', accent: PALETTE.gold },
      ]);

      pdf.drawTable(
        [
          { header: 'Slot', key: 'slotLabel', width: 102, font: 'F1' },
          { header: 'Reviewer', key: 'memberName', width: 118 },
          { header: 'Status', key: 'status', width: 68, pill: true },
          { header: 'Approved', key: 'approvals', width: 58, align: 'right', font: 'F1' },
          { header: 'Rejected', key: 'declines', width: 58, align: 'right', font: 'F1' },
          { header: 'Total', key: 'totalVotes', width: 50, align: 'right', font: 'F1' },
          { header: 'Last Vote', key: 'lastVote', width: 86, align: 'right', size: 7.4 },
        ],
        data.memberActivity.map((m) => ({
          ...m,
          lastVote: humanDate(m.lastVotedAt),
        }))
      );

      pdf.drawGovernanceSignOff(computeDigest({ docRef, members: data.memberActivity.map((m) => [m.seat, m.totalVotes]) }));
      return { buffer: pdf.finish(), contentType, filename };
    },
  };
}

export const committeeReportsService = createCommitteeReportsService();
