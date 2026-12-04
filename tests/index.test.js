'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { InvertedIndex } = require('../src/index');

test('addDocument indexes terms with positions and frequencies', () => {
  const index = new InvertedIndex();
  index.addDocument('d1', { title: 'Cats and dogs', body: 'cats chase dogs' });
  assert.equal(index.docCount, 1);
  const postings = index.getPostings('cat');
  assert.equal(postings.size, 1);
  assert.equal(postings.get('d1').tf, 2);
  assert.equal(index.docFreq('cat'), 1);
  assert.equal(index.docFreq('missing'), 0);
});

test('addDocument replaces an existing document', () => {
  const index = new InvertedIndex();
  index.addDocument('d1', { body: 'apple banana' });
  index.addDocument('d1', { body: 'cherry' });
  assert.equal(index.docCount, 1);
  assert.equal(index.docFreq('apple'), 0);
  assert.equal(index.docFreq('cherri'), 1);
});

test('removeDocument drops all postings and lengths', () => {
  const index = new InvertedIndex();
  index.addDocument('d1', { body: 'apple banana' });
  index.addDocument('d2', { body: 'apple cherry' });
  assert.equal(index.removeDocument('d1'), true);
  assert.equal(index.docCount, 1);
  assert.equal(index.docFreq('banana'), 0);
  assert.equal(index.docFreq('appl'), 1); // 'apple' stems to 'appl'
  assert.equal(index.removeDocument('nope'), false);
});

test('avgFieldLength reflects indexed tokens', () => {
  const index = new InvertedIndex();
  index.addDocument('d1', { body: 'one two three' });
  index.addDocument('d2', { body: 'four five' });
  assert.equal(index.avgFieldLength('body'), 2.5);
  assert.equal(index.avgFieldLength('title'), 0);
});

test('toJSON/fromJSON round-trips the whole index', () => {
  const index = new InvertedIndex();
  index.addDocument('d1', { title: 'Hello world', body: 'hello again' });
  const restored = InvertedIndex.fromJSON(JSON.parse(JSON.stringify(index.toJSON())));
  assert.equal(restored.docCount, 1);
  assert.equal(restored.docFreq('hello'), 1);
  assert.deepEqual(restored.getDocument('d1').fields.title, 'Hello world');
});

test('addDocument validates its inputs', () => {
  const index = new InvertedIndex();
  assert.throws(() => index.addDocument('', { body: 'x' }), /id is required/);
  assert.throws(() => index.addDocument('d1', null), /fields must be an object/);
  assert.throws(() => index.addDocument('d1', { body: 42 }), /must be a string/);
});
