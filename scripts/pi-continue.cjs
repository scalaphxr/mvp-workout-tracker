#!/usr/bin/env node
'use strict';

// One-shot resumption of a saved Pi CLI session, not a chat-window automation tool.
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { homedir } = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { parseArgs } = require('node:util');

const help = `Usage: node scripts/pi-continue.cjs --session PATH [--at ISO8601] [--dry-run]

Close the interactive Pi session before arming this script. If --at is omitted,
the latest saved assistant message must be a quota error with a reset time.
Without a reset time, pass --at with a timezone (for example 2026-12-12T03:00:00+03:00).
PI_SESSION_FILE can supply PATH. The script waits, then sends one 'continue' to
that saved local Pi session. It does not poll the provider or change accounts.
Cancel with Ctrl+C. This cannot post into a web or hosted chat.`;

function readSession(text) {
  const [header, ...entries] = text.trim().split('\n').map((line) => JSON.parse(line));
  if (header?.type !== 'session' || !path.isAbsolute(header.cwd ?? '') || !header.id) {
    throw new Error('Expected a saved Pi JSONL session with an absolute working directory.');
  }
  const last = entries.findLast(({ type, message }) =>
    type === 'message' && ['user', 'assistant'].includes(message?.role));
  return { cwd: header.cwd, last: last?.message };
}

function scheduledTime(at, last) {
  if (at !== undefined) {
    const parsed = Date.parse(at);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(at) || !Number.isFinite(parsed)) {
      throw new Error('--at must be an ISO 8601 date/time with timezone.');
    }
    return parsed;
  }
  const error = last?.role === 'assistant' && last.stopReason === 'error' ? last.errorMessage : '';
  if (typeof error !== 'string' || !/usage limit|usage_limit_reached|rate[ _-]?limit|\b429\b/i.test(error)) {
    throw new Error('No quota error on the latest turn. Provide --at to schedule explicitly.');
  }
  const absolute = error.match(/\bresets_at["']?\s*[:=]\s*["']?(\d{10})(?!\d)/i);
  if (absolute) return Number(absolute[1]) * 1000;
  const seconds = error.match(/\b(?:resets_in_seconds|retry-after)["']?\s*[:=]\s*["']?(\d+)\b/i);
  const minutes = error.match(/\btry again in\s*~?\s*(\d+)\s*min\b/i);
  if (!Number.isFinite(last.timestamp) || (!seconds && !minutes)) {
    throw new Error('The saved quota error has no usable reset time. Provide --at.');
  }
  // Codex displays a rounded minute estimate; wait an extra minute in that case.
  const result = last.timestamp + (seconds ? Number(seconds[1]) * 1000 : (Number(minutes[1]) + 1) * 60_000);
  if (!Number.isFinite(result) || !Number.isFinite(new Date(result).getTime())) {
    throw new Error('Invalid provider reset time. Provide --at.');
  }
  return result;
}

const fingerprint = (text) => createHash('sha256').update(text).digest('hex');

async function runPi(file, cwd, signal) {
  const localLauncher = path.join(homedir(), '.pi', 'agent', 'bin', 'pi-launcher.js');
  const managedNode = path.join(process.env.LOCALAPPDATA || homedir(), 'pi-node', 'current', 'node.exe');
  const exists = (file) => fs.stat(file).then((value) => value.isFile(), () => false);
  const launcher = process.env.PI_CONTINUE_CLI_JS || (await exists(localLauncher) ? localLauncher : null);
  if (process.platform === 'win32' && !launcher) throw new Error('Pi launcher not found. Set PI_CONTINUE_CLI_JS to the Pi CLI JavaScript path.');
  const node = process.platform === 'win32' && await exists(managedNode) ? managedNode : process.execPath;
  const args = ['--offline', '--no-approve', '--no-extensions', '--no-mcp', '--session', file, '--print', '--', 'continue'];
  const env = { ...process.env };
  // A subprocess is resuming an explicit session, not inheriting the caller session identity.
  delete env.PI_SESSION_FILE;
  delete env.PI_SESSION_ID;
  await new Promise((resolve, reject) => {
    const child = spawn(launcher ? node : 'pi', launcher ? [launcher, ...args] : args,
      { cwd, env, signal, stdio: ['ignore', 'inherit', 'inherit'] });
    child.once('error', reject);
    child.once('exit', (code, killedBy) => code === 0 ? resolve() :
      reject(new Error(`Pi exited with ${killedBy ?? code}; no further attempt will be made.`)));
  });
}

async function main(argv, signal) {
  const { values } = parseArgs({ args: argv, options: {
    session: { type: 'string' }, at: { type: 'string' }, 'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return console.log(help);
  const chosen = values.session || process.env.PI_SESSION_FILE;
  if (!chosen) throw new Error('Pass --session PATH to the saved Pi JSONL session.');
  const file = await fs.realpath(chosen);
  const text = await fs.readFile(file, 'utf8');
  const { cwd, last } = readSession(text);
  const when = scheduledTime(values.at, last);
  console.log(`${values['dry-run'] ? 'Dry run' : 'Armed'}: ${new Date(when).toISOString()} — ${file}`);
  if (values['dry-run']) return;

  const lockPath = `${file}.continue.lock`;
  const lock = await fs.open(lockPath, 'wx').catch((error) => {
    if (error.code === 'EEXIST') throw new Error('Continuation is already armed (or a previous run left a lock).');
    throw error;
  });
  try {
    while (Date.now() < when) await sleep(Math.min(when - Date.now(), 60_000), undefined, { signal });
    if (fingerprint(await fs.readFile(file, 'utf8')) !== fingerprint(text)) {
      throw new Error('The saved session changed while waiting. Review it and arm the script again.');
    }
    await runPi(file, cwd, signal);
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}

if (require.main === module) {
  const cancel = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => cancel.abort());
  main(process.argv.slice(2), cancel.signal).catch((error) => {
    console.error(error.name === 'AbortError' ? 'Continuation cancelled.' : error.message);
    process.exitCode = error.name === 'AbortError' ? 130 : 1;
  });
}

module.exports = { readSession, scheduledTime };
