import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { OwnerLock, OwnerLockHeldError, apply, readOwnerLock } from '../dist/index.js';
import { startMeshHost } from '../dist/mesh-host.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const hostCli = path.join(here, '..', 'dist', 'cli-mesh-host.js');
const noop = () => undefined;

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-owner-'));
}

function foreignRecord(pid, heartbeatAt = new Date().toISOString()) {
  return {
    version: 1,
    lockId: 'foreign-lock',
    pid,
    kind: 'daemon',
    startedAt: heartbeatAt,
    heartbeatAt,
    apiUrl: 'http://127.0.0.1:1',
  };
}

async function exitedPid() {
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
  await new Promise((resolve) => child.once('exit', resolve));
  return child.pid;
}

function fakeDshCtx() {
  const routes = [];
  const disposers = [];
  return {
    routes,
    async dispose() {
      for (const listener of disposers.splice(0)) await listener();
    },
    ctx: {
      on: (event, listener) => {
        if (event === 'dispose') disposers.push(listener);
        return noop;
      },
      webServer: {
        register(route) {
          routes.push(route);
          return () => routes.splice(routes.indexOf(route), 1);
        },
      },
    },
  };
}

test('the owner lock refuses a live foreign owner and replaces a dead or silent one', async () => {
  const dir = await tempDir();
  const file = path.join(dir, 'owner.lock');
  try {
    await fs.writeFile(file, JSON.stringify(foreignRecord(process.ppid)));
    assert.throws(() => OwnerLock.acquire(file, { kind: 'daemon', onError: noop }), OwnerLockHeldError);

    const silent = new Date(Date.now() - 10 * 60_000).toISOString();
    await fs.writeFile(file, JSON.stringify(foreignRecord(process.ppid, silent)));
    const takeover = OwnerLock.acquire(file, { kind: 'daemon', onError: noop });
    assert.equal(readOwnerLock(file).lockId, takeover.current.lockId);
    takeover.release();

    await fs.writeFile(file, JSON.stringify(foreignRecord(await exitedPid())));
    const afterCrash = OwnerLock.acquire(file, { kind: 'dsh-embedded', onError: noop });
    // The same process may re-acquire (host hot reload); the older instance never deletes it.
    const reloaded = OwnerLock.acquire(file, { kind: 'dsh-embedded', onError: noop });
    afterCrash.release();
    assert.equal(readOwnerLock(file).lockId, reloaded.current.lockId);
    reloaded.release();
    await assert.rejects(fs.access(file));
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the DSH plugin stays out of state another process owns and points at it', async () => {
  const dir = await tempDir();
  const configFile = path.join(dir, 'config.json');
  await fs.writeFile(path.join(dir, 'owner.lock'), JSON.stringify(foreignRecord(process.ppid)));
  const host = fakeDshCtx();
  try {
    const service = apply(host.ctx, { configFile });
    assert.equal(service, undefined);
    const paths = host.routes.map((route) => route.path).sort();
    assert.deepEqual(paths, ['/agent-mesh', '/agent-mesh/', '/agent-mesh/api']);
    await assert.rejects(fs.access(path.join(dir, 'bindings.json')), 'no state file was written');
  } finally {
    await host.dispose();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the plugin takes and releases the lock when nobody else owns the state', async () => {
  const dir = await tempDir();
  const configFile = path.join(dir, 'config.json');
  const host = fakeDshCtx();
  try {
    const service = apply(host.ctx, { configFile });
    assert.ok(service);
    assert.equal(readOwnerLock(path.join(dir, 'owner.lock')).kind, 'dsh-embedded');
    await host.dispose();
    await assert.rejects(fs.access(path.join(dir, 'owner.lock')));
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the standalone host serves the panel API only to admitted callers and publishes the external entry', async () => {
  const dir = await tempDir();
  const configFile = path.join(dir, 'config.json');
  const host = await startMeshHost({ configFile, port: 0 });
  let firstToken;
  try {
    const record = readOwnerLock(host.lockFile);
    firstToken = record.apiToken;
    assert.equal(record.kind, 'daemon');
    assert.equal(`${record.apiUrl}/agent-mesh/`, host.panelUrl);
    assert.ok(host.externalEntry, 'external entry published');
    const discovery = JSON.parse(await fs.readFile(host.externalEntry, 'utf8'));
    assert.match(discovery.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);

    const api = `${record.apiUrl}/agent-mesh/api/state`;
    assert.equal((await fetch(api)).status, 401);
    assert.equal((await fetch(`${record.apiUrl}/agent-mesh/login?token=wrong`, { redirect: 'manual' })).status, 401);
    const login = await fetch(host.loginUrl, { redirect: 'manual' });
    assert.equal(login.status, 302);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    assert.equal((await fetch(api, { headers: { cookie } })).status, 200);
    assert.equal((await fetch(api, { headers: { authorization: `Bearer ${record.apiToken}` } })).status, 200);
    assert.match(login.headers.get('set-cookie'), /Max-Age=\d+/, 'the login survives browser restarts');
    const signIn = await fetch(host.panelUrl);
    assert.equal(signIn.status, 401, 'an unsigned browser gets a sign-in page, not a broken panel');
    assert.match(signIn.headers.get('content-type'), /text\/html/);
    assert.match(await signIn.text(), /agent-mesh-host open/);
    const panel = await fetch(host.panelUrl, { headers: { cookie } });
    assert.equal(panel.status, 200);
    assert.match(await panel.text(), /\/agent-mesh\/standalone\.js/, 'the host serves the visual panel, not the diagnostics page');
    const bundle = await fetch(`${record.apiUrl}/agent-mesh/standalone.js`);
    assert.equal(bundle.status, 200);
    assert.match(bundle.headers.get('content-type'), /javascript/);
    const diag = await fetch(`${record.apiUrl}/agent-mesh/diag`);
    assert.equal(diag.status, 200);
    assert.match(await diag.text(), /check-all-btn/, 'the diagnostics page moved to /agent-mesh/diag');
    assert.equal((await fetch(`${record.apiUrl}/agent-mesh/app.js`)).status, 200, 'static assets need no sign-in');

    const infoUrl = `${record.apiUrl}/agent-mesh/api/host`;
    assert.equal((await fetch(infoUrl)).status, 401);
    const info = await (await fetch(infoUrl, { headers: { cookie } })).json();
    assert.equal(info.kind, 'standalone');
    assert.equal(info.pid, process.pid);
    assert.equal(info.panelUrl, host.panelUrl);
    assert.equal(info.externalEntryFile, host.externalEntry);
    assert.equal(info.externalCallerCeiling, 'read_only');
    assert.match(info.bridgeCommand, /^node ".*cli-mcp-bridge\.js"$/);

    // The ceiling switch follows at runtime: off withdraws the entry, back on republishes it.
    await host.service.updateSettings({ externalCallerCeiling: 'off' });
    await waitForFile(host.externalEntry, false);
    assert.equal((await (await fetch(infoUrl, { headers: { cookie } })).json()).externalEntryFile, null);
    await host.service.updateSettings({ externalCallerCeiling: 'workspace_full' });
    await waitForFile(host.externalEntry, true);
  } finally {
    await host.stop();
  }
  await assert.rejects(fs.access(host.lockFile), 'stop releases the lock');
  await assert.rejects(fs.access(host.externalEntry), 'stop removes the external entry');

  // Same token after a restart (bookmarks stay signed in); a taken port falls back when allowed.
  const blocker = (await import('node:http')).createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const taken = blocker.address().port;
  const warnings = [];
  const again = await startMeshHost({ configFile, port: taken, portFallback: true, log: (_level, ...parts) => warnings.push(parts.join(' ')) });
  try {
    assert.equal(readOwnerLock(again.lockFile).apiToken, firstToken, 'the host token persists');
    assert.notEqual(new URL(again.panelUrl).port, String(taken));
    assert.ok(warnings.some((w) => w.includes(`port ${taken} is in use`)));
  } finally {
    await again.stop();
  }
  await assert.rejects(startMeshHost({ configFile, port: taken }), /EADDRINUSE/, 'an explicit port does not fall back');
  blocker.close();
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function waitForFile(file, present) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const exists = await fs.access(file).then(() => true, () => false);
    if (exists === present) return;
    assert.ok(Date.now() < deadline, `${file} should ${present ? 'appear' : 'disappear'}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test('a running agent-mesh-host process keeps DSH out until it dies, then DSH takes over', async () => {
  const dir = await tempDir();
  const configFile = path.join(dir, 'config.json');
  const child = spawn(process.execPath, [hostCli, '--config', configFile, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    let out = '';
    await new Promise((resolve, reject) => {
      child.stdout.on('data', (chunk) => {
        out += chunk;
        if (out.includes('Press Ctrl+C')) resolve();
      });
      child.once('exit', (code) => reject(new Error(`host exited early (${code})`)));
    });
    assert.match(out, /panel login: +http:\/\/127\.0\.0\.1:\d+\/agent-mesh\/login\?token=[0-9a-f]{48}/);

    const second = spawn(process.execPath, [hostCli, '--config', configFile], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    second.stderr.on('data', (chunk) => {
      err += chunk;
    });
    const code = await new Promise((resolve) => second.once('exit', resolve));
    assert.equal(code, 3, 'a second host refuses to start');
    assert.match(err, /owned by daemon/);

    const blocked = fakeDshCtx();
    assert.equal(apply(blocked.ctx, { configFile }), undefined);
    await blocked.dispose();

    child.kill();
    await new Promise((resolve) => child.once('exit', resolve));
    const owner = fakeDshCtx();
    assert.ok(apply(owner.ctx, { configFile }), 'the lock of a dead host is taken over');
    await owner.dispose();
  } finally {
    if (child.exitCode === null) child.kill();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [hostCli, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.once('exit', (code) => resolve({ code, out }));
  });
}

test('a console-less host logs to a file and stops gracefully through `agent-mesh-host stop`', async () => {
  const dir = await tempDir();
  const configFile = path.join(dir, 'config.json');
  const logFile = path.join(dir, 'logs', 'mesh-host.log');
  const host = spawn(process.execPath, [hostCli, 'start', '--config', configFile, '--log', logFile], { stdio: 'ignore' });
  const exited = new Promise((resolve) => host.once('exit', resolve));
  try {
    const deadline = Date.now() + 15_000;
    let log = '';
    while (!log.includes('Agent Mesh host ready')) {
      assert.ok(Date.now() < deadline, `host never became ready: ${log}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
      log = await fs.readFile(logFile, 'utf8').catch(() => '');
    }
    assert.match(log, /panel login: +http:\/\/127\.0\.0\.1:\d+\/agent-mesh\/login\?token=/);

    const running = await runCli(['status', '--config', configFile]);
    assert.equal(running.code, 0);
    assert.match(running.out, new RegExp(`pid ${host.pid}`));

    const stopped = await runCli(['stop', '--config', configFile]);
    assert.equal(stopped.code, 0, stopped.out);
    assert.equal(await exited, 0, 'the host exits cleanly on its own');
    assert.equal(readOwnerLock(path.join(dir, 'owner.lock')), null, 'the lock is released');
    await assert.rejects(fs.access(path.join(dir, 'external-gateway.json')), 'the external entry is withdrawn');
    assert.match(await fs.readFile(logFile, 'utf8'), /Agent Mesh host stopped\./);

    assert.equal((await runCli(['status', '--config', configFile])).code, 1);
    assert.equal((await runCli(['stop', '--config', configFile])).code, 1);
    assert.equal((await runCli(['stop', '--log', logFile])).code, 2, '--log is for start only');
  } finally {
    if (host.exitCode === null) host.kill();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
