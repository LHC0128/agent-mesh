// B5: a coordinator session created WITHOUT the swarm MCP endpoint must be refused
// outright. The old behaviour killed the coordinator process and respawned it through
// session/load just to attach the swarm tools; that path is gone. Zero inference,
// configFile: null.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentMeshService, SwarmService } from '../packages/dsh-plugin-agent-mesh/dist/index.js';
import { createTempRepo, report, round, tempDir, timed } from './lib.mjs';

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
const swarmDir = await tempDir('agent-mesh-bench-reattach-');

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
  },
});

const events = [];
service.subscribe((event) => events.push(event));

const coordinator = await timed(() =>
  service.spawnSession({ adapterId: 'coord', cwd: repo, permissionPolicy: 'ask_user' }),
);

const swarm = new SwarmService(service, { swarmDir });
swarm.subscribe((event) => events.push(event));
service.addSessionMcpProvider(swarm);

let startError = null;
let startedMs = null;
try {
  const started = await timed(() =>
    swarm.start({
      coordinatorSessionId: coordinator.value.session.id,
      goal: 'bench goal\nNATIVE_TOOL@coordinator',
      title: 'bench reattach',
      allowedAdapters: ['coord'],
    }),
  );
  startedMs = started.ms;
} catch (error) {
  startError = error instanceof Error ? error.message : String(error);
}

const result = {
  spawnCoordinatorMs: round(coordinator.ms),
  startRefused: startError !== null,
  startError,
  startedMs: startedMs === null ? null : round(startedMs),
  sessionSpawnedEvents: events.filter((event) => event.type === 'session_spawned').length,
  sessionClosedEvents: events.filter((event) => event.type === 'session_closed').length,
  swarmsCreated: swarm.list().length,
};

await service.dispose().catch(() => {});
await fs.rm(root, { recursive: true, force: true }).catch(() => {});
await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});

report('b5-reattach', result);
