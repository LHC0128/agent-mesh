import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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


function loadClientModule() {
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
  };
  return loaded.factory((name) => {
    assert.equal(name, 'react', `unexpected require(${name}) from client.js`);
    return fakeReact;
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
