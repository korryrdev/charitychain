'use strict';

export function sanitizePdfText(input) {
  return String(input ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function rgbColor(r, g, b) {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)}`;
}

/**
 * Estimate rendered width of ASCII text in points for standard PDF Type1 fonts.
 */
export function estimateTextWidth(text, font = 'F3', size = 10) {
  const str = String(text ?? '');
  if (font === 'F2') return str.length * size * 0.6;
  let width = 0;
  const boldBoost = font === 'F1' ? 1.06 : 1;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if ('ilI1|!.,:;\'"` '.includes(ch)) width += 0.28;
    else if ('fjrt()-/'.includes(ch)) width += 0.36;
    else if ('mwMW@%'.includes(ch)) width += 0.82;
    else if (ch >= 'A' && ch <= 'Z') width += 0.66;
    else width += 0.52;
  }
  return width * size * boldBoost;
}

/**
 * Truncate text neatly with "..." so it never overflows a given point width.
 */
export function fitPdfText(text, maxWidthPts, font = 'F3', size = 8.5) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (estimateTextWidth(clean, font, size) <= maxWidthPts) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTextWidth(`${clean.slice(0, mid)}...`, font, size) <= maxWidthPts) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo <= 1 ? clean.slice(0, 1) : `${clean.slice(0, lo).trimEnd()}...`;
}

/**
 * Wrap long ASCII strings cleanly into segments of up to `maxChars` characters.
 */
export function wrapPdfText(text, maxChars = 84) {
  const clean = String(text ?? '').trim();
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        lines.push(word.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function roundedRectPath(x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const k = r * 0.5522847498;
  const x2 = x + w;
  const y2 = y + h;
  return [
    `${x + r} ${y} m`,
    `${x2 - r} ${y} l`,
    `${x2 - r + k} ${y} ${x2} ${y + r - k} ${x2} ${y + r} c`,
    `${x2} ${y2 - r} l`,
    `${x2} ${y2 - r + k} ${x2 - r + k} ${y2} ${x2 - r} ${y2} c`,
    `${x + r} ${y2} l`,
    `${x + r - k} ${y2} ${x} ${y2 - r + k} ${x} ${y2 - r} c`,
    `${x} ${y + r} l`,
    `${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y} c`,
    'h',
  ].join(' ');
}

/**
 * Lightweight zero-dependency multi-page PDF 1.4 document builder.
 * Fonts: F1 = Helvetica-Bold, F2 = Courier, F3 = Helvetica.
 */
export function createPdfDocument({ width = 612, height = 792 } = {}) {
  const pages = [[]];
  let activePageIndex = 0;

  function currentStream() {
    return pages[activePageIndex];
  }

  function newPage() {
    pages.push([]);
    activePageIndex = pages.length - 1;
    return pages.length;
  }

  function setPage(index) {
    if (index >= 0 && index < pages.length) {
      activePageIndex = index;
    }
  }

  function forEachPage(callback) {
    const previous = activePageIndex;
    const total = pages.length;
    for (let i = 0; i < total; i += 1) {
      activePageIndex = i;
      callback(i + 1, total);
    }
    activePageIndex = previous;
  }

  function drawFilledRect(x, y, w, h, rgb) {
    currentStream().push(`q ${rgbColor(...rgb)} rg ${x} ${y} ${w} ${h} re f Q`);
  }

  function drawStrokeRect(x, y, w, h, rgb, lineWidth = 1) {
    currentStream().push(`q ${lineWidth} w ${rgbColor(...rgb)} RG ${x} ${y} ${w} ${h} re S Q`);
  }

  function drawRoundedRect(x, y, w, h, radius, { fill = null, stroke = null, lineWidth = 0.75 } = {}) {
    const path = roundedRectPath(x, y, w, h, radius);
    if (fill && stroke) {
      currentStream().push(
        `q ${lineWidth} w ${rgbColor(...fill)} rg ${rgbColor(...stroke)} RG ${path} B Q`
      );
    } else if (fill) {
      currentStream().push(`q ${rgbColor(...fill)} rg ${path} f Q`);
    } else if (stroke) {
      currentStream().push(`q ${lineWidth} w ${rgbColor(...stroke)} RG ${path} S Q`);
    }
  }

  function drawLine(x1, y1, x2, y2, rgb = [217, 228, 220], lineWidth = 0.75) {
    currentStream().push(`q ${lineWidth} w ${rgbColor(...rgb)} RG ${x1} ${y1} m ${x2} ${y2} l S Q`);
  }

  function drawText(text, { x = 44, y = 740, font = 'F3', size = 10, color = [18, 37, 28] } = {}) {
    currentStream().push(
      `BT /${font} ${size} Tf ${rgbColor(...color)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${sanitizePdfText(text)}) Tj ET`
    );
  }

  function drawRightText(text, { rightX = 568, y = 740, font = 'F3', size = 10, color = [18, 37, 28] } = {}) {
    const raw = String(text ?? '');
    const approx = estimateTextWidth(raw, font, size);
    const x = Math.max(24, rightX - approx);
    drawText(raw, { x, y, font, size, color });
  }

  function drawCenteredText(text, { y, font = 'F1', size = 14, color = [18, 37, 28], pageWidth = width } = {}) {
    const raw = String(text ?? '');
    const approxTextWidth = estimateTextWidth(raw, font, size);
    const x = Math.max(24, (pageWidth - approxTextWidth) / 2);
    drawText(raw, { x, y, font, size, color });
  }

  function drawPill(
    text,
    { x, y, font = 'F1', size = 7, bg = [231, 242, 236], color = [16, 63, 44], stroke = null, padX = 6, height: pillH = 13 } = {}
  ) {
    const clean = String(text ?? '');
    const textW = estimateTextWidth(clean, font, size);
    const pillW = Math.max(textW + padX * 2, 28);
    drawRoundedRect(x, y - 3.2, pillW, pillH, pillH / 2, { fill: bg, stroke, lineWidth: 0.5 });
    drawText(clean, { x: x + padX, y: y + 0.3, font, size, color });
    return pillW;
  }

  function toBuffer() {
    // Object 1: Catalog, Object 2: Pages, Objects 3..5: Fonts, then 2 objects per page (Page + Content)
    const pageObjectIds = pages.map((_, idx) => 6 + idx * 2);
    const objects = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`,
      '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    ];

    pages.forEach((commands, idx) => {
      const pageId = 6 + idx * 2;
      const contentId = pageId + 1;
      const stream = commands.join('\n');
      objects.push(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
      );
      objects.push(
        `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`
      );
    });

    let body = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(body, 'utf8'));
      body += obj;
    }

    const xrefOffset = Buffer.byteLength(body, 'utf8');
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i += 1) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }

    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    return Buffer.from(body + xref + trailer, 'utf8');
  }

  return {
    width,
    height,
    newPage,
    setPage,
    forEachPage,
    pageCount: () => pages.length,
    drawFilledRect,
    drawStrokeRect,
    drawRoundedRect,
    drawLine,
    drawText,
    drawRightText,
    drawCenteredText,
    drawPill,
    toBuffer,
  };
}
