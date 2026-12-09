'use strict';

import { createPdfDocument, fitPdfText, wrapPdfText } from '../../utils/pdfBuilder.js';

const MARGIN_X = 36;
const CONTENT_W = 540;
const RIGHT_X = MARGIN_X + CONTENT_W;

const BRAND_DARK = [14, 54, 38];
const BRAND_MID = [23, 97, 61];
const BRAND_MINT = [178, 229, 198];
const BRAND_TINT = [244, 249, 246];
const BRAND_SOFT = [229, 241, 234];
const GOLD = [198, 156, 72];
const HEADER_BADGE = [24, 78, 56];
const INK = [17, 34, 25];
const MUTED = [92, 110, 100];
const BORDER = [211, 224, 216];
const ROW_LINE = [233, 240, 236];
const WHITE = [255, 255, 255];

function formatKes(minorValue) {
  const minor = Number(minorValue || 0);
  return `KES ${(minor / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Render a publication-grade multi-page PDF 1.4 quarterly audit report. */
export function renderQuarterlyReportPdf(report) {
  const doc = createPdfDocument({ width: 612, height: 792 });
  const canonical = report.canonicalJson || {};
  const lots = Array.isArray(canonical.lots) ? canonical.lots : [];
  const disbursements = Array.isArray(canonical.disbursements) ? canonical.disbursements : [];
  const semesterLabel = canonical.semester?.name
    ? `${canonical.semester.name} (${canonical.semester.code})`
    : 'General Semester Window';
  const meetingTitle = canonical.meeting?.title || `Q${report.quarter} ${report.year} Malkia Membership Meeting`;
  const generatedIso = new Date(report.createdAt).toISOString();
  const docRef = `QTR-${report.year}-Q${report.quarter}-V${report.version}`;

  let y = 656;

  const drawMainHeader = () => {
    doc.drawFilledRect(0, 682, 612, 110, BRAND_DARK);
    doc.drawFilledRect(0, 678.5, 612, 3.5, GOLD);

    doc.drawRoundedRect(MARGIN_X, 740, 30, 30, 6, { fill: HEADER_BADGE, stroke: GOLD, lineWidth: 1.2 });
    doc.drawText('CC', { x: MARGIN_X + 7, y: 751, font: 'F1', size: 11, color: GOLD });

    doc.drawText('CHARITYCHAIN FOUNDATION', { x: MARGIN_X + 39, y: 757, font: 'F1', size: 11.5, color: WHITE });
    doc.drawText('QUARTERLY CRYPTOGRAPHIC AUDIT & TRANSPARENCY REPORT', {
      x: MARGIN_X + 39,
      y: 744,
      font: 'F3',
      size: 7.5,
      color: BRAND_MINT,
    });

    doc.drawText(`Q${report.quarter} ${report.year} Quarterly Audit Report (v${report.version})`, {
      x: MARGIN_X,
      y: 712,
      font: 'F1',
      size: 15,
      color: WHITE,
    });
    doc.drawText(fitPdfText(`${semesterLabel}  |  ${meetingTitle}`, 370, 'F3', 8.3), {
      x: MARGIN_X,
      y: 696,
      font: 'F3',
      size: 8.3,
      color: BRAND_MINT,
    });

    doc.drawRoundedRect(RIGHT_X - 104, 754, 104, 15, 7.5, { fill: HEADER_BADGE, stroke: GOLD, lineWidth: 0.6 });
    doc.drawRightText('PUBLIC AUDIT COPY', { rightX: RIGHT_X - 8, y: 758.5, font: 'F1', size: 6.8, color: GOLD });
    doc.drawRightText(`Ref: ${docRef}`, { rightX: RIGHT_X, y: 734, font: 'F2', size: 8, color: WHITE });
    doc.drawRightText(
      `Window: ${(canonical.startDate || '').slice(0, 10)} to ${(canonical.endDate || '').slice(0, 10)}`,
      { rightX: RIGHT_X, y: 720, font: 'F3', size: 7.6, color: BRAND_MINT }
    );
    doc.drawRightText(`Academic Year: ${canonical.academicYear || `${report.year}/${report.year + 1}`}`, {
      rightX: RIGHT_X,
      y: 706,
      font: 'F3',
      size: 7.6,
      color: BRAND_MINT,
    });
    y = 656;
  };

  const drawContinuationHeader = () => {
    doc.drawFilledRect(0, 746, 612, 46, BRAND_DARK);
    doc.drawFilledRect(0, 743.5, 612, 2.5, GOLD);
    doc.drawText(`CHARITYCHAIN FOUNDATION  |  Q${report.quarter} ${report.year} Quarterly Audit Report (Continued)`, {
      x: MARGIN_X,
      y: 764,
      font: 'F1',
      size: 9.5,
      color: WHITE,
    });
    doc.drawRightText(`Ref: ${docRef}`, { rightX: RIGHT_X, y: 764, font: 'F2', size: 8, color: BRAND_MINT });
    y = 724;
  };

  const ensureSpace = (needed, onNewPage) => {
    if (y - needed < 58) {
      doc.newPage();
      drawContinuationHeader();
      if (typeof onNewPage === 'function') onNewPage();
    }
  };

  const drawHeading = (label) => {
    ensureSpace(30);
    doc.drawFilledRect(MARGIN_X, y - 2, 3.5, 13, BRAND_MID);
    doc.drawText(label.toUpperCase(), { x: MARGIN_X + 10, y: y + 1, font: 'F1', size: 9.5, color: BRAND_DARK });
    doc.drawLine(MARGIN_X, y - 6, RIGHT_X, y - 6, BORDER, 0.75);
    y -= 20;
  };

  drawMainHeader();

  // KPI strip
  const kpis = [
    { label: 'TOTAL INFLOW', value: formatKes(canonical.totalInflowMinor), sub: `${canonical.donationLotsCount ?? lots.length} donation lots`, accent: BRAND_MID },
    { label: 'TOTAL DISBURSED', value: formatKes(canonical.totalDisbursedMinor), sub: `${canonical.disbursementsCount ?? disbursements.length} allocations`, accent: GOLD },
    { label: 'IN-KIND RECEIVED', value: `${canonical.inKindUnitsReceived ?? '0'} units`, sub: 'Verified goods lots', accent: [29, 111, 165] },
    { label: 'REPORT VERSION', value: `v${report.version}`, sub: `Q${report.quarter} ${report.year} ledger`, accent: BRAND_DARK },
  ];
  const cardW = (CONTENT_W - 30) / 4;
  const cardH = 60;
  const cardBottom = y - cardH;
  kpis.forEach((k, idx) => {
    const cx = MARGIN_X + idx * (cardW + 10);
    doc.drawRoundedRect(cx, cardBottom, cardW, cardH, 6, { fill: idx === 0 ? BRAND_TINT : WHITE, stroke: BORDER, lineWidth: 0.75 });
    doc.drawFilledRect(cx + 10, cardBottom + cardH - 3.5, cardW - 20, 2.5, k.accent);
    doc.drawText(k.label, { x: cx + 10, y: cardBottom + cardH - 16, font: 'F1', size: 6.8, color: MUTED });
    doc.drawText(fitPdfText(k.value, cardW - 18, 'F1', 12.5), { x: cx + 10, y: cardBottom + 23, font: 'F1', size: 12.5, color: INK });
    doc.drawText(fitPdfText(k.sub, cardW - 18, 'F3', 7.3), { x: cx + 10, y: cardBottom + 9, font: 'F3', size: 7.3, color: MUTED });
  });
  y = cardBottom - 20;

  // Cryptographic Anchor Card
  drawHeading('Cryptographic Anchor Identifiers');
  doc.drawRoundedRect(MARGIN_X, y - 46, CONTENT_W, 50, 5, { fill: BRAND_TINT, stroke: BORDER, lineWidth: 0.75 });
  doc.drawText('Report Hash:', { x: MARGIN_X + 10, y: y - 14, font: 'F1', size: 8, color: BRAND_DARK });
  doc.drawText(fitPdfText(report.reportHash || '-', 440, 'F2', 7.5), { x: MARGIN_X + 76, y: y - 14, font: 'F2', size: 7.5, color: INK });
  doc.drawText('Period Root:', { x: MARGIN_X + 10, y: y - 32, font: 'F1', size: 8, color: BRAND_DARK });
  doc.drawText(fitPdfText(report.periodRoot || '-', 440, 'F2', 7.5), { x: MARGIN_X + 76, y: y - 32, font: 'F2', size: 7.5, color: INK });
  y -= 64;

  // Donation lots table
  drawHeading(`Donation Lots (${lots.length})`);
  const renderLotsHeader = () => {
    doc.drawRoundedRect(MARGIN_X, y - 16, CONTENT_W, 20, 4, { fill: BRAND_DARK });
    doc.drawText('RECEIPT CODE', { x: MARGIN_X + 8, y: y - 9, font: 'F1', size: 7.3, color: WHITE });
    doc.drawText('CHANNEL', { x: MARGIN_X + 220, y: y - 9, font: 'F1', size: 7.3, color: WHITE });
    doc.drawRightText('AMOUNT', { rightX: RIGHT_X - 8, y: y - 9, font: 'F1', size: 7.3, color: WHITE });
    y -= 22;
  };
  ensureSpace(44);
  renderLotsHeader();
  if (!lots.length) {
    doc.drawText('No donation lots recorded in this reporting window.', { x: MARGIN_X + 8, y: y - 6, font: 'F3', size: 8.3, color: MUTED });
    y -= 24;
  } else {
    lots.forEach((l, idx) => {
      ensureSpace(22, renderLotsHeader);
      const bottom = y - 16;
      if (idx % 2 === 1) doc.drawFilledRect(MARGIN_X, bottom, CONTENT_W, 20, BRAND_TINT);
      doc.drawText(fitPdfText(l.code, 200, 'F2', 7.8), { x: MARGIN_X + 8, y: bottom + 6.5, font: 'F2', size: 7.8, color: INK });
      doc.drawText(fitPdfText(l.channel, 140, 'F3', 8), { x: MARGIN_X + 220, y: bottom + 6.5, font: 'F3', size: 8, color: INK });
      doc.drawRightText(formatKes(l.amount), { rightX: RIGHT_X - 8, y: bottom + 6.5, font: 'F1', size: 8, color: BRAND_DARK });
      doc.drawLine(MARGIN_X, bottom, RIGHT_X, bottom, ROW_LINE, 0.5);
      y -= 20;
    });
    y -= 12;
  }

  // Allocated disbursements table
  drawHeading(`Allocated Disbursements (${disbursements.length})`);
  const renderDisbHeader = () => {
    doc.drawRoundedRect(MARGIN_X, y - 16, CONTENT_W, 20, 4, { fill: BRAND_DARK });
    doc.drawText('CASE NUMBER', { x: MARGIN_X + 8, y: y - 9, font: 'F1', size: 7.3, color: WHITE });
    doc.drawText('NEED CATEGORY', { x: MARGIN_X + 220, y: y - 9, font: 'F1', size: 7.3, color: WHITE });
    doc.drawRightText('AMOUNT ALLOCATED', { rightX: RIGHT_X - 8, y: y - 9, font: 'F1', size: 7.3, color: WHITE });
    y -= 22;
  };
  ensureSpace(44);
  renderDisbHeader();
  if (!disbursements.length) {
    doc.drawText('No case allocations recorded in this reporting window.', { x: MARGIN_X + 8, y: y - 6, font: 'F3', size: 8.3, color: MUTED });
    y -= 24;
  } else {
    disbursements.forEach((d, idx) => {
      ensureSpace(22, renderDisbHeader);
      const bottom = y - 16;
      if (idx % 2 === 1) doc.drawFilledRect(MARGIN_X, bottom, CONTENT_W, 20, BRAND_TINT);
      doc.drawText(fitPdfText(d.caseNumber, 200, 'F2', 7.8), { x: MARGIN_X + 8, y: bottom + 6.5, font: 'F2', size: 7.8, color: INK });
      doc.drawText(fitPdfText(d.category, 140, 'F3', 8), { x: MARGIN_X + 220, y: bottom + 6.5, font: 'F3', size: 8, color: INK });
      doc.drawRightText(formatKes(d.amount), { rightX: RIGHT_X - 8, y: bottom + 6.5, font: 'F1', size: 8, color: BRAND_DARK });
      doc.drawLine(MARGIN_X, bottom, RIGHT_X, bottom, ROW_LINE, 0.5);
      y -= 20;
    });
  }

  if (canonical.meeting?.presentationNotes) {
    y -= 10;
    drawHeading('Meeting Presentation Notes');
    for (const seg of wrapPdfText(canonical.meeting.presentationNotes, 98)) {
      ensureSpace(16);
      doc.drawText(seg, { x: MARGIN_X, y, font: 'F3', size: 8.5, color: INK });
      y -= 13;
    }
  }

  doc.forEachPage((pageNumber, totalPages) => {
    doc.drawLine(MARGIN_X, 44, RIGHT_X, 44, BORDER, 0.75);
    doc.drawText(`CharityChain Quarterly Audit Report  |  ${docRef}  |  Generated ${generatedIso}`, {
      x: MARGIN_X,
      y: 30,
      font: 'F3',
      size: 7.4,
      color: MUTED,
    });
    doc.drawRightText(`Page ${pageNumber} of ${totalPages}`, {
      rightX: RIGHT_X,
      y: 30,
      font: 'F1',
      size: 7.5,
      color: BRAND_DARK,
    });
  });

  return doc.toBuffer();
}
