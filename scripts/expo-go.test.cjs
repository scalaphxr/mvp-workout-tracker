const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { apiPort, matchesManifest, missingDependencies, selectMetroPort, windowsHotspotAddress } = require('./expo-go.cjs');

test('use the Windows hotspot address only when the local hotspot interface is present', () => {
  const wifi = { family: 'IPv4', internal: false, address: '192.168.0.198', cidr: '192.168.0.198/24' };
  const hotspot = { family: 'IPv4', internal: false, address: '192.168.137.1', cidr: '192.168.137.1/24' };
  assert.equal(windowsHotspotAddress({ WiFi: [wifi], Hotspot: [hotspot] }), '192.168.137.1');
  assert.equal(windowsHotspotAddress({ WiFi: [wifi] }), undefined);
});

test('the API port uses environment, dotenv and default in that order', () => {
  assert.equal(apiPort('4100', '4200'), 4100);
  assert.equal(apiPort(undefined, '4200'), 4200);
  assert.equal(apiPort(undefined, undefined), 3000);
  for (const invalid of ['', '0', '-1', '65536', '3000.5', 'text']) {
    assert.throws(() => apiPort(invalid, undefined), /valid API PORT/);
  }
});

test('a configured plugin missing from node_modules triggers dependency repair', (t) => {
  const project = mkdtempSync(path.join(os.tmpdir(), 'mvp-deps-'));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({
    dependencies: { 'expo-image-picker': '~58.0.10', '@mvp/domain': 'workspace:*' },
  }));
  assert.deepEqual(missingDependencies(project, ['tsx']), ['expo-image-picker', '@mvp/domain', 'tsx']);
  const picker = path.join(project, 'node_modules', 'expo-image-picker');
  mkdirSync(picker, { recursive: true });
  writeFileSync(path.join(picker, 'package.json'), '{}');
  assert.deepEqual(missingDependencies(project), ['@mvp/domain']);
});

test('reuse requires a Metro manifest from this project, host and API', () => {
  const project = path.resolve('apps/mobile');
  const host = '192.168.0.48';
  const apiUrl = `http://${host}:3000`;
  const manifest = { extra: {
    expoGo: { debuggerHost: `${host}:8082`, developer: { projectRoot: project } },
    expoClient: { extra: { expoGoApiUrl: apiUrl } },
  } };
  assert.equal(matchesManifest(manifest, project, host, 8082, apiUrl), true);
  assert.equal(matchesManifest(manifest, path.resolve('other'), host, 8082, apiUrl), false);
  assert.equal(matchesManifest(manifest, project, '192.168.0.49', 8082, apiUrl), false);
  assert.equal(matchesManifest(manifest, project, host, 8083, apiUrl), false);
  assert.equal(matchesManifest(manifest, project, host, 8082, `http://${host}:3001`), false);
  assert.equal(matchesManifest(null, project, host, 8082, apiUrl), false);
});

test('Metro reuses a matching session or takes the first free port', () => {
  const reserved = { port: 8082, free: false, matches: false };
  const free = { port: 8083, free: true, matches: false };
  const existing = { port: 8084, free: false, matches: true };
  assert.equal(selectMetroPort([reserved, free, existing]), existing);
  assert.equal(selectMetroPort([reserved, free]), free);
  assert.equal(selectMetroPort([reserved]), undefined);
});
