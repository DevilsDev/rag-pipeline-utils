/**
 * Which pages of a PDF are blank: no text, image or drawing. A page without
 * a text layer is either a scan, which needs OCR, or an empty separator
 * page, which doesn't.
 */

// Operators that put nothing on the page. Any other operator, one that a
// later PDF.js adds included, counts as painting: a page is called blank
// only when everything on it is known to be invisible.
const SILENT_OPERATORS = [
  'dependency',
  'setLineWidth',
  'setLineCap',
  'setLineJoin',
  'setMiterLimit',
  'setDash',
  'setRenderingIntent',
  'setFlatness',
  'setGState',
  'save',
  'restore',
  'transform',
  'moveTo',
  'lineTo',
  'curveTo',
  'curveTo2',
  'curveTo3',
  'closePath',
  'rectangle',
  'endPath',
  'clip',
  'eoClip',
  'beginText',
  'endText',
  'setCharSpacing',
  'setWordSpacing',
  'setHScale',
  'setLeading',
  'setFont',
  'setTextRenderingMode',
  'setTextRise',
  'moveText',
  'setLeadingMoveText',
  'setTextMatrix',
  'nextLine',
  'setStrokeColorSpace',
  'setFillColorSpace',
  'setStrokeColor',
  'setStrokeColorN',
  'setFillColor',
  'setFillColorN',
  'setStrokeGray',
  'setFillGray',
  'setStrokeRGBColor',
  'setFillRGBColor',
  'setStrokeCMYKColor',
  'setFillCMYKColor',
  'setStrokeTransparent',
  'setFillTransparent',
  'markPoint',
  'markPointProps',
  'beginMarkedContent',
  'beginMarkedContentProps',
  'endMarkedContent',
  'beginCompat',
  'endCompat',
  'paintFormXObjectBegin',
  'paintFormXObjectEnd',
  'beginGroup',
  'endGroup',
  'beginAnnotation',
  'endAnnotation',
];

// Decoding a page's image takes about 100 ms at 300 dpi, so no image is
// decoded: with maxImageSize 0, PDF.js drops each image before it reads it.
const LENIENT = { verbosity: 0, maxImageSize: 0 };
// The same, but a dropped image stops the page's operator list there. A page
// whose two lists differ in length has an image (or an error).
const STRICT = { ...LENIENT, stopAtErrors: true };

/** A word processor's empty page often holds a space: that shows nothing. */
function isSpace(glyph) {
  return (
    typeof glyph === 'number' ||
    Boolean(
      glyph &&
        typeof glyph.unicode === 'string' &&
        /^\s+$/.test(glyph.unicode),
    )
  );
}

function paintsNothing({ fnArray, argsArray }, OPS, silent) {
  return fnArray.every((op, i) => {
    if (silent.has(op)) return true;
    const first = argsArray[i]?.[0];
    if (op === OPS.showText) {
      return Array.isArray(first) && first.every(isSpace);
    }
    // PDF.js 5 puts the painting operator in the path's first argument, and
    // endPath there is a clip. Before that, the path only lists its
    // segments, and fill or stroke follows as an operator of its own.
    if (op === OPS.constructPath) {
      return Array.isArray(first) || first === OPS.endPath;
    }
    return false;
  });
}

async function closePdf(pdf) {
  if (pdf.loadingTask?.destroy) await pdf.loadingTask.destroy();
  else await pdf.destroy?.();
}

/** Runs `check(page, pageNumber)` over pages; the numbers it holds for. */
async function pagesWhere(unpdf, data, options, pageNumbers, check) {
  const found = [];
  // PDF.js takes over the bytes it is given, so it gets a copy
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(data), options);
  try {
    for (const pageNumber of pageNumbers) {
      try {
        const page = await pdf.getPage(pageNumber);
        const list = await page.getOperatorList();
        if (check(list, pageNumber)) found.push(pageNumber);
        page.cleanup?.();
      } catch {
        // Not known to be blank
      }
    }
  } finally {
    await closePdf(pdf);
  }
  return found;
}

async function findBlank(unpdf, OPS, data, pageNumbers) {
  const silent = new Set(
    SILENT_OPERATORS.map((name) => OPS[name]).filter((op) => op !== undefined),
  );
  const lengths = new Map();
  const candidates = await pagesWhere(
    unpdf,
    data,
    LENIENT,
    pageNumbers,
    (list, pageNumber) => {
      lengths.set(pageNumber, list.fnArray.length);
      return paintsNothing(list, OPS, silent);
    },
  );
  if (candidates.length === 0) return [];
  return pagesWhere(
    unpdf,
    data,
    STRICT,
    candidates,
    (list, pageNumber) => list.fnArray.length === lengths.get(pageNumber),
  );
}

// Page 1 holds one 1x1 image, page 2 nothing
const SAMPLE = [
  '%PDF-1.4',
  '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
  '2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 /MediaBox [0 0 9 9] >>\nendobj',
  '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /I 6 0 R >> >> /Contents 4 0 R >>\nendobj',
  '4 0 obj\n<< /Length 25 >>\nstream\nq 9 0 0 9 0 0 cm /I Do Q \nendstream\nendobj',
  '5 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << >> >>\nendobj',
  '6 0 obj\n<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray /Length 1 >>\nstream\n0\nendstream\nendobj',
  'trailer\n<< /Size 7 /Root 1 0 R >>',
  '%%EOF',
].join('\n');

const sampleChecks = new WeakMap();

/**
 * Whether this PDF.js tells an image page from an empty one, tried once on
 * a sample. The project picks its own unpdf version, and calling a scan
 * blank would hide a page that needs OCR.
 */
function tellsImages(unpdf, OPS) {
  if (!sampleChecks.has(OPS)) {
    sampleChecks.set(
      OPS,
      findBlank(unpdf, OPS, Buffer.from(SAMPLE, 'latin1'), [1, 2])
        .then((blank) => blank.length === 1 && blank[0] === 2)
        .catch(() => false),
    );
  }
  return sampleChecks.get(OPS);
}

/**
 * The pages among `pageNumbers` that are blank: no text, image or drawing.
 * A page that can't be checked is not listed, and neither is one with only
 * white on it (a scan of an empty sheet, a white background).
 * @param {object} unpdf - The unpdf module
 * @param {Uint8Array} data - The PDF file
 * @param {number[]} pageNumbers - Pages without text, counted from 1
 * @returns {Promise<number[]>}
 */
async function blankPages(unpdf, data, pageNumbers) {
  if (pageNumbers.length === 0) return [];
  try {
    const { OPS } = await unpdf.getResolvedPDFJS();
    if (!(await tellsImages(unpdf, OPS))) return [];
    return await findBlank(unpdf, OPS, data, pageNumbers);
  } catch {
    return [];
  }
}

module.exports = { blankPages, closePdf };
