'use strict';

/**
 * Finds tables in the text of a PDF page. A PDF has no tables, only pieces
 * of text with a position, so a table is read from how its cells line up:
 * rows on one height, columns with clear space between them. What doesn't
 * line up without doubt stays plain text, as a wrong column name is worse
 * than none.
 *
 * packages/rag-mcp-server/lib/pdf-tables.js is a copy of this file; a test
 * checks that the two are the same.
 */

// All in font sizes
const SAME_LINE = 0.3;
const CELL_GAP = 0.35; // a space is about 0.25, and mostly inside a piece
const TIGHT = 1.4; // the distance between two lines of one paragraph
const MAX_ROW_GAP = 4;
const YEAR = /^(?:19|20)\d\d$/;
const DATE = /^\d{1,4}([-/.])\d{1,2}\1\d{2,4}$/;
const PREFIX =
  /^(?:non|on|off|in|up|pre|post|co|re|self|semi|sub|mid|multi|long|short|high|low|full|part|half|one|two|three|first|second|year|to|by|well|all|cross|over|under)$/i;
const WORD = /\p{L}{2}/u;

const collapse = (text) => text.replace(/\s+/g, ' ').trim();
const words = (text) => text.split(' ').length;
const median = (numbers) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

// "15 euros", "€ 15", "-3", "< 5 %"; not "2025", a year above a column
const isAmount = (text) =>
  /^[^\p{L}\d]{0,4}(?:(?:EUR|USD|GBP|CHF)\s?)?\d/u.test(text) &&
  !YEAR.test(text);
const isValue = (text) =>
  /\d/.test(text) || /^(?:yes|no|none|[-–—✓✔✗✘×]|n\/?a)$/i.test(text);

/** Whether a text is a line drawn with characters: "-----", "|", "+----+". */
const isDrawn = (str) =>
  /^[-=_.*~—–─|+\s]+$/.test(str) &&
  (/[-=_.*~—–─]{4}/.test(str) || !/[^|\s]/.test(str));

// "Theft ..... 500", "Theft……… 500", "Theft | 500"
const DRAWN = /\.{4,}|(?:\. ){4,}|…[….]+|\|/g;

// "832,157 1,056,537" is two amounts, however close they are
const isFull = (text) => /^\d{1,3}(?:,\d{3})+$/.test(text.trim());
const eachNumber = ({ from, text }) =>
  text.includes(' ') && text.trim().split(/ +/).every(isFull)
    ? [...text.matchAll(/\S+/g)].map((m) => ({
        from: from + m.index,
        text: m[0],
      }))
    : [{ from, text }];

/** The texts in a piece without what is drawn between them, and their place. */
function drawnCells(str) {
  if (isDrawn(str)) return [];
  const text = str.trimEnd();
  // "500    $" ends in the sign of the next amount
  const sign = /\s[$€£¥]$/.test(text) ? text.length - 1 : text.length;
  if (sign === text.length && !/\.{4}|(?:\. ){4}|…[….]|\|/.test(str)) {
    return [{ from: 0, text: str }];
  }
  const cells = [];
  const add = (from, to) => {
    const part = text.slice(from, to);
    const cell = part.trim();
    if (cell && !isDrawn(cell)) {
      cells.push({ from: from + part.indexOf(cell), text: cell });
    }
  };
  let from = 0;
  for (const { index, 0: drawn } of text.matchAll(DRAWN)) {
    add(from, index);
    from = index + drawn.length;
  }
  add(from, sign);
  if (sign < text.length) add(sign);
  return cells;
}

/** Whether a piece is in a typewriter font: all characters 0.6 wide. */
const isTyped = ({ str, x, end, size }, line) =>
  size === line.size && Math.abs((end - x) / str.length / size - 0.6) < 0.02;

/** Where a page's text has a colon in a font whose characters are as wide. */
function colonsIn(items) {
  const places = new Map(); // where a colon is, to the heights with one
  const all = [];
  items.forEach(({ str, transform, width }, index) => {
    if (!str.includes(':')) return;
    const [, , c, d, x, y] = transform;
    const wide = width / str.length;
    if (Math.abs(wide / Math.hypot(c, d) - 0.6) > 0.02) return;
    // Not in a time: "23:40"
    for (const { index: at } of str.matchAll(/(?<!\d):|:(?!\d)/g)) {
      const place = Math.round(x + at * wide);
      all.push({ index, at, place, y: Math.round(y) });
      places.set(place, (places.get(place) || new Set()).add(Math.round(y)));
    }
  });
  const heightsAt = (place) =>
    new Set(
      [place - 1, place, place + 1].flatMap((p) => [...(places.get(p) || [])]),
    ).size;
  return { all, heightsAt };
}

/** The places on a page where colons above each other draw a line. */
function colonLines(items) {
  const { all, heightsAt } = colonsIn(items);
  return all.map(({ place }) => place).filter((p) => heightsAt(p) >= 8);
}

/**
 * A typed page's texts with the colons that draw lines between columns as
 * "|": those above each other on many lines, also right after a name.
 */
function drawnColons(items, known = new Set()) {
  const { all, heightsAt } = colonsIn(items);
  const texts = items.map(({ str }) => str);
  // The rest of a table can be a few rows at the top of the next page
  const top = new Set(
    items
      .filter(({ str }) => str.trim())
      .map(({ transform }) => Math.round(transform[5]))
      .sort((p, q) => q - p),
  );
  const first = [...top].slice(0, 6);
  const isRest = (place) =>
    first.some((_, i) =>
      [0, 1, 2].every((n) =>
        all.some(
          (colon) =>
            colon.y === first[i + n] && Math.abs(colon.place - place) <= 1,
        ),
      ),
    );
  const isLine = (place) =>
    heightsAt(place) >= 8 || (known.has(place) && isRest(place));
  if (!all.some(({ place }) => isLine(place))) return texts;
  for (const { index, at, place } of all) {
    if (heightsAt(place) < 2) continue; // the column names have some too
    texts[index] = `${texts[index].slice(0, at)}|${texts[index].slice(at + 1)}`;
  }
  return texts;
}

/** The page's lines, top to bottom, each with its cells, left to right. */
function linesOf(items, known) {
  const pieces = [];
  const bars = [];
  const texts = drawnColons(items, known);
  items.forEach(({ transform, width }, index) => {
    const str = texts[index];
    if (!str.trim()) return;
    const [a, b, c, d, x, y] = transform;
    const size = Math.hypot(c, d);
    const level = a > 0 && Math.abs(b) < 0.01 * a && size > 0;
    // A table can be drawn with characters: "-----", "Theft ..... 500"
    const wide = width / str.length;
    for (const { index: i } of str.matchAll(/\|/g)) {
      bars.push({ x: x + (i + 0.5) * wide, y });
    }
    for (const { from, text } of drawnCells(str).flatMap(eachNumber)) {
      const at = x + from * wide;
      const end = text === str ? x + width : at + text.length * wide;
      pieces.push({ str: text, index, x: at, y, end, size, level });
    }
  });
  pieces.sort((p, q) => q.y - p.y);
  const lines = [];
  for (const piece of pieces) {
    const line = lines[lines.length - 1];
    const small = line && Math.min(line.size, piece.size);
    const large = line && Math.max(line.size, piece.size);
    // The "o" of "(°F)" set small above its line, or a small "2" under it
    const raised = small < 0.75 * large && line.y - piece.y <= 0.6 * large;
    if (line && (line.y - piece.y <= SAME_LINE * small || raised)) {
      line.pieces.push(piece);
      if (piece.size > line.size) {
        line.y = piece.y;
        line.size = piece.size;
      }
    } else lines.push({ y: piece.y, size: piece.size, pieces: [piece] });
  }
  for (const line of lines) {
    line.pieces.sort((p, q) => p.x - q.x);
    line.level = line.pieces.every((p) => p.level);
    const drawn = bars.filter(
      ({ y }) => Math.abs(y - line.y) < 0.1 * line.size,
    );
    line.bars = drawn.map(({ x }) => x).sort((p, q) => p - q);
    line.cells = [];
    for (const piece of line.pieces) {
      const cell = line.cells[line.cells.length - 1];
      const gap = cell ? piece.x - cell.end : Infinity;
      const sign = cell && /^[$€£¥]$/.test(cell.text.trim()); // "$    79"
      // All characters 0.6 wide: so is a space
      const typed = cell && isTyped(piece, line) && isTyped(cell.last, line);
      const isBetween = ({ x }) => x > cell.last.x && x < piece.x;
      const after = cell && drawn.some(isBetween);
      const isNext = cell && isFull(cell.last.str) && isFull(piece.str);
      const apart =
        after || isNext || gap > (typed ? 0.75 : CELL_GAP) * line.size;
      if (apart && !sign) {
        line.cells.push({ x: piece.x, end: piece.end, text: piece.str });
        line.cells.at(-1).last = piece;
      } else {
        cell.text += (gap > 0.15 * line.size && !sign ? ' ' : '') + piece.str;
        cell.end = Math.max(cell.end, piece.end);
        cell.last = piece;
      }
    }
    line.cells = line.cells.map(({ x, end, text }) => ({
      x,
      end,
      text: collapse(text),
    }));
  }
  return lines;
}

/** The part of a line on one side of a place, or null without any. */
function partOf(line, isIn) {
  const pieces = line.pieces.filter(isIn);
  if (pieces.length === 0) return null;
  return { ...line, pieces, cells: line.cells.filter(isIn) };
}

