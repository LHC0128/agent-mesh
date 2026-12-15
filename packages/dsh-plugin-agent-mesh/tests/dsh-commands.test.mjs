import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { apply } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function createTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

function createFakeCtx() {
  const disposers = [];
  const commands = new Map();
  const warnings = [];
  const ctx = {
    logger: {
      warn: (...args) => warnings.push(args.map(String).join(' ')),
    },
    commands: {
      register(definition) {
        commands.set(definition.name, definition);
        return () => commands.delete(definition.name);
      },
    },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };
  return { ctx, commands, disposers, warnings };
}

test('DSH /swarm command supports help, start, duplicate guard, status with delivery notes, and stop', async () => {
  const swarmDir = await createTempDir('am-dsh-cmd-swarm-');
  const workDir = await createTempDir('am-dsh-cmd-cwd-');
  const { ctx, commands, disposers } = createFakeCtx();

  const service = apply(ctx, {
    configFile: null,
    swarmDir,
    customSpecs: {
      coord: {
        id: 'coord',
        title: 'Fake Coordinator',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
    },
  });

  try {
    const cmd = commands.get('swarm');
    assert.ok(cmd, 'plugin entry must register /swarm command when ctx.commands is present');

    // 1. /swarm help & empty /swarm status before any swarm exists
    const helpRes = await cmd.handler({ rawInput: 'help' });
    assert.equal(helpRes.kind, 'success');
    assert.match(helpRes.text, /\/swarm <目标>/);
    assert.match(helpRes.text, /当前活动 Swarm: 无/);

    const emptyStatus = await cmd.handler({ rawInput: 'status' });
    assert.equal(emptyStatus.kind, 'success');
    assert.match(emptyStatus.text, /当前没有运行中的 Swarm/);

    // 2. Disable other adapters and bind a Fake ACP coordinator session to conv-1
    await service.updateSettings({
      adapters: Object.fromEntries(
        service
          .listAdapterDetails({ cloneCapabilities: false })
          .filter((a) => a.id !== 'coord')
          .map((a) => [a.id, { enabled: false }]),
      ),
    });
    const spawned = await service.spawnSession({
      adapterId: 'coord',
      cwd: workDir,
      permissionPolicy: 'auto_allow',
    });
    await service.upsertBinding('conv-1', {
      adapterId: 'coord',
      acpSessionId: spawned.session.id,
      cwd: workDir,
    });

    const startRes = await cmd.handler({
      agent: { id: 'conv-1', cwd: workDir },
      rawInput: '检查并整理日志格式',
    });
    assert.equal(startRes.kind, 'success');
    assert.match(startRes.text, /已启动 Swarm swarm_/);
    assert.match(startRes.text, /协调者：coord/);

    const active = ctx.agentMeshSwarm.list();
    assert.equal(active.length, 1);
    const swarmId = active[0].swarm.id;

    // 3. Duplicate start in the same conversation is rejected cleanly
    const dupRes = await cmd.handler({
      agent: { id: 'conv-1', cwd: workDir },
      rawInput: '再开一个',
    });
    assert.equal(dupRes.kind, 'error');
    assert.match(dupRes.text, /已有运行中的 Swarm/);

    // 4. Post a message mentioning an offline/killed member via swarmService.send to verify skippedWakes rendering
    await ctx.agentMeshSwarm.send(swarmId, {
      body: '提醒 @missing-member 检查进度',
      kind: 'directive',
      mentions: ['coordinator'],
    });
    const rtDetail = ctx.agentMeshSwarm.detail(swarmId);
    assert.ok(rtDetail.board.length >= 1);

    const statusRes = await cmd.handler({
      agent: { id: 'conv-1' },
      rawInput: 'status',
    });
    assert.equal(statusRes.kind, 'success');
    assert.match(statusRes.text, new RegExp(swarmId));
    assert.match(statusRes.text, /@coordinator \[coordinator, coord,/);
    assert.match(statusRes.text, /最新留言/);

    // 5. /swarm stop shuts down the swarm
    const stopRes = await cmd.handler({
      agent: { id: 'conv-1' },
      rawInput: 'stop',
    });
    assert.equal(stopRes.kind, 'success');
    assert.match(stopRes.text, new RegExp(`已关闭 Swarm ${swarmId}`));
    assert.equal(ctx.agentMeshSwarm.list().length, 0);
  } finally {
    for (const dispose of disposers) await dispose();
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('DSH /swarm command registration conflict logs warning without failing plugin startup', async () => {
  const swarmDir = await createTempDir('am-dsh-cmd-conflict-');
  const disposers = [];
  const warnings = [];
  const ctx = {
    logger: {
      warn: (...args) => warnings.push(args.map(String).join(' ')),
    },
    commands: {
      register() {
        throw new Error('command "swarm" already registered');
      },
    },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };

  const service = apply(ctx, { configFile: null, swarmDir });
  try {
    assert.ok(service, 'plugin entry must still return AgentMeshService on command registration conflict');
    assert.ok(
      warnings.some((line) => line.includes('/swarm command registration skipped')),
      'conflict must log a warning',
    );
  } finally {
    for (const dispose of disposers) await dispose();
    await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
  }
});
