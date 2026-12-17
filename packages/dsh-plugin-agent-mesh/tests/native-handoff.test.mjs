import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { apply } from '../dist/index.js';
import { NativeHandoffStage, registerNativeHandoffInjection } from '../dist/native-handoff.js';

// Handing a conversation back to native DSH: the handoff is staged by the panel and enters the
// session's next DSH turn once, as a source-attributed context message (a DSH "context injection" row).

const bundle = (id = 'handoff_1') => ({
  id, sourceSessionId: 'conv-1', sourceAdapterId: 'minimax', sourceTitle: 't', mode: 'inline',
  messageCount: 2, totalChars: 10, preview: 'p', promptBlock: '<conversation_handoff>…</conversation_handoff>',
  createdAt: new Date(0).toISOString(),
});

function fakeAgents() {
  let handler = null;
  return {
    ctx: { on(event, fn, options) { assert.equal(event, 'agent/pre-step'); assert.equal(options?.prepend, true); handler = fn; return () => { handler = null; }; } },
    step: (sessionId, step, decision = { kind: 'enter', messages: [{ id: 'u' }] }, aborted = false) =>
      handler({ agent: { session: { id: sessionId } }, step, signal: { aborted } }, async () => decision),
    get handler() { return handler; },
  };
}

test('a staged handoff enters exactly one native turn as a notice-form context message', async () => {
  const stage = new NativeHandoffStage();
  const agents = fakeAgents();
  const [dispose] = registerNativeHandoffInjection(agents.ctx, stage);
  stage.stage('conv-1', bundle(), 'From MiniMax Code · 2 messages');

  assert.deepEqual((await agents.step('other', 1)).messages.length, 1, 'other sessions are untouched');
  assert.equal((await agents.step('conv-1', 2)).messages.length, 1, 'only the first step of a turn');
  assert.deepEqual(await agents.step('conv-1', 1, { kind: 'reject' }), { kind: 'reject' });

  const entered = await agents.step('conv-1', 1);
  assert.equal(entered.messages.length, 2);
  const injected = entered.messages[1];
  assert.equal(injected.role, 'user');
  assert.deepEqual(injected.content, [{ type: 'text', text: bundle().promptBlock }]);
  assert.equal(injected.source.kind, 'agent-mesh');
  assert.equal(injected.source.form, 'notice');
  assert.equal(injected.source.summary, 'From MiniMax Code · 2 messages');
  assert.ok(Object.isFrozen(injected) && Object.isFrozen(injected.source));
  assert.equal((await agents.step('conv-1', 1)).messages.length, 1, 'taken once');

  stage.stage('conv-1', bundle('handoff_2'), 'x'.repeat(200));
  assert.equal(stage.peek('conv-1').id, 'handoff_2');
  assert.equal(stage.cancel('conv-1'), true);
  assert.equal((await agents.step('conv-1', 1)).messages.length, 1, 'a cancelled handoff never enters');
  stage.stage('conv-1', bundle(), 'x'.repeat(200));
  assert.equal(stage.take('conv-1').summary.length, 120, 'summary bounded like DSH notices');
  dispose();
  assert.equal(agents.handler, null);
});

test('web routes stage, report and cancel a native handoff; the agents hook injects it', async () => {
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-native-handoff-'));
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-native-handoff-repo-'));
  const exact = new Map();
  const prefixes = new Map();
  const disposers = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const route = exact.get(url.pathname) || [...prefixes].find(([prefix]) => url.pathname.startsWith(prefix))?.[1];
    if (route) await route.handler(req, res); else res.writeHead(404).end();
  });
  const webServer = { register(route) { (route.kind === 'exact' ? exact : prefixes).set(route.path, route); return () => {}; } };
  const sessions = new Map([['conv-1', {
    id: 'conv-1', header: { cwd: repo },
    deriveMessages: () => [
      { role: 'user', source: { kind: 'user' }, content: 'Plan notes' },
      { role: 'assistant', content: [{ type: 'text', text: 'Write hello to notes.txt' }] },
    ],
  }]]);
  const agents = fakeAgents();
  const on = (event, listener) => { if (event === 'dispose') disposers.push(listener); return () => {}; };
  const ctx = {
    webServer, sessions, on,
    inject(deps, cb) {
      if (deps.includes('webServer')) cb({ webServer, on });
      if (deps.includes('sessions')) cb({ sessions, on });
      if (deps.includes('agents')) cb({ on: (event, fn, options) => (event === 'dispose' ? on(event, fn) : agents.ctx.on(event, fn, options)) });
      return () => {};
    },
  };
  apply(ctx, { configFile: path.join(cfgDir, 'config.json'), swarmDir: path.join(cfgDir, 'swarms') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  try {
    const staged = await post('/agent-mesh/api/handoff', {
      sourceSessionId: 'conv-1', sourceAdapterId: 'dsh', cwd: repo, stageNative: true, nativeSummary: 'From DSH · {count} messages',
    });
    assert.equal(staged.staged, true);
    const held = await fetch(`${base}/agent-mesh/api/handoff/native?dshSessionId=conv-1`).then((r) => r.json());
    assert.equal(held.handoff.id, staged.handoff.id);

    const entered = await agents.step('conv-1', 1);
    assert.equal(entered.messages[1].source.summary, 'From DSH · 2 messages', 'the server fills the count');
    assert.match(entered.messages[1].content[0].text, /Write hello to notes\.txt/);
    assert.equal((await fetch(`${base}/agent-mesh/api/handoff/native?dshSessionId=conv-1`).then((r) => r.json())).handoff, null);

    await post('/agent-mesh/api/handoff', { sourceSessionId: 'conv-1', sourceAdapterId: 'dsh', cwd: repo, stageNative: true });
    assert.deepEqual(await post('/agent-mesh/api/handoff/native/cancel', { dshSessionId: 'conv-1' }), { ok: true, cancelled: true });
    assert.equal((await agents.step('conv-1', 1)).messages.length, 1);
    const plain = await post('/agent-mesh/api/handoff', { sourceSessionId: 'conv-1', sourceAdapterId: 'dsh', cwd: repo });
    assert.equal(plain.staged, undefined, 'staging is opt-in');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const dispose of disposers) await dispose();
    await fs.rm(cfgDir, { recursive: true, force: true });
    await fs.rm(repo, { recursive: true, force: true });
  }
});
