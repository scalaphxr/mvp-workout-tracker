const { spawn, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { existsSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { createServer } = require('node:net');
const { networkInterfaces } = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { parseEnv } = require('node:util');

const root = path.resolve(__dirname, '..');
const mobile = path.join(root, 'apps', 'mobile');
const api = path.join(root, 'apps', 'api');
const metroPorts = Array.from({ length: 10 }, (_, index) => 8082 + index);
const manifestHeaders = { 'expo-platform': 'ios', accept: 'application/json' };

function startProcess(command, args, options) {
  const child = spawn(command, args, { stdio: 'inherit', windowsHide: true, ...options });
  const session = { child, result: null };
  session.done = new Promise(resolve => {
    const finished = result => {
      session.result = result;
      resolve(result);
    };
    child.once('error', error => finished({ error }));
    child.once('exit', (code, signal) => finished({ code, signal }));
  });
  return session;
}

function assertRunning(process, message) {
  if (process.result) throw new Error(message, { cause: process.result.error });
}

async function stopProcess(process) {
  if (!process?.child.pid || process.result) return;
  const { pid } = process.child;
  const result = spawnSync('taskkill.exe', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
  if (result.status !== 0 && result.status !== 128) {
    process.child.kill();
    console.error(`taskkill failed for PID ${pid}: ${result.stderr || result.error || result.status}`);
  }
  await Promise.race([process.done, delay(2_000, undefined, { ref: false })]);
}

async function getJson(url, headers, timeout = 1500, cancel) {
  try {
    const deadline = AbortSignal.timeout(timeout);
    const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
    const response = await fetch(url, { headers, signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function waitFor(check, timeout, signal) {
  const deadline = Date.now() + timeout;
  do {
    signal?.throwIfAborted();
    const result = await check();
    signal?.throwIfAborted();
    if (result) return result;
    await delay(350, undefined, { signal });
  } while (Date.now() < deadline);
  return null;
}

async function lockStartup(signal) {
  // Windows releases the pipe when the launcher closes, including after an interrupted startup.
  const workspace = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16);
  const pipe = String.raw`\\.\pipe\mvp-expo-go-${workspace}`;
  const lock = createServer(socket => socket.destroy());
  try {
    const acquired = await waitFor(async () => {
      try {
        await once(lock.listen(pipe), 'listening');
        return true;
      } catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
        return false;
      }
    }, 90_000, signal);
    if (!acquired) throw new Error('Expo Go is still starting in another window.');
    return lock;
  } catch (error) {
    lock.close();
    throw error;
  }
}

function apiPort(envPort, filePort) {
  const port = Number(envPort ?? filePort ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set a valid API PORT in apps/api/.env or in the environment.');
  }
  return port;
}

function windowsHotspotAddress(interfaces = networkInterfaces()) {
  // Windows Mobile Hotspot normally uses this IPv4 address for Internet Connection Sharing.
  return Object.values(interfaces).flat().find(address =>
    address.family === 'IPv4' && !address.internal && address.cidr === '192.168.137.1/24',
  )?.address;
}

function missingDependencies(project, tools = []) {
  const { dependencies } = JSON.parse(readFileSync(path.join(project, 'package.json'), 'utf8'));
  return [...Object.keys(dependencies), ...tools]
    .filter(name => !existsSync(path.join(project, 'node_modules', name, 'package.json')));
}

function matchesManifest(manifest, project, host, port, apiUrl) {
  const expoGo = manifest?.extra?.expoGo;
  const projectRoot = expoGo?.developer?.projectRoot;
  return typeof projectRoot === 'string'
    && path.resolve(projectRoot).toLowerCase() === project.toLowerCase()
    && expoGo.debuggerHost === `${host}:${port}`
    && manifest.extra.expoClient?.extra?.expoGoApiUrl === apiUrl;
}

async function metroMatches(host, port, apiUrl, signal, timeout) {
  const manifest = await getJson(`http://${host}:${port}`, manifestHeaders, timeout, signal);
  return matchesManifest(manifest, mobile, host, port, apiUrl);
}

function selectMetroPort(ports) {
  return ports.find(candidate => candidate.matches) ?? ports.find(candidate => candidate.free);
}

async function main(runDir) {
  if (!runDir) throw new Error('Open Expo Go.vbs or Expo Go.cmd to start the launcher.');
  const stopFile = path.join(runDir, 'stop');
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const stopCheck = setInterval(() => {
    if (existsSync(stopFile)) stop();
  }, 200);
  let lock;
  let install;
  let apiProcess;
  let metro;

  try {
    if (existsSync(stopFile)) stop();
    lock = await lockStartup(signal);
    const missing = [...new Set([...missingDependencies(mobile), ...missingDependencies(api, ['tsx'])])];
    if (missing.length) {
      console.log(`Installing dependencies from pnpm-lock.yaml: ${missing.join(', ')}`);
      const env = { ...process.env };
      const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'Path';
      env[pathKey] = [path.dirname(process.execPath), env[pathKey]].join(path.delimiter);
      install = startProcess('cmd.exe', ['/d', '/c', 'pnpm.cmd install --frozen-lockfile'], { cwd: root, env });
      while (!install.result) await delay(200, undefined, { signal });
      if (install.result.code !== 0) {
        throw new Error('Could not restore the dependencies from pnpm-lock.yaml.', { cause: install.result.error });
      }
    }

    const expo = createRequire(require.resolve('expo/package.json', { paths: [mobile] }));
    const cli = createRequire(expo.resolve('@expo/cli/package.json'));
    const { getIpAddressAsync } = cli('./build/src/utils/ip.js');
    const { testPortAsync } = cli('./build/src/utils/freeport.js');
    expo('@expo/config').getConfig(mobile);
    const host = await waitFor(async () => {
      const address = process.env.MVP_EXPO_GO_HOST || windowsHotspotAddress() || await getIpAddressAsync();
      return address !== '127.0.0.1' && address;
    }, 20_000, signal);
    if (!host) throw new Error('Connect this PC to the same local network as your phone and try again.');

    const envFile = path.join(api, '.env');
    const filePort = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')).PORT : undefined;
    const port = apiPort(process.env.PORT, filePort);
    const apiUrl = `http://${host}:${port}`;
    const healthUrl = `${apiUrl}/health`;
    const apiIsReady = async () => (await getJson(healthUrl, undefined, 1500, signal))?.ok === true;
    if (!(await apiIsReady())) {
      signal.throwIfAborted();
      if (!(await testPortAsync(port, [null, 'localhost']))) {
        throw new Error(`API port ${port} is already in use and ${healthUrl} is unavailable.`);
      }
      signal.throwIfAborted();
      console.log(`Starting the local API. Waiting for ${healthUrl}`);
      const tsx = require.resolve('tsx/cli', { paths: [api] });
      apiProcess = startProcess(process.execPath, [tsx, 'watch', 'src/index.ts'], {
        cwd: api,
        env: { ...process.env, MVP_EXPO_GO_STOP_FILE: stopFile },
      });
      const startupError = `API did not respond at ${healthUrl}.`;
      const ready = await waitFor(() => {
        assertRunning(apiProcess, startupError);
        return apiIsReady();
      }, 30_000, signal);
      if (!ready) throw new Error(startupError);
    }
    console.log(`API ready at ${apiUrl}`);

    const ports = await Promise.all(metroPorts.map(async port => {
      const free = await testPortAsync(port, [null, 'localhost']);
      return { port, free, matches: !free && await metroMatches(host, port, apiUrl, signal, 4000) };
    }));
    signal.throwIfAborted();
    const selected = selectMetroPort(ports);
    if (!selected) throw new Error('Expo Go needs an available Metro port between 8082 and 8091.');
    if (!selected.matches) {
      console.log('Starting Metro for Expo Go.');
      const env = {
        ...process.env,
        MVP_EXPO_GO: '1',
        EXPO_NO_REDIRECT_PAGE: '1',
        EXPO_PUBLIC_API_URL: apiUrl,
        REACT_NATIVE_PACKAGER_HOSTNAME: host,
      };
      delete env.CI;
      delete env.EXPO_PACKAGER_PROXY_URL;
      metro = startProcess(process.execPath, [
        expo.resolve('expo/bin/cli'), 'start', '--go', '--lan', '--port', String(selected.port),
      ], { cwd: mobile, env });
      const startupError = `Expo Go did not start on port ${selected.port}.`;
      const ready = await waitFor(() => {
        assertRunning(metro, startupError);
        return metroMatches(host, selected.port, apiUrl, signal, 12_000);
      }, 45_000, signal);
      if (!ready) throw new Error(startupError);
    }

    const url = `exp://${host}:${selected.port}`;
    await cli('qrcode').toFile(path.join(runDir, 'qr.png'), url, { width: 252 });
    writeFileSync(path.join(runDir, 'ready.tmp'), url);
    renameSync(path.join(runDir, 'ready.tmp'), path.join(runDir, 'ready'));
    console.log(`Expo Go: ${url}`);
    // A second launcher can now reuse the healthy API and Metro.
    lock.close();
    lock = undefined;

    while (true) {
      await delay(metro ? 350 : 2_000, undefined, { signal });
      if (metro) assertRunning(metro, 'Metro stopped unexpectedly.');
      if (apiProcess) assertRunning(apiProcess, 'The local API watcher stopped unexpectedly.');
      if (!metro && !(await metroMatches(host, selected.port, apiUrl, signal, 4_000))) {
        throw new Error('The existing Metro server is no longer available.');
      }
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    clearInterval(stopCheck);
    if (apiProcess && !apiProcess.result) writeFileSync(stopFile, '');
    await Promise.all([
      stopProcess(install),
      stopProcess(metro),
      (async () => {
        if (!apiProcess || apiProcess.result) return;
        try {
          await waitFor(() => apiProcess.result || existsSync(`${stopFile}.api-stopped`), 8_000);
        } finally {
          await stopProcess(apiProcess);
        }
      })(),
    ]).finally(() => {
      lock?.close();
      for (const file of ['login-code', 'login-code.tmp', 'login-code.read', 'login-code-enabled']) {
        rmSync(path.join(runDir, file), { force: true });
      }
    });
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

if (require.main === module) {
  main(process.env.MVP_EXPO_GO_RUN_DIR).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { apiPort, matchesManifest, missingDependencies, selectMetroPort, windowsHotspotAddress };
