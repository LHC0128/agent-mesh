import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AgentMeshService } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');
const CLOSE_FAILURE = 'FAKE_ACP_FAIL_CLOSE_SESSION';

function createService(env) {
  return new AgentMeshService({
    configFile: null,
    customSpecs: {
      'diag-worker': {
        id: 'diag-worker',
        title: 'Fake Diagnostics Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
        ...(env ? { env } : {}),
      },
    },
  });
}

async function waitForDiagnostic(events, predicate, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = events.find((event) => event.type === 'diagnostics' && predicate(event));
    if (found) return found;
    if (Date.now() > deadline) {
      throw new Error(
        `timed out waiting for a diagnostics event; saw: ${JSON.stringify(
          events.map((event) => event.type + (event.scope ? ':' + event.scope : '')),
        )}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function createWorkspace() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-diagnostics-'));
}

test('ACP session close failures surface as diagnostics MeshEvents', async () => {
  const workspace = await createWorkspace();
  const service = createService({ [CLOSE_FAILURE]: '1' });
  const events = [];
  service.subscribe((event) => events.push(event));
  try {
    const view = await service.spawnSession({
      adapterId: 'diag-worker',
      cwd: workspace,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
    });
    await service.closeSession(view.session.id);

    const diagnostic = await waitForDiagnostic(
      events,
      (event) => event.scope === 'connection.session-close',
    );
    assert.equal(diagnostic.level, 'warning');
    assert.equal(diagnostic.scope, 'connection.session-close');
    assert.ok(diagnostic.message.trim().length > 0, 'diagnostic message must not be empty');
    assert.doesNotMatch(diagnostic.message, /^undefined$/);
    assert.ok(diagnostic.message.trim().length > 0, 'diagnostic message must not be empty');
    assert.match(diagnostic.timestamp, /^\d{4}-\d{2}-\d{2}T/);
  } finally {
    await service.dispose().catch(() => {});
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
});

test('warm-pool teardown failures surface as diagnostics MeshEvents', async () => {
  const workspace = await createWorkspace();
  const service = createService({ [CLOSE_FAILURE]: '1' });
  const events = [];
  service.subscribe((event) => events.push(event));
  try {
    const entry = await service.prewarmSession({
      adapterId: 'diag-worker',
      cwd: workspace,
      mcpServers: [],
    });
    assert.equal(service.warmPoolStats().idle, 1);
    await service.destroyWarmSession(entry);

    const diagnostic = await waitForDiagnostic(
      events,
      (event) => event.scope === 'connection.session-close',
    );
    assert.equal(diagnostic.level, 'warning');
    assert.ok(diagnostic.message.trim().length > 0, 'diagnostic message must not be empty');
    assert.doesNotMatch(diagnostic.message, /^undefined$/);
    assert.equal(service.warmPoolStats().idle, 0, 'the warm entry was destroyed despite the close failure');
  } finally {
    await service.dispose().catch(() => {});
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
});

test('probeAdapter forwards ACP teardown diagnostics without failing the probe', async () => {
  const workspace = await createWorkspace();
  const service = createService({ [CLOSE_FAILURE]: '1' });
  const events = [];
  service.subscribe((event) => events.push(event));
  try {
    const report = await service.probeAdapter('diag-worker', workspace);
    assert.equal(report.ok, true, JSON.stringify(report.error));
    assert.ok(report.sessionId);

    const diagnostic = await waitForDiagnostic(
      events,
      (event) => event.scope === 'connection.session-close',
    );
    assert.ok(diagnostic.message.trim().length > 0, 'diagnostic message must not be empty');
    assert.doesNotMatch(diagnostic.message, /^undefined$/);
    assert.ok(diagnostic.message.trim().length > 0);
  } finally {
    await service.dispose().catch(() => {});
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
});

test('provider bookkeeping failures are reported instead of swallowed', async () => {
  const workspace = await createWorkspace();
  const service = createService();
  const events = [];
  service.subscribe((event) => events.push(event));
  const mockEntry = {
    type: 'http',
    name: 'mock-provider-endpoint',
    url: 'http://127.0.0.1:1/mcp',
    headers: [],
  };
  const removeProvider = service.addSessionMcpProvider({
    createAttachment() {
      return {
        entries: [mockEntry],
        bind() {
          throw new Error('provider bind boom');
        },
        discard() {},
      };
    },
    onSessionClosed() {
      throw new Error('provider close-bookkeeping boom');
    },
  });
  try {
    const view = await service.spawnSession({
      adapterId: 'diag-worker',
      cwd: workspace,
      workspaceMode: 'inherit',
      permissionPolicy: 'auto_allow',
    });
    const bindFailure = await waitForDiagnostic(
      events,
      (event) => event.scope === 'bind-session-mcp-attachment',
    );
    assert.match(bindFailure.message, /provider bind boom/);

    await service.closeSession(view.session.id);
    const closeFailure = await waitForDiagnostic(
      events,
      (event) => event.scope === 'notify-session-closed',
    );
    assert.match(closeFailure.message, /provider close-bookkeeping boom/);
    assert.equal(closeFailure.level, 'warning');
  } finally {
    removeProvider();
    await service.dispose().catch(() => {});
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
});

test('interactive warm cwd probe failures are reported instead of swallowed', async () => {
  const workspace = await createWorkspace();
  const service = createService();
  const events = [];
  service.subscribe((event) => events.push(event));
  try {
    const missing = path.join(workspace, 'does-not-exist');
    const result = service.prewarmInteractiveSession('diag-worker', missing);
    assert.equal(result.status, 'warming');

    const diagnostic = await waitForDiagnostic(
      events,
      (event) => event.scope === 'interactive-warm-cwd-probe',
    );
    assert.ok(diagnostic.message.trim().length > 0);
    assert.equal(diagnostic.level, 'warning');
  } finally {
    await service.dispose().catch(() => {});
    await fs.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
});