/**
 * The lines with two tables side by side apart, the left one first, when
 * their rows are on different heights: each line is then a row of one.
 */
function sidesApart(lines) {
  const from = ({ cells }) => cells[0].x;
  const to = ({ cells }) => cells[cells.length - 1].end;
  const close = lines.flatMap((line, i) => {
    const next = lines[i + 1];
    if (!next || (line.y - next.y) / line.size > 0.9) return [];
    if (line.cells.length < 2 || next.cells.length < 2) return [];
    if (to(line) < from(next)) return [{ i, left: line, right: next }];
    return to(next) < from(line) ? [{ i, left: next, right: line }] : [];
  });
  if (close.length < 3) return lines;
  const edge = Math.max(...close.map(({ left }) => to(left)));
  const start = Math.min(...close.map(({ right }) => from(right)));
  if (edge >= start) return lines;
  const between = (edge + start) / 2;
  const clear = (i) =>
    lines[i]?.level &&
    lines[i].cells.every(({ x, end }) => end < between || x > between);
  let first = close[0].i;
  let last = close[close.length - 1].i + 1;
  for (let i = first; i <= last; i++) if (!clear(i)) return lines;
  // Names over both have more space under them than rows have
  const near = (i) => {
    if (!clear(i) || !clear(i - 1)) return false;
    const { y, cells } = lines[i - 1];
    const names = cells[0].x < between && cells.at(-1).end > between;
    return (y - lines[i].y) / lines[i].size <= (names ? MAX_ROW_GAP : 2);
  };
  while (near(first)) first--;
  while (near(last + 1)) last++;
  const both = lines.slice(first, last + 1);
  const left = both.map((line) => partOf(line, ({ x }) => x < between));
  const right = both.map((line) => partOf(line, ({ x }) => x > between));
  return [
    ...lines.slice(0, first),
    ...left.filter(Boolean),
    ...right.filter(Boolean),
    ...lines.slice(last + 1),
  ];
}

/** Whether a line is one cell that starts at the left of a table. */
const atLeft = (line, left) =>
  line.cells.length === 1 && Math.abs(line.cells[0].x - left) < 2;

/**
 * Whether a line is a name across the table, for the rows under it: at the
 * left, or in the middle with more space above than a cell's lines have.
 */
function isAcross(line, i, lines) {
  if (line.cells.length > 1) return false;
  const others = lines.filter((other) => other.cells.length > 1);
  if (others.length === 0) return false;
  const left = Math.min(...others.map((other) => other.cells[0].x));
  if (atLeft(line, left)) return true;
  const right = Math.max(...others.map((other) => other.cells.at(-1).end));
  const [{ x, end }] = line.cells;
  const next = lines[i + 1];
  return (
    isTitle(line) &&
    Math.abs(x + end - left - right) < 0.05 * (right - left) &&
    (i === 0 || (lines[i - 1].y - line.y) / line.size > TIGHT) &&
    next?.cells.length > 1 &&
    next.cells.slice(1).some((cell) => isValue(cell.text))
  );
}

/** The left and right edge of each column, or null when they overlap. */
function columnsOf(lines) {
  const rows = lines.filter((line) => line.cells.length > 1);
  if (rows.length === 0) return null;
  // A name over the rows under it may be wider than its column
  const cells = lines
    .filter((line, i) => !isAcross(line, i, lines))
    .flatMap((line) => line.cells)
    .sort((p, q) => p.x - q.x);
  const columns = [];
  for (const { x, end } of cells) {
    const last = columns[columns.length - 1];
    if (last && x < last.end) last.end = Math.max(last.end, end);
    else columns.push({ x, end });
  }
  const clear = rows.every((line) => {
    const used = line.cells.map((cell) =>
      columns.findIndex((column) => cell.x < column.end),
    );
    return new Set(used).size === used.length;
  });
  return clear && columns.length > 1 ? columns : null;
}

/** Each line's text by column, "" where it has none. */
function byColumn(line, columns, across = atLeft(line, columns[0].x)) {
  if (across) {
    return columns.map((_, c) => (c === 0 ? line.cells[0].text : ''));
  }
  return columns.map(
    ({ x, end }) =>
      line.cells.find((cell) => cell.x < end && cell.end > x)?.text || '',
  );
}

const gapsOf = (lines) => {
  const size = median(lines.map((line) => line.size));
  return lines.slice(1).map((line, i) => (lines[i].y - line.y) / size);
};

/** Whether the rows under the header have more space than lines have. */
const isSpaced = (lines) =>
  gapsOf(lines)
    .slice(1)
    .some((gap) => gap > TIGHT);

/**
 * Whether a line with only a first cell is a row of its own, not the rest
 * of the cell above: that one had room for its first word.
 */
const startsNew = (line, above, next, column) =>
  next !== undefined &&
  next.cells.length > 1 &&
  isTitle(line) &&
  !/^\p{Ll}/u.test(line.cells[0].text) &&
  above.cells[0].end +
    0.6 * line.size * (line.cells[0].text.split(' ')[0].length + 1) <
    column.end;

/**
 * Whether the same rows come again under other names: "Theft" and "Fire"
 * under "Standard policy", then under "Premium policy".
 */
function hasSections(cells) {
  const under = new Map(); // a row's name to the section it is in
  let section = 0;
  return cells.slice(1).some((row) => {
    if (!row.slice(1).some(Boolean)) {
      section += 1;
      return false;
    }
    const before = under.get(row[0]);
    under.set(row[0], section);
    return row[0] !== '' && before > 0 && before < section;
  });
}

/** Whether numbers are column names: "Hours | 12 | 24 | 36", evenly apart. */
const isScale = ([name, ...texts]) => {
  if (texts.length < 3 || /\d/.test(name)) return false;
  if (!texts.every((text) => /^\d{1,3}$/.test(text))) return false;
  const numbers = texts.map(Number);
  const [least, second] = numbers;
  const up = numbers.every((n, i) => i === 0 || n > numbers[i - 1]);
  const even = numbers.every((n, i) => n === least + i * (second - least));
  return up && (even || (least > 1 && numbers.every((n) => n % least === 0)));
};

/** Whether a line is a row of its own: a name and mostly amounts. */
const hasAmounts = ([name, ...values]) => {
  const filled = values.filter(Boolean);
  return (
    Boolean(name) &&
    filled.length > 1 &&
    filled.filter(isAmount).length > filled.length / 2
  );
};

/** The lines of a run without those under its last row: a source, a footer. */
function withoutFoot(run) {
  const last = run.findLastIndex(
    ({ cells }) =>
      cells.length > 1 &&
      cells.slice(1).filter((cell) => isValue(cell.text)).length >=
        (cells.length - 1) / 2 &&
      words(cells[0].text) <= 8 &&
      !/^page\b/i.test(cells[1].text),
  );
  return last === -1 ? run : run.slice(0, last + 1);
}

/**
 * The rows of a table. A cell can take several lines, set closer together
 * than the rows are. Null when the rows can't be told apart.
 */
function rowsOf(lines, columns, spaced = isSpaced(lines)) {
  const cells = lines.map((line, i) =>
    byColumn(line, columns, isAcross(line, i, lines)),
  );
  const gaps = gapsOf(lines);
  if (gaps.some((gap) => gap < 0.9)) return null; // cells centred in a row
  const tight = gaps.map((gap) => gap <= TIGHT);
  // "Fats and oils," closer to "1518 | modified | 533" than to the row above
  const isLead = (i) =>
    i > 1 &&
    lines[i].cells.length === 1 &&
    !cells[i][0] &&
    Boolean(cells[i + 1]?.[0]) &&
    hasAmounts(cells[i + 1]) &&
    gaps[i] < 0.95 * gaps[i - 1];
  // Rows as close as lines, with or without more space under the header
  if (!spaced) {
    const sections = hasSections(cells);
    // "Consumption" closer under "Human Dom." than rows are: one name
    const usual = median(gaps);
    // "TOTAL Dom." and "Imports of" aren't whole names
    const isPart = (row) =>
      hasAmounts(row) &&
      /(?:[,&-]|\b(?:and|or|of|for|the|in|to|from|with))$|\b(?!(?:Inc|Co|Corp|Ltd|St|No)\.)\p{Lu}\p{Ll}{1,4}\.$/u.test(
        row[0],
      );
    // Neither names of groups from the start nor texts over several lines
    const isPlain =
      !cells.slice(0, 2).some((row) => !row.slice(1).some(Boolean)) &&
      cells
        .slice(1)
        .every((row) => !row.slice(1).some(Boolean) || hasAmounts(row));
    // The first word had no room in the line above
    const right = Math.max(
      ...lines
        .filter((_, i) => hasAmounts(cells[i]))
        .map((line) => line.cells[0].end),
    );
    const isWrapped = (i) => {
      const [first] = cells[i][0].split(' ');
      const width = 0.45 * lines[i].size * (first.length + 1);
      return (
        hasAmounts(cells[i - 1]) && lines[i - 1].cells[0].end + width > right
      );
    };
    // Further to the right than the rows above and below it
    const leftOf = (i) => lines[i].cells[0].x + 0.3 * lines[i].size;
    const isHanging = (i) =>
      lines[i].cells[0].x > leftOf(i - 1) &&
      (!lines[i + 1] || lines[i].cells[0].x > leftOf(i + 1));
    const isRest = (i) =>
      (i > 1 || (i === 1 && hasAmounts(cells[0]))) &&
      i < cells.length &&
      Boolean(cells[i][0]) &&
      !cells[i].slice(1).some(Boolean) &&
      (gaps[i - 1] < 0.95 * usual ||
        isPart(cells[i - 1]) ||
        (isPlain &&
          isWrapped(i) &&
          (isHanging(i) || gaps[i - 1] < 0.95 * (gaps[i] ?? 0))));
    const whole = (row, i) =>
      isRest(i + 1) ||
      row.slice(1).some(Boolean) ||
      !tight[i] ||
      /:$/.test(row[0]) || // "Other liabilities for:"
      startsNew(lines[i + 1], lines[i], lines[i + 2], columns[0]) ||
      (sections && lines[i + 2]?.cells.length > 1);
    if (!cells.slice(1).every(whole)) return null;
    return cells.reduce((rows, row, i) => {
      if (isRest(i)) rows[rows.length - 1][0] += ` ${row[0]}`;
      else if (isLead(i - 1)) {
        const above = rows.pop();
        rows.push(row.map((text, c) => collapse(`${above[c]} ${text}`)));
      } else rows.push(row);
      return rows;
    }, []);
  }
  // "Oilseeds" in the middle of the table, over the rows it names
  const isMiddle = (i) =>
    i > 0 &&
    isAcross(lines[i], i, lines) &&
    lines[i].cells[0].x > lines[i + 1]?.cells[0].end;
  const rows = [[cells[0]]];
  for (let i = 1; i < cells.length; i++) {
    // The first row can be as close to the column names as their lines are
    const starts =
      rows.length === 1 && hasAmounts(cells[i]) && !cells[0].some(isAmount);
    if (isLead(i - 1)) {
      rows[rows.length - 1].push(cells[i]);
      continue;
    }
    const apart = starts || isMiddle(i) || isMiddle(i - 1) || isLead(i);
    if (tight[i - 1] && !apart) rows[rows.length - 1].push(cells[i]);
    else rows.push([cells[i]]);
  }
  // Two values above each other in one cell are two rows
  const mixed = rows.some((row) =>
    columns.some((_, c) => row.filter((l) => isValue(l[c])).length > 1),
  );
  if (mixed) return null;
  return rows.map((row) =>
    columns.map((_, c) => collapse(row.map((l) => l[c]).join(' '))),
  );
}

