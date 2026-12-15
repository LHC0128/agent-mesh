import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AcpSessionManager, AcpWarmPool } from '../dist/index.js';

const cwd = path.dirname(fileURLToPath(import.meta.url));
const spec = {
  id: 'fake', title: 'Fake ACP Agent', tier: 'native-acp', command: process.execPath,
  args: [path.join(cwd, 'fixtures', 'fake-acp-server.mjs')],
};
const ask = 'NEED_ELICITATION';
const answer = { action: 'accept', content: { color: 'red' } };

test('form negotiation is opt-in even when a handler was provided', async (t) => {
  const manager = new AcpSessionManager();
  t.after(() => manager.closeAll());
  const session = await manager.spawn(spec, { cwd });
  const result = await manager.send(session.id, ask, { onElicitation: async () => answer });
  assert.equal(result._meta.elicitationCapabilities, undefined);
  assert.deepEqual(result._meta.answer, { action: 'cancel' });
});

test('warm form negotiation is isolated; handlers are session- and prompt-scoped', async (t) => {
  const pool = new AcpWarmPool({ sweepIntervalMs: 0 });
  const manager = new AcpSessionManager();
  t.after(() => Promise.all([manager.closeAll(), pool.drain()]));
  const request = { spec, cwd, enableElicitation: true };
  const warmed = await pool.warm(request);
  assert.equal(pool.acquire({ spec, cwd }), undefined);
  const prewarmed = pool.acquire(request);
  assert.equal(prewarmed, warmed);
  const session = await manager.spawn(spec, { cwd, prewarmed, enableElicitation: true });
  const seen = [];
  const onElicitation = async (params) => {
    seen.push(params.sessionId);
    return answer;
  };
  const result = await manager.send(session.id, ask, { onElicitation });
  assert.deepEqual(result._meta.elicitationCapabilities, { form: {} });
  assert.deepEqual(result._meta.answer, answer);
  for (const scope of ['OTHER_SESSION', 'REQUEST_SCOPE']) {
    const refused = await manager.send(session.id, `${ask} ${scope}`, { onElicitation });
    assert.deepEqual(refused._meta.answer, { action: 'cancel' });
  }
  assert.deepEqual((await manager.send(session.id, ask))._meta.answer, { action: 'cancel' });
  assert.deepEqual(seen, [session.acpSessionId]);
});

test('turn timeout aborts a pending question even if the handler never settles', { timeout: 15000 }, async (t) => {
  const manager = new AcpSessionManager();
  t.after(() => manager.closeAll());
  const session = await manager.spawn(spec, { cwd, enableElicitation: true });
  const controller = new AbortController();
  let questionSignal;
  const result = await manager.send(session.id, ask, {
    signal: controller.signal,
    onElicitation(_params, signal) {
      questionSignal = signal;
      setTimeout(() => controller.abort(), 10);
      return new Promise(() => {});
    },
  });
  assert.equal(questionSignal.aborted, true);
  assert.deepEqual(result._meta.answer, { action: 'cancel' });
  assert.deepEqual((await manager.send(session.id, ask, { onElicitation: async () => answer }))._meta.answer, answer);
});
