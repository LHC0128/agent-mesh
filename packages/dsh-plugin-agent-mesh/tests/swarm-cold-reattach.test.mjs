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
const id = 'swarm_0a0a0a0a0a0a0a0a';

async function agentLog(logDir) {
  const records = [];
  for (const entry of await fs.readdir(logDir).catch(() => [])) {
    for (const line of (await fs.readFile(path.join(logDir, entry), 'utf8')).split('\n')) {
      if (line.trim()) records.push(JSON.parse(line));
    }
  }
  return records;
}

/** An interrupted swarm whose coordinator attempt recorded (or not) its agent-side session. */
async function interrupted(t, { env = {}, nativeSessionId } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mesh-reattach-'));
  const swarmDir = path.join(root, 'swarms');
  const logDir = path.join(root, 'log');
  await fs.mkdir(swarmDir);
  await fs.mkdir(logDir);
  const service = new AgentMeshService({ configFile: null, customSpecs: {
    fake: {
      id: 'fake', title: 'Fake', tier: 'native-acp', command: process.execPath, args: [fakeAgent],
      env: { FAKE_SWARM_LOG_DIR: logDir, ...env },
    },
  } });
  const swarm = new SwarmService(service, { swarmDir });
  const warnings = [];
  swarm.subscribe((event) => { if (event.type === 'swarm_warning') warnings.push(event.message); });
  t.after(async () => {
    await swarm.dispose();
    await service.dispose();
    await fs.rm(root, { recursive: true, force: true });
  });
  const store = await SwarmStore.create({ filePath: path.join(swarmDir, `${id}.json`) }, {
    id, projectId: root, hostSessionId: 'old', coordinatorAdapterId: 'fake',
    allowedAdapters: ['fake'], goal: 'keep talking after a night of sleep',
  });
  await store.setMemberSession('coordinator', {
    sessionId: 'mesh-before-crash',
    ...(nativeSessionId ? { nativeSessionId } : {}),
  });
  return { service, swarm, logDir, warnings };
}

const history = (swarm) =>
  swarm.detail(id).members.find((member) => member.name === 'coordinator').sessionHistory;

test('cold resume reattaches the agent-side session natively instead of starting an empty one', async (t) => {
  const { service, swarm, logDir, warnings } = await interrupted(t, {
    env: { FAKE_SWARM_ENABLE_RESUME: '1' }, nativeSessionId: 'thread-v1',
  });
  await swarm.resumeRecoveredSwarm(id);
  const resumed = await swarm.resumeMember(id, 'coordinator');
  assert.equal(service.getSession(resumed.sessionId).session.acpSessionId, 'thread-v1');
  const methods = (await agentLog(logDir)).map((record) => record.type);
  assert.ok(methods.includes('session_resume'));
  assert.ok(!methods.includes('session_new') && !methods.includes('session_load'));
  // Continuing the same agent session keeps the version: v1 stays v1, rebound to the new Mesh id.
  const versions = history(swarm);
  assert.equal(versions.length, 1);
  assert.equal(versions[0].version, 1);
  assert.equal(versions[0].sessionId, resumed.sessionId);
  assert.equal(versions[0].nativeSessionId, 'thread-v1');
  const coordinator = swarm.detail(id).members.find((member) => member.name === 'coordinator');
  assert.equal(coordinator.activeVersion, 1);
  assert.equal(coordinator.sessionId, resumed.sessionId);
  assert.deepEqual(warnings.filter((w) => /empty context/.test(w)), []);

  // A second sleep and wake still continues v1.
  await swarm.hibernate(id);
  await swarm.resumeRecoveredSwarm(id);
  const again = await swarm.resumeMember(id, 'coordinator');
  assert.deepEqual(history(swarm).map((v) => [v.version, v.sessionId, v.nativeSessionId]),
    [[1, again.sessionId, 'thread-v1']]);
});

test('a lost agent session falls back to a fresh session and says the context is empty', async (t) => {
  const { service, swarm, logDir, warnings } = await interrupted(t, {
    env: { FAKE_SWARM_ENABLE_RESUME: '1', FAKE_SWARM_FAIL_RESUME: '1' }, nativeSessionId: 'thread-gone',
  });
  await swarm.resumeRecoveredSwarm(id);
  const resumed = await swarm.resumeMember(id, 'coordinator');
  const fresh = service.getSession(resumed.sessionId).session.acpSessionId;
  assert.notEqual(fresh, 'thread-gone');
  const methods = (await agentLog(logDir)).map((record) => record.type);
  assert.ok(methods.includes('session_resume') && methods.includes('session_new'));
  assert.ok(warnings.some((w) => /Could not reattach .*coordinator.*empty context/.test(w)));
  const latest = history(swarm).at(-1);
  assert.equal(latest.version, 2, 'an empty context is a new version');
  assert.equal(latest.reason, 'cold_restart');
  assert.equal(latest.nativeSessionId, fresh);
  assert.equal(service.listSessions().length, 1, 'the failed reattach attempt leaves no session behind');
});

test('an attempt recorded before native ids existed starts fresh and warns', async (t) => {
  const { swarm, logDir, warnings } = await interrupted(t, { env: { FAKE_SWARM_ENABLE_RESUME: '1' } });
  await swarm.resumeRecoveredSwarm(id);
  await swarm.resumeMember(id, 'coordinator');
  const methods = (await agentLog(logDir)).map((record) => record.type);
  assert.ok(!methods.includes('session_resume'));
  assert.ok(methods.includes('session_new'));
  assert.ok(warnings.some((w) => /No agent session of "coordinator"/.test(w)));
  assert.equal(history(swarm).at(-1).reason, 'cold_restart');
});
