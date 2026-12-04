'use strict';

const { analyze } = require('./tokenizer');

/**
 * InvertedIndex — the heart of the engine.
 *
 * For every term we keep a posting list: docId -> { tf, positions } where
 * positions are per-field word offsets, which is what phrase queries need.
 * Document lengths are tracked per field so BM25 can normalise by field
 * length, and document frequency per term feeds the IDF part of BM25.
 *
 * Documents are plain objects: { id, fields: { title: '...', body: '...' } }.
 * Field names are arbitrary; queries can target them with `field:term`.
 */
class InvertedIndex {
  constructor() {
    /** term -> Map(docId -> { tf: number, positions: [{ field, pos }] }) */
    this.postings = new Map();
    /** docId -> stored document { id, fields } */
    this.docs = new Map();
    /** docId -> Map(field -> token count) */
    this.docLengths = new Map();
    /** field -> total tokens across all docs (for average length) */
    this.fieldTotals = new Map();
    /** field -> weight multiplier applied at scoring time */
    this.fieldWeights = new Map([['title', 2.0]]);
  }

  get docCount() {
    return this.docs.size;
  }

  /** Average number of tokens in `field` across all documents. */
  avgFieldLength(field) {
    if (this.docCount === 0) return 0;
    return (this.fieldTotals.get(field) || 0) / this.docCount;
  }

  /** Number of documents containing `term` (after analysis). */
  docFreq(term) {
    const list = this.postings.get(term);
    return list ? list.size : 0;
  }

  /** Posting list for a term: Map(docId -> { tf, positions }). */
  getPostings(term) {
    return this.postings.get(term) || new Map();
  }

  getDocument(id) {
    return this.docs.get(id);
  }

  hasDocument(id) {
    return this.docs.has(id);
  }

  addDocument(id, fields) {
    if (id === undefined || id === null || id === '') {
      throw new Error('document id is required');
    }
    if (!fields || typeof fields !== 'object') {
      throw new Error('document fields must be an object of strings');
    }
    if (this.docs.has(id)) this.removeDocument(id);

    const stored = { id, fields: {} };
    const lengths = new Map();
    for (const [field, text] of Object.entries(fields)) {
      if (typeof text !== 'string') {
        throw new Error(`field "${field}" must be a string`);
      }
      stored.fields[field] = text;
      const tokens = analyze(text);
      lengths.set(field, tokens.length);
      this.fieldTotals.set(field, (this.fieldTotals.get(field) || 0) + tokens.length);
      for (const { term, position } of tokens) {
        let list = this.postings.get(term);
        if (!list) {
          list = new Map();
          this.postings.set(term, list);
        }
        let entry = list.get(id);
        if (!entry) {
          entry = { tf: 0, positions: [] };
          list.set(id, entry);
        }
        entry.tf += 1;
        entry.positions.push({ field, pos: position });
      }
    }
    this.docs.set(id, stored);
    this.docLengths.set(id, lengths);
    return stored;
  }

  removeDocument(id) {
    const doc = this.docs.get(id);
    if (!doc) return false;
    for (const [field, text] of Object.entries(doc.fields)) {
      const tokens = analyze(text);
      this.fieldTotals.set(field, (this.fieldTotals.get(field) || 0) - tokens.length);
      for (const { term } of tokens) {
        const list = this.postings.get(term);
        if (!list) continue;
        list.delete(id);
        if (list.size === 0) this.postings.delete(term);
      }
    }
    this.docs.delete(id);
    this.docLengths.delete(id);
    return true;
  }

  /** All document ids currently in the index. */
  allDocIds() {
    return [...this.docs.keys()];
  }

  /** Serialisable snapshot (used by the store layer). */
  toJSON() {
    return {
      version: 1,
      docs: [...this.docs.values()],
    };
  }

  static fromJSON(data) {
    const index = new InvertedIndex();
    if (!data || !Array.isArray(data.docs)) return index;
    for (const doc of data.docs) index.addDocument(doc.id, doc.fields);
    return index;
  }
}

module.exports = { InvertedIndex };
