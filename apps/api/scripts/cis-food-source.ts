import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export async function* readCisFoodRows(path: string): AsyncGenerator<unknown> {
  const reader = spawn(process.env.CIS_CATALOG_PYTHON ?? 'python', [
    fileURLToPath(new URL('./read-cis-food-catalog.py', import.meta.url)), path,
  ], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const exit = once(reader, 'close');
  void exit.catch(() => {});
  const lines = createInterface({ input: reader.stdout, crlfDelay: Infinity });
  try {
    for await (const line of lines) yield JSON.parse(line) as unknown;
    if ((await exit)[0] !== 0) throw new Error('Could not read the entire CIS catalog ZIP');
  } finally {
    lines.close();
    if (reader.exitCode === null && reader.signalCode === null) reader.kill();
  }
}
