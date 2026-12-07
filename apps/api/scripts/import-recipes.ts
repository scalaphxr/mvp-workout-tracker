import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { createDb } from '@mvp/db';
import { importRecipes } from './recipe-import';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { 'dry-run': { type: 'boolean' } } });
if (positionals.length !== 1 || !process.env.DATABASE_URL) {
  throw new Error('Provide DATABASE_URL and exactly one FNDDS recipes JSONL file');
}
const database = await createDb(process.env.DATABASE_URL);
async function* lines() {
  const stream = createInterface({ input: createReadStream(positionals[0]!), crlfDelay: Infinity });
  for await (const line of stream) {
    try { yield JSON.parse(line) as unknown; } catch { yield null; }
  }
}
try {
  if (!values['dry-run']) await database.migrate();
  console.log(JSON.stringify({ dryRun: !!values['dry-run'], ...await importRecipes(database.db, lines(), values['dry-run']) }));
} finally {
  await database.close();
}
