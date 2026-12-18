import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeBindingRecord } from '../dist/index.js';

/**
 * Transcript restore: every state snapshot is lite, so a reloaded page must be able to pull the
 * saved conversation from the bindings endpoint instead of showing an empty pane forever.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

const ADAPTERS = [
  { id: 'qoder', title: 'Qoder CLI', found: true, enabled: true, command: 'qoder' },
  { id: 'dsh', title: 'DeepSeek Harness', found: true, enabled: true, command: 'dsh' },
];


function loadClientModule(overrides = {}) {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);
  assert.ok(loaded?.factory, 'client.js must register a module factory');
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'Fragment',
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: () => ({ current: null }),
    ...overrides,
  };
  return loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    if (
      name === '@deepseek-ai/dsh-client-ui-primitives/client' ||
      name === '@deepseek-ai/dsh-client-ui-primitives'
    ) {
      return null;
    }
    assert.fail(`unexpected require(${name}) from client.js`);
  });
}


function stubFetch(handler) {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return handler(url, options);
  };
  return {
    calls,
    restore: () => {
      globalThis.fetch = previous;
    },
  };
}


const jsonResponse = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });


/** A lite snapshot: bindings arrive without messages, exactly like the SSE frame after a reload. */
function liteSnapshot(bindings) {
  return { adapters: ADAPTERS, sessions: [], pendingApprovals: [], bindings };
}


test('100 completed Markdown bodies survive 20 streaming updates without rebuilding', () => {
  const refs = [];
  let cursor = 0;
  let built = 0;
  const { TranscriptView } = loadClientModule({
    useRef(initial) {
      const index = cursor++;
      return refs[index] ??= { current: initial };
    },
    createElement(type, props, ...children) {
      if (props?.text?.startsWith('history-') && props.streaming === false) built++;
      return { type, props: props || {}, children };
    },
  }).__testables;
  const history = Array.from({ length: 100 }, (_, i) => ({
    id: `a${i}`, role: 'assistant', text: `history-${i}`,
  }));
  function render(i) {
    cursor = 0;
    TranscriptView({
      pair: 'large:qoder', adapterId: 'qoder', busy: true,
      messages: [...history, { id: 'live', role: 'assistant', text: `delta-${i}`, streaming: true }],
    });
  }
  render(0);
  assert.equal(built, 100);
  for (let i = 1; i <= 20; i++) render(i);
  assert.equal(built, 100);
  history[10] = { ...history[10], text: 'history-edited' };
  render(21);
  assert.equal(built, 101);
});

test('versioned conversation shares its pending read with send and ignores stale results', async () => {
  const { store } = loadClientModule().__testables;
  const binding = { adapterId: 'qoder', updatedAt: 't1' };
  const pending = Promise.withResolvers();
  const fetcher = stubFetch(() => pending.promise);
  try {
    store.applySnapshot(liteSnapshot({ '甲:1': binding, other: binding }));
    store.ensureTranscript('甲:1:qoder');
    const wait = store.restoreBeforeSend('甲:1', 'qoder');
    assert.equal(fetcher.calls.length, 1);
    assert.equal(fetcher.calls[0].url, `/agent-mesh/api/bindings?id=${encodeURIComponent('甲:1')}`);
    store.applySnapshot(liteSnapshot({ other: binding }));
    const record = { ...binding, messages: [{ id: 'u', role: 'user', text: 'old' }] };
    pending.resolve(jsonResponse({ bindings: { '甲:1': record, other: record } }));
    assert.equal(await wait, false);
    assert.equal(store.messagesByPair.size, 0);
  } finally { fetcher.restore(); }
});

test('failed restore blocks the first write, retry merges only the selected pair', async () => {
  const { store } = loadClientModule().__testables;
  const binding = { adapterId: 'qoder', updatedAt: 't1' };
  const messages = [{ id: 'old', role: 'user', text: 'prior turn' }];
  store.applySnapshot(liteSnapshot({ chat: binding, other: binding }));
  let failed = true;
  const record = { ...binding, messages };
  const fetcher = stubFetch(() => failed ? jsonResponse({}, false) : jsonResponse({ bindings: { chat: record, other: record } }));
  try {
    assert.equal(await store.restoreBeforeSend('chat', 'qoder'), false);
    failed = false;
    assert.equal(await store.restoreBeforeSend('chat', 'qoder'), true);
    assert.deepEqual(store.messagesByPair.get('chat:qoder'), messages);
    assert.equal(store.messagesByPair.has('other:qoder'), false);
    assert.equal(fetcher.calls.length, 2);
  } finally { fetcher.restore(); }
});

