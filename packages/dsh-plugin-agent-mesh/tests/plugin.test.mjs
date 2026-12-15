import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AgentMeshService, apply, name } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');

test('native questions follow the tool caller across ACP reuse without intercepting text or permissions', async (t) => {
  const tools = new Map();
  const requests = [];
  const questions = { async ask(request) {
    requests.push(request);
    return { answers: [{ id: 'color', selected: [request.agent.color] }] };
  } };
  const service = apply({
    get: key => key === 'userQuestions' ? questions : undefined,
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name); } },
    on(event, listener) { if (event === 'dispose') t.after(listener); return () => {}; },
  }, { configFile: null, customSpecs: { fake: {
    id: 'fake', title: 'Fake', tier: 'native-acp', command: process.execPath, args: [fakeAcpServer],
  } } });
  const signal = AbortSignal.timeout(15000);
  const red = { color: 'red' }, blue = { color: 'blue' };
  const prompt = 'NEED_ELICITATION';
  const first = await tools.get('agent_ask').execute({ adapter_id: 'fake', cwd: here, prompt,
    permission_policy: 'deny_all' }, { signal, agent: red });
  assert.deepEqual(first.turn._meta.answer, { action: 'accept', content: { color: 'red' } });
  const send = (prompt, agent) => tools.get('agent_send').execute({ session_id: first.sessionId, prompt }, { signal, agent });
  assert.deepEqual((await send(prompt, blue))._meta.answer, { action: 'accept', content: { color: 'blue' } });
  assert.deepEqual((await send(prompt))._meta.answer, { action: 'cancel' });
  await send('Which color?', red);
  await send('NEED_PERMISSION_WRITE', red);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].agent, red);
  assert.equal(requests[1].agent, blue);
  assert.match(requests[0].questions[0].header, /^fake · /);
  assert.equal(service.listPendingApprovals().length, 0);
});

test('Cordis plugin scaffold attaches agentMesh and disposes cleanly', async () => {
  assert.equal(name, 'agent-mesh');
  const disposers = [];
  const fakeCtx = {
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };

  const service = apply(fakeCtx, { configFile: null });
  const list = service.listDiscoveredAdapters();
  assert.ok(list.length >= 3);

  const missing = await service.probeAdapter('non-existent-agent');
  assert.equal(missing.ok, false);
  assert.equal(missing.error?.code, 'NOT_FOUND');

  for (const fn of disposers) await fn();
  await assert.rejects(() => service.probeAdapter('dsh'), /disposed/i);
});

