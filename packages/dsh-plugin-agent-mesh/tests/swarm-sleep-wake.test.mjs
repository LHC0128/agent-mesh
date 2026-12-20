import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SwarmStore } from '@agent-mesh/swarm';
import { AgentMeshService, SwarmService } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');
const id = 'swarm_0b0b0b0b0b0b0b0b';

/** A sleeping swarm on disk; `prepare` shapes its roster before the host opens it. */
async function sleeping(t, prepare) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mesh-sleep-'));
  const swarmDir = path.join(root, 'swarms');
  const logDir = path.join(root, 'log');
  await fs.mkdir(swarmDir);
  await fs.mkdir(logDir);
  const store = await SwarmStore.create({ filePath: path.join(swarmDir, `${id}.json`) }, {
    id, projectId: root, hostSessionId: 'old', coordinatorAdapterId: 'fake',
    allowedAdapters: ['fake'], goal: 'pick the work up again',
  });
  await store.setMemberSession('coordinator', { sessionId: 'old-coordinator' });
  const addWorker = async (name) => {
    await store.spawnMember({ caller: 'coordinator', name, adapterId: 'fake',
      permission: 'workspace_full', workspaceMode: 'inherit', brief: `brief of ${name}` });
    await store.setMemberSession(name, { sessionId: `old-${name}` });
    await store.beginTurn(name);
    await store.endTurn(name, { outcome: 'succeeded', hadExternalEvidence: true, summary: `${name} did half` });
  };
  await prepare({ store, addWorker });

  const service = new AgentMeshService({ configFile: null, customSpecs: {
    fake: {
      id: 'fake', title: 'Fake', tier: 'native-acp', command: process.execPath, args: [fakeAgent],
      env: { FAKE_SWARM_LOG_DIR: logDir },
    },
  } });
  const swarm = new SwarmService(service, { swarmDir });
  t.after(async () => {
    await swarm.dispose();
    await service.dispose();
    await fs.rm(root, { recursive: true, force: true });
  });
  const prompts = async () => {
    const texts = [];
    for (const entry of await fs.readdir(logDir)) {
      for (const line of (await fs.readFile(path.join(logDir, entry), 'utf8')).split('\n')) {
        const record = line.trim() ? JSON.parse(line) : null;
        if (record?.type === 'prompt') texts.push(record.text);
      }
    }
    return texts;
  };
  const member = (name) => swarm.detail(id).members.find((entry) => entry.name === name);
  const settle = async () => {
    await swarm.idle(id);
    await swarm.idle(id);
  };
  return { service, swarm, prompts, member, settle };
}

test('opening a sleeping swarm starts nothing; after one user message the coordinator wakes whom it dispatches to', async (t) => {
  const { service, swarm, prompts, member, settle } = await sleeping(t, async ({ addWorker }) => {
    await addWorker('alpha');
    await addWorker('beta');
  });
  await swarm.resumeRecoveredSwarm(id);
  await settle();
  assert.equal(service.listSessions().length, 0);

  await swarm.send(id, {
    body: 'SWARM_CALL@coordinator:swarm_post:{"idempotency_key":"again","kind":"directive","body":"finish the parser","mentions":["alpha"]}',
  });
  await settle();
  assert.ok(member('coordinator').sessionId);
  assert.ok(member('alpha').sessionId, 'the dispatched worker is awake');
  assert.equal(member('beta').sessionId, null, 'a worker nobody addressed keeps sleeping');
  const received = (await prompts()).filter((text) => text.includes('name="alpha"'));
  assert.equal(received.length, 1);
  assert.match(received[0], /finish the parser/);
});

test('a worker that lost its earlier conversation is told so, with its brief and last progress', async (t) => {
  const { swarm, prompts, settle, member } = await sleeping(t, ({ addWorker }) => addWorker('alpha'));
  await swarm.resumeRecoveredSwarm(id);
  await swarm.send(id, { body: 'carry on', mentions: ['alpha'] });
  await settle();
  const [prompt] = (await prompts()).filter((text) => text.includes('name="alpha"'));
  assert.match(prompt, /<previous_context>/);
  assert.match(prompt, /brief of alpha/);
  assert.match(prompt, /alpha did half/);
  const active = member('alpha').sessionHistory.find((entry) => entry.version === member('alpha').activeVersion);
  assert.equal(active.reason, 'cold_restart', 'the panel shows the lost context from this marker');
});

