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

/**
 * Lightweight zero-dependency multi-page PDF 1.4 document builder.
 * Fonts: F1 = Helvetica-Bold, F2 = Courier, F3 = Helvetica.
 */
export function createPdfDocument({ width = 612, height = 792 } = {}) {
  const pages = [[]];

  function currentStream() {
    return pages[pages.length - 1];
  }

  function newPage() {
    pages.push([]);
    return pages.length;
  }

  function drawFilledRect(x, y, w, h, rgb) {
    currentStream().push(`q ${rgbColor(...rgb)} rg ${x} ${y} ${w} ${h} re f Q`);
  }

  function drawStrokeRect(x, y, w, h, rgb, lineWidth = 1) {
    currentStream().push(`q ${lineWidth} w ${rgbColor(...rgb)} RG ${x} ${y} ${w} ${h} re S Q`);
  }

  function drawLine(x1, y1, x2, y2, rgb = [217, 228, 220], lineWidth = 0.75) {
    currentStream().push(`q ${lineWidth} w ${rgbColor(...rgb)} RG ${x1} ${y1} m ${x2} ${y2} l S Q`);
  }

  function drawText(text, { x = 44, y = 740, font = 'F3', size = 10, color = [18, 37, 28] } = {}) {
    currentStream().push(
      `BT /${font} ${size} Tf ${rgbColor(...color)} rg 1 0 0 1 ${x} ${y} Tm (${sanitizePdfText(text)}) Tj ET`
    );
  }

  function drawCenteredText(text, { y, font = 'F1', size = 14, color = [18, 37, 28], pageWidth = width } = {}) {
    const str = sanitizePdfText(text);
    const widthFactor = font === 'F2' ? 0.6 : font === 'F1' ? 0.54 : 0.5;
    const approxTextWidth = str.length * size * widthFactor;
    const x = Math.max(24, Math.round((pageWidth - approxTextWidth) / 2));
    drawText(str, { x, y, font, size, color });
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
    pageCount: () => pages.length,
    drawFilledRect,
    drawStrokeRect,
    drawLine,
    drawText,
    drawCenteredText,
    toBuffer,
  };
}
