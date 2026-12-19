import assert from 'node:assert/strict';
import { spawn as spawnProcess } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { waitFor } from '../../../tools/test-support/wait.mjs';
import { waitCommand } from '../dist/swarm-external-watch.js';
import { createHarness, sleepyWorker } from './support/external-harness.mjs';

/** Runs the exact command line the coordinator was given, as its background shell would. */
function runShell(command, extra = '') {
  const env = { ...process.env };
  delete env.AGENT_MESH_MEMBER;
  const child = spawnProcess(`${command}${extra}`, { shell: true, windowsHide: true, env });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output: output.trim() })));
}

async function dispatch(client, args) {
  const spawned = await client.call('swarm_spawn', { wake: 'each', ...args });
  assert.equal(spawned.isError, false, spawned.text);
  assert.match(spawned.json.waitCommand, /cli-mcp-bridge\.js" wait swarm_[0-9a-f]{16} --max-seconds 3600/);
  return spawned.json.waitCommand;
}

const brief = (name, text) => ({ idempotency_key: `s-${name}`, name, brief: text, adapter_id: 'worker', permission: 'read_only' });

test('wait exits 0 for a result, says so in one line and consumes nothing', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    const command = await dispatch(client, sleepyWorker('w1', 1_500));
    const { token } = JSON.parse(await fs.readFile(harness.discoveryFile, 'utf8'));
    assert.ok(!command.includes(token));
    const first = await runShell(command);
    assert.deepEqual(first.code, 0, first.output);
    assert.match(first.output, /^swarm_[0-9a-f]{16}: new from w1\. Collect it with swarm_wait\.$/);
    assert.ok(!first.output.includes(token) && !first.output.includes('done-w1'), 'neither the token nor the body is printed');
    assert.equal((await runShell(command)).code, 0, 'still there for the next run');

    const waited = await client.call('swarm_wait', { timeout_seconds: 5 });
    assert.deepEqual(waited.json.deliveries.map((d) => [d.maybeSeen, d.messages.map((m) => m.body)]), [[undefined, ['done-w1']]]);
    // Handed out already: the next wait is about what comes next, here nothing.
    const after = await runShell(command);
    assert.equal(after.code, 0);
    assert.match(after.output, /nothing is running and nothing is uncollected \(w1 idle\)/);
  } finally {
    await harness.dispose();
  }
});

test('wait exits 3 for a blocker, 6 at the maximum time and 5 once the swarm is closed or asleep', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    const gate = path.join(harness.root, 'gate').replace(/\\/g, '/');
    const command = await dispatch(client, brief('slow', `WAIT_FILE@slow:${gate}`));
    const timedOut = await runShell(command.replace('3600', '1'));
    assert.equal(timedOut.code, 6, timedOut.output);
    assert.match(timedOut.output, /^Max time reached after 1s\. .*still working \(slow working\)/);

    const blocked = runShell(command);
    await dispatch(client, sleepyWorker('asker', 50, 'blocker'));
    const result = await blocked;
    assert.equal(result.code, 3, result.output);
    assert.match(result.output, /blocker from asker/);
    assert.equal((await client.call('swarm_wait', { timeout_seconds: 5 })).json.status, 'delivered');

    await fs.writeFile(gate, '');
    const swarmId = harness.swarm.listDetails()[0].swarm.id;
    await harness.swarm.idle(swarmId);
    await client.call('swarm_wait', { timeout_seconds: 5 });
    await client.call('swarm_status');
    await harness.swarm.hibernate(swarmId);
    const asleep = await runShell(command);
    assert.deepEqual([asleep.code, /is asleep/.test(asleep.output)], [5, true], asleep.output);

    await client.call('swarm_status');
    const closing = runShell(command);
    await harness.swarm.shutdown(swarmId);
    await closing;
    const closed = await runShell(command);
    assert.equal(closed.code, 5);
    assert.match(closed.output, /was closed in the Agent Mesh panel/);
  } finally {
    await harness.dispose();
  }
});

