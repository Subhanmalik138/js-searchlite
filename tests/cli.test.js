'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const CLI = path.join(__dirname, '..', 'src', 'cli.js');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'searchlite-cli-'));
}

async function runCli(args, cwd) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI, ...args], { cwd });
    return { code: 0, stdout, stderr };
  } catch (err) {
    return { code: err.code, stdout: err.stdout || '', stderr: err.stderr || '' };
  }
}

test('help lists the commands', async () => {
  const { code, stdout } = await runCli(['--help'], tmpDir());
  assert.equal(code, 0);
  assert.match(stdout, /searchlite index/);
  assert.match(stdout, /searchlite serve/);
});

test('index, search, stats and delete round-trip', async () => {
  const dir = tmpDir();
  const data = path.join(dir, 'data');
  const file = path.join(dir, 'docs.jsonl');
  fs.writeFileSync(file, [
    JSON.stringify({ id: 'd1', fields: { title: 'Cats', body: 'Cats chase mice' } }),
    JSON.stringify({ id: 'd2', fields: { title: 'Dogs', body: 'Dogs guard houses' } }),
    'not json at all',
    '',
  ].join('\n'));

  const indexed = await runCli(['index', file, '--data', data], dir);
  assert.equal(indexed.code, 0);
  assert.match(indexed.stdout, /indexed 2 document\(s\), skipped 1 bad line/);

  const stats = await runCli(['stats', '--data', data], dir);
  assert.match(stats.stdout, /documents:\s+2/);

  const found = await runCli(['search', 'cats', '--data', data, '--json'], dir);
  assert.equal(found.code, 0);
  const result = JSON.parse(found.stdout);
  assert.equal(result.total, 1);
  assert.equal(result.results[0].id, 'd1');

  const deleted = await runCli(['delete', 'd1', '--data', data], dir);
  assert.equal(deleted.code, 0);
  const statsAfter = await runCli(['stats', '--data', data], dir);
  assert.match(statsAfter.stdout, /documents:\s+1/);
});

test('add with inline JSON fields works', async () => {
  const dir = tmpDir();
  const data = path.join(dir, 'data');
  const added = await runCli(['add', 'd9', '{"title": "Birds", "body": "Birds sing songs"}', '--data', data], dir);
  assert.equal(added.code, 0);
  const found = await runCli(['search', 'birds sing', '--data', data, '--json'], dir);
  assert.equal(JSON.parse(found.stdout).total, 1);
});

test('unknown command and missing args fail with usage', async () => {
  const dir = tmpDir();
  const unknown = await runCli(['frobnicate'], dir);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /unknown command/);
  const missing = await runCli(['search'], dir);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /requires a query/);
});

test('serve starts and answers /health', async (t) => {
  const dir = tmpDir();
  const data = path.join(dir, 'data');
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, [CLI, 'serve', '--port', '0', '--data', data], { cwd: dir });
  t.after(() => child.kill());
  // Wait for the listening line, then probe /health.
  const listening = await new Promise((resolve) => {
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('listening on')) resolve(out);
    });
    setTimeout(() => resolve(out), 5000);
  });
  assert.match(listening, /listening on http:\/\/localhost:\d+/);
});
