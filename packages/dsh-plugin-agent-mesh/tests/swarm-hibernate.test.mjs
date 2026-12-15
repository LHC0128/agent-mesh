import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SwarmStore } from '@agent-mesh/swarm';
import { AgentMeshService, SwarmService } from '../dist/index.js';

const id = 'swarm_0101010101010101';

async function fixture(t) {
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mesh-hibernate-'));
  const filePath = path.join(swarmDir, `${id}.json`);
  const service = new AgentMeshService({ configFile: null });
  const swarm = new SwarmService(service, { swarmDir });
  t.after(async () => {
    await swarm.dispose();
    await service.dispose();
    await fs.rm(swarmDir, { recursive: true, force: true });
  });
  const store = await SwarmStore.create({ filePath }, {
    id, projectId: swarmDir, hostSessionId: 'previous', coordinatorAdapterId: 'fixture',
    goal: 'preserve unacknowledged work',
  });
  await store.post({ caller: null, kind: 'brief', body: 'once only', mentions: ['coordinator'] });
  const turn = await store.beginTurn('coordinator');
  assert.ok(turn);
  assert.equal((await swarm.listRecoveredSwarms()).length, 1);
  await swarm.resumeRecoveredSwarm(id);
  const rt = swarm.runtimes.get(id);
  rt.coordinatorSessionId = 'coord';
  rt.members.bindSession('coordinator', 'coord');
  await rt.store.setMemberSession('coordinator', { sessionId: 'coord' });
  const closed = [];
  service.closeSession = async (sessionId, options) => {
    assert.ok(!options?.removeWorktree);
    closed.push(sessionId);
  };
  const disk = async () => JSON.parse(await fs.readFile(filePath, 'utf8')).swarm;
  return { swarm, service, rt, closed, turn, disk };
}

test('hibernate releases owned coordinator, invalidates crash list and never replays unknown work', async (t) => {
  const { swarm, service, rt, closed, turn, disk } = await fixture(t);
  delete rt.coldResumedAt;
  const [a, b] = await Promise.all([swarm.hibernate(id), swarm.hibernate(id)]);
  assert.deepEqual(a, b);
  assert.equal(a.hibernated, true);
  assert.equal(a.storeClosed, false);
  assert.deepEqual(closed, ['coord']);
  assert.equal((await disk()).status, 'paused');
  assert.equal((await disk()).attentionReason, 'hibernated');
  assert.deepEqual(await swarm.listRecoveredSwarms(), []);
  const detail = await swarm.resumeRecoveredSwarm(id);
  assert.equal(detail.swarm.status, 'active');
  assert.equal(detail.swarm.attentionReason, null);
  const member = detail.members.find((m) => m.name === 'coordinator');
  assert.equal(member.state, 'waiting');
  assert.equal(member.deliveredSeq, turn.toSeq);
  assert.ok(member.ackedSeq < member.deliveredSeq);
  assert.deepEqual(service.listSessions(), []);
  assert.equal(swarm.runtimes.get(id).members.count('scheduled'), 0);
});

test('host disposal hibernates without closing a coordinator shared by another binding', async (t) => {
  const { swarm, service, rt, closed, disk } = await fixture(t);
  rt.conversationId = 'local';
  service.listBindingSummaries = () => ({ local: { acpSessionId: 'coord' }, other: { acpSessionId: 'coord' } });
  await swarm.dispose();
  assert.deepEqual(closed, []);
  assert.equal((await disk()).attentionReason, 'hibernated');
});

test('failed checkpoint leaves owned sessions intact and allows explicit retry', async (t) => {
  const { swarm, rt, closed, disk } = await fixture(t);
  const persist = rt.store.setStatus.bind(rt.store);
  rt.store.setStatus = async () => { throw new Error('disk full'); };
  await assert.rejects(swarm.hibernate(id), /disk full/);
  assert.deepEqual(closed, []);
  assert.equal((await disk()).status, 'active');
  rt.store.setStatus = persist;
  assert.equal((await swarm.hibernate(id)).hibernated, true);
  assert.deepEqual(closed, ['coord']);
});

test('failed close leaves an interrupted checkpoint, retry closes only remaining sessions', async (t) => {
  const { swarm, service, rt, closed, disk } = await fixture(t);
  rt.members.bindSession('worker', 'other');
  const close = service.closeSession;
  service.closeSession = async (sessionId) => {
    assert.equal((await disk()).attentionReason, 'hibernating');
    if (sessionId === 'other') throw new Error('close failed');
    await close(sessionId);
  };
  await assert.rejects(swarm.hibernate(id), /close failed/);
  assert.equal((await disk()).attentionReason, 'hibernating');
  service.closeSession = close;
  const result = await swarm.hibernate(id);
  assert.deepEqual(closed, ['coord', 'other']);
  assert.deepEqual(result.closedSessions, closed);
  assert.equal((await disk()).attentionReason, 'hibernated');
});

test('failed final marker remains explicitly recoverable without re-closing ACP', async (t) => {
  const { swarm, rt, closed, disk } = await fixture(t);
  const persist = rt.store.setStatus.bind(rt.store);
  rt.store.setStatus = async (status, reason) => {
    if (reason === 'hibernated') throw new Error('final marker failed');
    return persist(status, reason);
  };
  await assert.rejects(swarm.hibernate(id), /final marker failed/);
  assert.equal((await disk()).attentionReason, 'hibernating');
  rt.store.setStatus = persist;
  const result = await swarm.hibernate(id);
  assert.equal(result.hibernated, true);
  assert.deepEqual(closed, ['coord']);
  assert.deepEqual(result.closedSessions, closed);
});
