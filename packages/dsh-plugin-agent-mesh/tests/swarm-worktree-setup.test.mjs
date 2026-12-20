// Host-side preparation of a worker's new worktree: ignored files plus setup commands before the
// first turn. Fake agents and small Node scripts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { normalizeSettings } from '../dist/index.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';
import { createHarness, readLog, waitForDelivery } from './support/external-harness.mjs';

const exec = promisify(execFile);
const git = (cwd, ...args) => exec('git', args, { cwd, windowsHide: true });
const node = (script) => `"${process.execPath}" ${script}`;

async function createProject() {
  const harness = await createHarness();
  const { project } = harness;
  await git(project, 'init', '-b', 'main');
  await git(project, 'config', 'user.name', 'Setup Test');
  await git(project, 'config', 'user.email', 'setup@agent-mesh.local');
  const files = {
    '.gitignore': '.env\nlocal/\ninstalled.txt\nstarted.txt\n',
    'install.mjs': "import fs from 'node:fs';\nfs.writeFileSync('installed.txt', fs.readFileSync('.env', 'utf8'));\n",
    'broken.mjs': "console.log('registry unreachable');\nprocess.exit(7);\n",
    'hang.mjs': "import fs from 'node:fs';\nfs.writeFileSync('started.txt', String(process.pid));\nsetInterval(() => {}, 1000);\n",
  };
  for (const [name, text] of Object.entries(files)) await fs.writeFile(path.join(project, name), text);
  await git(project, 'add', '-A');
  await git(project, 'commit', '-m', 'init');
  await fs.writeFile(path.join(project, '.env'), 'TOKEN=local\n');
  await fs.mkdir(path.join(project, 'local'));
  await fs.writeFile(path.join(project, 'local', 'a.txt'), 'a');
  await fs.writeFile(path.join(project, 'notes.txt'), 'untracked');
  await harness.service.updateSettings({ externalCallerCeiling: 'workspace_full' });
  return harness;
}

function writer(name) {
  const reply = JSON.stringify({ idempotency_key: `r-${name}`, kind: 'result', body: `done-${name}`, mentions: ['coordinator'] });
  return {
    idempotency_key: `spawn-${name}`,
    name,
    brief: `SWARM_CALL@${name}:swarm_post:${reply}`,
    adapter_id: 'worker',
    permission: 'workspace_full',
    workspace_mode: 'worktree',
  };
}

