'use strict';

const { InvertedIndex } = require('./index');
const { parseQuery, evaluate } = require('./query');
const { scoreDocument } = require('./rank');
const { analyze } = require('./tokenizer');

const DEFAULT_SNIPPET_FIELD = 'body';
const SNIPPET_RADIUS = 60;

/**
 * SearchEngine — the public facade over the inverted index.
 *
 *   const engine = new SearchEngine();
 *   engine.addDocument('d1', { title: 'Cats', body: 'Cats chase mice.' });
 *   engine.search('cats chase');
 *   // => { total: 1, results: [{ id, score, fields, snippet }] }
 *
 * Search results are ranked by BM25. `snippet` is a window of the body
 * field around the first match, with matched terms wrapped in <mark>.
 */
class SearchEngine {
  constructor(index = new InvertedIndex()) {
    this.index = index;
  }

  get docCount() {
    return this.index.docCount;
  }

  addDocument(id, fields) {
    return this.index.addDocument(id, fields);
  }

  removeDocument(id) {
    return this.index.removeDocument(id);
  }

  getDocument(id) {
    return this.index.getDocument(id);
  }

  /**
   * @param {string} queryText
   * @param {{ limit?: number, offset?: number, fields?: string[], snippetField?: string }} [options]
   */
  search(queryText, options = {}) {
    const { limit = 10, offset = 0, fields = null, snippetField = DEFAULT_SNIPPET_FIELD } = options;
    if (typeof queryText !== 'string' || queryText.trim() === '') {
      return { total: 0, results: [] };
    }
    const ast = parseQuery(queryText);
    if (!ast) return { total: 0, results: [] };
    const collect = new Map();
    const matched = evaluate(ast, this.index, collect);

    let scored = [...matched].map((id) => ({
      id,
      score: scoreDocument(this.index, id, collect.get(id) || new Set()),
    }));
    // Highest score first; ties break by id so ordering is deterministic.
    scored.sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)));

    const total = scored.length;
    scored = scored.slice(offset, offset + limit);
    const results = scored.map(({ id, score }) => {
      const doc = this.index.getDocument(id);
      const shownFields = fields
        ? Object.fromEntries(Object.entries(doc.fields).filter(([f]) => fields.includes(f)))
        : doc.fields;
      return {
        id,
        score: Math.round(score * 10000) / 10000,
        fields: shownFields,
        snippet: makeSnippet(doc.fields[snippetField], collect.get(id) || new Set()),
      };
    });
    return { total, results };
  }

  stats() {
    let terms = 0;
    for (const list of this.index.postings.values()) terms += list.size;
    return {
      documents: this.index.docCount,
      uniqueTerms: this.index.postings.size,
      postings: terms,
    };
  }
}

/**
 * Build a snippet around the first occurrence of any matched term in
 * `text`, highlighting every matched term with <mark>. Matching is done on
 * raw (unstemmed) words by comparing their stems, so "running" highlights
 * for a query of "run".
 */
function makeSnippet(text, matchedTerms) {
  if (typeof text !== 'string' || text === '' || matchedTerms.size === 0) return null;
  const words = text.split(/(\s+)/);
  const stems = new Map();
  let firstHit = -1;
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (/^\s+$/.test(word) || word === '') continue;
    const analysed = analyze(word);
    const stem = analysed.length > 0 ? analysed[0].term : null;
    stems.set(i, stem);
    if (stem && matchedTerms.has(stem) && firstHit === -1) firstHit = i;
  }
  if (firstHit === -1) return null;

  // Window of ~2*radius characters around the first hit.
  let start = firstHit;
  let chars = 0;
  while (start > 0 && chars < SNIPPET_RADIUS) {
    chars += words[start - 1].length;
    start -= 1;
  }
  let end = firstHit;
  chars = 0;
  while (end < words.length - 1 && chars < SNIPPET_RADIUS) {
    chars += words[end + 1].length;
    end += 1;
  }
  const parts = [];
  for (let i = start; i <= end; i += 1) {
    const word = words[i];
    const stem = stems.get(i);
    if (stem && matchedTerms.has(stem)) parts.push(`<mark>${escapeHtml(word)}</mark>`);
    else parts.push(escapeHtml(word));
  }
  const prefix = start > 0 ? '… ' : '';
  const suffix = end < words.length - 1 ? ' …' : '';
  return prefix + parts.join('') + suffix;
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

module.exports = { SearchEngine, makeSnippet };
