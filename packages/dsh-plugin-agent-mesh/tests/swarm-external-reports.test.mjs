import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createHarness, readLog } from './support/external-harness.mjs';

const call = (member, args) =>
  `SWARM_CALL@${member}:swarm_post:${JSON.stringify({ idempotency_key: 'k1', kind: 'result', mentions: ['coordinator'], ...args })}`;

async function spawn(client, name, directives, extra = {}) {
  const spawned = await client.call('swarm_spawn', {
    idempotency_key: `spawn-${name}`, name, brief: `Do the work.\n${directives}`, adapter_id: 'worker', permission: 'read_only', ...extra,
  });
  assert.equal(spawned.isError, false, spawned.text);
}

async function collect(client) {
  const waited = await client.call('swarm_wait', { timeout_seconds: 15 });
  assert.equal(waited.json?.status, 'delivered', waited.text);
  return { text: waited.text, messages: waited.json.deliveries.flatMap((delivery) => delivery.messages) };
}

/** The file a message points to, after checking that it lives in the host's state directory. */
async function reportBehind(harness, body) {
  const file = /(?:Full report|Full text): (.+?\.md)/.exec(body)?.[1];
  assert.ok(file, body);
  assert.equal(path.dirname(path.dirname(file)), harness.swarmDir, 'stored beside the swarm state, not in the project');
  return fs.readFile(file, 'utf8');
}

test('a read-only member hands in a conclusion and a full report; the coordinator gets the path', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    const report = `# Findings\n${'evidence line\n'.repeat(600)}end`;
    await spawn(client, 'w1', call('w1', { body: 'Conclusion: two bugs. Not verified: Windows.', report }));
    const { messages, text } = await collect(client);
    assert.equal(messages.length, 1);
    const [{ body, sender }] = messages;
    assert.equal(sender, 'w1');
    assert.match(body, /^\[Full report: .+ \(8414 characters\)\]\n\nConclusion: two bugs\. Not verified: Windows\.$/);
    assert.ok(text.length < 1_200, `the whole wait result has ${text.length} characters`);
    assert.equal(await reportBehind(harness, body), report);
    assert.deepEqual((await fs.readdir(harness.project)).filter((name) => name.endsWith('.md')), [], 'nothing in the project');

    const prompt = (await readLog(harness.logDir)).find((r) => r.type === 'prompt').text;
    assert.match(prompt, /Deliver in two parts/);
  } finally {
    await harness.dispose();
  }
});

test('an overlong result is stored in full and arrives as a labelled excerpt; questions and blockers do not', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    const long = `BEGIN ${'x'.repeat(9_000)} END`;
    await spawn(client, 'w1', call('w1', { body: long }));
    const [{ body }] = (await collect(client)).messages;
    assert.match(body, /^\[Excerpt: the first 1000 of 9010 characters\. Full text: /);
    assert.ok(body.includes('BEGIN') && !body.includes('END'));
    assert.ok(body.length < 1_400, `${body.length} characters`);
    assert.equal(await reportBehind(harness, body), long);

    for (const kind of ['question', 'blocker']) {
      await spawn(client, kind, call(kind, { kind, body: long }));
      const { messages } = await collect(client);
      assert.deepEqual(messages.map((m) => m.body), [long], `${kind} arrives whole`);
    }

    // The board overview is short as well; one message can still be read in full.
    await client.call('swarm_post', { idempotency_key: 'own', kind: 'status_update', body: `OWN ${'y'.repeat(5_000)}` });
    const overview = await client.call('swarm_read_board', {});
    const own = overview.json.find((m) => m.body.startsWith('OWN'));
    assert.ok(own.body.length < 800);
    assert.match(own.body, new RegExp(`from_seq=${own.seq} to_seq=${own.seq}`));
    const whole = await client.call('swarm_read_board', { from_seq: own.seq, to_seq: own.seq });
    assert.equal(whole.json[0].body.length, 5_004);
  } finally {
    await harness.dispose();
  }
});

