import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { serve } from '@hono/node-server';
import { createDb } from '@mvp/db';

import { createApp } from './app';
import { CODE_TTL_MS } from './auth';
import { loadConfig } from './config';
import { consoleMailer, type Mailer, smtpMailer } from './mailer';
import { createFoodRecognizer } from './nutrition';

try {
  process.loadEnvFile();
} catch {
  // No .env file: defaults and real environment variables are used.
}

const config = loadConfig();
const stopFile = process.env.MVP_EXPO_GO_STOP_FILE;
const baseMailer = config.smtpUrl
  ? smtpMailer(config.smtpUrl, config.mailFrom, config.supportEmail)
  : consoleMailer();
let mailer = baseMailer;
if (stopFile) {
  const runDir = dirname(stopFile);
  const enabledFile = join(runDir, 'login-code-enabled');
  if ((process.env.NODE_ENV ?? 'development') === 'development') {
    const codeFile = join(runDir, 'login-code');
    const sendLoginCode: Mailer['sendLoginCode'] = async (mail) => {
      const expiresAt = Date.now() + CODE_TTL_MS;
      if (config.smtpUrl) await baseMailer.sendLoginCode(mail);
      try {
        writeFileSync(`${codeFile}.tmp`, JSON.stringify({ code: mail.code, expiresAt }));
        renameSync(`${codeFile}.tmp`, codeFile);
      } catch {
        console.error('Could not display the sign-in code in the Expo Go launcher.');
        if (!config.smtpUrl) throw new Error('Expo Go sign-in code could not be delivered.');
      }
    };
    mailer = { ...baseMailer, sendLoginCode };
    writeFileSync(enabledFile, '');
  } else {
    rmSync(enabledFile, { force: true });
  }
}
const database = await createDb(config.databaseUrl);
await database.migrate();

const app = createApp({
  db: database.db,
  mailer,
  jwtSecret: config.jwtSecret,
  adminToken: config.adminToken,
  recognizeFood: config.openAiKey ? createFoodRecognizer(config.openAiKey) : undefined,
  now: () => new Date(),
});

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});

let shuttingDown = false;
const stopCheck = stopFile ? setInterval(() => {
  if (existsSync(stopFile)) shutdown();
}, 200) : undefined;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(stopCheck);
  server.close(() => {
    void database.close().then(() => {
      if (stopFile && existsSync(stopFile)) writeFileSync(`${stopFile}.api-stopped`, '');
      process.exit(0);
    }).catch((error: unknown) => {
      console.error(error);
      process.exit(1);
    });
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