test('closing a member while history loads releases its caches and ignores a late plan', async () => {
  const { store } = loadClientModule().__testables;
  const id = 'member-1';
  const session = { id, adapterId: 'qoder', status: 'idle' };
  store.applySnapshot({ ...liteSnapshot({}), sessions: [{ session }] });
  const pending = Promise.withResolvers();
  const fetcher = stubFetch(() => pending.promise);
  try {
    const read = store.loadSessionHistory(id);
    store.appendTurnEvent(id, { type: 'text_delta', text: 'live' });
    store.commandsBySession.set(id, [{ name: 'help' }]);
    store.applySnapshot(liteSnapshot({}));
    pending.resolve(jsonResponse({ session: { ...session, plan: [{ content: 'old' }], recentEvents: [{ type: 'text_delta', text: 'old' }] } }));
    await read;
    for (const cache of [store.activityBySession, store.commandsBySession, store.hydratedFeedSessions, store.sessionFeedBySessionId]) {
      assert.equal(cache.has(id), false);
    }
  } finally { fetcher.restore(); }
});

test('live plan clear wins over an older member history response', async () => {
  const { store } = loadClientModule().__testables;
  const pending = Promise.withResolvers();
  const fetcher = stubFetch(() => pending.promise);
  try {
    const read = store.loadSessionHistory('worker');
    store.appendTurnEvent('worker', { type: 'plan_cleared' });
    pending.resolve(jsonResponse({ session: { id: 'worker', plan: [{ content: 'stale' }] } }));
    await read;
    assert.equal(store.activityBySession.get('worker').plan, null);
  } finally { fetcher.restore(); }
});

test('an empty conversation restores its saved transcript from GET /api/bindings', async () => {
  const { store } = loadClientModule().__testables;
  const fetcher = stubFetch((url) =>
    url === '/agent-mesh/api/bindings'
      ? jsonResponse({
          bindings: {
            'dsh-1': {
              adapterId: 'qoder',
              messages: [
                { id: 'm1', role: 'user', text: '把 parser 拆成三个模块' },
                { id: 'm2', role: 'assistant', text: '拆好了' },
              ],
            },
            'dsh-2': { adapterId: 'qoder', messages: [] },
          },
        })
      : jsonResponse({}),
  );

  try {
    store.applySnapshot(liteSnapshot({ 'dsh-1': { adapterId: 'qoder' }, 'dsh-2': { adapterId: 'qoder' } }));
    assert.equal(store.messageCount('dsh-1'), 0, 'the lite snapshot itself never carries a transcript');
    assert.equal(store.transcriptsLoaded, false);

    store.ensureTranscript('dsh-1:qoder');
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.deepEqual(
      (store.messagesByPair.get('dsh-1:qoder') || []).map((m) => [m.role, m.text]),
      [
        ['user', '把 parser 拆成三个模块'],
        ['assistant', '拆好了'],
      ],
      'the saved messages must come back, in order',
    );
    assert.equal(store.messageCount('dsh-1'), 2);
    assert.equal(fetcher.calls.length, 1, 'one request restores every conversation');

    // A session with no saved history must not ask again: the answer was already on the wire.
    store.ensureTranscript('dsh-2:qoder');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fetcher.calls.length, 1);
    assert.equal(store.transcriptsLoaded, true);
  } finally {
    fetcher.restore();
  }
});


test('restoring never rewinds a transcript that already carries live messages', async () => {
  const { store } = loadClientModule().__testables;
  store.applySnapshot(liteSnapshot({ 'dsh-1': { adapterId: 'qoder' } }));
  store.messagesByPair.set('dsh-1:qoder', [
    { id: 'live-1', role: 'user', text: '把 parser 拆成三个模块' },
    { id: 'live-2', role: 'assistant', text: '正在拆…', streaming: true },
  ]);
  const fetcher = stubFetch(() =>
    jsonResponse({
      bindings: {
        'dsh-1': { adapterId: 'qoder', messages: [{ id: 'old-1', role: 'user', text: '上一轮' }] },
      },
    }),
  );

  try {
    await store.hydrateTranscripts();
    assert.deepEqual(
      (store.messagesByPair.get('dsh-1:qoder') || []).map((m) => m.id),
      ['live-1', 'live-2'],
      'a pair with messages in memory must not be refilled',
    );
  } finally {
    fetcher.restore();
  }
});


