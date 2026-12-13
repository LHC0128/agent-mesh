#!/usr/bin/env node
/**
 * Verification harness for the Agent Mesh DSH plugin.
 *
 * Starts a throwaway DSH web host with the workspace plugin linked in, keeps all plugin
 * settings and swarm state inside the run directory, and collects evidence next to the logs.
 * Every instance is addressed by the PID recorded in its run.json; cleanup never matches by name.
 *
 * Run `node verify.mjs` with no arguments for usage.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(SKILL_DIR, '..', '..', '..');
const STATE = path.join(REPO, '.tmp', 'verify-agent-mesh');
const RUNS = path.join(STATE, 'runs');
const DSH_HOME = path.join(STATE, 'dsh-home');
const PROFILE = 'agent-mesh';
const PLUGIN_NAME = '@agent-mesh/dsh-plugin-agent-mesh';
const PLUGIN_DIR = path.join(REPO, 'packages', 'dsh-plugin-agent-mesh');
const DSH_ROOT = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DeepSeek Harness');
const DSH_EXE = path.join(DSH_ROOT, 'DeepSeek Harness.exe');
const DSH_CLI = path.join(DSH_ROOT, 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
const IS_WINDOWS = process.platform === 'win32';

class UserError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(message) {
  console.log(message);
}

function fail(message) {
  throw new UserError(message);
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function readTail(file, max = 2000) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.length > max ? text.slice(-max) : text;
  } catch {
    return '';
  }
}

function newestMtime(dir) {
  if (!fs.existsSync(dir)) return 0;
  let newest = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        newest = Math.max(newest, fs.statSync(full).mtimeMs);
      }
    }
  }
  return newest;
}

function mtimeOf(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function tcpListening(port, timeoutMs = 700) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, '127.0.0.1');
  });
}

function processCommandLine(pid) {
  const result = spawnSync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "(Get-CimInstance Win32_Process -Filter 'ProcessId=" + pid + "').CommandLine"],
    { encoding: 'utf8', windowsHide: true },
  );
  return result.status === 0 ? (result.stdout ?? '').trim() : '';
}

function listenerPid(port) {
  const result = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0 || !result.stdout) return null;
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/);
    if (match && Number(match[1]) === port) return Number(match[2]);
  }
  return null;
}

function dshEnv() {
  return { ...process.env, DSH_HOME, ELECTRON_RUN_AS_NODE: '1' };
}

function assertToolchain() {
  if (!IS_WINDOWS) fail('This skill is written for the Windows DSH install (taskkill/netstat/ego-browser.exe).');
  if (!fs.existsSync(DSH_EXE)) fail('DeepSeek Harness.exe not found at ' + DSH_EXE + ' (set LOCALAPPDATA).');
  // DSH_CLI lives inside app.asar, which plain Node cannot stat; the Electron host reads it.
}

function runDsh(args, timeout = 180000) {
  const result = spawnSync(DSH_EXE, ['--expose-internals', DSH_CLI, ...args], {
    env: dshEnv(),
    cwd: REPO,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
  });
  if (result.error) fail('failed to spawn dsh: ' + result.error.message);
  if (result.status !== 0) {
    fail('dsh ' + args.join(' ') + ' exited ' + result.status + ': ' + readTailText(result.stderr || result.stdout));
  }
  return result.stdout ?? '';
}

function readTailText(text, max = 1200) {
  const value = String(text ?? '').trim();
  return value.length > max ? value.slice(-max) : value;
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value.startsWith('--')) {
      const key = value.slice(2);
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        index += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(value);
    }
  }
  return { positional, flags };
}

function listRuns() {
  if (!fs.existsSync(RUNS)) return [];
  return fs
    .readdirSync(RUNS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const dir = path.join(RUNS, entry.name);
      const run = readJson(path.join(dir, 'run.json'), null);
      return { name: entry.name, dir, run };
    })
    .filter((entry) => entry.run)
    .sort((left, right) => (left.name < right.name ? 1 : -1));
}

function latestRun(options = {}) {
  const runs = listRuns();
  const open = runs.filter((entry) => !entry.run.closedAt);
  const pool = options.openOnly === false ? runs : open.length > 0 ? open : runs;
  const found = pool[0];
  if (!found) fail('no verification run found; start one with `verify.mjs up`.');
  return found;
}

function resolveRun(flags) {
  const selector = typeof flags.run === 'string' ? flags.run : null;
  if (!selector) return latestRun();
  const direct = path.isAbsolute(selector) ? selector : path.join(RUNS, selector);
  const dir = fs.existsSync(direct) ? direct : path.join(RUNS, selector);
  const run = readJson(path.join(dir, 'run.json'), null);
  if (!run) fail('no run.json under ' + dir);
  return { name: path.basename(dir), dir, run };
}

async function prepare() {
  assertToolchain();
  fs.mkdirSync(STATE, { recursive: true });
  const profilePkg = path.join(DSH_HOME, 'profiles', PROFILE, 'package.json');
  if (!fs.existsSync(profilePkg)) {
    log('prepare: copying the web profile template into ' + DSH_HOME);
    runDsh([PROFILE, '--from-default-profile', 'web', '--dump-config']);
  }
  if (!fs.existsSync(profilePkg)) fail('profile creation did not produce ' + profilePkg);
  let pkg = readJson(profilePkg, {});
  const bundles = pkg?.dsh?.profile?.bundles ?? [];
  const linked = Boolean(pkg?.dependencies?.[PLUGIN_NAME]);
  if (!linked || !bundles.includes(PLUGIN_NAME)) {
    const spec = 'link:' + PLUGIN_DIR.split(path.sep).join('/');
    log('prepare: linking ' + PLUGIN_NAME + ' into the scratch profile');
    runDsh(['plugin', '--profile', PROFILE, 'add', spec]);
    pkg = readJson(profilePkg, {});
  }
  const ready = Boolean(pkg?.dependencies?.[PLUGIN_NAME]) && (pkg?.dsh?.profile?.bundles ?? []).includes(PLUGIN_NAME);
  if (!ready) fail('scratch profile still does not link ' + PLUGIN_NAME + '; inspect ' + profilePkg);
  log('prepare: ready (DSH_HOME=' + DSH_HOME + ')');
}

function artifactProblems() {
  const problems = [];
  const packagesDir = path.join(REPO, 'packages');
  for (const name of fs.readdirSync(packagesDir)) {
    const dir = path.join(packagesDir, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    const src = path.join(dir, 'src');
    const dist = path.join(dir, 'dist');
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    if (!fs.existsSync(dist)) {
      problems.push(name + ': dist is missing');
      continue;
    }
    if (newestMtime(src) > mtimeOf(path.join(dist, 'index.js'))) {
      problems.push(name + ': src is newer than dist');
    }
  }
  const client = path.join(PLUGIN_DIR, 'ui', 'client.js');
  if (!fs.existsSync(client)) {
    problems.push('dsh-plugin-agent-mesh: ui/client.js is missing');
  } else if (newestMtime(path.join(PLUGIN_DIR, 'ui', 'src')) > mtimeOf(client)) {
    problems.push('dsh-plugin-agent-mesh: ui/client.js is older than ui/src');
  }
  return problems;
}

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function safeLabel(value) {
  const label = String(value ?? 'run')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return label || 'run';
}

async function login(origin, token) {
  const url = origin + '/?token=' + encodeURIComponent(token);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      const cookies = response.headers.getSetCookie?.() ?? [];
      const cookie = cookies.map((value) => value.split(';')[0]).join('; ');
      if (response.status === 303 && cookie) return cookie;
    } catch {
      // server socket may not accept yet; retry until the deadline
    }
    await sleep(250);
  }
  fail('token login did not issue an auth cookie; inspect server.log');
}

async function waitForUrl(logPath, pid, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (!isAlive(pid)) {
      fail('instance exited before it was ready:\n' + readTail(path.join(path.dirname(logPath), 'server.err.log')));
    }
    const text = readTail(logPath, 20000);
    const match = text.match(/dsh web:\s+(http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\S+))/);
    if (match) {
      return { origin: 'http://127.0.0.1:' + match[2], port: Number(match[2]), token: match[3] };
    }
    if (Date.now() > deadline) fail('timed out waiting for `dsh web:` in ' + logPath);
    await sleep(250);
  }
}

async function api(run, requestPath, init = {}) {
  const response = await fetch(run.origin + requestPath, {
    ...init,
    headers: { ...(init.headers ?? {}), cookie: run.cookie },
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { response, text, json };
}

async function up(flags) {
  await prepare();
  const problems = artifactProblems();
  if (problems.length > 0) {
    fail('artifacts are stale or missing:\n- ' + problems.join('\n- ') + '\nrun `pnpm run build` and `pnpm run build:ui`, then retry.');
  }
  const existing = listRuns().find((entry) => !entry.run.closedAt);
  if (existing) {
    if (isAlive(existing.run.pid)) {
      fail('run ' + existing.name + ' is still open (pid ' + existing.run.pid + '); run `verify.mjs down --run ' + existing.name + '` first.');
    }
    existing.run.closedAt = new Date().toISOString();
    existing.run.cleanup = 'process was already gone';
    writeJson(path.join(existing.dir, 'run.json'), existing.run);
  }
  const id = stamp() + '-' + safeLabel(flags.label);
  const runDir = path.join(RUNS, id);
  fs.mkdirSync(path.join(runDir, 'state'), { recursive: true });
  const overlayPath = path.join(runDir, 'overlay.yml');
  const configFile = path.join(runDir, 'state', 'config.json');
  const swarmDir = path.join(runDir, 'state', 'swarms');
  const yamlPath = (value) => '"' + value.split(path.sep).join('/') + '"';
  fs.writeFileSync(
    overlayPath,
    [
      '# Generated by verify.mjs: keep plugin settings/swarms inside this run directory.',
      '- id: agent-mesh',
      '  config:',
      '    configFile: ' + yamlPath(configFile),
      '    swarmDir: ' + yamlPath(swarmDir),
      '',
    ].join('\n'),
    'utf8',
  );
  const serverLog = path.join(runDir, 'server.log');
  const serverErrLog = path.join(runDir, 'server.err.log');
  const outFd = fs.openSync(serverLog, 'w');
  const errFd = fs.openSync(serverErrLog, 'w');
  const child = spawn(
    DSH_EXE,
    [
      '--expose-internals',
      DSH_CLI,
      '--profile',
      PROFILE,
      '--patch',
      overlayPath,
      '--no-open',
      '--port',
      '0',
      '--host',
      '127.0.0.1',
    ],
    {
      cwd: REPO,
      env: dshEnv(),
      detached: true,
      windowsHide: true,
      stdio: ['ignore', outFd, errFd],
    },
  );
  child.unref();
  fs.closeSync(outFd);
  fs.closeSync(errFd);
  const pid = child.pid;
  let ready;
  try {
    ready = await waitForUrl(serverLog, pid);
    const cookie = await login(ready.origin, ready.token);
    const baseline = await api({ ...ready, cookie }, '/agent-mesh/api/state?lite=1');
    if (baseline.response.status !== 200) {
      fail('state endpoint returned ' + baseline.response.status + ' right after login');
    }
    const run = {
      id,
      startedAt: new Date().toISOString(),
      pid,
      port: ready.port,
      origin: ready.origin,
      token: ready.token,
      cookie,
      profile: PROFILE,
      dshHome: DSH_HOME,
      overlay: overlayPath,
      configFile,
      swarmDir,
      pluginDir: PLUGIN_DIR,
      serverLog,
      serverErrLog,
      runDir,
    };
    const runJsonPath = path.join(runDir, 'run.json');
    writeJson(runJsonPath, run);
    fs.writeFileSync(path.join(runDir, 'state.json'), baseline.text, 'utf8');
    log('');
    log('ready  ' + ready.origin);
    log('run    ' + runDir);
    log('pid    ' + pid);
    log('next   node .agents/skills/verify-agent-mesh/scripts/verify.mjs doctor');
    log('       node .agents/skills/verify-agent-mesh/scripts/verify.mjs ui');
    log('       node .agents/skills/verify-agent-mesh/scripts/verify.mjs down');
  } catch (error) {
    if (isAlive(pid)) {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    }
    throw error;
  }
}

async function doctor(flags) {
  const { dir, run } = resolveRun(flags);
  const checks = [];
  const add = (name, pass, detail, fix) => checks.push({ name, pass, detail, ...(fix ? { fix } : {}) });
  add('process', isAlive(run.pid), isAlive(run.pid) ? 'pid ' + run.pid + ' is alive' : 'pid ' + run.pid + ' is gone', 'start a new run with `verify.mjs up`');
  const owner = listenerPid(run.port);
  if (owner === run.pid) {
    add('listener', true, 'port ' + run.port + ' is owned by pid ' + run.pid);
  } else if (owner === null) {
    const open = await tcpListening(run.port);
    add('listener', open, open ? 'port ' + run.port + ' accepts connections (owner not parsed)' : 'nothing listens on port ' + run.port, 'restart with `verify.mjs down` then `up`');
  } else {
    add('listener', false, 'port ' + run.port + ' is owned by pid ' + owner + ', not ' + run.pid, 'another instance owns this port; do not drive it');
  }
  let state = null;
  try {
    const result = await api(run, '/agent-mesh/api/state?lite=1');
    state = result.json;
    add('state', result.response.status === 200, 'GET /agent-mesh/api/state?lite=1 -> ' + result.response.status);
  } catch (error) {
    add('state', false, 'request failed: ' + error.message);
  }
  if (state) {
    add('build', state.build?.status === 'current', 'build.status=' + String(state.build?.status), 'run `pnpm run build && pnpm run build:ui`, then `down` and `up`');
    const settings = state.settings ?? {};
    const fresh = settings.defaultPermissionPolicy === 'ask_user' && Object.keys(settings.adapters ?? {}).length === 0;
    add('isolation', fresh, fresh ? 'plugin state is the fresh run-local overlay' : 'plugin settings came from outside this run (overlay missing?)', 'check overlay.yml in the run dir; never drive an instance with shared user state');
  }
  try {
    const page = await api(run, '/agent-mesh/');
    const ok = page.response.status === 200 && page.text.includes('Agent Mesh 诊断页');
    add('diagnostics-page', ok, 'GET /agent-mesh/ -> ' + page.response.status);
  } catch (error) {
    add('diagnostics-page', false, 'request failed: ' + error.message);
  }
  const uiArtifact = path.join(PLUGIN_DIR, 'ui', 'client.js');
  const uiFresh = mtimeOf(uiArtifact) >= newestMtime(path.join(PLUGIN_DIR, 'ui', 'src'));
  add('client-artifact', uiFresh, uiFresh ? 'ui/client.js is not older than ui/src' : 'ui/client.js is older than ui/src', 'run `pnpm run build:ui`, then `down` and `up`');
  if (state) {
    const found = (state.adapters ?? []).filter((adapter) => adapter.found);
    add('adapters', found.length > 0, found.length + ' adapter(s) found: ' + (found.map((adapter) => adapter.id).join(', ') || 'none'), 'install at least the DSH CLI, then re-probe');
  }
  const failed = checks.filter((check) => !check.pass);
  writeJson(path.join(dir, 'doctor.json'), { at: new Date().toISOString(), runId: run.id, pass: failed.length === 0, checks });
  log('doctor ' + run.id + ' (' + dir + ')');
  for (const check of checks) {
    log((check.pass ? 'PASS  ' : 'FAIL  ') + check.name.padEnd(17) + check.detail);
    if (!check.pass && check.fix) log('      fix: ' + check.fix);
  }
  if (failed.length > 0) {
    process.exitCode = 1;
    log('');
    log(failed.length + ' check(s) failed');
  } else {
    log('');
    log('all checks passed');
  }
}

async function http(flags, positional) {
  const method = (positional[1] ?? '').toUpperCase();
  const requestPath = positional[2];
  if (!method || !requestPath) fail('usage: verify.mjs http METHOD PATH [--out file] [--body json]');
  const { dir, run } = resolveRun(flags);
  const init = { method };
  if (typeof flags.body === 'string') {
    init.body = flags.body;
    init.headers = { 'content-type': 'application/json' };
  }
  const result = await api(run, requestPath, init);
  log(result.response.status + ' ' + method + ' ' + requestPath);
  if (typeof flags.out === 'string') {
    const target = path.isAbsolute(flags.out) ? flags.out : path.join(dir, flags.out);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, result.text, 'utf8');
    log('saved ' + target + ' (' + Buffer.byteLength(result.text) + ' bytes)');
  } else {
    log(result.json ? JSON.stringify(result.json, null, 2) : result.text);
  }
  if (result.response.status >= 400 && flags['allow-error'] !== true) process.exitCode = 1;
}

async function probe(flags, positional) {
  const adapterId = positional[1];
  if (!adapterId) fail('usage: verify.mjs probe <adapterId> [--cwd path] [--out file]');
  const { dir, run } = resolveRun(flags);
  const cwd = typeof flags.cwd === 'string' ? path.resolve(flags.cwd) : REPO;
  const result = await api(run, '/agent-mesh/api/adapters/' + encodeURIComponent(adapterId) + '/probe', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cwd }),
  });
  const target = path.join(dir, 'probe-' + safeLabel(adapterId) + '.json');
  fs.writeFileSync(target, result.text, 'utf8');
  const report = result.json ?? {};
  log('probe ' + adapterId + ' -> ' + result.response.status + ' ok=' + String(report.ok) + ' ' + (report.durationMs ?? '?') + 'ms');
  log('saved ' + target);
  if (report.ok) {
    log(JSON.stringify({ protocolVersion: report.protocolVersion, agentInfo: report.agentInfo, sessionId: report.sessionId, stderrTail: readTailText(report.stderrTail, 400) }, null, 2));
  } else {
    log(JSON.stringify({ error: report.error ?? report.stderrTail ?? result.text }, null, 2));
    process.exitCode = 1;
  }
}

async function down(flags) {
  const { dir, run } = resolveRun(flags);
  if (run.closedAt && !isAlive(run.pid)) {
    log('run ' + run.id + ' is already closed');
    return;
  }
  if (isAlive(run.pid)) {
    const commandLine = processCommandLine(run.pid);
    if (!commandLine.includes('dsh-desktop-host')) {
      fail('pid ' + run.pid + ' does not look like the DSH host we started; refusing to kill it. Inspect the process and the port before retrying.');
    }
    const result = spawnSync('taskkill', ['/PID', String(run.pid), '/T', '/F'], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) log('taskkill: ' + readTailText(result.stderr || result.stdout, 400));
    for (let attempt = 0; attempt < 60 && isAlive(run.pid); attempt += 1) await sleep(250);
    if (isAlive(run.pid)) fail('pid ' + run.pid + ' survived taskkill; inspect it before doing anything else');
  }
  run.closedAt = run.closedAt ?? new Date().toISOString();
  run.cleanup = 'process tree killed by pid; checking port';
  writeJson(path.join(dir, 'run.json'), run);
  // Windows can accept one last connection while the listener is torn down; poll instead of
  // treating the first successful connect as a second owner.
  let listening = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    listening = await tcpListening(run.port);
    if (!listening) break;
    const owner = listenerPid(run.port);
    if (owner !== null && owner !== run.pid) {
      run.cleanup = 'port ' + run.port + ' is owned by pid ' + owner + ' after our process exited';
      writeJson(path.join(dir, 'run.json'), run);
      fail('port ' + run.port + ' is owned by pid ' + owner + ', not the run we started; refusing to touch it');
    }
    await sleep(250);
  }
  if (listening) {
    run.cleanup = 'port ' + run.port + ' still accepts connections after pid ' + run.pid + ' exited';
    writeJson(path.join(dir, 'run.json'), run);
    fail(run.cleanup);
  }
  run.cleanup = 'process tree killed by pid; port verified free; evidence kept';
  writeJson(path.join(dir, 'run.json'), run);
  log('closed ' + run.id + ' (pid ' + run.pid + '), port ' + run.port + ' free, evidence in ' + dir);
}

async function status() {
  const runs = listRuns();
  if (runs.length === 0) {
    log('no runs yet; start one with `verify.mjs up`');
    return;
  }
  for (const entry of runs) {
    const run = entry.run;
    const state = run.closedAt ? 'closed' : isAlive(run.pid) ? 'open' : 'dead';
    log(state.padEnd(7) + entry.name + '  pid=' + run.pid + '  ' + run.origin);
  }
}

async function ui() {
  const run = latestRun();
  if (!isAlive(run.run.pid)) fail('the latest run is not alive; start a new one with `verify.mjs up`.');
  const script = path.join(SKILL_DIR, 'scripts', 'ui-proof.mjs');
  const url = pathToFileURL(script).href;
  const result = spawnSync('ego-browser', ['nodejs', '-e', "await import('" + url + "')"], {
    stdio: 'inherit',
    windowsHide: true,
    cwd: REPO,
    env: process.env,
  });
  if (result.error) fail('ego-browser is not available on PATH: ' + result.error.message);
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}

async function reset(flags) {
  if (flags.yes !== true) fail('reset deletes the scratch DSH_HOME; re-run with `reset --yes`.');
  const open = listRuns().find((entry) => !entry.run.closedAt && isAlive(entry.run.pid));
  if (open) fail('run ' + open.name + ' is still open; run `verify.mjs down --run ' + open.name + '` first.');
  fs.rmSync(DSH_HOME, { recursive: true, force: true });
  log('removed ' + DSH_HOME + ' (run evidence kept under ' + RUNS + ')');
}

async function main() {
  const argv = process.argv.slice(2);
  const { positional, flags } = parseArgs(argv);
  const command = positional[0] ?? 'help';
  switch (command) {
    case 'prepare':
      await prepare();
      break;
    case 'up':
      await up(flags);
      break;
    case 'doctor':
      await doctor(flags);
      break;
    case 'http':
      await http(flags, positional);
      break;
    case 'probe':
      await probe(flags, positional);
      break;
    case 'ui':
      await ui();
      break;
    case 'down':
      await down(flags);
      break;
    case 'status':
      await status();
      break;
    case 'reset':
      await reset(flags);
      break;
    default:
      log('usage: node verify.mjs <prepare|up|doctor|http|probe|ui|down|status|reset> [options]');
      log('see .agents/skills/verify-agent-mesh/SKILL.md');
  }
}

main().catch((error) => {
  if (error instanceof UserError) {
    console.error('FAIL  ' + error.message);
  } else {
    console.error(error?.stack ?? String(error));
  }
  process.exitCode = 1;
});
