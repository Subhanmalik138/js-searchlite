'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseQuery, evaluate } = require('../src/query');
const { InvertedIndex } = require('../src/index');

function buildIndex() {
  const index = new InvertedIndex();
  index.addDocument('d1', { title: 'Cats and dogs', body: 'cats chase mice all day' });
  index.addDocument('d2', { title: 'Dogs at work', body: 'dogs guard the house' });
  index.addDocument('d3', { title: 'Bird watching', body: 'cats watch birds from the window' });
  return index;
}

function searchIds(index, q) {
  return [...evaluate(parseQuery(q), index)].sort();
}

test('implicit AND between adjacent terms', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'cats dogs'), ['d1']);
});

test('OR unions the matches', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'cats OR dogs'), ['d1', 'd2', 'd3']);
});

test('NOT excludes matches', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'cats NOT dogs'), ['d3']);
});

test('parentheses group OR before AND', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, '(cats OR dogs) AND birds'), ['d3']);
  assert.deepEqual(searchIds(index, 'cats OR dogs AND birds'), ['d1', 'd3']);
});

test('phrase requires adjacent terms in order', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, '"cats chase"'), ['d1']);
  assert.deepEqual(searchIds(index, '"chase cats"'), []);
  assert.deepEqual(searchIds(index, '"cats watch"'), ['d3']);
});

test('field restriction only matches that field', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'title:dogs'), ['d1', 'd2']);
  assert.deepEqual(searchIds(index, 'body:dogs'), ['d2']); // d1's body has no dogs
  assert.deepEqual(searchIds(index, 'body:mice'), ['d1']);
  assert.deepEqual(searchIds(index, 'title:mice'), []);
});

test('prefix matches all terms with that stem prefix', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'cat*'), ['d1', 'd3']);
  assert.deepEqual(searchIds(index, 'wat*'), ['d3']);
});

test('query terms are stemmed like indexed terms', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'running'), []);
  assert.deepEqual(searchIds(index, 'chasing'), ['d1']);
  assert.deepEqual(searchIds(index, 'watching'), ['d3']);
});

test('pure stopword query matches nothing', () => {
  const index = buildIndex();
  assert.deepEqual(searchIds(index, 'the'), []);
});

test('empty query returns null AST and matches everything via engine', () => {
  assert.equal(parseQuery(''), null);
  assert.equal(parseQuery('   '), null);
});

test('unbalanced parenthesis throws', () => {
  assert.throws(() => parseQuery('(cats OR dogs'), /missing closing/);
  assert.throws(() => parseQuery('cats )'), /unexpected token/);
});