async function promptsOf(harness) {
  return (await readLog(harness.logDir)).filter((record) => record.type === 'prompt').map((record) => record.text);
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('a new worktree gets its ignored files and commands before the first turn', async () => {
  const harness = await createProject();
  try {
    await harness.service.updateSettings({
      worktreeSetup: { [harness.project]: { files: ['.env', 'local/'], commands: [node('install.mjs')] } },
    });
    const client = await harness.client();
    const spawned = await client.call('swarm_spawn', writer('builder'));
    assert.equal(spawned.isError, false, spawned.text);
    assert.deepEqual(await waitForDelivery(client, 'builder'), ['done-builder']);

    const { worktreePath } = spawned.json;
    assert.equal(await fs.readFile(path.join(worktreePath, 'installed.txt'), 'utf8'), 'TOKEN=local\n');
    assert.equal(await fs.readFile(path.join(worktreePath, 'local', 'a.txt'), 'utf8'), 'a');
    assert.equal((await git(worktreePath, 'status', '--porcelain')).stdout, '', 'nothing the host added can be committed');
    const [first] = await promptsOf(harness);
    assert.match(first, /<worktree_setup status="done">[\s\S]*copied \.env; copied local\/; ran /);
    assert.doesNotMatch(first, /TOKEN/);

    const reader = await client.call('swarm_spawn', { ...writer('reader'), permission: 'read_only', workspace_mode: 'inherit' });
    assert.equal(reader.isError, false, reader.text);
    await waitForDelivery(client, 'reader');
    assert.doesNotMatch((await promptsOf(harness)).at(-1), /worktree_setup/, 'a shared directory is never prepared');
  } finally {
    await harness.dispose();
  }
});

test('a failed setup is reported to the worker and the panel, and the worker still starts', async () => {
  const harness = await createProject();
  const warnings = [];
  const stop = harness.swarm.subscribe((event) => event.type === 'swarm_warning' && warnings.push(event.message));
  try {
    await harness.service.updateSettings({
      worktreeSetup: {
        [harness.project]: { files: ['notes.txt', 'missing.env'], commands: [node('broken.mjs'), node('install.mjs')] },
      },
    });
    const client = await harness.client();
    const spawned = await client.call('swarm_spawn', writer('builder'));
    assert.deepEqual(await waitForDelivery(client, 'builder'), ['done-builder']);
    const [first] = await promptsOf(harness);
    assert.match(first, /<worktree_setup status="failed">/);
    assert.match(first, /notes\.txt: not copied, because Git does not ignore it/);
    assert.match(first, /missing\.env: not found/);
    assert.match(first, /broken\.mjs: exit code 7/);
    assert.match(first, /registry unreachable/);
    await assert.rejects(fs.access(path.join(spawned.json.worktreePath, 'installed.txt')), 'later commands are not run');
    await assert.rejects(fs.access(path.join(spawned.json.worktreePath, 'notes.txt')));
    assert.equal(warnings.filter((line) => /"builder" was not fully prepared/.test(line)).length, 1);
  } finally {
    stop();
    await harness.dispose();
  }
});

test('a spawn returns while the setup runs; retiring the worker or stopping the host ends the command', async () => {
  const harness = await createProject();
  let disposed = false;
  try {
    await harness.service.updateSettings({
      worktreeSetup: { [harness.project]: { files: [], commands: [node('hang.mjs')] } },
    });
    const client = await harness.client();
    const started = async (name) => {
      const spawned = await client.call('swarm_spawn', writer(name));
      assert.equal(spawned.isError, false, spawned.text);
      const marker = path.join(spawned.json.worktreePath, 'started.txt');
      return Number(await waitFor(() => fs.readFile(marker, 'utf8').catch(() => ''), { label: `${name} setup` }));
    };
    const first = await started('first');
    const waited = await client.call('swarm_wait', { timeout_seconds: 1 });
    assert.equal(waited.json.status, 'timeout', 'a running setup counts as work in flight');
    assert.deepEqual(await promptsOf(harness), [], 'no turn before the setup ended');

    const retired = await client.call('swarm_retire', { name: 'first' });
    assert.equal(retired.isError, false, retired.text);
    await waitFor(() => !alive(first), { label: 'end of the retired setup process' });

    const second = await started('second');
    disposed = true;
    await harness.dispose();
    await waitFor(() => !alive(second), { label: 'end of the setup process after the host stopped' });
  } finally {
    if (!disposed) await harness.dispose();
  }
});

test('an approved proposal starts its first turn after the setup', async () => {
  const harness = await createProject();
  try {
    await harness.service.updateSettings({
      worktreeSetup: { [harness.project]: { files: ['.env'], commands: [node('install.mjs')] } },
    });
    const client = await harness.client();
    await client.call('swarm_spawn', writer('opener'));
    await waitForDelivery(client, 'opener');
    const [{ swarmId }] = harness.swarm.list().map(({ swarm }) => ({ swarmId: swarm.id }));
    await harness.swarm.setAutonomyMode(swarmId, 'supervised');
    const proposed = await client.call('swarm_spawn', writer('builder'));
    assert.equal(proposed.json.proposed, true, proposed.text);
    const approved = await harness.swarm.approveProposals(swarmId, { mode: 'start' });
    assert.deepEqual(approved.failed, []);
    assert.deepEqual(await waitForDelivery(client, 'builder'), ['done-builder']);
    assert.match((await promptsOf(harness)).at(-1), /<worktree_setup status="done">/);
  } finally {
    await harness.dispose();
  }
});

test('worktreeSetup is validated on save and empty entries are dropped', async () => {
  const harness = await createProject();
  const { service, project } = harness;
  try {
    const entry = (files, commands = []) => ({ worktreeSetup: { [project]: { files, commands } } });
    for (const bad of [
      entry(['../secret']), entry(['a/../../b']), entry([path.join(project, '.env')]), entry(['.']), entry(['.git/config']),
      entry([''], []), entry([], ['a && b']), { worktreeSetup: { relative: { files: [], commands: [] } } },
      { worktreeSetup: { [project]: ['pnpm install'] } },
    ]) {
      await assert.rejects(() => service.updateSettings(bad), /worktreeSetup|把命令拆成/, JSON.stringify(bad));
    }
    await service.updateSettings(entry(['.env'], ['pnpm install']));
    await service.updateSettings({ maxActiveWorkers: 3 });
    assert.deepEqual(service.getSettings().worktreeSetup, { [project]: { files: ['.env'], commands: ['pnpm install'] } });
    await service.updateSettings(entry([]));
    assert.deepEqual(service.getSettings().worktreeSetup, {});
    assert.deepEqual(normalizeSettings({}).worktreeSetup, {}, 'a config written before the setting existed');
  } finally {
    await harness.dispose();
  }
});

test('a writing worker is isolated by default and the caller hears what it cannot see', async () => {
  const harness = await createProject();
  try {
    const client = await harness.client();
    const { workspace_mode: _omitted, ...byDefault } = writer('builder');
    const spawned = await client.call('swarm_spawn', byDefault);
    assert.equal(spawned.isError, false, spawned.text);
    assert.notEqual(path.resolve(spawned.json.worktreePath), path.resolve(harness.project));
    assert.match(spawned.json.projectNote, /does not have 1 uncommitted project path\(s\): notes\.txt\./);
    await waitForDelivery(client, 'builder');
    assert.match((await promptsOf(harness))[0], /commit your changes before the result and name branch and commit hash/);

    const { workspace_mode: _unset, ...reading } = writer('reader');
    const modes = [{ ...reading, permission: 'read_only' }, { ...writer('shared'), workspace_mode: 'inherit' }];
    for (const args of modes) {
      const shared = await client.call('swarm_spawn', args);
      assert.equal(shared.isError, false, shared.text);
      assert.ok(!shared.json.worktreePath, `${args.name} stays in the project directory`);
      assert.equal(shared.json.projectNote, undefined);
      await waitForDelivery(client, args.name);
    }
    await git(harness.project, 'add', '-A');
    await git(harness.project, 'commit', '-m', 'notes');
    const { workspace_mode: _none, ...clean } = writer('clean');
    const second = await client.call('swarm_spawn', clean);
    assert.ok(second.json.worktreePath);
    assert.equal(second.json.projectNote, undefined, 'nothing to warn about in a clean project');
    await waitForDelivery(client, 'clean');
  } finally {
    await harness.dispose();
  }
});

test('outside Git, or before the first commit, the default falls back to the project directory', async () => {
  const harness = await createHarness();
  try {
    await harness.service.updateSettings({ externalCallerCeiling: 'workspace_full' });
    const client = await harness.client();
    for (const name of ['plain', 'unborn']) {
      if (name === 'unborn') await git(harness.project, 'init', '-b', 'main');
      const { workspace_mode: _omitted, ...args } = writer(name);
      const spawned = await client.call('swarm_spawn', args);
      assert.equal(spawned.isError, false, spawned.text);
      assert.ok(!spawned.json.worktreePath);
      await waitForDelivery(client, name);
    }
    const explicit = await client.call('swarm_spawn', writer('explicit'));
    assert.equal(explicit.isError, true, 'an explicit worktree is never silently downgraded');
  } finally {
    await harness.dispose();
  }
});
