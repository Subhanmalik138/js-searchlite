'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, openEngine } = require('../src/server');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'searchlite-server-'));
}

async function withServer(fn) {
  const { engine, store } = openEngine(tmpDir());
  const server = createServer(engine, store);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function request(base, method, pathname, body) {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

test('health and stats endpoints', async () => {
  await withServer(async (base) => {
    const health = await request(base, 'GET', '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.json, { ok: true });
    const stats = await request(base, 'GET', '/stats');
    assert.equal(stats.json.documents, 0);
  });
});

test('add, get, search and delete a document over HTTP', async () => {
  await withServer(async (base) => {
    const created = await request(base, 'POST', '/documents', {
      id: 'd1', fields: { title: 'Cats and dogs', body: 'Cats chase mice all day.' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.created, true);

    const again = await request(base, 'POST', '/documents', {
      id: 'd1', fields: { title: 'Cats and dogs', body: 'Cats chase mice all day.' },
    });
    assert.equal(again.status, 200); // replace, not create
    assert.equal(again.json.created, false);

    const got = await request(base, 'GET', '/documents/d1');
    assert.equal(got.status, 200);
    assert.equal(got.json.fields.title, 'Cats and dogs');

    const found = await request(base, 'GET', '/search?q=cats%20chase');
    assert.equal(found.status, 200);
    assert.equal(found.json.total, 1);
    assert.equal(found.json.results[0].id, 'd1');
    assert.match(found.json.results[0].snippet, /<mark>/);

    const missing = await request(base, 'GET', '/documents/nope');
    assert.equal(missing.status, 404);

    const deleted = await request(base, 'DELETE', '/documents/d1');
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.deleted, true);
    const gone = await request(base, 'GET', '/search?q=cats');
    assert.equal(gone.json.total, 0);

    const deleteMissing = await request(base, 'DELETE', '/documents/nope');
    assert.equal(deleteMissing.status, 404);
  });
});

test('bulk add and field-filtered search', async () => {
  await withServer(async (base) => {
    const bulk = await request(base, 'POST', '/documents/bulk', {
      documents: [
        { id: 'a', fields: { title: 'Alpha', body: 'first doc' } },
        { id: 'b', fields: { title: 'Beta', body: 'second doc' } },
        { id: 'bad' },
      ],
    });
    assert.equal(bulk.status, 200);
    assert.equal(bulk.json.added, 2);

    const found = await request(base, 'GET', '/search?q=title%3Aalpha');
    assert.equal(found.json.total, 1);
    assert.equal(found.json.results[0].id, 'a');

    const bad = await request(base, 'POST', '/documents', { id: 'x' });
    assert.equal(bad.status, 400);
  });
});

test('documents added over HTTP survive a restart', async () => {
  const dir = tmpDir();
  const first = openEngine(dir);
  const server = createServer(first.engine, first.store);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  await request(base, 'POST', '/documents', {
    id: 'd1', fields: { body: 'persistent cats' },
  });
  await new Promise((resolve) => server.close(resolve));

  const second = openEngine(dir);
  assert.equal(second.engine.docCount, 1);
  assert.equal(second.engine.search('cats').total, 1);
});

test('unknown routes return 404 JSON', async () => {
  await withServer(async (base) => {
    const res = await request(base, 'GET', '/nope');
    assert.equal(res.status, 404);
    assert.equal(res.json.error, 'not found');
  });
});
