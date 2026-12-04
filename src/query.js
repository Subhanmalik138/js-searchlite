'use strict';

const { analyze } = require('./tokenizer');

/**
 * Query language:
 *
 *   cats dogs              implicit AND
 *   cats OR dogs           explicit OR
 *   cats NOT dogs          exclusion
 *   "quick brown fox"      phrase (adjacent, in order)
 *   title:cats            field-restricted term
 *   run*                  prefix term
 *   (cats OR dogs) AND fox grouping with parentheses
 *
 * Operators are case-insensitive. AND is the default operator between
 * adjacent clauses. NOT binds tighter than AND, AND tighter than OR.
 * Terms are analysed exactly like indexed text (lowercase, stopwords
 * dropped, Porter-stemmed) so a query for "running" matches "runs".
 */

const TOKEN_RE = /"([^"]*)"|\(|\)|\bAND\b|\bOR\b|\bNOT\b|[^\s()"]+/gi;

function tokenizeQuery(input) {
  if (typeof input !== 'string') throw new Error('query must be a string');
  const tokens = [];
  for (const match of input.matchAll(TOKEN_RE)) {
    if (match[1] !== undefined) {
      tokens.push({ type: 'phrase', value: match[1] });
    } else {
      const raw = match[0];
      const upper = raw.toUpperCase();
      if (upper === 'AND') tokens.push({ type: 'and' });
      else if (upper === 'OR') tokens.push({ type: 'or' });
      else if (upper === 'NOT') tokens.push({ type: 'not' });
      else if (raw === '(') tokens.push({ type: 'lparen' });
      else if (raw === ')') tokens.push({ type: 'rparen' });
      else tokens.push({ type: 'term', value: raw });
    }
  }
  return tokens;
}

/** Parse a single term token into a term / prefix / field node. */
function parseTermToken(raw) {
  let field = null;
  let value = raw;
  const colon = raw.indexOf(':');
  if (colon > 0) {
    field = raw.slice(0, colon).toLowerCase();
    value = raw.slice(colon + 1);
  }
  if (value.endsWith('*') && value.length > 1) {
    const prefix = analyze(value.slice(0, -1), { stem: false });
    if (prefix.length === 0) return null;
    return { type: 'prefix', field, prefix: prefix[0].term };
  }
  const analysed = analyze(value);
  if (analysed.length === 0) return null; // pure stopword, e.g. "the"
  return { type: 'term', field, term: analysed[0].term };
}

