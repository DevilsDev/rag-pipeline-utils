/**
 * What is on a PDF page besides its text. A page without a text layer is
 * either a scan, which needs OCR, or an empty separator page, which doesn't.
 * A page with only a header and a footer as text is either short, or a scan
 * that something stamped its own lines on.
 *
 * packages/rag-mcp-server/lib/pdf-page-content.js is a copy of this file; a
 * test checks that the two are the same.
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

// A page whose text is only a header and a footer looks like a scan when
// images cover this share of it. In 664 public PDFs, scanned letters under a
// header covered 47% or more, and tables pasted in as images 34% or more.
const SCAN_IMAGE_SHARE = 1 / 3;

/** A word processor's empty page often holds a space: that shows nothing. */
function isSpace(glyph) {
  return (
    typeof glyph === 'number' ||
    Boolean(
      glyph && typeof glyph.unicode === 'string' && /^\s+$/.test(glyph.unicode),
    )
  );
}

/** Whether the page shows nothing, or with `allowText` nothing but text. */
function paintsNothing({ fnArray, argsArray }, OPS, silent, allowText) {
  return fnArray.every((op, i) => {
    if (silent.has(op)) return true;
    const first = argsArray[i]?.[0];
    if (op === OPS.showText) {
      return Array.isArray(first) && (allowText || first.every(isSpace));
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

/** Characters shown on the page, spaces left out: visible and invisible. */
function shownGlyphs({ fnArray, argsArray }, OPS) {
  const shown = { visible: 0, invisible: 0 };
  let mode = 0;
  const modes = [];
  fnArray.forEach((op, i) => {
    const first = argsArray[i]?.[0];
    if (op === OPS.save) modes.push(mode);
    else if (op === OPS.restore) mode = modes.pop() ?? mode;
    else if (op === OPS.setTextRenderingMode) mode = first;
    else if (op === OPS.showText && Array.isArray(first)) {
      const count = first.filter((glyph) => glyph && !isSpace(glyph)).length;
      // Modes 3 and 7 draw nothing: the text layer that OCR adds
      shown[mode === 3 || mode === 7 ? 'invisible' : 'visible'] += count;
    }
  });
  return shown;
}

const IDENTITY = [1, 0, 0, 1, 0, 0];

function multiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * The share of the page that images cover, 0 to 1, read from a list that
 * PDF.js dropped the images from. An image is painted on a 1x1 square that
 * the transform before it stretches to the image's size, so a dropped image
 * leaves a transform with nothing painted under it. Other transforms leave
 * a square of about a point, which adds nothing. Images at the same place
 * count once; for others that overlap, the share is an upper bound.
 */
function imageShare({ fnArray, argsArray }, OPS, [x0, y0, x1, y1]) {
  const area = (x1 - x0) * (y1 - y0);
  if (!(area > 0)) return 0;
  const squares = new Map();
  const saved = [];
  let matrix = IDENTITY;
  let unused = false; // a transform with nothing painted under it so far
  let annotations = 0;
  const endTransform = () => {
    if (unused && annotations === 0) {
      const [a, b, c, d, e, f] = matrix;
      const xs = [e, e + a, e + c, e + a + c].map((x) => clamp(x, x0, x1));
      const ys = [f, f + b, f + d, f + b + d].map((y) => clamp(y, y0, y1));
      const box = [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ];
      squares.set(
        box.map(Math.round).join(),
        (box[2] - box[0]) * (box[3] - box[1]),
      );
    }
    unused = false;
  };
  fnArray.forEach((op, i) => {
    const args = argsArray[i];
    if (op === OPS.save) {
      saved.push([matrix, unused]);
      unused = false;
    } else if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
      endTransform();
      [matrix, unused] = saved.pop() ?? [matrix, false];
    } else if (op === OPS.transform) {
      endTransform();
      matrix = multiply(matrix, args);
      unused = true;
    } else if (op === OPS.paintFormXObjectBegin) {
      saved.push([matrix, false]);
      unused = false;
      if (args?.[0]) matrix = multiply(matrix, args[0]);
    } else if (op === OPS.beginAnnotation) {
      annotations += 1;
    } else if (op === OPS.endAnnotation) {
      annotations -= 1;
    } else if (
      op === OPS.showText ||
      op === OPS.constructPath ||
      op === OPS.shadingFill
    ) {
      unused = false;
    }
  });
  endTransform();
  let covered = 0;
  for (const square of squares.values()) covered += square;
  return Math.min(1, covered / area);
}

async function closePdf(pdf) {
  if (pdf.loadingTask?.destroy) await pdf.loadingTask.destroy();
  else await pdf.destroy?.();
}

/** Runs `check(list, pageNumber, page)` over pages; the numbers it holds for. */
async function pagesWhere(unpdf, data, options, pageNumbers, check) {
  const found = [];
  // PDF.js takes over the bytes it is given, so it gets a copy
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(data), options);
  try {
    for (const pageNumber of pageNumbers) {
      try {
        const page = await pdf.getPage(pageNumber);
        const list = await page.getOperatorList();
        if (check(list, pageNumber, page)) found.push(pageNumber);
        page.cleanup?.();
      } catch {
        // Nothing is known about this page
      }
    }
  } finally {
    await closePdf(pdf);
  }
  return found;
}

async function inspect(unpdf, OPS, data, pages) {
  const silent = new Set(
    SILENT_OPERATORS.map((name) => OPS[name]).filter((op) => op !== undefined),
  );
  const seen = { blank: [], textOnly: [], likelyScan: [] };
  if (pages.size === 0) return seen;
  const lengths = new Map();
  const kinds = new Map();
  const candidates = await pagesWhere(
    unpdf,
    data,
    LENIENT,
    [...pages.keys()],
    (list, pageNumber, page) => {
      lengths.set(pageNumber, list.fnArray.length);
      const chars = pages.get(pageNumber);
      if (paintsNothing(list, OPS, silent, chars > 0)) {
        // More characters shown than read: a font that gives no text
        if (shownGlyphs(list, OPS).visible > chars) return false;
        kinds.set(pageNumber, chars > 0 ? 'textOnly' : 'blank');
        // An image page can look like this too: it has a dropped image
      }
      if (chars > 0 && imageShare(list, OPS, page.view) >= SCAN_IMAGE_SHARE) {
        const { visible, invisible } = shownGlyphs(list, OPS);
        // OCR has already read this page
        if (invisible > visible) return false;
        kinds.set(pageNumber, 'likelyScan');
      }
      return kinds.has(pageNumber);
    },
  );
  if (candidates.length === 0) return seen;
  await pagesWhere(unpdf, data, STRICT, candidates, (list, pageNumber) => {
    const kind = kinds.get(pageNumber);
    const hasImage = list.fnArray.length !== lengths.get(pageNumber);
    if (hasImage === (kind === 'likelyScan')) seen[kind].push(pageNumber);
    return false;
  });
  return seen;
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
      inspect(
        unpdf,
        OPS,
        Buffer.from(SAMPLE, 'latin1'),
        // Said to have text, page 1 is a scan with a header
        new Map([
          [1, 1],
          [2, 0],
        ]),
      )
        .then(
          ({ blank, likelyScan }) =>
            blank.join() === '2' && likelyScan.join() === '1',
        )
        .catch(() => false),
    );
  }
  return sampleChecks.get(OPS);
}

/**
 * What is on pages with little or no text. A page that can't be checked is
 * in no list, and neither is one that is none of the three.
 * @param {object} unpdf - The unpdf module
 * @param {Uint8Array} data - The PDF file
 * @param {Map<number, number>} pages - Page number, counted from 1, to the
 *   characters read from the page
 * @returns {Promise<{blank: number[], textOnly: number[], likelyScan: number[]}>}
 *   `blank`: no text, image or drawing (one with only white on it, such as
 *   a scan of an empty sheet, is not). `textOnly`: nothing but the text that
 *   was read, so OCR would find no more. `likelyScan`: images cover a third
 *   of the page or more, and OCR has not added a text layer
 */
async function inspectPages(unpdf, data, pages) {
  const nothing = { blank: [], textOnly: [], likelyScan: [] };
  if (pages.size === 0) return nothing;
  try {
    const { OPS } = await unpdf.getResolvedPDFJS();
    if (!(await tellsImages(unpdf, OPS))) return nothing;
    return await inspect(unpdf, OPS, data, pages);
  } catch {
    return nothing;
  }
}

module.exports = { inspectPages, closePdf };