test('a reconnect completes a partial swarm reply once without erasing live rows or rewinding newer text', async () => {
  const { store } = loadClientModule().__testables;
  const binding = { adapterId: 'dsh', acpSessionId: 'coord', updatedAt: 't1' };
  const snapshot = {
    ...liteSnapshot({ chat: binding }),
    sessions: [{ session: { id: 'coord', status: 'idle', adapterId: 'dsh' } }],
    swarms: [{ swarm: { id: 'sw' }, coordinatorSessionId: 'coord', members: [], board: [] }],
  };
  store.applySnapshot(snapshot);
  const user = { id: 'u1', role: 'user', text: '解释方程' };
  const receipt = { id: 's', role: 'tool', kind: 'swarm_receipt', text: '已启动' };
  const partial = { id: 'a1', role: 'assistant', text: '方程', streaming: true };
  store.messagesByPair.set('chat:dsh', [user, receipt, partial]);
  store.transcriptsLoaded = true;
  const saved = [user, { id: 'a2', role: 'assistant', text: '方程的解' }];
  const fetcher = stubFetch(() => jsonResponse({ bindings: { chat: { ...binding, messages: saved } } }));
  const original = globalThis.EventSource;
  globalThis.EventSource = class { close() {} };
  try {
    store.connectSse();
    const reconnect = async (updatedAt) => {
      store.es.onmessage({ data: JSON.stringify({
        ...snapshot, type: 'snapshot', bindings: { chat: { ...binding, updatedAt } },
      }) });
      await store.transcriptsLoading;
    };
    await reconnect('t2');
    await reconnect('t2');
    assert.equal(fetcher.calls.length, 1);
    assert.deepEqual(store.messagesByPair.get('chat:dsh'), [
      user, receipt, { ...partial, streaming: false, text: '方程的解' },
    ]);
    store.appendTurnEvent('coord', { type: 'text_delta', text: '更多内容' });
    await reconnect('t3');
    assert.equal(store.messagesByPair.get('chat:dsh').at(-1).text, '更多内容');
    assert.equal(store.messagesByPair.get('chat:dsh').at(-1).streaming, true);
  } finally {
    store.release();
    globalThis.EventSource = original;
    fetcher.restore();
  }
});

test('reconnect reconciles a settled remote turn once and ignores the old EventSource', async () => {
  const { store } = loadClientModule().__testables;
  const user = { id: 'u', role: 'user', text: 'question' };
  const complete = { id: 'remote', role: 'assistant', text: 'complete' };
  const binding = { adapterId: 'qoder', updatedAt: 't2', hasMessages: true };
  const fetcher = stubFetch(() => jsonResponse({ bindings: { chat: { ...binding, messages: [user, complete] } } }));
  const original = globalThis.EventSource;
  globalThis.EventSource = class { close() {} };
  try {
    store.applySnapshot(liteSnapshot({ chat: { ...binding, updatedAt: 't1' } }));
    store.messagesByPair.set('chat:qoder', [user, { id: 'here', role: 'assistant', text: 'com', streaming: true }]);
    store.connectSse();
    const old = store.es;
    store.release();
    store.connectSse();
    const event = { data: JSON.stringify({ ...liteSnapshot({ chat: binding, cold: binding }), type: 'snapshot', swarms: [] }) };
    store.es.onmessage(event);
    store.ensureTranscript('chat:qoder');
    await store.transcriptsLoading;
    old.onmessage({ data: JSON.stringify({ type: 'bindings_updated', bindings: {} }) });
    store.es.onmessage(event);
    assert.equal(fetcher.calls.length, 1);
    assert.equal(fetcher.calls[0].url, '/agent-mesh/api/bindings?id=chat');
    assert.equal(store.transcriptReady('chat', 'qoder'), true);
    assert.equal(store.bindings.chat.updatedAt, 't2');
    assert.deepEqual(store.messagesByPair.get('chat:qoder').map((row) => row.text), ['question', 'complete']);
  } finally {
    store.release();
    globalThis.EventSource = original;
    fetcher.restore();
  }
});

