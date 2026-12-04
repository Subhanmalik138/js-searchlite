'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SearchStore } = require('../src/store');
const { InvertedIndex } = require('../src/index');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'searchlite-store-'));
}

test('journal replay restores documents after reload', () => {
  const dir = tmpDir();
  const store = new SearchStore(dir);
  const index = store.load();
  store.append(index, { op: 'add', id: 'd1', fields: { body: 'cats chase mice' } });
  store.append(index, { op: 'add', id: 'd2', fields: { body: 'dogs guard houses' } });

  const reloaded = new SearchStore(dir).load();
  assert.equal(reloaded.docCount, 2);
  assert.equal(reloaded.docFreq('cat'), 1);
  assert.equal(reloaded.docFreq('dog'), 1);
});

test('delete operations are replayed too', () => {
  const dir = tmpDir();
  const store = new SearchStore(dir);
  const index = store.load();
  store.append(index, { op: 'add', id: 'd1', fields: { body: 'apple banana' } });
  store.append(index, { op: 'delete', id: 'd1' });

  const reloaded = new SearchStore(dir).load();
  assert.equal(reloaded.docCount, 0);
  assert.equal(reloaded.docFreq('appl'), 0);
});

test('snapshot truncates the journal and still restores', () => {
  const dir = tmpDir();
  const store = new SearchStore(dir);
  const index = store.load();
  store.append(index, { op: 'add', id: 'd1', fields: { body: 'alpha beta' } });
  store.snapshot(index);
  assert.equal(fs.readFileSync(path.join(dir, 'journal.jsonl'), 'utf8'), '');
  store.append(index, { op: 'add', id: 'd2', fields: { body: 'gamma delta' } });

  const reloaded = new SearchStore(dir).load();
  assert.equal(reloaded.docCount, 2);
  assert.equal(reloaded.docFreq('alpha'), 1);
  assert.equal(reloaded.docFreq('gamma'), 1);
});

test('snapshot fires automatically after the op threshold', () => {
  const dir = tmpDir();
  const store = new SearchStore(dir, { snapshotAfterOps: 3 });
  const index = store.load();
  store.append(index, { op: 'add', id: 'd1', fields: { body: 'one' } });
  store.append(index, { op: 'add', id: 'd2', fields: { body: 'two' } });
  assert.ok(fs.existsSync(path.join(dir, 'snapshot.json')) === false);
  store.append(index, { op: 'add', id: 'd3', fields: { body: 'three' } });
  assert.ok(fs.existsSync(path.join(dir, 'snapshot.json')));
  const reloaded = new SearchStore(dir).load();
  assert.equal(reloaded.docCount, 3);
});

test('a torn final journal line is skipped, earlier ops survive', () => {
  const dir = tmpDir();
  const store = new SearchStore(dir);
  const index = store.load();
  store.append(index, { op: 'add', id: 'd1', fields: { body: 'safe and sound' } });
  fs.appendFileSync(path.join(dir, 'journal.jsonl'), '{"op":"add","id":"d2","fields":{"body":"tor');

  const reloaded = new SearchStore(dir).load();
  assert.equal(reloaded.docCount, 1);
  assert.equal(reloaded.getDocument('d1').fields.body, 'safe and sound');
});

test('load on an empty directory returns an empty index', () => {
  const reloaded = new SearchStore(tmpDir()).load();
  assert.ok(reloaded instanceof InvertedIndex);
  assert.equal(reloaded.docCount, 0);
});

test('clear removes snapshot and journal', () => {
  const dir = tmpDir();
  const store = new SearchStore(dir);
  const index = store.load();
  store.append(index, { op: 'add', id: 'd1', fields: { body: 'to be cleared' } });
  store.snapshot(index);
  store.clear();
  assert.equal(fs.existsSync(path.join(dir, 'snapshot.json')), false);
  assert.equal(fs.existsSync(path.join(dir, 'journal.jsonl')), false);
  assert.equal(new SearchStore(dir).load().docCount, 0);
});