test('wait exits 7 when a worker could not do its task, also from a finished batch', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    const post = (name, fields) => brief(name, `SWARM_CALL@${name}:swarm_post:${JSON.stringify({
      idempotency_key: `r-${name}`, kind: 'result', mentions: ['coordinator'], ...fields,
    })}`);
    const command = await dispatch(client, post('good', { body: 'Three tests fail.', outcome: 'succeeded' }));
    assert.equal((await runShell(command)).code, 0, 'bad findings are still a finished task');
    const collected = await client.call('swarm_wait', { timeout_seconds: 5 });
    assert.equal(collected.json.deliveries[0].messages[0].outcome, 'succeeded');

    await dispatch(client, post('stuck', { body: 'No access to the registry.', outcome: 'failed' }));
    const failed = await runShell(command);
    assert.deepEqual([failed.code, /stuck could not finish the task/.test(failed.output)], [7, true], failed.output);
    assert.equal((await client.call('swarm_wait', { timeout_seconds: 5 })).json.deliveries[0].messages[0].outcome, 'failed');

    await client.call('swarm_spawn', { wake: 'all', ...post('quiet', { body: 'ok' }) });
    await client.call('swarm_spawn', { wake: 'all', ...post('lost', { body: 'no tools', outcome: 'failed' }) });
    const batch = await runShell(command);
    assert.deepEqual([batch.code, /: lost could not/.test(batch.output)], [7, true], batch.output);
  } finally {
    await harness.dispose();
  }
});

test('wait exits 4 for a pending approval, once per approval with --seen', async () => {
  const harness = await createHarness();
  try {
    await harness.service.updateSettings({ externalCallerCeiling: 'workspace_full', defaultPermissionPolicy: 'ask_user' });
    const client = await harness.client();
    const command = await dispatch(client, sleepyWorker('w1', 1));
    await waitFor(() => harness.swarm.listDetails()[0].board.length > 1, { label: 'first result' });
    await client.call('swarm_wait', { timeout_seconds: 5 });
    // The member's policy decides whether the user is asked; put one question in the queue directly.
    const session = harness.swarm.listDetails()[0].members.find((m) => m.name === 'w1').sessionId;
    let pending = [{ id: 'a1', sessionId: session, adapterId: 'worker', title: 'Run deploy.ps1', toolCall: {}, options: [], createdAt: '' }];
    let looks = 0;
    harness.service.listPendingApprovals = () => { looks += 1; return pending; };
    await client.call('swarm_post', {
      idempotency_key: 'p', kind: 'directive', mentions: ['w1'], body: `WAIT_FILE@w1:${path.join(harness.root, 'never').replace(/\\/g, '/')}`,
    });

    const asked = await runShell(command);
    assert.equal(asked.code, 4, asked.output);
    assert.match(asked.output, /w1 waits for the user to approve "Run deploy\.ps1"/);
    const again = await runShell(command.replace('3600', '1'), ' --seen');
    assert.equal(again.code, 6, 'a known approval does not end the wait again');
    looks = 0;
    const next = runShell(command, ' --seen');
    // One look learns what is known already, the next one waits.
    await waitFor(() => looks >= 2, { label: 'the wait is past its first look' });
    pending = [...pending, { ...pending[0], id: 'a2', title: 'Push' }];
    const second = await next;
    assert.equal(second.code, 4, second.output);
    assert.match(second.output, /"Push"/);
  } finally {
    await harness.dispose();
  }
});