test('a DSH-native session has no saved transcript to ask for', async () => {
  const { store } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({ bindings: {} }));
  try {
    store.ensureTranscript('dsh-3:dsh');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fetcher.calls.length, 0, 'agent-mesh owns no binding for a native DSH chat');
  } finally {
    fetcher.restore();
  }
});


test('a failed restore stays retryable instead of showing an empty pane forever', async () => {
  const { store } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({ error: 'boom' }, false));
  try {
    store.applySnapshot(liteSnapshot({ 'dsh-1': { adapterId: 'qoder' } }));
    await store.hydrateTranscripts();
    assert.equal(store.transcriptsLoaded, false);
    store.ensureTranscript('dsh-1:qoder');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fetcher.calls.length, 2, 'the next opened conversation retries the restore');
  } finally {
    fetcher.restore();
  }
});

test('binding persistence preserves toolCallId, status, and kind across normalizeBindingRecord and restore', async () => {
  const normalized = normalizeBindingRecord('dsh-tools', {
    adapterId: 'codex',
    messages: [
      { id: 'u1', role: 'user', text: '检查文件' },
      {
        id: 't1',
        role: 'tool',
        text: 'File /D:/Code/README.md',
        toolCallId: 'tc-read-1',
        status: 'completed',
        kind: 'read',
      },
    ],
  });
  assert.ok(normalized);
  assert.deepEqual(normalized.messages[1], {
    id: 't1',
    role: 'tool',
    text: 'File /D:/Code/README.md',
    toolCallId: 'tc-read-1',
    status: 'completed',
    kind: 'read',
  });

  const { store, groupTranscriptItems } = loadClientModule().__testables;
  const fetcher = stubFetch((url) =>
    url === '/agent-mesh/api/bindings'
      ? jsonResponse({ bindings: { 'dsh-tools': normalized } })
      : jsonResponse({}),
  );
  try {
    store.applySnapshot(liteSnapshot({ 'dsh-tools': { adapterId: 'codex' } }));
    await store.hydrateTranscripts();
    const restored = store.messagesByPair.get('dsh-tools:codex') || [];
    assert.equal(restored[1].toolCallId, 'tc-read-1');
    assert.equal(restored[1].status, 'completed');
    assert.equal(restored[1].kind, 'read');
    assert.deepEqual(groupTranscriptItems(restored).map((i) => i.kind), ['message', 'log']);
  } finally {
    store.release();
    fetcher.restore();
  }
});

test('a non-swarm pair with mid-turn SSE tool/thought events restores prior turns without duplicating live tool calls', async () => {
  const { store } = loadClientModule().__testables;
  store.applySnapshot({
    ...liteSnapshot({ 'dsh-mid': { adapterId: 'qoder', acpSessionId: 'acp-mid' } }),
    sessions: [{ session: { id: 'acp-mid', status: 'running', adapterId: 'qoder' } }],
  });
  // Mid-turn SSE events arrive before /api/bindings has hydrated (no user prompt in memory yet).
  store.appendTurnEvent('acp-mid', { type: 'thought_delta', text: '正在定位' });
  store.appendTurnEvent('acp-mid', {
    type: 'tool_call',
    toolCallId: 'tc-overlap',
    title: 'read_file a.ts',
    status: 'completed',
    kind: 'read',
  });
  store.appendTurnEvent('acp-mid', {
    type: 'tool_call',
    toolCallId: 'tc-live-only',
    title: 'read_file b.ts',
    status: 'in_progress',
    kind: 'read',
  });

  const saved = [
    { id: 'u1', role: 'user', text: '第一轮问题' },
    { id: 'a1', role: 'assistant', text: '第一轮回答' },
    { id: 'u2', role: 'user', text: '第二轮问题' },
    {
      id: 't-saved',
      role: 'tool',
      text: 'read_file a.ts',
      toolCallId: 'tc-overlap',
      status: 'pending',
      kind: 'read',
    },
  ];
  const fetcher = stubFetch((url) =>
    url === '/agent-mesh/api/bindings'
      ? jsonResponse({ bindings: { 'dsh-mid': { adapterId: 'qoder', acpSessionId: 'acp-mid', messages: saved } } })
      : jsonResponse({}),
  );

  try {
    store.ensureTranscript('dsh-mid:qoder');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const merged = store.messagesByPair.get('dsh-mid:qoder') || [];
    assert.deepEqual(
      merged.map((m) => [m.role, m.toolCallId || m.text, m.status || '']),
      [
        ['user', '第一轮问题', ''],
        ['assistant', '第一轮回答', ''],
        ['user', '第二轮问题', ''],
        ['tool', 'tc-overlap', 'completed'],
        ['thought', '正在定位', ''],
        ['tool', 'tc-live-only', 'in_progress'],
      ],
    );
  } finally {
    store.release();
    fetcher.restore();
  }
});

