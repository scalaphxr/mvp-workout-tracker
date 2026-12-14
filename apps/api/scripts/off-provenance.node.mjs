import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./off-provenance.mjs', import.meta.url));
const bulk = { id: '001', origin: 'bulk', revision: 'выпуск', sha256: 'Ab90'.repeat(16) };
const line = (fields = {}) => JSON.stringify({ ...bulk, ...fields });

function run(input, status = 1) {
  const result = spawnSync(process.execPath, [cli], { input, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.stderr, '');
  assert.equal(result.status, status);
  const report = JSON.parse(result.stdout);
  assert.equal(report.releaseAuthorized, false);
  assert.equal(report.registryValid, status === 0);
  for (const value of Object.values(report)) {
    assert.ok(typeof value === 'boolean' || Number.isSafeInteger(value));
  }
  return report;
}

test('bulk only: CRLF, nested metadata, distinct string IDs and repeatable output', () => {
  const input = `${line()}\r\n${line({ id: '1', extra: [{ origin: 'nested' }] })}`;
  const report = run(input, 0);
  assert.equal(report.bulk, 2);
  assert.equal(report.lines, 2);
  assert.deepEqual(run(`${input}\n`, 0), report);
});

test('even one API row with complete fields blocks the registry', () => {
  assert.equal(run(`${line()}\n${line({ id: 'other', origin: 'api' })}`).api, 1);
});

test('missing, unknown and non-string origins block', () => {
  const rows = [undefined, 'cache', ['bulk'], 'BULK'].map(origin => line({ id: String(origin), origin }));
  assert.equal(run(rows.join('\n')).unknownOrigin, rows.length);
});

test('duplicate IDs across revisions, including surrounding whitespace', () => {
  const rows = [line(), line({ revision: 'new' }), line({ id: ' 001 ' })];
  assert.equal(run(rows.join('\n')).duplicateIds, 2);
});

for (const [field, counter, invalid] of [
  ['id', 'invalidId', [undefined, '  ', 1, null]],
  ['revision', 'invalidRevision', [undefined, '\t', 1, {}]],
  ['sha256', 'invalidSha256', [undefined, 'f'.repeat(63), 'a'.repeat(65), 'z'.repeat(64), [bulk.sha256]]],
]) {
  test(`invalid ${field} blocks independently`, () => {
    const rows = invalid.map((value, i) => line({ id: String(i), [field]: value }));
    assert.equal(run(rows.join('\n'))[counter], rows.length);
  });
}

test('empty input, blank lines, invalid JSON and non-records', () => {
  assert.equal(run('').lines, 0);
  const report = run(['', 'null', '[]', '"private"', '{private', line()].join('\n'));
  assert.equal(report.malformed, 5);
  assert.equal(report.bulk, 1);
  assert.doesNotMatch(JSON.stringify(report), /private/);
});

test('an escaped duplicate origin cannot hide an API row', () => {
  assert.equal(run(`{"orig\\u0069n":"api",${line().slice(1)}`).malformed, 1);
});

test('invalid UTF-8 is not silently replaced', () => {
  const bytes = Buffer.from(line());
  bytes[bytes.indexOf('001')] = 255;
  assert.equal(run(bytes).inputError, true);
});
