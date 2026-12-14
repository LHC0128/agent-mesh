// Cold index scan on a workspace with completed runs and one interrupted run.
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { SwarmStore } from '../packages/swarm/dist/index.js';
import { AgentMeshService, SwarmService } from '../packages/dsh-plugin-agent-mesh/dist/index.js';
import { report, stats, tempDir, timed } from './lib.mjs';

const swarmDir = await tempDir('agent-mesh-bench-recovery-');
const closed = 32;
const posts = 1000;
const body = 'x'.repeat(4000);
const service = new AgentMeshService({ configFile: null });
try {
  for (let i = 0; i <= closed; i++) {
    const id = 'swarm_' + i.toString(16).padStart(16, '0');
    const store = await SwarmStore.create({ filePath: path.join(swarmDir, id + '.json') }, {
      id, projectId: 'bench', hostSessionId: 'bench', coordinatorAdapterId: 'coord',
    });
    await Promise.all(Array.from({ length: i === closed ? 10 : posts }, () =>
      store.post({ caller: null, kind: 'status_update', body, mentions: [] })));
    if (i !== closed) await store.close();
  }
  const samples = [];
  for (let run = 0; run < 7; run++) {
    const swarm = new SwarmService(service, { swarmDir });
    try {
      const { ms, value } = await timed(() => swarm.listRecoveredSwarms());
      assert.equal(value.length, 1);
      assert.equal(value[0].boardHeadSeq, 10);
      samples.push(ms);
    } finally {
      await swarm.dispose();
    }
  }
  report('b9-recovery', { closed, posts, bodyChars: body.length, scanMs: stats(samples) });
} finally {
  await service.dispose();
  await fs.rm(swarmDir, { recursive: true, force: true });
}
