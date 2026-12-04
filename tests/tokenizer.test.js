'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { tokenize, analyze } = require('../src/tokenizer');

test('tokenize lowercases and splits on punctuation', () => {
  const tokens = tokenize('Hello, World! Hello.');
  assert.deepEqual(tokens.map((t) => t.term), ['hello', 'world', 'hello']);
  assert.deepEqual(tokens.map((t) => t.position), [0, 1, 2]);
});

test('tokenize keeps numbers and unicode letters', () => {
  assert.deepEqual(tokenize('café 42').map((t) => t.term), ['café', '42']);
});

test('tokenize returns [] for non-strings and empty input', () => {
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize(null), []);
});

test('analyze drops stopwords and stems survivors', () => {
  const terms = analyze('the quick brown foxes are running').map((t) => t.term);
  assert.deepEqual(terms, ['quick', 'brown', 'fox', 'run']);
});

test('analyze renumbers positions after stopword removal', () => {
  const tokens = analyze('the cat sat on the mat');
  assert.deepEqual(tokens.map((t) => t.term), ['cat', 'sat', 'mat']);
  assert.deepEqual(tokens.map((t) => t.position), [0, 1, 2]);
});

test('analyze with stemming off keeps original words', () => {
  const terms = analyze('running foxes', { stem: false }).map((t) => t.term);
  assert.deepEqual(terms, ['running', 'foxes']);
});
