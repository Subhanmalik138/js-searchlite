'use strict';

const http = require('node:http');
const { SearchEngine } = require('./search');
const { SearchStore } = require('./store');

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Open a persistent engine backed by `dir`: snapshot + journal on disk.
 * @returns {{ engine: SearchEngine, store: SearchStore }}
 */
function openEngine(dir) {
  const store = new SearchStore(dir);
  const engine = new SearchEngine(store.load());
  return { engine, store };
}

function addDocument(engine, store, id, fields) {
  if (store) store.append(engine.index, { op: 'add', id, fields });
  else engine.addDocument(id, fields);
}

function removeDocument(engine, store, id) {
  if (store) store.append(engine.index, { op: 'delete', id });
  else engine.removeDocument(id);
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readBody(req);
  if (raw.trim() === '') return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('invalid JSON body'), { status: 400 });
  }
}

/**
 * Zero-dependency HTTP API.
 *
 *   GET  /health              { ok: true }
 *   GET  /stats               { documents, uniqueTerms, postings }
 *   GET  /search?q=...        { total, results: [{ id, score, fields, snippet }] }
 *   POST /documents           { id, fields } -> 201
 *   POST /documents/bulk      { documents: [{ id, fields }] } -> { added }
 *   GET  /documents/:id
 *   DELETE /documents/:id     -> { deleted: true }
 *   POST /snapshot            forces a snapshot, -> { ok: true }
 */
function createServer(engine, store) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const { pathname } = url;

      if (req.method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, { ok: true });
      }
      if (req.method === 'GET' && pathname === '/stats') {
        return sendJson(res, 200, engine.stats());
      }
      if (req.method === 'GET' && pathname === '/search') {
        const q = url.searchParams.get('q') || '';
        const limit = Number(url.searchParams.get('limit') || 10);
        const offset = Number(url.searchParams.get('offset') || 0);
        const fields = url.searchParams.get('fields');
        return sendJson(res, 200, engine.search(q, {
          limit: Number.isFinite(limit) ? limit : 10,
          offset: Number.isFinite(offset) ? offset : 0,
          fields: fields ? fields.split(',') : null,
        }));
      }
      if (req.method === 'POST' && pathname === '/documents') {
        const body = await readJsonBody(req);
        if (!body.id || !body.fields) {
          return sendJson(res, 400, { error: 'body must have id and fields' });
        }
        const existed = engine.getDocument(body.id) !== undefined;
        addDocument(engine, store, body.id, body.fields);
        return sendJson(res, existed ? 200 : 201, { id: body.id, created: !existed });
      }
      if (req.method === 'POST' && pathname === '/documents/bulk') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.documents)) {
          return sendJson(res, 400, { error: 'body must have a documents array' });
        }
        let added = 0;
        for (const doc of body.documents) {
          if (!doc || !doc.id || !doc.fields) continue;
          addDocument(engine, store, doc.id, doc.fields);
          added += 1;
        }
        return sendJson(res, 200, { added });
      }
      if (req.method === 'POST' && pathname === '/snapshot') {
        if (store) store.snapshot(engine.index);
        return sendJson(res, 200, { ok: true });
      }
      const docMatch = pathname.match(/^\/documents\/(.+)$/);
      if (docMatch) {
        const id = decodeURIComponent(docMatch[1]);
        if (req.method === 'GET') {
          const doc = engine.getDocument(id);
          if (!doc) return sendJson(res, 404, { error: 'document not found' });
          return sendJson(res, 200, doc);
        }
        if (req.method === 'DELETE') {
          const deleted = engine.getDocument(id) !== undefined;
          if (deleted) removeDocument(engine, store, id);
          return sendJson(res, deleted ? 200 : 404, { deleted });
        }
      }
      return sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      const status = err.status || 400;
      return sendJson(res, status, { error: err.message });
    }
  });
  return server;
}

module.exports = { createServer, openEngine, addDocument, removeDocument };
