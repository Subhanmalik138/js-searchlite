'use strict';

/**
 * BM25 ranking (Robertson & Zaragoza), the standard for full-text search.
 *
 *   idf(t)   = ln(1 + (N - df(t) + 0.5) / (df(t) + 0.5))
 *   score(d) = sum over matched terms of
 *     idf(t) * tf(t,d) * (k1 + 1) / (tf(t,d) + k1 * (1 - b + b * |d| / avgdl))
 *
 * tf is counted per field and length-normalised per field, so a term that
 * appears in a short title counts more than one buried in a long body.
 * Field weights (title = 2x by default) multiply the term contribution.
 */

const K1 = 1.2;
const B = 0.75;

/** Inverse document frequency of a term in the index. */
function idf(index, term) {
  const n = index.docCount;
  const df = index.docFreq(term);
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

/**
 * Score one document against the set of matched terms.
 * @param {InvertedIndex} index
 * @param {string} docId
 * @param {Iterable<string>} terms — stemmed terms that matched this doc
 * @returns {number}
 */
function scoreDocument(index, docId, terms) {
  const lengths = index.docLengths.get(docId);
  if (!lengths) return 0;
  let score = 0;
  for (const term of terms) {
    const posting = index.getPostings(term).get(docId);
    if (!posting) continue;
    const termIdf = idf(index, term);
    // Split tf by field so each field normalises against its own length.
    const tfByField = new Map();
    for (const { field } of posting.positions) {
      tfByField.set(field, (tfByField.get(field) || 0) + 1);
    }
    for (const [field, tf] of tfByField) {
      const fieldLen = lengths.get(field) || 1;
      const avgLen = index.avgFieldLength(field) || 1;
      const norm = 1 - B + B * (fieldLen / avgLen);
      const weight = index.fieldWeights.get(field) || 1;
      score += weight * termIdf * ((tf * (K1 + 1)) / (tf + K1 * norm));
    }
  }
  return score;
}

module.exports = { idf, scoreDocument, K1, B };