test('wait exits 8 once for a worker that went silent, and a new silence is reported again', async () => {
  let offset = 0;
  const harness = await createHarness({ now: () => new Date(Date.now() + offset) });
  try {
    const client = await harness.client();
    const gate = path.join(harness.root, 'gate').replace(/\\/g, '/');
    const command = await dispatch(client, brief('slow', `WAIT_FILE@slow:${gate}`));
    const details = () => harness.swarm.listDetails()[0];
    await waitFor(() => details().memberPhases.slow === 'running', { label: 'running turn' });
    offset = 14 * 60_000;
    assert.equal((await runShell(command.replace('3600', '1'))).code, 6, 'fourteen minutes are not reported');
    offset = 16 * 60_000;
    const silent = await runShell(command);
    assert.equal(silent.code, 8, silent.output);
    assert.match(silent.output, /slow sent nothing for 16 minutes\. .*--seen/);
    assert.deepEqual((await client.call('swarm_status')).json.silent, [{ member: 'slow', silentMinutes: 16 }]);
    assert.deepEqual((await client.call('swarm_wait', { timeout_seconds: 1 })).json.silent, [{ member: 'slow', silentMinutes: 16 }]);
    assert.equal((await runShell(command.replace('3600', '1'), ' --seen')).code, 6, 'a known silence does not end the wait again');

    const session = details().members.find((m) => m.name === 'slow').sessionId;
    const real = harness.service.getSession.bind(harness.service);
    const update = { type: 'tool_call', sessionId: session, toolCallId: 't1', title: 'pnpm  check', status: 'in_progress' };
    harness.service.getSession = (id, options) => {
      const view = real(id, options);
      if (id !== session || !view) return view;
      return { ...view, session: { ...view.session, updatedAt: new Date(Date.now() - 4 * 60_000).toISOString().slice(0, 17) + '00.000Z', recentEvents: [update] } };
    };
    const again = await runShell(command);
    assert.equal(again.code, 8, again.output);
    assert.match(again.output, /slow sent nothing for 2[01] minutes while "pnpm check" is still running/);

    await fs.writeFile(gate, '');
  } finally {
    await harness.dispose();
  }
});

test('a worker that ignores the cancel can still be retired and restarted', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    await dispatch(client, brief('stuck', 'HANG@stuck'));
    await waitFor(() => harness.swarm.listDetails()[0].memberPhases.stuck === 'running', { label: 'running turn' });
    const retired = await client.call('swarm_retire', { name: 'stuck' });
    assert.equal(retired.isError, false, retired.text);
    const restarted = await client.call('swarm_restart', { name: 'stuck' });
    assert.equal(restarted.isError, false, restarted.text);
    await client.call('swarm_post', { idempotency_key: 'p', kind: 'directive', mentions: ['stuck'],
      body: `SWARM_CALL@stuck:swarm_post:${JSON.stringify({ idempotency_key: 'r', kind: 'result', body: 'back', mentions: ['coordinator'] })}` });
    await harness.swarm.idle();
    const { deliveries } = (await client.call('swarm_wait', { timeout_seconds: 5 })).json;
    assert.deepEqual(deliveries.flatMap((d) => d.messages.map((m) => m.body)), ['back']);
  } finally {
    await harness.dispose();
  }
});

test('wait finds results that only exist on disk, survives a host restart and rejects wrong arguments', async () => {
  const one = await createHarness();
  let two = null;
  try {
    const client = await one.client();
    const command = await dispatch(client, sleepyWorker('w1', 1));
    const swarmId = one.swarm.listDetails()[0].swarm.id;
    await one.swarm.idle(swarmId);
    await one.dispose({ keep: true });
    const duringRestart = runShell(command);
    two = await createHarness({ root: one.root });
    const found = await duringRestart;
    assert.equal(found.code, 0, found.output);
    assert.match(found.output, /new from w1/);
    assert.equal(two.swarm.listDetails().length, 0, 'watching wakes nothing');

    for (const wrong of [command.replace(swarmId, 'swarm_0123456789abcdef'), command.replace(swarmId, 'nonsense'), command.replace('3600', '0')]) {
      assert.equal((await runShell(wrong)).code, 2, wrong);
    }
  } finally {
    await two?.dispose({ keep: true });
    await one.dispose();
  }
});

test('the command names a gateway file only when it is not the default one', () => {
  assert.match(waitCommand('swarm_0123456789abcdef', 'C:\\x y\\gw.json') ?? '', /--gateway-file "C:\/x y\/gw\.json"$/);
  assert.equal(waitCommand('swarm_0123456789abcdef', null), null);
});
