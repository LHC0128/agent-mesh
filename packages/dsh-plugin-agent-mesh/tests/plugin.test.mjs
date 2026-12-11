import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { apply, name } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');

test('Cordis plugin scaffold attaches agentMesh and disposes cleanly', async () => {
  assert.equal(name, 'agent-mesh');
  const disposers = [];
  const fakeCtx = {
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
  };

  const service = apply(fakeCtx);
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