/** Combine two sub-trees, dropping null (stopword-only) sides. */
function combine(left, right, type) {
  if (!left) return right;
  if (!right) return left;
  return { type, left, right };
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek() {
    return this.tokens[this.pos];
  }

  next() {
    return this.tokens[this.pos++];
  }

  parse() {
    if (this.tokens.length === 0) return null;
    const node = this.parseOr();
    if (this.pos < this.tokens.length) {
      throw new Error(`unexpected token near "${this.tokens[this.pos].value || this.tokens[this.pos].type}"`);
    }
    return node;
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.peek() && this.peek().type === 'or') {
      this.next();
      if (!this.peek() || this.peek().type === 'rparen') break; // trailing OR
      const right = this.parseAnd();
      left = combine(left, right, 'or');
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (true) {
      const tok = this.peek();
      if (!tok || tok.type === 'or' || tok.type === 'rparen') break;
      if (tok.type === 'and') {
        this.next();
        if (!this.peek() || this.peek().type === 'or' || this.peek().type === 'rparen') break;
      }
      // Adjacent clauses (or after an explicit AND) are ANDed.
      const right = this.parseNot();
      left = combine(left, right, 'and');
    }
    return left;
  }

  parseNot() {
    if (this.peek() && this.peek().type === 'not') {
      this.next();
      if (!this.peek()) return null; // trailing NOT
      const child = this.parseNot();
      return child ? { type: 'not', child } : null;
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const tok = this.next();
    if (!tok) throw new Error('unexpected end of query');
    if (tok.type === 'lparen') {
      const node = this.parseOr();
      const close = this.next();
      if (!close || close.type !== 'rparen') throw new Error('missing closing parenthesis');
      return node;
    }
    if (tok.type === 'phrase') {
      const terms = analyze(tok.value).map((t) => t.term);
      if (terms.length === 0) return null;
      if (terms.length === 1) return { type: 'term', field: null, term: terms[0] };
      return { type: 'phrase', terms };
    }
    if (tok.type === 'term') return parseTermToken(tok.value);
    throw new Error(`unexpected token "${tok.value || tok.type}"`);
  }
}

/** Parse a query string into an AST, or null for an empty query. */
function parseQuery(input) {
  const parser = new Parser(tokenizeQuery(input));
  return parser.parse();
}

/**
 * Evaluate an AST against an index, returning the set of matching doc ids.
 * `collect` (optional) is filled with the plain terms that matched, used
 * for scoring: term -> Map(docId -> matched term) is overkill here; we
 * record every leaf term that contributed, keyed by doc id.
 */
function evaluate(node, index, collect = new Map()) {
  if (!node) return new Set(); // null AST (e.g. stopword-only query) matches nothing
  switch (node.type) {
    case 'term': {
      const postings = index.getPostings(node.term);
      const out = new Set();
      for (const [docId, entry] of postings) {
        if (node.field && !entry.positions.some((p) => p.field === node.field)) continue;
        out.add(docId);
        track(collect, docId, node.term);
      }
      return out;
    }
    case 'prefix': {
      const out = new Set();
      for (const term of index.postings.keys()) {
        if (!term.startsWith(node.prefix)) continue;
        for (const [docId, entry] of index.getPostings(term)) {
          if (node.field && !entry.positions.some((p) => p.field === node.field)) continue;
          out.add(docId);
          track(collect, docId, term);
        }
      }
      return out;
    }
    case 'phrase': {
      return matchPhrase(node.terms, index, collect);
    }
    case 'and': {
      const left = evaluate(node.left, index, collect);
      const right = evaluate(node.right, index, collect);
      return new Set([...left].filter((id) => right.has(id)));
    }
    case 'or': {
      const left = evaluate(node.left, index, collect);
      const right = evaluate(node.right, index, collect);
      return new Set([...left, ...right]);
    }
    case 'not': {
      const excluded = evaluate(node.child, index, new Map());
      return new Set(index.allDocIds().filter((id) => !excluded.has(id)));
    }
    default:
      throw new Error(`unknown node type "${node.type}"`);
  }
}

function track(collect, docId, term) {
  let terms = collect.get(docId);
  if (!terms) {
    terms = new Set();
    collect.set(docId, terms);
  }
  terms.add(term);
}

/**
 * Phrase match: a doc matches when the stemmed terms occur in order at
 * consecutive positions within a single field.
 */
function matchPhrase(terms, index, collect) {
  const first = index.getPostings(terms[0]);
  const out = new Set();
  for (const [docId, entry] of first) {
    // Positions of the first term, grouped by field.
    const byField = new Map();
    for (const { field, pos } of entry.positions) {
      if (!byField.has(field)) byField.set(field, []);
      byField.get(field).push(pos);
    }
    for (const [field, starts] of byField) {
      const rest = terms.slice(1).map((term) => {
        const list = index.getPostings(term).get(docId);
        if (!list) return new Set();
        return new Set(list.positions.filter((p) => p.field === field).map((p) => p.pos));
      });
      for (const start of starts) {
        let ok = true;
        for (let i = 0; i < rest.length; i += 1) {
          if (!rest[i].has(start + i + 1)) { ok = false; break; }
        }
        if (ok) {
          out.add(docId);
          for (const term of terms) track(collect, docId, term);
          break;
        }
      }
    }
  }
  return out;
}

module.exports = { parseQuery, evaluate, tokenizeQuery };
