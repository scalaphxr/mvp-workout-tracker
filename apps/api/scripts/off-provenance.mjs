// Internal OFF registry check only. No source files or publication rights are verified.

const ids = new Set();
const counts = {
  lines: 0, bulk: 0, api: 0, unknownOrigin: 0, duplicateIds: 0,
  invalidId: 0, invalidRevision: 0, invalidSha256: 0, malformed: 0,
};

function nonblank(value) {
  return typeof value === 'string' && value.trim() !== '';
}

// JSON.parse keeps only the last value of a repeated key. Don't let a second
// origin hide an API row. Scan only validated JSON, ignoring nested metadata.
function repeatedKey(line) {
  const keys = new Set();
  let depth = 0;
  for (const [token] of line.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}\[\]]/g)) {
    if (token === '{' || token === '[') depth++;
    else if (token === '}' || token === ']') depth--;
    else if (depth === 1 && token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1));
      if (keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}

function check(line) {
  counts.lines++;
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    counts.malformed++;
    return;
  }
  if (!row || typeof row !== 'object' || Array.isArray(row) || repeatedKey(line)) {
    counts.malformed++;
    return;
  }

  if (!nonblank(row.id)) counts.invalidId++;
  else {
    const id = row.id.trim();
    if (ids.has(id)) counts.duplicateIds++;
    ids.add(id);
  }
  if (!nonblank(row.revision)) counts.invalidRevision++;
  if (row.origin === 'bulk') {
    counts.bulk++;
    if (typeof row.sha256 !== 'string' || !/^[a-fA-F0-9]{64}$/.test(row.sha256)) {
      counts.invalidSha256++;
    }
  } else if (row.origin === 'api') counts.api++;
  else counts.unknownOrigin++;
}

let inputError = false;
try {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let pending = '';
  for await (const chunk of process.stdin) {
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
    pending = lines.pop();
    for (const line of lines) check(line);
  }
  pending += decoder.decode();
  if (pending !== '') check(pending);
} catch {
  inputError = true;
}

const registryValid = !inputError && counts.lines > 0 && counts.bulk === counts.lines
  && !counts.duplicateIds && !counts.invalidId && !counts.invalidRevision && !counts.invalidSha256;
console.log(JSON.stringify({ ...counts, inputError, registryValid, releaseAuthorized: false }));
process.exitCode = registryValid ? 0 : 1;
