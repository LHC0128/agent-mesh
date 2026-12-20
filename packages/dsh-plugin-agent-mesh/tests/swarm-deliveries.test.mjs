// A delivery whose checks outlast the tool call: the call is answered, the checks run once, and
// nobody hears that the member finished before they passed. Fake agents and small Node scripts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { waitFor } from '../../../tools/test-support/wait.mjs';
import { createHarness, readLog, waitForDelivery } from './support/external-harness.mjs';

const exec = promisify(execFile);

// Every run leaves its pid, then ends as soon as the test says how.
const CHECK = `import fs from 'node:fs';
const dir = process.argv[2];
fs.appendFileSync(dir + '/runs', process.pid + '\\n');
setInterval(() => {
  if (!fs.existsSync(dir + '/verdict')) return;
  const verdict = fs.readFileSync(dir + '/verdict', 'utf8');
  if (!verdict) return;
  console.log('verdict: ' + verdict);
  process.exit(verdict === 'pass' ? 0 : 3);
}, 20);
`;

async function createProject() {
  const harness = await createHarness({ verifyWaitMs: 50 });
  const { project, root, service } = harness;
  const control = path.join(root, 'control');
  await fs.mkdir(control);
  const git = (...args) => exec('git', args, { cwd: project, windowsHide: true });
  await git('init', '-b', 'main');
  await git('config', 'user.name', 'Delivery Test');
  await git('config', 'user.email', 'delivery@agent-mesh.local');
  await fs.writeFile(path.join(project, 'check.mjs'), CHECK);
  await git('add', '-A');
  await git('commit', '-m', 'init');
  await service.updateSettings({
    externalCallerCeiling: 'workspace_full',
    verifyCommands: { [project]: [`"${process.execPath}" check.mjs "${control.replace(/\\/g, '/')}"`] },
  });
  const runs = async () => (await fs.readFile(path.join(control, 'runs'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map(Number);
  const prompts = async () => (await readLog(harness.logDir)).filter((record) => record.type === 'prompt').map((record) => record.text);
  const state = () => harness.swarm.detail(harness.swarm.list()[0].swarm.id).members.find((member) => member.name === 'builder')?.state;
  return { ...harness, runs, prompts, state, verdict: (text) => fs.writeFile(path.join(control, 'verdict'), text) };
}

const post = (key, extra = {}) =>
  `SWARM_CALL@builder:swarm_post:${JSON.stringify({ idempotency_key: key, kind: 'result', body: `done-${key}`, mentions: ['coordinator'], ...extra })}`;

async function spawnBuilder(harness, brief) {
  const client = await harness.client();
  const spawned = await client.call('swarm_spawn', {
    idempotency_key: 'spawn', name: 'builder', brief, adapter_id: 'worker', permission: 'workspace_full',
  });
  assert.equal(spawned.isError, false, spawned.text);
  await waitFor(async () => (await harness.runs()).length > 0, { label: 'start of the checks' });
  return client;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('a retried delivery is checked once, and nobody hears of it before the checks passed', async () => {
  const harness = await createProject();
  try {
    const client = await spawnBuilder(harness, `${post('a')}\n${post('a')}`);
    const waited = await client.call('swarm_wait', { timeout_seconds: 1 });
    assert.equal(waited.json.status, 'timeout', 'running checks count as work in flight');
    assert.equal(harness.state(), 'working');
    await harness.verdict('pass');
    const [delivered, ...more] = await waitForDelivery(client, 'builder');
    assert.match(delivered, /^done-a\s+<host_gate_evidence status="passed"/);
    assert.deepEqual(more, []);
    assert.equal((await harness.runs()).length, 1);
    await harness.swarm.idle();
    assert.equal((await harness.prompts()).length, 1, 'a passed delivery costs the member no further turn');
    assert.equal(harness.state(), 'waiting');
  } finally {
    await harness.dispose();
  }
});

test('checks that fail after the call was answered wake only the member, with the output', async () => {
  const harness = await createProject();
  try {
    await spawnBuilder(harness, post('a'));
    await harness.verdict('broken build');
    const prompts = await waitFor(async () => {
      const seen = await harness.prompts();
      return seen.length > 1 ? seen : null;
    }, { label: 'the turn that repairs it' });
    assert.match(prompts[1], /verification gate blocked result[\s\S]*verdict: broken build/);
    assert.doesNotMatch(prompts[1], /previous turn was cancelled/, 'the finished turn was not interrupted');
  } finally {
    await harness.dispose();
  }
});

test('a post the board refuses after its checks comes back to the member', async () => {
  const harness = await createProject();
  try {
    const client = await spawnBuilder(harness, post('a', { mentions: ['nobody'] }));
    await harness.verdict('pass');
    const prompts = await waitFor(async () => {
      const seen = await harness.prompts();
      return seen.length > 1 ? seen : null;
    }, { label: 'the turn that corrects it' });
    assert.match(prompts[1], /Your post was not delivered after its checks: .*nobody/);
    await harness.swarm.idle();
    const board = await client.call('swarm_read_board', {});
    const relays = board.json.filter((message) => /ended its turn without posting/.test(message.body));
    assert.equal(relays.length, 1, 'only the last turn, which delivered nothing, is relayed');
  } finally {
    await harness.dispose();
  }
});

test('a pause does not wait for running checks, and retiring the member ends them', async () => {
  const harness = await createProject();
  try {
    const client = await spawnBuilder(harness, post('a'));
    const swarmId = harness.swarm.list()[0].swarm.id;
    const paused = await harness.swarm.pauseMember(swarmId, 'builder');
    assert.equal(paused.member.state, 'stopped');
    const [pid] = await harness.runs();
    assert.equal(alive(pid), true, 'the checks go on');
    const retired = await client.call('swarm_retire', { name: 'builder' });
    assert.equal(retired.isError, false, retired.text);
    await waitFor(() => !alive(pid), { label: 'end of the checks' });
    await harness.swarm.idle();
    const board = await client.call('swarm_read_board', {});
    assert.deepEqual(board.json.map((message) => message.kind), ['brief'], 'stopped checks deliver and blame nothing');
  } finally {
    await harness.dispose();
  }
});