test('smart transcript trimming preserves earlier user and assistant turns when tool bursts exceed 150 items', () => {
  const { trimTranscriptMessages, store } = loadClientModule().__testables;
  const raw = [];
  raw.push({ id: 'u-1', role: 'user', text: '第一轮提问' });
  for (let i = 0; i < 60; i += 1) {
    raw.push({ id: `t1-${i}`, role: 'tool', text: `t1-${i}`, toolCallId: `c1-${i}`, status: 'completed' });
  }
  raw.push({ id: 'a-1', role: 'assistant', text: '第一轮长回复' });
  raw.push({ id: 'u-2', role: 'user', text: '第二轮提问' });
  for (let i = 0; i < 110; i += 1) {
    raw.push({ id: `t2-${i}`, role: 'tool', text: `t2-${i}`, toolCallId: `c2-${i}`, status: 'completed' });
  }
  raw.push({ id: 'a-2', role: 'assistant', text: '第二轮回复' });
  assert.ok(raw.length > 150);

  const uiTrimmed = trimTranscriptMessages(raw, 150);
  assert.equal(uiTrimmed.length, 150);
  assert.deepEqual(
    uiTrimmed.filter((m) => m.role === 'user' || m.role === 'assistant').map((m) => m.id),
    ['u-1', 'a-1', 'u-2', 'a-2'],
    'UI trimming must drop oldest tool/thought records before evicting user/assistant turns',
  );

  const normalized = normalizeBindingRecord('dsh-trim', { adapterId: 'qoder', messages: raw });
  assert.ok(normalized);
  assert.equal(normalized.messages.length, 150);
  assert.deepEqual(
    normalized.messages.filter((m) => m.role === 'user' || m.role === 'assistant').map((m) => m.id),
    ['u-1', 'a-1', 'u-2', 'a-2'],
    'backend normalizeBindingRecord must preserve earlier turns when trimming past 150',
  );

  for (const m of raw) {
    store.appendMessage('dsh-cap:qoder', m);
  }
  const stored = store.messagesByPair.get('dsh-cap:qoder') || [];
  assert.equal(stored.length, 150);
  assert.equal(stored[0].text, '第一轮提问');
  assert.equal(stored.some((m) => m.text === '第一轮长回复'), true);
});

test('a settled restore adopts local row ids when server-saved rows carry different ids', async () => {
  const { store, groupTranscriptItems, groupTranscriptTurns } = loadClientModule().__testables;
  const binding = { adapterId: 'qoder', updatedAt: 't1' };
  store.applySnapshot(liteSnapshot({ chat: binding }));
  store.messagesByPair.set('chat:qoder', [
    { id: 'local-u1', role: 'user', text: '总结一下' },
    { id: 'local-a1', role: 'assistant', text: '总结', streaming: true },
  ]);
  const keys = () => groupTranscriptTurns(groupTranscriptItems(store.messagesByPair.get('chat:qoder') || []))
    .map((turn) => turn.key);
  const before = keys();
  const saved = [
    { id: 'board-post-7', role: 'user', text: '总结一下' },
    { id: 'uuid-server-8', role: 'assistant', text: '总结完成' },
  ];
  const fetcher = stubFetch(() => jsonResponse({ bindings: { chat: { ...binding, messages: saved } } }));
  try {
    assert.equal(await store.restoreBeforeSend('chat', 'qoder'), true);
    const rows = store.messagesByPair.get('chat:qoder') || [];
    assert.deepEqual(rows.map((row) => row.id), ['local-u1', 'local-a1'], 'the rows on screen keep their ids');
    assert.deepEqual(rows.map((row) => row.text), ['总结一下', '总结完成'], 'server text stays authoritative');
    assert.equal(rows[1].streaming, false);
    assert.deepEqual(keys(), before, 'turn keys must not change or the settled conversation remounts');
  } finally {
    fetcher.restore();
  }
});