const sameText = (a, b) =>
  a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '');

/** Whether a row repeats the column names: "Coverage (continued) | Limit". */
const repeats = (row, header) =>
  row.slice(1).every((cell, c) => sameText(cell, header[c + 1])) &&
  row.slice(1).some(Boolean) &&
  (sameText(row[0], header[0]) ||
    /\(?cont/i.test(row[0]) ||
    // "(in US$ 000s) Country", then "Country"
    (row[0] !== '' && sameText(row[0], header[0].slice(-row[0].length))));

/** Whether a row is one name for the rows under it: "Premium policy | | ". */
const isGroup = (row) => row[0] !== '' && !row.slice(1).some(Boolean);

/**
 * Whether the first row of a page is the rest of the last row before it:
 * "mirrors | | " after "Glass and | 150 euros | 400 euros", or
 * " | 150 euros | 400 euros" after "Glass | | ".
 */
function endsRow(row, before) {
  if (row[0] === '') {
    // Not a page's header after an amount: "25.6 | 2005 Regional Test"
    const goesOn = row.every((cell, c) => !cell || !isAmount(before[c]));
    return isGroup(before) || (goesOn && !row.slice(1).every(Boolean));
  }
  return (
    isGroup(row) &&
    !isGroup(before) &&
    (/^\p{Ll}/u.test(row[0]) ||
      /(?:\b(?:and|or|of|the)|[-,&/])$/.test(before[0]))
  );
}

/**
 * Reads a table that goes on without its column names and with a column
 * more, which has no name, among or after those of the first page.
 */
function readWider([first, ...rest], columns) {
  const header = byColumn(first[0], columns);
  const [, ...body] = first;
  const cells = body.map((line) => byColumn(line, columns));
  const others = rest.flat().map((line) => byColumn(line, columns));
  const has = (rows, c) => rows.some((row) => row[c] !== '');
  const fits = columns.every((_, c) =>
    header[c]
      ? has(cells, c) && has(others, c)
      : c > 0 && !has(cells, c) && has(others, c),
  );
  if (!fits || header.some(isAmount) || body.length === 0) return null;
  return readRows([body, ...rest], columns, null, header);
}

/** Whether a line is a row: a name, then mostly amounts. */
const isRow = ({ cells }) =>
  cells.length > 2 && isNamed(cells[0]) && amountsIn(cells) > 0.5;

/** The same for a row with as many texts, or with dashes for no amount. */
const isLooseRow = ({ cells }) => {
  if (cells.length < 3 || !isNamed(cells[0])) return false;
  const others = cells.filter(({ text }) => !/^[-–—.]$/.test(text));
  const amounts = others.length === 1 ? 0 : amountsIn(others);
  return amountsIn(cells) >= 0.5 || amounts === 1;
};

const isNamed = ({ text }) => /\p{L}/u.test(text) || DATE.test(text);

/** The part of a line's cells after the first that are amounts. */
const amountsIn = ([, ...values]) =>
  values.filter(({ text }) => isAmount(text)).length / values.length;

/**
 * Reads a table in which some cells don't stay in their column: a long name
 * reaches under the next one, or is in pieces. The columns are where most
 * rows have them.
 */
function readLoose([first, ...rest]) {
  const isRow = ({ cells }) =>
    cells.length > 2 &&
    /\p{L}/u.test(cells[0].text) &&
    cells.slice(1).filter((cell) => isAmount(cell.text)).length > 1;
  let start = first.findIndex(isRow);
  // "Limit for 1 claim" above "500" is a name
  const named = ({ cells }) => {
    const amounts = cells.slice(1).filter(({ text }) => isAmount(text));
    return amounts.every(({ text }) => WORD.test(text));
  };
  const next = first.findIndex((line, i) => i > start && isRow(line));
  if (start !== -1 && named(first[start]) && next !== -1) {
    if (!first.slice(next).some((line) => isRow(line) && named(line)))
      start = next;
  }
  if (start < 1) return null;
  const parts = [first.slice(start), ...rest];
  const rows = parts.flat().filter(isRow);
  const counts = rows.map(({ cells }) => cells.length);
  const often = (n) => counts.filter((count) => count === n).length;
  const most = Math.max(...counts.map(often));
  const count = Math.max(...counts.filter((n) => often(n) === most));
  const full = rows.filter(({ cells }) => cells.length === count);
  if (full.length < 3 || full.length < rows.length / 2) return null;
  // "Premium | Theft", then only "Glass": the first column names the policy
  const longer = rows.filter(({ cells }) => cells.length === count + 1);
  const lefts = new Set(longer.map(({ cells }) => Math.round(cells[0].x)));
  if (longer.length > 1 && lefts.size === 1) return null;
  const columns = full[0].cells.map((_, c) => ({
    x: median(full.map(({ cells }) => cells[c].x)),
    end: median(full.map(({ cells }) => cells[c].end)),
  }));
  if (columns.some(({ x }, c) => c > 0 && x <= columns[c - 1].end)) return null;
  const columnOf = (cell) => {
    const over = columns.map(
      ({ x, end }) => Math.min(cell.end, end) - Math.max(cell.x, x),
    );
    // Over two columns: a name that reaches under the next one
    const first = over.findIndex(
      (width, c) => width >= (columns[c].end - columns[c].x) / 2,
    );
    return first === -1 ? over.indexOf(Math.max(...over)) : first;
  };
  const inPlace = full.filter(({ cells }) =>
    cells.every((cell, c) => columnOf(cell) === c),
  );
  if (inPlace.length < 0.9 * full.length) return null;
  const fitted = parts.map((lines) =>
    lines.map((line, i) => {
      const texts = new Map();
      for (const cell of line.cells) {
        const at = isAcross(line, i, lines) ? 0 : columnOf(cell);
        texts.set(at, [...(texts.get(at) || []), cell.text]);
      }
      const clash = [...texts.values()].some(
        (text) => text.filter(isAmount).length > 1,
      );
      const cells = [...texts].map(([c, text]) => ({
        ...columns[c],
        text: text.join(' '),
      }));
      return clash ? null : { ...line, cells };
    }),
  );
  if (fitted.flat().includes(null)) return null;
  const { names, skipped, under } = namesAbove(
    first.slice(0, start),
    columns,
    first.slice(start),
  );
  const table = readRows(fitted, columns, null, names);
  return table && { ...table, skipped, under };
}

/** How wide one list is when a header has the same names again: 2 of 4. */
function widthOfOne(header) {
  for (let width = 2; width <= header.length / 2; width++) {
    if (header.length % width > 0) continue;
    if (header.every((name, c) => name && name === header[c % width])) {
      return width;
    }
  }
  return null;
}

/**
 * The same for lists with other names for their first column, "Exporter |
 * Value | Importer | Value", or without names: a name and its amounts, twice.
 */
function widthOfLists({ header, pages }) {
  const isName = (c) => {
    const cells = pages.flatMap((rows) => rows.map((row) => row[c]));
    const texts = cells.filter((cell) => WORD.test(cell) && !isAmount(cell));
    const amounts = cells.filter(isAmount);
    const filled = cells.filter(Boolean).length;
    if (texts.length > 0.8 * filled) return true;
    return amounts.length > 0.8 * filled ? false : null;
  };
  const names = header.map((_, c) => isName(c));
  const width = names.indexOf(true, 1);
  if (names[0] !== true || width < 2 || header.length % width > 0) return null;
  const again = header.every(
    (name, c) =>
      names[c] === (c % width === 0) &&
      (c % width === 0 || name === header[c % width]),
  );
  return again ? width : null;
}

/**
 * "Item | Limit | Item | Limit": lists side by side are read as one, the
 * left one first.
 */
function stacked(table) {
  const { header, pages } = table;
  if (header.length < 4 || pages.flat().some(isGroup)) return table;
  const width = widthOfOne(header) || widthOfLists(table);
  if (!width) return table;
  const lists = header.flatMap((_, c) => (c % width === 0 ? [c] : []));
  const named = lists.some((c) => header[c] !== header[0]);
  const blank = Array(width - 1).fill('');
  return {
    ...table,
    header: header.slice(0, width),
    pages: pages.map((rows) =>
      lists.flatMap((from) => [
        ...(named ? [[header[from], ...blank]] : []),
        ...rows
          .map((row) => row.slice(from, from + width))
          .filter((row) => row.some(Boolean)),
      ]),
    ),
  };
}

// About how wide a character is, against the others
const wideOf = (char) => {
  if (/[\sfijlrtI.,:;'|()-]/.test(char)) return 0.3;
  if (/[mwMW]/.test(char)) return 0.85;
  return /\p{Lu}/u.test(char) ? 0.7 : 0.53;
};

/** The words of a drawn text, with about where each starts and ends. */
function wordsOf({ x, end, str }) {
  const text = str.trim();
  const widths = [...text].map(wideOf);
  const scale = (end - x) / widths.reduce((sum, wide) => sum + wide, 0);
  let at = x;
  const found = text.split(/\s+/).map((word) => {
    const from = at;
    for (const char of word) at += wideOf(char) * scale;
    const to = at;
    at += wideOf(' ') * scale;
    return { x: from, end: to, text: word };
  });
  found[0].isFirst = true;
  found[found.length - 1].isLast = true;
  found[found.length - 1].end = end;
  return found;
}

/**
 * The lines of a part with the cells that most of its rows have: a long name
 * can nearly touch the next column, and names of columns can be too close.
 * A cell is split only where a column of the other rows starts or ends, and
 * only when the line then has as many cells as they have.
 */
function withUsualCells(lines) {
  const counts = lines.map(({ cells }) => cells.length);
  const usual = median(counts);
  const full = lines.filter(({ cells }) => cells.length === usual);
  if (usual < 3 || full.length < 4 || full.length < lines.length * 0.6) {
    return lines;
  }
  const columns = full[0].cells.map((_, c) => {
    const places = (side) => {
      const all = full.map(({ cells }) => cells[c][side]);
      const place = median(all);
      const near = all.filter((x) => Math.abs(x - place) < 1).length;
      return near >= all.length * 0.8 ? place : NaN;
    };
    const from = Math.min(...full.map(({ cells }) => cells[c].x));
    const isNumbers =
      full.filter(({ cells }) => isValue(cells[c].text)).length >=
      full.length * 0.7;
    return { from, isNumbers, x: places('x'), end: places('end') };
  });
  return lines.map((line, i) => {
    const { cells, pieces, size } = line;
    if (cells.length < 2 || cells.length >= usual) return line;
    // "Limit" over two columns, with other names on the line above or below
    const next = lines[i + 1];
    const isNames = (row) => !row.cells.some(({ text }) => isAmount(text));
    const hasNames = (row) => row?.cells.length === usual && isNames(row);
    if (isNames(line) && (hasNames(lines[i - 1]) || hasNames(next)))
      return line;
    const split = cells.flatMap((cell) => {
      const own = pieces.filter(({ x }) => x >= cell.x && x <= cell.end);
      const all = own.flatMap(wordsOf);
      const starts = new Set();
      for (const { from, x, end } of columns) {
        if (from < cell.x + 1) continue; // the column of the cell itself
        const isStart = (word) =>
          Math.abs(word.x - x) < (word.isFirst ? 1 : 0.5 * size);
        const isEnd = (word) => word.isLast && Math.abs(word.end - end) < 1;
        const near = all
          .filter((word, w) => w > 0 && (isStart(word) || isEnd(word)))
          .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
        if (near.length > 0) starts.add(near[0]);
      }
      if (starts.size === 0) return [cell];
      const parts = [];
      for (const word of all) {
        if (parts.length === 0 || starts.has(word)) parts.push([]);
        parts.at(-1).push(word);
      }
      return parts.map((part) => ({
        x: part[0].x,
        end: part.at(-1).end,
        text: part.map(({ text }) => text).join(' '),
      }));
    });
    if (split.length !== usual) return line;
    if (split.some(({ text }) => words(text) > 8)) return line; // a sentence
    // "Total Craft Trade" over "01 | Sawn Timber" or "Ohio | Lima" is one name
    const isOther = ({ text }, c) => columns[c].isNumbers !== isValue(text);
    const isName =
      split[0].end < cells[0].end &&
      (isOther(split[0], 0) ||
        (!columns[0].isNumbers && !columns[1].isNumbers));
    const isTorn = split.some(
      (cell, c) =>
        !cells.includes(cell) && isValue(cell.text) && isOther(cell, c),
    );
    const isRow = !isNames(line);
    return isRow && (isName || isTorn) ? line : { ...line, cells: split };
  });
}

/**
 * The names of lists side by side, in as many cells for each list: "code |
 * area unit | code | area | unit" has two names too close for two cells.
 */
function withEvenNames(line) {
  const { cells } = line;
  if (cells.length < 3 || cells.some(({ text }) => isAmount(text))) return line;
  const all = cells.flatMap(({ text }) => text.split(' '));
  for (const lists of [2, 3]) {
    const width = all.length / lists;
    if (width < 2 || all.some((word, i) => word !== all[i % width])) continue;
    // Where a cell starts, in any of the lists
    const starts = new Set([0]);
    let at = 0;
    for (const { text } of cells) {
      starts.add(at % width);
      at += text.split(' ').length;
    }
    at = 0;
    const even = cells.flatMap(({ x, end, text }) => {
      const wide = (end - x) / text.length;
      const split = [];
      for (const { index, 0: word } of text.matchAll(/\S+/g)) {
        const to = x + (index + word.length) * wide;
        if (split.length === 0 || starts.has(at % width)) {
          split.push({ x: x + index * wide, end: to, text: word });
        } else {
          const last = split[split.length - 1];
          last.text += ` ${word}`;
          last.end = to;
        }
        at += 1;
      }
      return split;
    });
    return even.length > cells.length ? { ...line, cells: even } : line;
  }
  return line;
}

/**
 * Rows whose numbers "01", "02" are in a column without a name, with the
 * number as part of the row's name.
 */
function withNumbers(parts) {
  const isNumbered = ({ cells }) =>
    cells.length > 2 &&
    /^\d{1,3}[.)]?$/.test(cells[0].text) &&
    /^\p{L}/u.test(cells[1].text) &&
    cells.slice(2).some(({ text }) => isAmount(text));
  const lines = parts.flat();
  const rows = lines.filter(isNumbered);
  if (rows.length < 3) return parts;
  const numbers = rows.map(({ cells }) => parseInt(cells[0].text, 10));
  if (numbers.some((n, i) => i > 0 && n <= numbers[i - 1])) return parts;
  const [{ cells: first, size }] = rows;
  const isInPlace = ({ cells }) =>
    Math.abs(cells[1].x - first[1].x) < 0.5 * size && cells[0].end < first[1].x;
  if (!rows.every(isInPlace)) return parts;
  // "No." is the name of a column
  const isName = ({ cells }) =>
    cells.length > 1 && cells[0].end < first[1].x && !/^\d/.test(cells[0].text);
  if (lines.slice(0, lines.indexOf(rows[0])).some(isName)) return parts;
  return parts.map((part) =>
    part.map((line) => {
      if (!isNumbered(line)) return line;
      const [number, name, ...rest] = line.cells;
      const text = `${number.text} ${name.text}`;
      return {
        ...line,
        cells: [{ x: number.x, end: name.end, text }, ...rest],
      };
    }),
  );
}

/**
 * A table as its rows on each page, or null when it isn't clearly one. A
 * table that goes on over a page is read as a whole, so the rows of every
 * page have the same column names.
 * @param {object[][]} parts - Its lines, from linesOf, on each page
 * @returns {{header: string[], pages: string[][][], groups: string[], repeated: boolean[]}|null}
 *   `pages` has the rows on each page, without the column names, and
 *   `groups` the name in the table that the first of them come under, or ""
 *   `repeated` says whether the page has the column names
 */
function readTable(run) {
  const parts = withNumbers(
    run.map((lines) => withUsualCells(lines).map(withEvenNames)),
  );
  const bands = parts.map(inBands);
  const isSame = bands.every((lines, i) => lines === parts[i]);
  const banded = isSame ? null : readTitled(bands);
  if (!banded?.header.some(Boolean)) {
    const plain = readTitled(parts);
    if (!banded || plain?.header.some(Boolean)) return plain;
  }
  if (!banded.skipped) return banded;
  const top = bands[0].slice(0, banded.skipped);
  const more = top.reduce((sum, { count = 1 }) => sum + count - 1, 0);
  return { ...banded, skipped: banded.skipped + more };
}

function readTitled(parts) {
  const above = titleAbove(parts[0]);
  const table = readParts([parts[0].slice(above), ...parts.slice(1)]);
  if (!table) return above > 0 ? readParts(parts) : null;
  const skipped = above + (table.skipped || 0);
  return skipped > 0 ? { ...table, skipped } : table;
}

/**
 * Lines too close for text under each other, as when each cell of a row is in
 * the middle of its height, as one line: "Slaughter" and "(Reference)" with
 * "4580" between them. The same lines when their cells aren't clear.
 */
function inBands(lines) {
  const isClose = (line, above) =>
    above && (above.y - line.y) / Math.min(above.size, line.size) < 0.9;
  const bands = [];
  for (const line of lines) {
    const last = bands[bands.length - 1];
    if (isClose(line, last?.at(-1))) last.push(line);
    else bands.push([line]);
  }
  if (bands.length === lines.length) return lines;
  const joined = bands.map((band) => {
    if (band.length === 1) return band[0];
    const columns = [];
    const all = band.flatMap((line) =>
      line.cells.map((cell) => ({ ...cell, line })),
    );
    for (const cell of all.sort((p, q) => p.x - q.x)) {
      const last = columns[columns.length - 1];
      if (last && cell.x < last.end) {
        last.cells.push(cell);
        last.end = Math.max(last.end, cell.end);
      } else columns.push({ x: cell.x, end: cell.end, cells: [cell] });
    }
    for (const { cells } of columns) {
      cells.sort((p, q) => q.line.y - p.line.y);
      if (cells.some((c, i) => i > 0 && isClose(c.line, cells[i - 1].line))) {
        return null;
      }
    }
    // Amounts under each other are rows, and so are those under names
    const values = columns
      .filter(({ cells }) => cells.length > 1)
      .map(({ cells }) => cells.filter(({ text }) => isAmount(text)).length);
    if (values.filter(Boolean).length > 1 || values.some((n) => n > 1)) {
      return null;
    }
    return {
      ...band[0],
      y: (band[0].y + band.at(-1).y) / 2,
      pieces: band.flatMap((line) => line.pieces),
      cells: columns.map(({ x, end, cells }) => ({
        x,
        end,
        text: joinNames(cells.map(({ text }) => text)),
      })),
      count: band.length,
    };
  });
  // Lines of a text beside the table: "has been working with their area"
  const isText = (line) =>
    line &&
    /^\p{Ll}/u.test(line.cells[0].text) &&
    words(line.cells[0].text) > 3;
  if (joined.filter(isText).length > joined.length / 4) return lines;
  return joined.every(Boolean) ? joined : lines;
}

/**
 * How many of the first lines are a title right above the column names:
 * at the left, and wider than any name in the first column.
 */
function titleAbove(lines) {
  const [first, second, third] = lines;
  if (!(second?.cells.length > 1)) return 0;
  if (first.cells.length > 1) {
    // "Lake Ann | at the start: 6.0 tons" well above "Item | Jan | Feb | Mar"
    const hasAmount = first.cells
      .slice(1)
      .some(({ text }) => /\d/.test(text) && !/(?:19|20)\d\d/.test(text));
    const isFew = first.cells.length <= second.cells.length / 2;
    const isApart = third && first.y - second.y > 1.3 * (second.y - third.y);
    const areNames = !second.cells.some(({ text }) => isValue(text));
    return hasAmount && isFew && isApart && areNames ? 1 : 0;
  }
  if (/^(?:table|schedule|exhibit) \S*\d/i.test(first.cells[0].text)) return 1;
  const rows = lines.filter(({ cells }) => cells.length > 1);
  const [cell] = first.cells;
  const left = Math.min(...rows.map(({ cells }) => cells[0].x));
  const names = rows.map(({ cells }) => cells[0]);
  const widest = Math.max(
    ...names.filter(({ x }) => x < left + first.size).map(({ end }) => end),
  );
  const isWide = cell.end > widest + first.size && words(cell.text) > 2;
  return isWide && Math.abs(cell.x - left) < 2 ? 1 : 0;
}

/** A table with rows named by "Date | Time": both together name a row. */
function dated(table) {
  const { header, pages } = table;
  if (header.length < 3) return table;
  if (!/^date\b/i.test(header[0]) || !/^time\b/i.test(header[1])) return table;
  const join = ([date, time, ...rest]) => [`${date} ${time}`.trim(), ...rest];
  return {
    ...table,
    header: join(header),
    pages: pages.map((rows) => rows.map(join)),
  };
}

/**
 * Lines with a row's name on two lines as one: "Interest receivable on" above
 * "investments, net | 483 | 553".
 */
function withWholeNames(lines) {
  const goesOn = (line) =>
    line?.cells.length > 1 &&
    /^\p{Ll}/u.test(line.cells[0].text) &&
    line.cells.slice(1).every(({ text }) => isValue(text)) &&
    line.cells.slice(1).some(({ text }) => isAmount(text));
  const joined = [];
  lines.forEach((line, i) => {
    const above = joined[joined.length - 1];
    const isRest =
      i > 1 &&
      goesOn(line) &&
      above === lines[i - 1] &&
      above.cells.length === 1 &&
      /[\p{L},]$/u.test(above.cells[0].text) &&
      (above.y - line.y) / line.size <= TIGHT &&
      Math.abs(above.cells[0].x - line.cells[0].x) < 2 * line.size &&
      // Not a list under a name: "Adults" above "men" and "women"
      !/^\p{Ll}/u.test(lines[i + 1]?.cells[0].text ?? '');
    if (!isRest) return joined.push(line);
    const [first, ...values] = line.cells;
    const text = `${above.cells[0].text} ${first.text}`;
    const x = Math.min(first.x, above.cells[0].x);
    const end = Math.max(first.end, above.cells[0].end);
    joined[joined.length - 1] = {
      ...line,
      cells: [{ x, end, text }, ...values],
    };
  });
  return joined;
}

/** Whether only the column names have a column: "2004" above two columns. */
const hasPhantom = ({ header, pages }, [first]) =>
  first[0].cells.length < header.length &&
  header.some((_, c) => c > 0 && pages.flat().every((row) => row[c] === ''));

function readParts(lines) {
  const parts = lines.map(withWholeNames);
  const columns = columnsOf(parts.flat());
  const strict =
    (columns && readRows(parts, columns)) ||
    (parts.length > 1 && readMoved(parts)) ||
    (parts.length > 1 && columns && readWider(parts, columns));
  // No names, or their second line as a row: "Class" above "Rating"
  const isPart = (row, i) =>
    i === 0 ? !isGroup(row) && !row.some(isValue) : row.slice(1).some(isValue);
  const isShort =
    strict &&
    (!strict.header.some(Boolean) ||
      (strict.pages[0].length > 2 && strict.pages[0].every(isPart)));
  const tall = isShort && readTall(parts);
  const table =
    tall && tall.header.some(Boolean)
      ? tall
      : strict && !hasPhantom(strict, parts)
        ? strict
        : readTall(parts) || readLoose(parts) || readShort(parts) || strict;
  if (!table) return null;
  // "Survival rate 1.00 0.79 0.65": rows as close as lines, read as names
  const isCell = (word) => /^-?[\d.,]*\d%?$/.test(word) && !YEAR.test(word);
  const isRows = (name) => name.split(' ').filter(isCell).length > 2;
  if (table.header.filter(isRows).length > 1) return null;
  // The mark of a footnote is no part of a name: "Commitment 2/"
  const plain = table.header.map((name) =>
    name.replace(/(?<=\p{L}\S*) ?\b\d{1,2}\/(?=\s|$)/gu, ''),
  );
  const isSame = new Set(plain).size === new Set(table.header).size;
  const header = isSame ? plain : table.header;
  return dated(stacked({ ...table, header }));
}

// A table set again on the next page can have its columns elsewhere
function readMoved(parts) {
  const own = parts.map(columnsOf);
  if (own.some((c) => !c || c.length !== own[0]?.length)) return null;
  const moved = readRows(parts, own[0], own);
  return moved && sameKinds(moved.pages) ? moved : null;
}

/** The same when the first row has as many texts as amounts: "Iowa | IA | 4". */
function readShort(parts) {
  const [first] = parts;
  const start = first.findIndex(isLooseRow);
  if (start < 1 || start === first.findIndex(isRow)) return null;
  // A row that isn't seen as one would be read as column names. Not a year or
  // a scale.
  const isMissed = ({ cells }) =>
    cells.length > 2 &&
    cells.some(
      ({ text }) => isAmount(text) && !/^(?:(?:19|20)\d\d|1,?000)$/.test(text),
    );
  if (first.slice(0, start).some(isMissed)) return null;
  return readTall(parts, isLooseRow);
}

/**
 * Column names on a few lines between drawn bars: "| ON | WEEKLY |" above
 * "| ORDER | SALES |". What is between two bars is one name, and the columns
 * come in the same order, though not always right under it. A wide name is over
 * more columns, which the lines with units under the names tell apart.
 */
function namesInBoxes(lines, columns) {
  const isBoxed = (line) => line.bars?.length > 2;
  const from = lines.findIndex(isBoxed);
  if (from === -1) return null;
  const end = lines.findIndex((line, i) => i > from && !isBoxed(line));
  const names = lines.slice(from, end === -1 ? lines.length : end);
  const under = end === -1 ? [] : lines.slice(end);
  if (names.length < 2 || under.some(isBoxed)) return null;
  const { size, bars } = names[0];
  const isSame = (line) =>
    line.bars.length === bars.length &&
    line.bars.every((x, i) => Math.abs(x - bars[i]) < 0.5 * size);
  if (!names.every(isSame)) return null;

  const boxes = [...bars, Infinity].map((to, i) => {
    const left = bars[i - 1] ?? -Infinity;
    const cells = names.flatMap((line) =>
      line.cells.filter((cell) => centre(cell) > left && centre(cell) < to),
    );
    return {
      width: to - left,
      end: Math.max(...cells.map((cell) => cell.end)),
      text: joinNames(cells.map(({ text }) => text)),
    };
  });
  if (boxes.slice(1).some(({ text }) => !text)) return null;
  // "Goods" and "Week ending" are both over "Red clay pots 05/11"
  const isFirst = ({ end }, i) => i === 0 || end <= columns[0].end;
  const others = boxes.findIndex((box, i) => !isFirst(box, i));
  if (others === -1) return null;
  const pitch = (columns.at(-1).end - columns[0].end) / (columns.length - 1);
  const header = [
    joinNames(boxes.slice(0, others).map(({ text }) => text)).trim(),
  ];
  for (const { width, text } of boxes.slice(others)) {
    const count = width < Infinity ? Math.max(1, Math.round(width / pitch)) : 1;
    header.push(...Array(count).fill(text));
  }
  if (header.length !== columns.length) return null;

  const plain = [...header];
  const isTwice = (c) => plain.filter((name) => name === plain[c]).length > 1;
  // "THOUSAND" above "CRATES" is one text
  const units = [];
  for (const cell of under.flatMap(({ cells }) => cells)) {
    const same = units.filter(({ x, end: to }) => cell.x < to && cell.end > x);
    if (same.length === 1) {
      const [unit] = same;
      unit.x = Math.min(unit.x, cell.x);
      unit.end = Math.max(unit.end, cell.end);
      unit.text += ` ${cell.text}`;
    } else units.push({ ...cell });
  }
  for (const cell of units) {
    const shares = columns.map(({ x, end: to }) =>
      Math.max(0, Math.min(cell.end, to) - Math.max(cell.x, x)),
    );
    const most = Math.max(...shares);
    const over = shares.flatMap((share, c) => (share > most / 2 ? [c] : []));
    if (most > 0 && over.length === 1 && isTwice(over[0])) {
      header[over[0]] += ` ${cell.text}`;
    }
  }
  if (new Set(header).size < header.length) return null;
  return { names: header, skipped: from, under };
}

/**
 * The names of the columns in the lines above their rows, or empty names
 * when they can't be told apart. `skipped` lines are no names: a title, or
 * the page's header.
 */
function namesAbove(lines, columns, rows) {
  // Units in a column of their own: "Rainfall | mm | 12"
  const second = rows
    .filter(({ cells }) => cells.length === columns.length)
    .map(({ cells }) => cells[1].text);
  const unitsAt =
    columns.length > 3 && second.length > 1 && !second.some((t) => /\d/.test(t))
      ? 1
      : -1;
  const boxed = namesInBoxes(lines, columns);
  if (boxed) return boxed;
  for (let from = 0; from < lines.length - 1; from++) {
    const names = namesOverPairs(lines.slice(from), columns);
    if (names) return { names, skipped: from };
  }
  // Under the names, lines with units can be over any columns
  for (let units = 0; units <= 2; units++) {
    const under = lines.slice(lines.length - units);
    const all = lines.slice(0, lines.length - units);
    if (units > 0 && !under.every((line) => isUnits(line))) break;
    for (let skipped = 0; skipped < all.length; skipped++) {
      const names = columnNames(all.slice(skipped), columns, {
        above: all[skipped - 1],
        under,
        unitsAt,
      });
      if (names) return { names, skipped, under };
    }
  }
  return { names: columns.map(() => ''), skipped: lines.length };
}

/**
 * Rows in blocks that each have the same labels, "05/11", "05/18" and "Year
 * ago", with the block's name once, on one or more of its lines: each row
 * gets the name and its label as its first cell.
 */
function withNames(parts) {
  const lines = parts.flat();
  const gaps = parts.flatMap((part) =>
    part.map((line, i) => (i === 0 ? Infinity : part[i - 1].y - line.y)),
  );
  const usual = median(gaps.filter((gap) => gap < Infinity));
  const [{ x, end }, label] = lines[0].cells;
  if (!label || end > label.x) return parts;
  // Where the label is in each line: after the name, or first
  const at = (line) =>
    line.cells.findIndex((c, i) => i < 2 && c.x < label.end && c.end > label.x);
  const places = lines.map(at);
  if (places.includes(-1) || !places.includes(0)) return parts;
  const blocks = [];
  for (const [i, line] of lines.entries()) {
    // A page can start in the middle of a block
    const goesOn = gaps[i] === Infinity && i > 0 && places[i] === 0;
    if (i === 0 || (gaps[i] > 1.5 * usual && !goesOn)) blocks.push([]);
    blocks[blocks.length - 1].push(line);
  }
  if (blocks.length < 3 || blocks[0].length < 2) return parts;
  const labels = (block) =>
    block.map((line) => line.cells[at(line)].text).join('|');
  if (blocks.some((block) => labels(block) !== labels(blocks[0]))) return parts;
  if (blocks.some(([first]) => at(first) === 0)) return parts;
  const named = new Map();
  for (const block of blocks) {
    const name = block
      .flatMap((line) => line.cells.slice(0, at(line)))
      .map(({ text }) => text)
      .join(' ');
    for (const line of block) {
      const { text, end: to } = line.cells[at(line)];
      const cell = { x, end: to, text: `${name} ${text}` };
      const cells = [cell, ...line.cells.slice(at(line) + 1)];
      named.set(line, { ...line, cells });
    }
  }
  return parts.map((part) => part.map((line) => named.get(line)));
}

/**
 * A table with several lines of column names, some over more than one
 * column: "2007" over "Limit | Excess". When it isn't clear what a name is
 * over, the rows are read without column names, and `skipped` is how many
 * lines above them stay text.
 */
function readTall(parts, isStart = isRow) {
  const [first, ...rest] = parts;
  let start = first.findIndex(
    (line) => isStart(line) && !isScale(line.cells.map(({ text }) => text)),
  );
  if (start < 1) return null;
  // Between the column names and the first row, a name for the rows under it
  // when more of the rows have such a name
  const isName = (line, i) => isTitle(line) && isAcross(line, i, first);
  if (
    first.slice(0, start - 1).some(({ cells }) => cells.length > 1) &&
    isName(first[start - 1], start - 1) &&
    // One in the middle of the table can be its only one on this page
    (first[start - 1].cells[0].x > first[start].cells[0].end ||
      first.some((line, i) => i > start && isName(line, i)))
  ) {
    start -= 1;
  }
  // "01-94 | 240 | 64.86" and "5 | 10 | 12" have no name in letters
  const isMissed = ({ cells: [name, ...values] }) =>
    values.length > 1 &&
    values.length + 1 === first[start].cells.length &&
    values.every(({ text }) => isAmount(text) || YEAR.test(text)) &&
    values.some(({ text }) => isAmount(text)) &&
    /\d/.test(name.text) &&
    // Not the numbers of the columns: "1 | 2 | 3"
    values.some(({ text }, c) => c > 0 && +text !== +values[c - 1].text + 1);
  while (start > 1 && isMissed(first[start - 1])) start -= 1;
  const [body, ...more] = withNames([first.slice(start), ...rest]);
  const columns = columnsOf([body, ...more].flat());
  if (!columns || columns.length < 3) return null;
  const { names, skipped, under } = namesAbove(
    first.slice(0, start),
    columns,
    body,
  );
  const table = readRows([body, ...more], columns, null, names);
  return table && { ...table, skipped, under };
}

const centre = ({ x, end }) => (x + end) / 2;

/** "1999" and "Old" as "Old 1999": "1999 Old" reads as an amount. */
function yearLast([first, ...rest]) {
  const later =
    /(?:^|\s)(?:19|20)\d\d$/.test(first) && !rest.some((t) => /\d/.test(t));
  return joinNames(later ? [...rest, first] : [first, ...rest]);
}

/**
 * The texts above a column as one name. A year above "Old" comes last, as
 * "1999 Old" can be read as an amount.
 */
function joinNames(texts) {
  const text = texts.join(' ');
  // "Alka-" above "linity", but "Non-" above "regional" keeps its hyphen
  const isCut = /(\p{L}+)- (?=\p{Ll})|(\p{Lu}{2,})- (?=\p{Lu}{2})/gu;
  const join = (_, a, b) => (a || b) + (PREFIX.test(a || b) ? '-' : '');
  return collapse(text.replace(isCut, join));
}

/**
 * The names of columns that come in pairs: "Old | New | Old | New" under
 * "Revised | 1999 | Forecast | 2000". All that is above a pair names both of
 * its columns, wherever it stands. Null when the columns aren't like that.
 */
function namesOverPairs(lines, columns) {
  const last = lines[lines.length - 1];
  const count = columns.length - 1;
  // A column of units after the pairs, named in a line above: "UOM"
  const end = columns[count];
  const isEnd = ({ x }) => x > columns[count - 1].end && x < end.end;
  if (count > 4 && last.cells.length < count && !last.cells.some(isEnd)) {
    const beside = lines.flatMap(({ cells }) => cells.filter(isEnd));
    if (beside.length === 0) return null;
    const rest = lines
      .map((line) => ({
        ...line,
        cells: line.cells.filter((cell) => !isEnd(cell)),
      }))
      .filter(({ cells }) => cells.length > 0);
    const names = namesOverPairs(rest, columns.slice(0, -1));
    return names && [...names, beside.map(({ text }) => text).join(' ')];
  }
  const cells = last.cells.slice(-count);
  if (cells.length < count) return null;
  // A name can be beside the amounts under it
  const away = (cell, c) => Math.abs(centre(cell) - centre(columns[c]));
  const over = (cell, c) =>
    away(cell, c + 1) < away(cell, c) &&
    (c + 1 === count || away(cell, c + 1) < away(cell, c + 2));
  if (!cells.every(over)) return null;
  const own = cells.map(({ text }) => text);
  const width = new Set(own).size;
  if (width < 2 || width === count || count % width > 0) return null;
  if (own.some((name, c) => name !== own[c % width])) return null;
  // One name in the middle of each pair needs nothing more
  const namesIn = (line) =>
    line.cells.filter(({ end }) => end >= columns[1].x).length;
  if (lines.slice(0, -1).every((line) => namesIn(line) === count / width)) {
    return null;
  }
  const pairs = [];
  for (let c = 0; c < count; c += width) {
    const next = cells[c + width];
    const end = next ? (cells[c + width - 1].end + next.x) / 2 : Infinity;
    pairs.push({ end, texts: [] });
  }
  const first = last.cells.length > count ? [last.cells[0].text] : [];
  const above = lines.slice(0, -1).map((line) => {
    if (namesIn(line) < Math.min(3, pairs.length)) return null; // a title
    // One piece can have words over two pairs: "1999 Preliminary"
    const parts = pairs.map(() => []);
    for (const { x, end, text } of line.cells) {
      if (end < columns[1].x && x < columns[0].end) {
        first.splice(-1, 0, text);
        continue;
      }
      const wide = (end - x) / text.length;
      for (const { index, 0: word } of text.matchAll(/\S+/g)) {
        const middle = x + (index + word.length / 2) * wide;
        parts[pairs.findIndex((pair) => middle < pair.end)].push(word);
      }
    }
    return parts;
  });
  // "Mean | Percent | Mean | Percent" is over single columns
  const isOver = (parts) =>
    parts.every((part) => part.length > 0) &&
    new Set(parts.map((part) => part.join(' '))).size > 1;
  if (!above.every((parts) => parts && isOver(parts))) return null;
  const names = pairs.map((_, p) =>
    above.flatMap((parts) => parts[p]).join(' '),
  );
  if (new Set(names).size < names.length) return null;
  return [
    first.join(' '),
    ...own.map((name, c) => yearLast([names[Math.floor(c / width)], name])),
  ];
}

/**
 * The columns that each name of a line is over, or null when they are not
 * names over several columns. Such a name is at the `way` of its columns,
 * and the names of a line are over all of the group's columns together.
 */
function spansOf(cells, group, way, { columns, wider, pitch }) {
  if (cells.length === 0 || cells.length > group.to - group.from) return null;
  const off = (cell, from, to) => {
    if (way === 'left') return Math.abs(cell.x - wider[from].x);
    if (way === 'right') return Math.abs(cell.end - wider[to].end);
    const span = { x: wider[from].x, end: wider[to].end };
    return Math.abs(centre(cell) - centre(span));
  };
  // The best way to divide the columns up to `to` among the names so far
  let best = new Map([[group.from - 1, { sum: 0, spans: [] }]]);
  for (const cell of cells) {
    const longer = new Map();
    for (const [end, { sum, spans }] of best) {
      for (let to = end + 1; to <= group.to; to++) {
        const total = sum + off(cell, end + 1, to);
        if (total >= (longer.get(to)?.sum ?? Infinity)) continue;
        const span = { cell, from: end + 1, to };
        longer.set(to, { sum: total, spans: [...spans, span] });
      }
    }
    best = longer;
  }
  const most = pitch * (way === 'middle' ? 0.5 : 0.25);
  const spans = best.get(group.to)?.spans;
  return spans?.every(({ cell, from, to }) => off(cell, from, to) < most)
    ? spans
    : null;
}

/** Whether a line says only how the amounts under it are counted. */
const isUnits = ({ cells }) =>
  cells.every(({ text }) =>
    /^[-\s]*(?:1,?000|thousands?|millions?|billions?|dollars|euros|metric tons|tons|bushels|percent|number|[$€£%])[-\s]*$/i.test(
      text,
    ),
  );

/** Whether a line above only the first column is the title of the table. */
const isTitleOf = (line, next, above) =>
  line.cells.length > 1 ||
  words(line.cells[0].text) > 6 ||
  /^(?:table|schedule|exhibit|figure)\b/i.test(line.cells[0].text) ||
  (next && (line.y - next.y) / line.size > 2) ||
  // The last line of a title, with more space under it than between its lines
  (next &&
    above?.cells.length === 1 &&
    line.y - next.y > 1.15 * (above.y - line.y));

/**
 * Whether the first line is the end of a text in the title above it, closer
 * to it than to the column names: "HEAD)" under "(1000".
 */
const endsTitle = ([first, next], above) =>
  Boolean(above && next) &&
  first.cells.length < next.cells.length &&
  above.y - first.y < 0.9 * (first.y - next.y) &&
  first.cells.every(({ x }) =>
    above.cells.some((cell) => Math.abs(cell.x - x) < 0.2 * first.size),
  );

/** The names over each column, or null when that isn't clear. */
function columnNames(lines, columns, around) {
  if (endsTitle(lines, around.above)) return null;
  // Staggered names, each over its own column, or names over several
  for (const way of [null, 'middle', 'left', 'right']) {
    const names = namesOver(lines, columns, { way, ...around });
    if (names) return names;
  }
  return null;
}

function namesOver(lines, columns, { way, above, under, unitsAt }) {
  const names = columns.map(() => []);
  // A name is often wider than the amounts under it
  const full = lines.find((line) => line.cells.length === columns.length);
  const most = lines.find(
    ({ cells }) =>
      cells.length === columns.length - 1 && cells[0].x > columns[0].end,
  );
  const cellsOver = full?.cells || (most ? [columns[0], ...most.cells] : []);
  const wider = columns.map(({ x, end }, c) => {
    const cell = cellsOver[c];
    return cell && cell.x < end && cell.end > x
      ? { x: Math.min(x, cell.x), end: Math.max(end, cell.end) }
      : { x, end };
  });
  const pitch = (columns.at(-1).end - columns[1].x) / (columns.length - 1);
  // The columns that one name is over: "2007" and, under it, "Limit"
  let groups = [{ from: 1, to: columns.length - 1 }];
  const size = median(lines.map((line) => line.size));
  for (const [at, line] of lines.entries()) {
    let { cells } = line;
    // The number of a footnote
    const isMark = ({ text }) => /^(?:\d|[a-z*†‡§])$/.test(text);
    if (line.size < 0.8 * size && cells.every(isMark)) continue;
    while (
      cells.length > 0 &&
      cells[0].end < columns[1].x &&
      cells[0].x < columns[0].end
    ) {
      names[0].push(cells[0].text);
      cells = cells.slice(1);
    }
    // "1. | List of variables" is a title, and so is a long or distant line
    const isAlone = cells.length === 0 && !names.slice(1).some((n) => n.length);
    if (
      isAlone &&
      lines.length > 1 &&
      isTitleOf(line, lines[at + 1], lines[at - 1] ?? above)
    ) {
      return null;
    }
    const inside = groups.map(() => []);
    for (const cell of cells) {
      const away = groups.map(({ from, to }) =>
        Math.abs(
          centre(cell) - centre({ x: columns[from].x, end: columns[to].end }),
        ),
      );
      const near = groups.findIndex(
        ({ from, to }) =>
          centre(cell) >= wider[from].x && centre(cell) <= wider[to].end,
      );
      const at = near === -1 ? away.indexOf(Math.min(...away)) : near;
      inside[at].push(cell);
    }
    const next = [];
    for (const [g, group] of groups.entries()) {
      const over =
        way && spansOf(inside[g], group, way, { columns, wider, pitch });
      if (over) {
        for (const { cell, from, to } of over) {
          for (let c = from; c <= to; c++) {
            // A year under "Old" and "New" is over both of them
            const isUnder = YEAR.test(cell.text) && names[c].length > 0;
            if (isUnder && line.cells.length < lines[at - 1]?.cells.length) {
              names[c].unshift(cell.text);
            } else names[c].push(cell.text);
          }
          next.push({ from, to });
        }
        continue;
      }
      next.push(group);
      for (const cell of inside[g]) {
        // Over most of one column, and at most a little of the next
        const share = ({ x, end }) =>
          (Math.min(cell.end, end) - Math.max(cell.x, x)) / (end - x);
        const most = Math.max(0, ...wider.map(share));
        const under = wider.flatMap((c, n) => (share(c) > most / 2 ? [n] : []));
        if (under.length !== 1) return null;
        // "Hours ahead" alone between two columns is over all of them
        const { x, end } = wider[under[0]];
        const isBetween =
          Math.abs(cell.x - x) > 0.5 * size &&
          Math.abs(cell.end - end) > 0.5 * size &&
          (centre(cell) < x || centre(cell) > end);
        if (
          line === lines[0] &&
          line.cells.length === 1 &&
          isBetween &&
          columns.length > 3
        ) {
          return null;
        }
        names[under[0]].push(cell.text);
      }
    }
    groups = next;
  }
  // "Exports" over two columns, with "1000 tons" and "million bushels" under it
  const plain = names.map((texts) => joinNames(texts));
  for (const { cells } of plain.length > new Set(plain).size ? under : []) {
    for (const cell of cells) {
      const over = columns.flatMap((c, n) =>
        cell.x < c.end && cell.end > c.x ? [n] : [],
      );
      const [at] = over;
      const isTwice = plain.filter((name) => name === plain[at]).length > 1;
      // The scale stays in the text only: it isn't a name
      const isUnit = /^(?:1,?000|(?:thousand|million|billion)s?)$/i;
      if (over.length === 1 && isTwice && !isUnit.test(cell.text)) {
        names[at].push(cell.text);
      }
    }
  }
  const header = names.map((texts) => joinNames(texts));
  // Each column has a name of its own. One for units often has none.
  const isNamed = header.every((name, c) => c === 0 || name || c === unitsAt);
  const own = header.slice(1).filter(Boolean);
  const distinct = own.length > 0 && new Set(own).size === own.length;
  return isNamed && (distinct || widthOfOne(header)) ? header : null;
}

/** "euros" for "1,500 euros": what a value has besides its number. */
const kindOf = (cell) => cell.replace(/[\d.,\s]+/g, '').toLowerCase();

/** Whether each page starts with full rows of the kinds that went before. */
const sameKinds = (pages) =>
  pages.slice(1).every((rows, i) => {
    const before = pages[i].findLast((row) => row.every(Boolean));
    const first = rows.find((row) => !isGroup(row));
    return (
      before &&
      first?.every(Boolean) &&
      first.every(
        (cell, c) =>
          isValue(cell) === isValue(before[c]) &&
          (!isValue(cell) || kindOf(cell) === kindOf(before[c])),
      )
    );
  });

function readRows(parts, columns, own, known) {
  // Rows as close as lines can still have space above a total
  const read = (spaced) => readLines(parts, columns, own, known, spaced);
  return (parts.some(isSpaced) && read(true)) || read(false);
}

function readLines(parts, columns, own, known, spaced) {
  const pages = parts.map((part, i) =>
    rowsOf(part, own ? own[i] : columns, spaced),
  );
  if (pages.includes(null)) return null;
  if (pages.flat().length < 3) return null;

  let header = known || pages[0][0];
  if (known) {
    // The first row, or the second under a name for the rows
    const [first, second] = pages[0];
    if (isGroup(first) && isGroup(second || first)) return null;
    if (first[0] === '' && !first.some(Boolean)) return null;
  } else if (!header.slice(1).some(isAmount) || isScale(header)) {
    if (header.slice(1).some((cell) => !cell)) return null;
    // "Percent 67.6": the first row is close under the names
    const joined = /\p{L}.*\s(?!(?:19|20)\d\d$)\d*(?:\d{3}|[.,]\d+)%?$/u;
    const merged = header.filter((cell) => joined.test(cell)).length;
    if (columns.length > 2 && merged >= columns.length / 2) {
      return null;
    }
    pages[0] = pages[0].slice(1);
  } else if (
    columns.length === 2 ||
    widthOfLists({ header: columns.map(() => ''), pages }) === 2
  ) {
    // Without column names, only "name, value" pairs say what a value is
    header = columns.map(() => '');
  } else return null;

  const groups = [''];
  const repeated = [false];
  let group = '';
  let before = null;
  let name = '';
  for (const [i, rows] of pages.entries()) {
    if (i > 0) {
      repeated[i] = rows.length > 0 && repeats(rows[0], header);
      if (repeated[i]) rows.shift();
      // Other column names: another table
      else if (rows.length > 1 && !isGroup(rows[0]) && rows[0][0] !== '') {
        if (!rows[0].slice(1).some((cell) => isValue(cell) || !cell))
          return null;
      }
      // Only the first line of names on two: "Men | | Women | "
      const isPart = (row) =>
        row?.[0] === '' &&
        row.filter(Boolean).length > 1 &&
        row.every((cell, c) => !cell || header[c].startsWith(`${cell} `));
      if (isPart(rows[0])) rows.shift();
      if (before && rows.length > 0 && endsRow(rows[0], before)) {
        const rest = rows.shift();
        rest.forEach(
          (cell, c) => (before[c] = collapse(`${before[c]} ${cell}`)),
        );
      }
      groups[i] = rows.length > 0 && isGroup(rows[0]) ? '' : group;
    }
    // "Premium | Theft | 500 euros" and then " | Fire | 900 euros": a name
    // given once holds for the full rows under it
    for (const row of rows) {
      if (row[0] !== '') name = isGroup(row) ? '' : row[0];
      else if (name && row.slice(1).every(Boolean)) row[0] = name;
    }
    pages[i] = [];
    for (const row of rows) {
      if (row[0] === '') {
        // The second line of a text in another column
        const rest = before && pages[i].length > 0 && !row.some(isValue);
        if (!rest || row.some((cell, c) => cell && !before[c])) return null;
        row.forEach(
          (cell, c) => (before[c] = collapse(`${before[c]} ${cell}`)),
        );
        continue;
      }
      if (isGroup(row)) group = row[0];
      before = row;
      pages[i].push(row);
    }
  }

  // A row of the same values again and again is no header
  const titles = header.slice(1).filter(Boolean);
  if (
    titles.length > 2 &&
    new Set(titles).size < titles.length / 2 &&
    !widthOfOne(header)
  ) {
    return null;
  }

  // Two columns of prose line up too: a table has short cells, with values
  const body = pages.flat();
  // The items of a list
  const bullets = body.filter(([name]) => /^[^\p{L}\d]$/u.test(name));
  if (bullets.length > body.length / 2) return null;
  const all = [header, ...body].flat().filter(Boolean);
  if (median(all.map(words)) > 5 || all.some((cell) => words(cell) > 20)) {
    return null;
  }
  const values = body.flatMap((row) => row.slice(1)).filter(Boolean);
  if (values.length === 0) return null;
  // Many columns that line up are no paragraphs, with fewer values too
  const least = columns.length > 4 && body.length > 4 ? 0.25 : 0.5;
  // Nor are lists side by side with the same names: "code | name | code | name"
  const isLists =
    widthOfOne(header) && body.every(([first]) => !first || isValue(first));
  // Or one such list, with a number for each row: "41026 | Aldmoor | QA"
  const isList =
    columns.length > 2 &&
    body.length > 4 &&
    header.every((name) => /\p{L}/u.test(name)) &&
    body.every((row) => /^\d{3,}$/.test(row[0]) && row.every(Boolean)) &&
    median(values.map(words)) === 1;
  if (
    !isLists &&
    !isList &&
    values.filter(isValue).length < values.length * least
  ) {
    return null;
  }
  return { header, pages, groups, repeated };
}

/** "Standard policy" above a table: a short line that isn't a sentence. */
const isTitle = (line) =>
  line.cells.length === 1 &&
  words(line.cells[0].text) <= 8 &&
  !/[.!?,;]$/.test(line.cells[0].text);

/** Whether a line is a piece of one cell: over or under one cell per line. */
const inOneCell = (line, run) =>
  line.level &&
  line.cells.length === 1 &&
  run.every(
    ({ cells }) =>
      cells.filter(
        (cell) => cell.x < line.cells[0].end && line.cells[0].x < cell.end,
      ).length < 2,
  );

/**
 * Whether a line names the rows under it: "Premium policy", at the left of
 * the table, above a row with values. Above column names it is the title of
 * another table.
 */
const namesGroup = (line, next, run) =>
  isTitle(line) &&
  isAcross(line, run.length, [...run, line, next].filter(Boolean)) &&
  next !== undefined &&
  next.level &&
  line.y - next.y <= MAX_ROW_GAP * line.size &&
  next.cells.slice(1).some((cell) => isValue(cell.text));

/** Whether a line is the first of a cell with the rest on the next line. */
const leads = (line, next) =>
  next?.level &&
  next.cells.length > 1 &&
  line.cells[0].x > next.cells[0].end && // at the left it is a group's name
  (line.y - next.y) / line.size <= TIGHT;

// The title of another table, or what comes under one
const BETWEEN = /^(?:(?:table|schedule|exhibit)\s+\d|(?:sources?|notes?):)/i;

/** The runs of lines with two or more cells, and the lines of those cells. */
function runsOf(lines) {
  const runs = [];
  let run = null;
  for (const [i, line] of lines.entries()) {
    const above = lines[i - 1];
    const down = above ? (above.y - line.y) / line.size : -1;
    const gap = down < 0 ? Infinity : down; // up: another table beside it
    const several = line.level && line.cells.length > 1;
    if (BETWEEN.test(line.cells[0].text)) run = null;
    else if (run && several && gap <= MAX_ROW_GAP) run.push(line);
    else if (run && gap <= TIGHT && inOneCell(line, run)) run.push(line);
    else if (
      run &&
      gap <= 2 &&
      inOneCell(line, run) &&
      leads(line, lines[i + 1])
    )
      run.push(line);
    else if (run && gap <= MAX_ROW_GAP && namesGroup(line, lines[i + 1], run)) {
      run.push(line);
    } else if (several) {
      run = [line];
      // "Night sound" above "Model | Weight | level"
      if (gap <= TIGHT && inOneCell(above, run)) run.unshift(above);
      runs.push(run);
    } else run = null;
  }
  return runs;
}

module.exports = {
  colonLines,
  linesOf,
  sidesApart,
  isDrawn,
  runsOf,
  readTable,
  isTitle,
  isAcross,
  withoutFoot,
  hasAmounts,
  atLeft,
  MAX_ROW_GAP,
  collapse,
  words,
};
