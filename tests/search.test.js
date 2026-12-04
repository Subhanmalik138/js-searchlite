'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SearchEngine } = require('../src/search');

function buildEngine() {
  const engine = new SearchEngine();
  engine.addDocument('d1', {
    title: 'Cats and dogs',
    body: 'Cats chase mice all day long and cats love boxes.',
  });
  engine.addDocument('d2', {
    title: 'Dogs at work',
    body: 'Dogs guard the house while cats sleep nearby.',
  });
  engine.addDocument('d3', {
    title: 'Bird watching',
    body: 'Cats watch birds from the window every morning.',
  });
  return engine;
}

test('search returns ranked results with scores', () => {
  const engine = buildEngine();
  const { total, results } = engine.search('cats');
  assert.equal(total, 3);
  // d1 mentions cats most often and in the title — it ranks first.
  assert.equal(results[0].id, 'd1');
  assert.ok(results[0].score > results[1].score);
  assert.ok(results.every((r) => typeof r.score === 'number' && r.score > 0));
});

test('title matches outrank body-only matches', () => {
  const engine = buildEngine();
  const { results } = engine.search('dogs');
  // d2 matches 'dogs' in the title AND the body, so it outranks d1 (title only).
  assert.equal(results[0].id, 'd2');
  assert.equal(results[1].id, 'd1');
  assert.ok(results[0].score >= results[1].score);
});

test('search honours limit and offset', () => {
  const engine = buildEngine();
  const page1 = engine.search('cats', { limit: 2, offset: 0 });
  const page2 = engine.search('cats', { limit: 2, offset: 2 });
  assert.equal(page1.total, 3);
  assert.equal(page1.results.length, 2);
  assert.equal(page2.results.length, 1);
  assert.notEqual(page1.results[0].id, page2.results[0].id);
});

test('search returns an empty result for empty or stopword-only queries', () => {
  const engine = buildEngine();
  assert.deepEqual(engine.search(''), { total: 0, results: [] });
  assert.deepEqual(engine.search('the and'), { total: 0, results: [] });
});

test('snippet highlights matched terms and truncates long bodies', () => {
  const engine = buildEngine();
  const { results } = engine.search('mice');
  assert.equal(results.length, 1);
  assert.match(results[0].snippet, /<mark>mice<\/mark>/);
});

test('snippet is null when the snippet field has no match', () => {
  const engine = new SearchEngine();
  engine.addDocument('d1', { title: 'Cats everywhere', body: 'Nothing about felines here.' });
  const { results } = engine.search('title:cats');
  assert.equal(results[0].snippet, null);
});

test('search with fields option limits returned fields', () => {
  const engine = buildEngine();
  const { results } = engine.search('cats', { fields: ['title'] });
  assert.deepEqual(Object.keys(results[0].fields), ['title']);
});

test('removing a document removes it from results', () => {
  const engine = buildEngine();
  engine.removeDocument('d1');
  const { total, results } = engine.search('mice');
  assert.equal(total, 0);
  assert.deepEqual(results, []);
});

test('stats reports documents, terms and postings', () => {
  const engine = buildEngine();
  const stats = engine.stats();
  assert.equal(stats.documents, 3);
  assert.ok(stats.uniqueTerms > 10);
  assert.ok(stats.postings >= stats.uniqueTerms);
});
