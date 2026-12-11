// B4: orchestration overhead of a 3-worker swarm, driven by the fake ACP agent
// fixture (zero inference, zero model quota). The service runs with
// `configFile: null`, so no user configuration is read or written.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentMeshService, SwarmService } from '../packages/dsh-plugin-agent-mesh/dist/index.js';
import { createTempRepo, kb, report, round, stats, tempDir, timed } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAgent = path.join(
  here,
  '..',
  'packages',
  'dsh-plugin-agent-mesh',
  'tests',
  'fixtures',
  'fake-swarm-agent.mjs',
);

const { repo, root } = await createTempRepo();
const swarmDir = await tempDir('agent-mesh-bench-swarm-');

const service = new AgentMeshService({
  configFile: null,
  customSpecs: {
    coord: {
      id: 'coord',
      title: 'Fake Coordinator',
      tier: 'native-acp',
      command: process.execPath,
      args: [fakeAgent],
    },
    worker: {
      id: 'worker',
      title: 'Fake Worker',
      tier: 'native-acp',
      command: process.execPath,
      args: [fakeAgent],
    },
  },
});
const swarm = new SwarmService(service, { swarmDir });
service.addSessionMcpProvider(swarm);

const events = [];
service.subscribe((event) => events.push(event));
swarm.subscribe((event) => events.push(event));

const result = {};

const coordinator = await timed(() =>
  service.spawnSession({ adapterId: 'coord', cwd: repo, permissionPolicy: 'ask_user' }),
);
result.spawnCoordinatorMs = round(coordinator.ms);

const started = await timed(() =>
  swarm.start({
    coordinatorSessionId: coordinator.value.session.id,
    goal: 'bench goal\nNATIVE_TOOL@coordinator',
    title: 'bench swarm',
    allowedAdapters: ['coord', 'worker'],
  }),
);
result.swarmStartMs = round(started.ms);
const swarmId = started.value.swarm.id;
await swarm.idle(swarmId);

const memberMs = [];
for (const name of ['w1', 'w2', 'w3']) {
  const args = {
    idempotency_key: `spawn-${name}`,
    name,
    brief: `brief for ${name}`,
    adapter_id: 'worker',
    permission: 'workspace_full',
    workspace_mode: 'worktree',
  };
  const { ms } = await timed(async () => {
    await swarm.send(swarmId, {
      body: `NATIVE_TOOL@coordinator\nSWARM_CALL@coordinator:swarm_spawn:${JSON.stringify(args)}`,
      mentions: ['coordinator'],
    });
    await swarm.idle(swarmId);
  });
  memberMs.push(ms);
}
result.memberSpawnSerialMs = stats(memberMs);
result.memberSpawnSerialTotalMs = round(memberMs.reduce((a, b) => a + b, 0));
result.membersCreated = swarm.detail(swarmId).members.length - 1;

const listSessions = await timed(() => service.listSessions());
result.listSessionsMs = round(listSessions.ms);
result.sessionsPayloadKb = kb(Buffer.byteLength(JSON.stringify(listSessions.value)));

const detail = [];
for (let i = 0; i < 20; i += 1) detail.push((await timed(() => swarm.detail(swarmId))).ms);
result.swarmDetailMs = stats(detail);

const list = [];
for (let i = 0; i < 20; i += 1) list.push((await timed(() => swarm.list())).ms);
result.swarmListMs = stats(list);

const adapterDetails = [];
for (let i = 0; i < 10; i += 1) {
  adapterDetails.push((await timed(() => service.listAdapterDetails())).ms);
}
result.listAdapterDetailsMs = stats(adapterDetails);

const discovered = [];
for (let i = 0; i < 10; i += 1) {
  discovered.push((await timed(() => service.listDiscoveredAdapters())).ms);
}
result.listDiscoveredAdaptersMs = stats(discovered);

const byType = {};
for (const event of events) byType[event.type] = (byType[event.type] ?? 0) + 1;
result.eventCounts = byType;
result.eventsTotal = events.length;

const shutdown = await timed(() => swarm.shutdown(swarmId));
result.shutdownMs = round(shutdown.ms);

const dispose = await timed(() => service.dispose());
result.serviceDisposeMs = round(dispose.ms);

await fs.rm(root, { recursive: true, force: true }).catch(() => {});
await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});

report('b4-orchestration', result);
