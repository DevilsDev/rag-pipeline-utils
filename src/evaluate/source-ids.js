'use strict';

/**
 * Find the `sourceIds` of an evaluation dataset that match no document, so
 * that `rag-pipeline eval` can say so instead of scoring sourceRecall 0 and
 * passing. A source id matches a document's `id` or its `metadata.source`
 * (see scoreCase in compare.js).
 */

/** The ids a source id can match, from a retriever's list() entries. */
function knownFromIndex(entries) {
  const known = new Set();
  for (const doc of entries || []) {
    if (!doc) continue;
    if (doc.id !== undefined) known.add(String(doc.id));
    if (doc.metadata && doc.metadata.source !== undefined) {
      known.add(String(doc.metadata.source));
    }
  }
  return known;
}

/**
 * The ids a source id can match, from a run's retrieved ids, when the
 * retriever cannot list its documents. A chunk id `<source>#<n>` also
 * stands for its source.
 */
function knownFromReport(report) {
  const known = new Set();
  for (const c of (report && report.cases) || []) {
    for (const id of c.retrievedIds || []) {
      known.add(String(id));
      known.add(String(id).replace(/#\d+$/, ''));
    }
  }
  return known;
}

/** The one known source whose path ends with this id, if exactly one does. */
function suggestion(sourceId, known) {
  const tail = `/${String(sourceId).replace(/^\.?\//, '')}`;
  const candidates = [...known].filter(
    (id) => !/#\d+$/.test(id) && id.endsWith(tail),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

/**
 * @param {Array<{id: string, sourceIds?: string[]}>} cases - Dataset cases
 * @param {Set<string>} known - From knownFromIndex or knownFromReport
 * @param {'index'|'retrieved'} from - Where `known` came from
 * @returns {{from: 'index'|'retrieved', total: number, unmatched: Array<{sourceId: string, cases: string[], suggestion?: string}>}}
 *   `total` counts distinct source ids; `unmatched` lists those that match
 *   nothing, with the cases that name them
 */
function checkSourceIds(cases, known, from) {
  const byId = new Map();
  for (const c of cases || []) {
    for (const sourceId of c.sourceIds || []) {
      if (!byId.has(sourceId)) byId.set(sourceId, []);
      byId.get(sourceId).push(c.id);
    }
  }
  const unmatched = [];
  for (const [sourceId, caseIds] of byId) {
    if (known.has(sourceId)) continue;
    const suggested = suggestion(sourceId, known);
    unmatched.push({
      sourceId,
      cases: caseIds,
      ...(suggested && { suggestion: suggested }),
    });
  }
  return { from, total: byId.size, unmatched };
}

/** One line per unmatched source id, for the console and the reports. */
function describeUnmatched(check) {
  const where =
    check.from === 'index'
      ? 'matches nothing in the index'
      : 'was never retrieved';
  return check.unmatched.map(({ sourceId, cases, suggestion: s }) => {
    const named =
      cases.length === 1 ? `case ${cases[0]}` : `${cases.length} cases`;
    return `sourceId "${sourceId}" (${named}) ${where}${s ? `; did you mean "${s}"?` : ''}`;
  });
}

module.exports = {
  knownFromIndex,
  knownFromReport,
  checkSourceIds,
  describeUnmatched,
};
