'use strict';

/**
 * Tokenizer: splits text into lowercase word tokens with positions.
 *
 * Positions are word offsets (0-based) within the field being tokenized, so
 * phrase queries can check that terms occur adjacently. Splitting is
 * Unicode-aware: letters and numbers from any script are kept, everything
 * else is a boundary.
 */

/** A small English stopword list. Stopwords are dropped at index time so
 *  they cost nothing in the index, but phrase positions are computed on the
 *  *kept* tokens, keeping phrase matching consistent. */
const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'if',
  'in', 'into', 'is', 'it', 'its', 'no', 'not', 'of', 'on', 'or', 'such',
  'that', 'the', 'their', 'then', 'there', 'these', 'they', 'this', 'to',
  'was', 'will', 'with', 'from', 'has', 'have', 'had', 'he', 'she', 'we',
  'you', 'i', 'me', 'my', 'our', 'your', 'his', 'her', 'so', 'do', 'does',
  'did', 'can', 'could', 'should', 'would', 'am', 'were', 'been', 'being',
  'than', 'too', 'very', 'just', 'about', 'over', 'under', 'between',
]);

const WORD_RE = /[\p{L}\p{N}]+/gu;

/**
 * Raw tokenization: every word, lowercased, with its word position.
 * @param {string} text
 * @returns {{ term: string, position: number }[]}
 */
function tokenize(text) {
  if (typeof text !== 'string') return [];
  const tokens = [];
  let position = 0;
  for (const match of text.matchAll(WORD_RE)) {
    tokens.push({ term: match[0].toLowerCase(), position });
    position += 1;
  }
  return tokens;
}

/**
 * Analysis pipeline used at index and query time: tokenize, drop stopwords,
 * and stem the survivors. Positions are re-numbered after stopword removal
 * so phrase queries behave identically at index and query time.
 * @param {string} text
 * @param {{ stopwords?: boolean, stem?: boolean }} [options]
 * @returns {{ term: string, position: number }[]}
 */
function analyze(text, options = {}) {
  const { stopwords = true, stem = true } = options;
  const stemFn = require('./stemmer').stem;
  const out = [];
  let position = 0;
  for (const { term } of tokenize(text)) {
    if (stopwords && STOPWORDS.has(term)) continue;
    out.push({ term: stem ? stemFn(term) : term, position });
    position += 1;
  }
  return out;
}

module.exports = { tokenize, analyze, STOPWORDS };