test('AgentMeshService ask_user queues approval, resolves via resolveApproval, and cancels on closeSession', async () => {
  const disposers = [];
  const fakeCtx = {
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };

  const service = apply(fakeCtx, {
    configFile: null,
    customSpecs: {
      'fake-perm': {
        id: 'fake-perm',
        title: 'Fake Perm Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  const events = [];
  const unsub = service.subscribe((ev) => events.push(ev));

  try {
    const view = await service.spawnSession({
      adapterId: 'fake-perm',
      cwd: here,
      permissionPolicy: 'ask_user',
    });

    const approvalPromise = new Promise((resolve) => {
      const stop = service.subscribe((ev) => {
        if (ev.type === 'approval_requested') {
          stop();
          resolve(ev.approval);
        }
      });
    });

    const turnPromise = service.send(view.session.id, 'NEED_PERMISSION_WRITE');
    const approval = await approvalPromise;

    assert.equal(approval.sessionId, view.session.id);
    assert.equal(service.listPendingApprovals().length, 1);

    const resolved = service.resolveApproval(approval.id, {
      outcome: 'selected',
      optionId: 'allow_once',
    });
    assert.equal(resolved, true);
    assert.equal(service.listPendingApprovals().length, 0);

    const turn = await turnPromise;
    assert.equal(turn.text, 'permission:allow_once');
    assert.ok(events.some((ev) => ev.type === 'approval_resolved' && ev.approvalId === approval.id));

    // Verify closeSession cancels any pending approval cleanly
    const secondApprovalPromise = new Promise((resolve) => {
      const stop = service.subscribe((ev) => {
        if (ev.type === 'approval_requested') {
          stop();
          resolve(ev.approval);
        }
      });
    });
    const turn2Promise = service.send(view.session.id, 'NEED_PERMISSION_WRITE');
    const secondApproval = await secondApprovalPromise;
    assert.equal(service.listPendingApprovals().length, 1);

    await service.closeSession(view.session.id);
    assert.equal(service.listPendingApprovals().length, 0);
    const turn2 = await turn2Promise.catch((err) => ({ cancelledErr: err }));
    assert.ok(
      turn2.cancelledErr || turn2.text === 'permission:cancelled',
      'pending turn should unblock cleanly on closeSession',
    );
    assert.ok(
      events.some(
        (ev) =>
          ev.type === 'approval_resolved' &&
          ev.approvalId === secondApproval.id &&
          ev.resolution.outcome === 'cancelled',
      ),
    );
  } finally {
    unsub();
    for (const fn of disposers) await fn();
  }
});

test('AgentMesh configFile persistence, adapter disable/override, agent_ask reuse, and systemPrompt section', async () => {
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');
  const disposers = [];
  const registeredTools = new Map();
  const registeredSections = [];

  const fakeCtx = {
    workingDirectory: { cwd: here },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    tools: {
      register(def) {
        registeredTools.set(def.name, def);
        return () => registeredTools.delete(def.name);
      },
    },
    systemPrompt: {
      section(def) {
        registeredSections.push(def);
        return () => {};
      },
    },
  };

  const service = apply(fakeCtx, {
    configFile,
    customSpecs: {
      'quick-worker': {
        id: 'quick-worker',
        title: 'Quick ACP Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  try {
    // 1. Verify systemPrompt section registered with agent_ask instructions
    assert.equal(registeredSections.length, 1);
    const promptText =
      typeof registeredSections[0].text === 'function'
        ? registeredSections[0].text()
        : registeredSections[0].text;
    assert.ok(promptText.includes('agent_ask'));
    assert.ok(promptText.includes('quick-worker'));

    // 2. Verify agent_ask spawns on first call and reuses idle session on second call
    const askTool = registeredTools.get('agent_ask');
    assert.ok(askTool, 'agent_ask tool should be registered');
    const execCtx = { signal: new AbortController().signal };

    const first = await askTool.execute(
      { adapter_id: 'quick-worker', prompt: 'hello-1', permission_policy: 'auto_allow' },
      execCtx,
    );
    assert.equal(first.reused, false);
    assert.equal(first.turn.text, 'echo:hello-1');

    const second = await askTool.execute(
      { adapter_id: 'quick-worker', prompt: 'hello-2' },
      execCtx,
    );
    assert.equal(second.reused, true);
    assert.equal(second.sessionId, first.sessionId);
    assert.equal(second.turn.text, 'echo:hello-2');

    // 3. Persist settings & adapter override, then reload in a fresh service instance
    await service.updateSettings({
      defaultPermissionPolicy: 'read_only',
      defaultWorkspaceMode: 'inherit',
      defaultCwd: cfgDir,
      adapters: {
        'quick-worker': { enabled: false, command: 'C:\\custom\\worker.exe' },
      },
    });

    await assert.rejects(
      () => service.quickAsk({ adapterId: 'quick-worker', prompt: 'blocked' }),
      /disabled/i,
    );

    const reloaded = new AgentMeshService({ configFile });
    try {
      const s = reloaded.getSettings();
      assert.equal(s.defaultPermissionPolicy, 'read_only');
      assert.equal(s.defaultWorkspaceMode, 'inherit');
      assert.equal(s.defaultCwd, cfgDir);
      assert.equal(s.adapters['quick-worker']?.enabled, false);
      assert.equal(s.adapters['quick-worker']?.command, 'C:\\custom\\worker.exe');
    } finally {
      await reloaded.dispose();
    }
  } finally {
    for (const fn of disposers) await fn();
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('capability cache never persists entries for adapters that no longer exist', async () => {
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-caps-'));
  const configFile = path.join(cfgDir, 'config.json');
  const capabilitiesFile = path.join(cfgDir, 'capabilities.json');
  await fs.writeFile(
    capabilitiesFile,
    JSON.stringify({
      'ghost-adapter': {
        modes: { currentModeId: 'default', availableModes: [] },
        models: null,
        configOptions: null,
        updatedAt: new Date().toISOString(),
      },
    }),
    'utf8',
  );

  const disposers = [];
  const fakeCtx = {
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };

  const service = apply(fakeCtx, {
    configFile,
    customSpecs: {
      'quick-worker': {
        id: 'quick-worker',
        title: 'Quick ACP Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
    },
  });

  try {
    const report = await service.probeAdapter('quick-worker');
    assert.equal(report.ok, true);

    const saved = JSON.parse(await fs.readFile(capabilitiesFile, 'utf8'));
    assert.deepEqual(
      Object.keys(saved),
      ['quick-worker'],
      'stale entries for adapters that are not discovered must not be written back',
    );
  } finally {
    for (const fn of disposers) await fn();
    await service.dispose().catch(() => {});
    await fs.rm(cfgDir, { recursive: true, force: true }).catch(() => {});
  }
});