test('the reply of a member that never posted is delivered by swarm_wait, long ones with their file', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    const reply = `R${'z'.repeat(12_000)}`;
    // wake="each": no batch reports the end of the turn, so the reply itself must arrive.
    await spawn(client, 'w1', `SUMMARY@w1:${reply}`, { wake: 'each' });
    const { messages: [first] } = await collect(client);
    assert.match(first.body, /^Host relay: @w1 ended its turn without posting/);
    assert.ok(first.body.length < 1_600, `${first.body.length} characters`);
    assert.ok((await reportBehind(harness, first.body)).includes(reply), 'nothing of the reply is lost');

    await client.call('swarm_post', { idempotency_key: 'again', kind: 'directive', body: 'SUMMARY@w1:short-answer', mentions: ['w1'] });
    assert.match((await collect(client)).messages[0].body, /short-answer/);
    assert.equal((await client.call('swarm_wait', { timeout_seconds: 1 })).json.status, 'idle');
  } finally {
    await harness.dispose();
  }
});

test('a failed turn outside a batch is delivered as a blocker', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    await spawn(client, 'w1', call('w1', { body: 'ok' }));
    await collect(client);
    harness.service.send = async () => { throw new Error('the CLI crashed'); };
    await client.call('swarm_post', { idempotency_key: 'p2', kind: 'directive', body: 'go on', mentions: ['w1'] });
    const { messages: [failure] } = await collect(client);
    assert.equal(failure.kind, 'blocker');
    assert.match(failure.body, /@w1 failed and it stopped working: the CLI crashed/);
  } finally {
    await harness.dispose();
  }
});

test('workers of a panel swarm see no report field and keep their long posts', async () => {
  const harness = await createHarness();
  try {
    const started = await harness.swarm.start({
      goal: `SWARM_CALL@coordinator:swarm_spawn:${JSON.stringify({
        idempotency_key: 's1', name: 'w1', adapter_id: 'worker', permission: 'read_only', brief: call('w1', { body: `LONG ${'x'.repeat(3_000)}` }),
      })}`,
      coordinatorAdapterId: 'worker', cwd: harness.project, allowedAdapters: ['worker'],
    });
    await harness.swarm.idle(started.swarm.id);
    const { board } = harness.swarm.listDetails()[0];
    assert.equal(board.find((m) => m.sender === 'w1').body.length, 3_005);
    for (const record of (await readLog(harness.logDir)).filter((r) => r.type === 'prompt')) {
      assert.doesNotMatch(record.text, /Deliver in two parts/);
    }
    assert.equal((await fs.readdir(harness.swarmDir)).some((name) => name.endsWith('.reports')), false);
  } finally {
    await harness.dispose();
  }
});

test('a worker never sees another worker\'s brief as the goal; a goal the coordinator records reaches all', async () => {
  const harness = await createHarness();
  try {
    const client = await harness.client();
    await spawn(client, 'w1', `FIRST-TASK-ONLY\n${call('w1', { body: 'one' })}`);
    await collect(client);
    await spawn(client, 'w2', call('w2', { body: 'two' }));
    await collect(client);
    const prompts = async () => (await readLog(harness.logDir)).filter((r) => r.type === 'prompt').map((r) => r.text);
    const [first, second] = await prompts();
    assert.match(first, /FIRST-TASK-ONLY/, 'its own brief');
    assert.doesNotMatch(second, /FIRST-TASK-ONLY/);
    for (const prompt of [first, second]) assert.doesNotMatch(prompt, /<swarm_objective/, 'nothing recorded, nothing shown');

    const { json: status } = await client.call('swarm_status', {});
    assert.equal('goal' in status, false);
    assert.match(status.title, /Do the work\.$/, 'the first brief still names the swarm');

    const updated = await client.call('swarm_update_goal', { expectedRevision: status.goalRevision, goal: 'SHARED-GOAL', reason: 'agreed' });
    assert.equal(updated.isError, false, updated.text);
    await client.call('swarm_post', { idempotency_key: 'more', kind: 'directive', body: 'go on', mentions: ['w1'] });
    await collect(client);
    await spawn(client, 'w3', call('w3', { body: 'three' }));
    await collect(client);
    const [, , again, third] = await prompts();
    for (const prompt of [again, third]) assert.match(prompt, /<swarm_objective revision="1"[^]*SHARED-GOAL/);
  } finally {
    await harness.dispose();
  }
});
