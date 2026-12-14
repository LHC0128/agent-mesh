import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AgentMeshService } from '../dist/index.js';
import { StartupScheduler } from '../dist/startup-scheduler.js';

const base = { adapterId: 'worker', cwd: process.cwd() };
function mesh(t, delay = 0) {
  const service = new AgentMeshService({
    configFile: null, startupLimits: { maxConcurrent: 1 },
    customSpecs: { worker: {
      id: 'worker', title: 'Fake', tier: 'native-acp', command: process.execPath,
      args: [fileURLToPath(new URL('./fixtures/fake-swarm-agent.mjs', import.meta.url))],
      env: { FAKE_SWARM_SESSION_NEW_DELAY_MS: String(delay) },
    } },
  });
  t.after(() => service.dispose());
  return service;
}

test('background hints reserve global and adapter permits without blocking foreground work', async () => {
  const scheduler = new StartupScheduler({ maxConcurrent: 3, maxPerAdapter: 2 });
  const gate = Promise.withResolvers();
  const a = scheduler.run('a', 'warm', () => gate.promise);
  assert.equal(scheduler.canPrewarm('a'), false);
  assert.equal(scheduler.canPrewarm('b'), true);
  const b = scheduler.run('b', 'warm', () => gate.promise);
  assert.equal(scheduler.canPrewarm('c'), false);
  const foreground = scheduler.run('a', 'interactive', () => gate.promise);
  assert.equal(scheduler.stats().active, 3);
  gate.resolve();
  await Promise.all([a, b, foreground]);
  assert.equal(scheduler.canPrewarm('a'), true);
  scheduler.dispose();
  assert.equal(scheduler.canPrewarm('a'), false);
});

test('startup snapshots explain limits, retain only safe fields and bound history', async () => {
  const scheduler = new StartupScheduler({ maxConcurrent: 1, maxPerAdapter: 1 });
  const gate = Promise.withResolvers();
  const active = scheduler.run('a', 'warm', (mark) => { mark('initialize'); return gate.promise; });
  const waiting = scheduler.run('a', 'swarm', async () => {}, undefined, {
    swarmId: 'team', memberName: 'worker', token: 'private-value',
  });
  const other = scheduler.run('b', 'interactive', async () => {});
  const snapshot = scheduler.stats();
  assert.equal(snapshot.running[0].stage, 'initialize');
  assert.deepEqual(snapshot.waiting.map((item) => item.blockedBy), ['adapter_limit', 'global_limit']);
  assert.equal(snapshot.waiting[0].memberName, 'worker');
  assert.equal(JSON.stringify(snapshot).includes('private-value'), false);
  gate.resolve();
  await Promise.all([active, waiting, other]);
  for (let i = 0; i < 14; i++) await scheduler.run('c', 'interactive', async () => {});
  assert.equal(scheduler.stats().recent.length, 12);
  const copy = scheduler.stats().recent[0];
  copy.stageMs.queued = -1;
  assert.ok(scheduler.stats().recent[0].stageMs.queued >= 0);
});

test('native new sessions and prewarming report handshake and session timings', async (t) => {
  const service = mesh(t);
  await service.spawnSession(base);
  await service.prewarmSession(base);
  const { recent } = service.startupStats();
  assert.deepEqual(recent.map((item) => item.priority), ['warm', 'interactive']);
  for (const item of recent) {
    assert.equal(item.outcome, 'succeeded');
    for (const stage of ['queued', 'connect', 'initialize', 'session/new']) assert.ok(item.stageMs[stage] >= 0);
  }
});

test('startup prioritizes interactive work, keeps FIFO and skips capped adapters', async () => {
  const scheduler = new StartupScheduler({ maxConcurrent: 2, maxPerAdapter: 1 });
  const gate = Promise.withResolvers();
  const order = [];
  const hold = scheduler.run('a', 'warm', () => gate.promise);
  const blocked = scheduler.run('a', 'interactive', async () => order.push('a'));
  const other = scheduler.run('b', 'warm', () => gate.promise);
  const run = (priority, name) => scheduler.run('b', priority, async () => order.push(name));
  const jobs = [run('warm', 'warm'), run('swarm', 'swarm'), run('interactive', 'one'), run('interactive', 'two')];
  assert.equal(scheduler.stats().active, 2);
  assert.deepEqual(scheduler.stats().queued, { interactive: 3, swarm: 1, warm: 1 });
  gate.resolve();
  await Promise.all([hold, blocked, other, ...jobs]);
  assert.deepEqual(order, ['a', 'one', 'two', 'swarm', 'warm']);
  assert.equal(scheduler.stats().active, 0);
});

test('startup cancellation and shutdown reject queued tasks without launching them', async () => {
  assert.throws(() => new StartupScheduler({ maxConcurrent: 0 }), /positive/);
  const scheduler = new StartupScheduler({ maxConcurrent: 1 });
  const gate = Promise.withResolvers();
  const running = scheduler.run('a', 'interactive', () => gate.promise);
  const abort = new AbortController();
  let launches = 0;
  const launch = async () => ++launches;
  const queued = scheduler.run('a', 'interactive', launch, abort.signal);
  const warm = scheduler.run('b', 'warm', launch);
  abort.abort();
  await assert.rejects(queued, /abort/i);
  scheduler.dispose();
  await assert.rejects(warm, /disposed/);
  gate.reject(new Error('failed startup'));
  await assert.rejects(running, /failed startup/);
  assert.equal(scheduler.stats().active, 0);
  assert.equal(launches, 0);
});

test('cold asks and prewarm share a permit; cancellation removes the waiting ask', async (t) => {
  const service = mesh(t, 250);
  const warm = service.prewarmSession(base);
  const ask = service.quickAsk({ ...base, requestKey: 'k', prompt: 'never sent' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(service.startupStats().queued.interactive, 1);
  assert.equal(service.cancelPendingAsk('k'), true);
  await assert.rejects(ask, /abort/i);
  assert.equal(service.startupStats().queued.interactive, 0);
  await warm;
  assert.equal(service.listSessions().length, 0);
});

test('concurrent asks cannot claim the same idle session or borrow a swarm member', async (t) => {
  const service = mesh(t);
  const member = await service.spawnSession({ ...base, metadata: { swarmId: 'team' } });
  const idle = await service.spawnSession(base);
  const [a, b] = await Promise.all([
    service.quickAsk({ ...base, prompt: 'one' }),
    service.quickAsk({ ...base, prompt: 'two' }),
  ]);
  assert.equal(a.sessionId, idle.session.id);
  assert.equal(b.reused, false);
  assert.notEqual(b.sessionId, member.session.id);
  assert.notEqual(a.sessionId, b.sessionId);
});

test('runtime phases follow approval, turn and close without changing native statuses', async (t) => {
  const service = mesh(t);
  const phases = [];
  service.subscribe((event) => {
    const id = event.sessionId ?? event.session?.id ?? event.approval?.sessionId;
    if (id) phases.push(service.getSession(id)?.phase);
    if (event.type === 'approval_requested') service.resolveApproval(event.approval.id, { outcome: 'cancelled' });
  });
  const view = await service.spawnSession({ ...base, permissionPolicy: 'ask_user' });
  assert.equal(view.session.status, 'idle');
  assert.equal(view.phase, 'ready');
  const id = view.session.id;
  await service.send(id, '<swarm_protocol name="bob"> REQUEST_PERMISSION@bob');
  await service.closeSession(id);
  assert.deepEqual([...new Set(phases)], ['initializing', 'ready', 'running', 'awaiting_approval', 'closed']);
  assert.deepEqual(service.listPendingApprovals(), []);
});
