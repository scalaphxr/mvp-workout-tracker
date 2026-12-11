const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { readSession, scheduledTime } = require('./pi-continue.cjs');

const timestamp = Date.parse('2026-12-11T19:00:00Z');
const limit = (errorMessage) => ({ role: 'assistant', stopReason: 'error', timestamp, errorMessage });
const session = (cwd, last) => [
  { type: 'session', id: 'test', cwd },
  { type: 'message', message: last },
].map(JSON.stringify).join('\n');

function run(args, cwd, fakeCli) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'pi-continue.cjs'), ...args], {
      cwd, env: { ...process.env, PI_CONTINUE_CLI_JS: fakeCli },
    });
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.stderr.on('data', (data) => { output += data; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });
}

test('honors provider absolute and relative reset times without guessing on other failures', () => {
  assert.equal(scheduledTime(undefined, limit('HTTP 429: {"resets_at": 1800000000}')), 1_800_000_000_000);
  assert.equal(scheduledTime(undefined, limit('Rate limit; Retry-After: 30')), timestamp + 30_000);
  assert.equal(scheduledTime(undefined, limit('You have hit your ChatGPT usage limit. Try again in ~12 min.')), timestamp + 13 * 60_000);
  assert.throws(() => scheduledTime(undefined, limit('Authentication failed')), /No quota error/);
  assert.throws(() => scheduledTime(undefined, limit('Rate limit exceeded')), /no usable reset time/);
  assert.throws(() => scheduledTime('2026-12-11T19:00:00'), /timezone/);
  assert.equal(scheduledTime('2026-12-11T22:00:00+03:00'), timestamp);
});

test('reads JSONL using the latest user/assistant turn, not diagnostic history', () => {
  const text = session(tmpdir(), limit('429 Retry-After: 30')) + '\r\n' +
    JSON.stringify({ type: 'message', message: { role: 'user', content: 'already tried again' } });
  assert.throws(() => scheduledTime(undefined, readSession(text).last), /No quota error/);
});

test('dry run makes no call; actual run submits one literal continue to the chosen session', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'pi-continue-'));
  try {
    const file = path.join(dir, 'saved session.jsonl');
    const fakeCli = path.join(dir, 'fake-cli.cjs');
    const argsLog = path.join(dir, 'invocation.jsonl');
    await writeFile(file, session(dir, limit('429: Retry-After: 1')));
    await writeFile(fakeCli, `require('node:fs').appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');`);
    const dry = await run(['--session', file, '--dry-run'], dir, fakeCli);
    assert.equal(dry.code, 0, dry.output);
    await assert.rejects(readFile(argsLog), { code: 'ENOENT' });
    const result = await run(['--session', file], dir, fakeCli);
    assert.equal(result.code, 0, result.output);
    const calls = (await readFile(argsLog, 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].slice(-5), ['--session', file, '--print', '--', 'continue']);
    await assert.rejects(readFile(`${file}.continue.lock`), { code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