test('a report from an awake worker wakes the sleeping coordinator', async (t) => {
  const { swarm, member, settle } = await sleeping(t, ({ addWorker }) => addWorker('alpha'));
  await swarm.resumeRecoveredSwarm(id);
  await swarm.send(id, {
    body: 'SWARM_CALL@alpha:swarm_post:{"idempotency_key":"done","kind":"result","body":"parser done","mentions":["coordinator"]}',
    mentions: ['alpha'],
  });
  await settle();
  assert.ok(member('coordinator').sessionId);
});

test('a pause survives sleep: messages do not wake the member and lifting it alone starts no process', async (t) => {
  const { service, swarm, member, settle } = await sleeping(t, async ({ store, addWorker }) => {
    await addWorker('alpha');
    await addWorker('beta');
    await store.pauseMember('alpha');
    await store.pauseMember('beta');
  });
  await swarm.resumeRecoveredSwarm(id);
  assert.equal(member('alpha').state, 'stopped');

  await swarm.resumeMember(id, 'beta');
  await settle();
  assert.equal(member('beta').state, 'waiting');
  assert.equal(service.listSessions().length, 0, 'nothing is waiting for beta, so it keeps sleeping');

  await swarm.send(id, { body: 'for later', mentions: ['alpha'] });
  await settle();
  assert.equal(member('alpha').state, 'stopped');
  assert.equal(service.listSessions().length, 0);

  await swarm.resumeMember(id, 'alpha');
  await settle();
  assert.ok(member('alpha').sessionId, 'the unread message starts the member once its pause is lifted');
});

test('proposals keep waiting for approval and a failed member can be woken again', async (t) => {
  const propose = (store, name) => store.proposeMember({ caller: 'coordinator', name, adapterId: 'fake',
    permission: 'workspace_full', workspaceMode: 'inherit', brief: `brief of ${name}` });
  const { service, swarm, prompts, member, settle } = await sleeping(t, async ({ store, addWorker }) => {
    await propose(store, 'later');
    await store.approveProposedMembers(['later'], 'waiting');
    await propose(store, 'ghost');
    await addWorker('broken');
    await store.setMemberState('broken', 'failed', 'turn failed');
  });
  const detail = await swarm.resumeRecoveredSwarm(id);
  assert.equal(member('ghost').state, 'proposed');
  assert.equal(detail.memberPhases.later, 'unbound', 'approved without a start: still offered as a start');
  assert.equal(detail.memberPhases.broken, 'parked');

  await swarm.send(id, { body: 'everyone', mentions: ['ghost', 'broken'] });
  await settle();
  assert.equal(member('ghost').state, 'proposed');
  assert.ok(member('broken').sessionId);

  await swarm.approveProposals(id, { names: ['later'], mode: 'start' });
  await settle();
  assert.equal((await prompts()).filter((text) => text.includes('brief of later')).length, 1);
  assert.equal(member('ghost').sessionId, null);
  assert.ok(service.listSessions().length >= 2);
});

test('a message that lands while a finished turn is still being recorded wakes the member again', async (t) => {
  const { swarm, prompts, settle } = await sleeping(t, async () => {});
  await swarm.resumeRecoveredSwarm(id);
  const { store } = swarm.runtimes.get(id);
  const endTurn = store.endTurn.bind(store);
  let late = true;
  store.endTurn = async (...args) => {
    const settled = await endTurn(...args);
    if (late) {
      late = false;
      await swarm.send(id, { body: 'late message' });
    }
    return settled;
  };
  await swarm.send(id, { body: 'first message' });
  await settle();
  assert.equal((await prompts()).filter((text) => text.includes('late message')).length, 1);
});
