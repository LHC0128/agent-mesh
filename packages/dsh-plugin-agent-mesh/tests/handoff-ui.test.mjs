import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

let hookIndex = 0;
const hookState = [];

function loadUi() {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);

  const effects = [];
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'Fragment',
    useState: (initial) => {
      const idx = hookIndex++;
      if (!(idx in hookState)) {
        hookState[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const set = (next) => {
        hookState[idx] = typeof next === 'function' ? next(hookState[idx]) : next;
      };
      return [hookState[idx], set];
    },
    useEffect: (fn) => {
      effects.push(fn);
    },
    useLayoutEffect: (fn) => {
      effects.push(fn);
    },
    useRef: (initial) => {
      const idx = hookIndex++;
      if (!(idx in hookState)) hookState[idx] = { current: initial };
      return hookState[idx];
    },
  };

  const ctx = {
    locale: {
      bind: () => (k) => k,
      register: () => () => {},
      subscribe: () => () => {},
    },
    effect: () => () => {},
    slots: { inject: () => () => {}, register: () => () => {} },
    get: () => undefined,
  };

  const mod = loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    if (
      name === '@deepseek-ai/dsh-client-ui-primitives/client' ||
      name === '@deepseek-ai/dsh-client-ui-primitives'
    ) {
      return null;
    }
    assert.fail(`unexpected require(${name}) from client.js`);
  });
  mod.apply(ctx);
  return { mod, effects };
}

function flatten(node) {
  if (!node || typeof node !== 'object') return [];
  const children = Array.isArray(node.children) ? node.children : [];
  const propChildren = Array.isArray(node.props?.children)
    ? node.props.children
    : node.props?.children
      ? [node.props.children]
      : [];
  const out = [node];
  for (const child of [...children, ...propChildren]) {
    out.push(...flatten(child));
  }
  return out;
}

function renderLoaded(Component, props, loaded) {
  hookIndex = 0;
  loaded.effects.length = 0;
  const tree = Component(props);
  return { nodes: flatten(tree), effects: loaded.effects };
}

test('HandoffCard renders metadata, expands preview, and calls onRemove', () => {
  hookState.length = 0;
  const loaded = loadUi();
  const { HandoffCard } = loaded.mod.__testables;

  let removed = 0;
  const handoff = {
    id: 'handoff_001122334455',
    sourceSessionId: 's1',
    sourceAdapterId: 'antigravity',
    sourceTitle: 'Auth plan',
    mode: 'file',
    filePath: '.agent-mesh/handoffs/handoff_001122334455.md',
    messageCount: 16,
    totalChars: 8400,
    preview: 'Final agreed JWT structure',
    promptBlock: '<conversation_handoff>full details</conversation_handoff>',
    createdAt: '2026-12-16T00:00:00.000Z',
  };

  const first = renderLoaded(HandoffCard, { handoff, onRemove: () => { removed += 1; } }, loaded);
  const preview = first.nodes.find((n) => n.props?.className === 'am-handoff-preview');
  assert.ok(preview);
  assert.equal(preview.children[0], 'Final agreed JWT structure');
  assert.equal(first.nodes.find((n) => n.props?.className === 'am-handoff-body'), undefined);

  const toggleBtn = first.nodes.find(
    (n) => n.type === 'button' && n.props?.['aria-expanded'] === 'false',
  );
  assert.ok(toggleBtn);
  toggleBtn.props.onClick();

  const expanded = renderLoaded(HandoffCard, { handoff, onRemove: () => { removed += 1; } }, loaded);
  const body = expanded.nodes.find((n) => n.props?.className === 'am-handoff-body');
  assert.ok(body);
  assert.equal(body.children[0], '<conversation_handoff>full details</conversation_handoff>');

  const closeBtn = expanded.nodes.find((n) => n.props?.className === 'am-chip-x');
  assert.ok(closeBtn);
  closeBtn.props.onClick();
  assert.equal(removed, 1);
});

test('groupTranscriptItems preserves handoff_receipt in main timeline instead of collapsing it', () => {
  const { mod } = loadUi();
  const { groupTranscriptItems, formatHandoffReceipt, handoffQuoteSummary } = mod.__testables;

  const receipt = formatHandoffReceipt({
    id: 'handoff_abcdef123456',
    sourceSessionId: 's1',
    sourceAdapterId: 'qoder',
    sourceTitle: 'Qoder chat',
    mode: 'inline',
    messageCount: 4,
    totalChars: 300,
    preview: 'Done',
    promptBlock: '<conversation_handoff />',
    createdAt: '2026-12-16T00:00:00.000Z',
  });
  assert.match(receipt, /Qoder/);
  assert.match(receipt, /4/);

  const summary = handoffQuoteSummary({
    id: 'handoff_abcdef123456',
    sourceSessionId: 's1',
    sourceAdapterId: 'qoder',
    sourceTitle: 'Qoder chat',
    mode: 'inline',
    messageCount: 4,
    totalChars: 300,
    preview: 'Done',
    promptBlock: '<conversation_handoff />',
    createdAt: '2026-12-16T00:00:00.000Z',
  });
  assert.match(summary.title, /Qoder/);
  assert.equal(summary.body, 'Done');

  const items = groupTranscriptItems([
    { id: 'r1', role: 'tool', kind: 'handoff_receipt', text: receipt },
    { id: 'u1', role: 'user', text: 'Continue' },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, 'message');
  assert.equal(items[0].message.kind, 'handoff_receipt');
});

test('ComposerAgentSwitch injects pending handoff into native DSH inputActions and clears it', () => {
  hookState.length = 0;
  const loaded = loadUi();
  const { ComposerAgentSwitch, store } = loaded.mod.__testables;

  const targetSessionId = 'native-dsh-target-1';
  store.adapters = [{ id: 'qoder', found: true, enabled: true, title: 'Qoder' }];
  store.setPendingHandoff(targetSessionId, {
    id: 'handoff_112233445566',
    sourceSessionId: 'ext-1',
    sourceAdapterId: 'qoder',
    sourceTitle: 'Qoder chat',
    mode: 'inline',
    messageCount: 2,
    totalChars: 120,
    preview: 'Agreed plan',
    promptBlock: '<conversation_handoff>Agreed plan</conversation_handoff>',
    createdAt: '2026-12-16T00:00:00.000Z',
  });

  const quoted = [];
  const { effects } = renderLoaded(
    ComposerAgentSwitch,
    {
      sessionId: targetSessionId,
      useSession: (sel) => sel({ blank: true }),
      inputActions: {
        insertQuote: (text, summary) => {
          quoted.push({ text, summary });
          return true;
        },
        setDraft: () => {},
      },
    },
    loaded,
  );

  for (const effect of effects) effect();

  assert.equal(quoted.length, 1);
  assert.equal(quoted[0].text, '<conversation_handoff>Agreed plan</conversation_handoff>');
  assert.match(quoted[0].summary.title, /Qoder/);
  assert.equal(store.pendingHandoffBySession.has(targetSessionId), false);
});

test('ComposerAgentSwitch takes a non-blank native chat over in place: history stays visible, handoff staged, no new session', async () => {
  hookState.length = 0;
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);

  const renames = [];
  const opened = [];
  const fetchCalls = [];
  const prevFetch = globalThis.fetch;
  const handoff = {
    id: 'handoff_fedcba654321',
    sourceSessionId: 'dsh-src-1',
    sourceAdapterId: 'dsh',
    sourceTitle: 'Desktop check',
    mode: 'inline',
    messageCount: 2,
    totalChars: 80,
    preview: 'Checked files on Desktop',
    promptBlock: '<conversation_handoff>Checked files</conversation_handoff>',
    createdAt: '2026-12-16T00:00:00.000Z',
  };
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    fetchCalls.push({ url: u, init });
    const payload = u.endsWith('/agent-mesh/api/handoff')
      ? {
          handoff,
          transcript: [
            { role: 'user', text: 'Check the Desktop files' },
            { role: 'assistant', text: 'Checked files on Desktop' },
          ],
        }
      : { binding: { dshSessionId: 'dsh-src-1', adapterId: 'qoder' } };
    return {
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    };
  };

  let pendingWhenOpened = null;
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'Fragment',
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useRef: (initial) => ({ current: initial }),
  };

  const ctx = {
    locale: {
      bind: () => (k) => k,
      register: () => () => {},
      subscribe: () => () => {},
    },
    effect: () => () => {},
    slots: { inject: () => () => {}, register: () => () => {} },
    get: (key) => {
      if (key === 'sessions') {
        return {
          create: async () => 'dsh-new-1',
          list: {
            getSnapshot: () => ({
              phase: 'ready',
              byId: {
                'dsh-src-1': { id: 'dsh-src-1', blank: false, title: 'Desktop check', cwd: 'D:/repo' },
                'dsh-new-1': { id: 'dsh-new-1', blank: true },
              },
            }),
          },
          using: async (_id, _opts, fn) =>
            fn({ binding: { session: { rename: (title) => renames.push(title) } } }),
        };
      }
      if (key === 'uiWorkspace') {
        return {
          openSession: (id) => {
            opened.push(id);
            pendingWhenOpened = mod.__testables.store.pendingHandoffBySession.get(id) || null;
          },
        };
      }
      if (key === 'workspaces') {
        return { list: { getSnapshot: () => ({ items: [] }) } };
      }
      return undefined;
    },
  };

  const mod = loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    if (
      name === '@deepseek-ai/dsh-client-ui-primitives/client' ||
      name === '@deepseek-ai/dsh-client-ui-primitives'
    ) {
      return null;
    }
    assert.fail(`unexpected require(${name}) from client.js`);
  });
  mod.apply(ctx);
  const { ComposerAgentSwitch, AgentSwitch, store } = mod.__testables;
  store.sseState = 'open';
  store.adapters = [
    { id: 'dsh', found: true, enabled: true, title: 'DeepSeek Harness' },
    { id: 'qoder', found: true, enabled: true, title: 'Qoder CLI' },
  ];

  try {
    // Pass useSession returning `{}` so `ComposerAgentSwitch` exercises the host list `blank === false` fallback.
    const rendered = renderLoaded(
      ComposerAgentSwitch,
      {
        sessionId: 'dsh-src-1',
        useSession: () => ({}),
      },
      { mod, effects: [] },
    );
    const agentSwitch = rendered.nodes.find((n) => n.type === AgentSwitch);
    assert.ok(agentSwitch, 'ComposerAgentSwitch must render AgentSwitch');
    agentSwitch.props.onPick('qoder');

    await new Promise((resolve) => setTimeout(resolve, 25));

    const handoffCall = fetchCalls.find((c) => c.url.endsWith('/agent-mesh/api/handoff'));
    assert.ok(handoffCall);
    const handoffBody = JSON.parse(handoffCall.init.body);
    assert.equal(handoffBody.sourceSessionId, 'dsh-src-1');
    assert.equal(handoffBody.sourceAdapterId, 'dsh');
    assert.equal(handoffBody.sourceTitle, 'Desktop check');
    assert.equal(handoffBody.includeTranscript, true);

    // Same conversation: nothing new is created or opened, and the host title is untouched.
    assert.deepEqual(opened, []);
    assert.equal(pendingWhenOpened, null);
    assert.deepEqual(renames, []);
    assert.equal(store.targetFor('dsh-src-1'), 'qoder');
    assert.equal(store.pendingHandoffBySession.get('dsh-src-1')?.id, handoff.id);
    const rows = store.messagesByPair.get('dsh-src-1:qoder') || [];
    assert.deepEqual(rows.map((r) => [r.role, r.kind || '', r.adapterId || '']), [
      ['user', '', ''],
      ['assistant', '', 'dsh'],
      ['tool', 'agent_switch', 'qoder'],
    ]);
    const bindCall = fetchCalls.find((c) => c.url.includes('/agent-mesh/api/bindings/dsh-src-1'));
    assert.ok(bindCall);
    const body = JSON.parse(bindCall.init.body);
    assert.equal(body.adapterId, 'qoder');
    assert.equal(body.title, 'Desktop check');
    assert.equal(body.messages.length, 3);
    assert.equal(body.messages[1].adapterId, 'dsh');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

function stubFetch(handoffPayload) {
  const calls = [];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, init, body: init?.body ? JSON.parse(init.body) : undefined });
    const payload = u.endsWith('/agent-mesh/api/handoff')
      ? handoffPayload
      : u.includes('/agent-mesh/api/bindings/')
        ? { binding: { dshSessionId: 'conv-1', adapterId: 'x', updatedAt: new Date().toISOString() } }
        : { ok: true };
    return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) };
  };
  return { calls, restore: () => (globalThis.fetch = prev) };
}

const SWITCH_HANDOFF = {
  id: 'handoff_aabbccddeeff',
  sourceSessionId: 'conv-1',
  sourceAdapterId: 'claude',
  sourceTitle: 'Login API',
  mode: 'inline',
  messageCount: 2,
  totalChars: 60,
  preview: 'Use JWT',
  promptBlock: '<conversation_handoff>Use JWT</conversation_handoff>',
  createdAt: '2026-12-16T00:00:00.000Z',
};

test('carryRowsAcrossSwitch stamps the speaker, drops rewind cursors and streaming rows, and collapses a trailing divider', () => {
  hookState.length = 0;
  const { carryRowsAcrossSwitch } = loadUi().mod.__testables;
  const rows = carryRowsAcrossSwitch(
    [
      { id: 'u1', role: 'user', text: 'Plan login', cursorId: 'c-1' },
      { id: 'a1', role: 'assistant', text: 'Use JWT' },
      { id: 'a0', role: 'assistant', text: 'older', adapterId: 'dsh' },
      { id: 's1', role: 'assistant', text: 'partial', streaming: true },
      { id: 'd1', role: 'tool', kind: 'agent_switch', text: 'switched', adapterId: 'claude' },
    ],
    'claude',
  );
  assert.deepEqual(rows, [
    { id: 'u1', role: 'user', text: 'Plan login' },
    { id: 'a1', role: 'assistant', text: 'Use JWT', adapterId: 'claude' },
    { id: 'a0', role: 'assistant', text: 'older', adapterId: 'dsh' },
  ]);
});

test('switchAgentInPlace keeps the conversation: closes the old session (keeping its worktree), moves history, stages the handoff, clears catalog ids', async () => {
  hookState.length = 0;
  const { mod } = loadUi();
  const { switchAgentInPlace, store } = mod.__testables;
  store.sseState = 'open';
  store.adapters = [
    { id: 'claude', found: true, enabled: true, title: 'Claude' },
    { id: 'codex', found: true, enabled: true, title: 'Codex' },
  ];
  store.targetBySession.set('conv-1', 'claude');
  store.messagesByPair.set('conv-1:claude', [
    { id: 'u1', role: 'user', text: 'Plan login', cursorId: 'c-1' },
    { id: 'a1', role: 'assistant', text: 'Use JWT' },
  ]);
  store.boundSessionByPair.set('conv-1:claude', 'acp-1');
  store.sessions = [{ session: { id: 'acp-1', status: 'idle', cwd: 'D:/repo', adapterId: 'claude' }, workspaceMode: 'inherit' }];
  const net = stubFetch({ handoff: SWITCH_HANDOFF });
  try {
    const switched = await switchAgentInPlace({ sessionId: 'conv-1', fromAdapterId: 'claude', toAdapterId: 'codex' });
    assert.equal(switched, true);
    const handoffCall = net.calls.find((c) => c.url.endsWith('/agent-mesh/api/handoff'));
    assert.equal(handoffCall.body.sourceAdapterId, 'claude');
    assert.equal(handoffCall.body.includeTranscript, undefined);
    // The source transcript is saved before the handoff is cut from it.
    const firstBind = net.calls.findIndex((c) => c.url.includes('/bindings/conv-1'));
    assert.ok(firstBind >= 0 && firstBind < net.calls.indexOf(handoffCall));
    const close = net.calls.find((c) => c.url.includes('acp-1') && c.url.endsWith('/close'));
    assert.ok(close, 'previous Agent session is closed');
    assert.equal(close.body.removeWorktree, false);

    assert.equal(store.targetFor('conv-1'), 'codex');
    assert.equal(store.messagesByPair.has('conv-1:claude'), false);
    assert.equal(store.boundSessionByPair.has('conv-1:claude'), false);
    const rows = store.messagesByPair.get('conv-1:codex');
    assert.deepEqual(rows.map((r) => [r.role, r.adapterId || '', r.cursorId || '', r.kind || '']), [
      ['user', '', '', ''],
      ['assistant', 'claude', '', ''],
      ['tool', 'codex', '', 'agent_switch'],
    ]);
    assert.equal(store.pendingHandoffBySession.get('conv-1')?.id, SWITCH_HANDOFF.id);
    const binds = net.calls.filter((c) => c.url.includes('/bindings/conv-1'));
    const last = binds[binds.length - 1].body;
    assert.equal(last.adapterId, 'codex');
    assert.equal(last.acpSessionId, '');
    assert.equal(last.modelId, '');
    assert.equal(last.modeId, '');
    assert.equal(last.reasoningEffort, '');
    assert.equal(last.messages.length, 3);
  } finally {
    net.restore();
  }
});

test('returnToNativeInPlace hands the same conversation back to DSH and stages the earlier turns as its quote', async () => {
  hookState.length = 0;
  const { mod } = loadUi();
  const { returnToNativeInPlace, store } = mod.__testables;
  store.sseState = 'open';
  store.adapters = [{ id: 'claude', found: true, enabled: true, title: 'Claude' }];
  store.targetBySession.set('conv-n', 'claude');
  store.messagesByPair.set('conv-n:claude', [
    { id: 'u1', role: 'user', text: 'Plan login' },
    { id: 'a1', role: 'assistant', text: 'Use JWT' },
  ]);
  store.boundSessionByPair.set('conv-n:claude', 'acp-n');
  store.sessions = [{ session: { id: 'acp-n', status: 'idle', cwd: 'D:/repo', adapterId: 'claude' }, workspaceMode: 'inherit' }];
  store.composerDrafts.set('conv-n', 'now build it');
  const net = stubFetch({ handoff: SWITCH_HANDOFF });
  try {
    assert.equal(await returnToNativeInPlace({ sessionId: 'conv-n', fromAdapterId: 'claude' }), true);
    const handoffCall = net.calls.find((c) => c.url.endsWith('/agent-mesh/api/handoff'));
    assert.equal(handoffCall.body.sourceAdapterId, 'claude');
    const firstBind = net.calls.findIndex((c) => c.url.includes('/bindings/conv-n'));
    assert.ok(firstBind >= 0 && firstBind < net.calls.indexOf(handoffCall), 'transcript saved before the handoff is cut');
    assert.ok(net.calls.some((c) => c.url.includes('/bindings/conv-n') && c.init?.method === 'DELETE'),
      'the takeover is released on this conversation, not a new one');
    const close = net.calls.find((c) => c.url.includes('acp-n') && c.url.endsWith('/close'));
    assert.equal(close.body.removeWorktree, false, 'returning to DSH never discards the worktree');
    assert.equal(store.targetFor('conv-n'), 'dsh');
    assert.equal(store.isExternal('conv-n'), false);
    assert.equal(handoffCall.body.stageNative, true);
    assert.match(handoffCall.body.nativeSummary, /\{count\}/, 'the server fills the turn count');
    assert.equal(store.pendingHandoffBySession.get('conv-n')?.id, SWITCH_HANDOFF.id,
      'a host that did not stage it falls back to quoting it into the native composer');
    assert.equal(store.nativeHandoffBySession.has('conv-n'), false);
    assert.equal(store.composerDrafts.get('conv-n'), 'now build it', 'the typed draft follows');
  } finally {
    net.restore();
  }
});

test('returnToNativeInPlace leaves a staged handoff to the server: DSH injects it, the composer only shows a chip', async () => {
  hookState.length = 0;
  const { mod } = loadUi();
  const { returnToNativeInPlace, store } = mod.__testables;
  store.sseState = 'open';
  store.targetBySession.set('conv-s', 'claude');
  store.messagesByPair.set('conv-s:claude', [{ id: 'u1', role: 'user', text: 'Plan' }, { id: 'a1', role: 'assistant', text: 'Do X' }]);
  const net = stubFetch({ handoff: SWITCH_HANDOFF, staged: true });
  try {
    assert.equal(await returnToNativeInPlace({ sessionId: 'conv-s', fromAdapterId: 'claude' }), true);
    assert.equal(store.targetFor('conv-s'), 'dsh');
    assert.equal(store.nativeHandoffBySession.get('conv-s')?.id, SWITCH_HANDOFF.id);
    assert.equal(store.pendingHandoffBySession.has('conv-s'), false, 'never quoted into the message as well');
  } finally {
    net.restore();
  }
});

test('returnToNativeInPlace stages nothing when the external Agent never answered after DSH', async () => {
  hookState.length = 0;
  const { mod } = loadUi();
  const { returnToNativeInPlace, store } = mod.__testables;
  store.sseState = 'open';
  store.targetBySession.set('conv-q', 'claude');
  store.messagesByPair.set('conv-q:claude', [
    { id: 'u1', role: 'user', text: 'Plan' },
    { id: 'a1', role: 'assistant', text: 'Do X', adapterId: 'dsh' },
    { id: 's1', role: 'tool', kind: 'agent_switch', text: 'switched', adapterId: 'claude' },
  ]);
  const net = stubFetch({ handoff: SWITCH_HANDOFF, staged: true });
  try {
    assert.equal(await returnToNativeInPlace({ sessionId: 'conv-q', fromAdapterId: 'claude' }), true);
    assert.equal(store.targetFor('conv-q'), 'dsh');
    assert.equal(net.calls.some((c) => c.url.endsWith('/agent-mesh/api/handoff')), false, 'DSH already has its own turns');
    assert.equal(store.nativeHandoffBySession.has('conv-q'), false);
    assert.equal(store.pendingHandoffBySession.has('conv-q'), false);
  } finally {
    net.restore();
  }
});

test('switchAgentInPlace refuses while the current Agent is still replying', async () => {
  hookState.length = 0;
  const { mod } = loadUi();
  const { switchAgentInPlace, store } = mod.__testables;
  store.targetBySession.set('conv-2', 'claude');
  store.messagesByPair.set('conv-2:claude', [{ id: 'u1', role: 'user', text: 'go' }]);
  store.busyPairs.add('conv-2:claude');
  const net = stubFetch({ handoff: SWITCH_HANDOFF });
  try {
    assert.equal(await switchAgentInPlace({ sessionId: 'conv-2', fromAdapterId: 'claude', toAdapterId: 'codex' }), false);
    assert.equal(net.calls.length, 0);
    assert.equal(store.targetFor('conv-2'), 'claude');
    assert.equal(store.messagesByPair.get('conv-2:claude').length, 1);
  } finally {
    net.restore();
  }
});

test('an Agent switch divider opens its own turn and never earns a completion row', () => {
  hookState.length = 0;
  const { groupTranscriptItems, groupTranscriptTurns, turnHasOutcome } = loadUi().mod.__testables;
  const turns = groupTranscriptTurns(groupTranscriptItems([
    { id: 'u1', role: 'user', text: 'Plan' },
    { id: 'a1', role: 'assistant', text: 'Plan done', adapterId: 'claude' },
    { id: 'd1', role: 'tool', kind: 'agent_switch', text: 'Switched to Codex' },
  ]));
  assert.equal(turns.length, 2);
  assert.equal(turns[1].items[0].message.kind, 'agent_switch');
  assert.equal(turnHasOutcome(turns[0]), true);
  assert.equal(turnHasOutcome(turns[1]), false);
});

test('/new is always offered and only opens a new conversation: no end-session semantics', () => {
  hookState.length = 0;
  const { composerCommands } = loadUi().mod.__testables;
  let opened = 0;
  const actions = { onNewSession: () => { opened += 1; }, hasBoundSession: false, commands: [] };
  const { items, local } = composerCommands(actions, false, () => {});
  const entry = items.find((item) => item.name === 'new');
  assert.ok(entry, '/new must not require a live external session');
  assert.doesNotMatch(entry.description, /End|结束/);
  local.get('new')();
  assert.equal(opened, 1);
});

test('switching again before sending names the Agent that last answered in the divider', async () => {
  hookState.length = 0;
  const { mod } = loadUi();
  const { switchAgentInPlace, store } = mod.__testables;
  store.sseState = 'open';
  store.adapters = [
    { id: 'antigravity', found: true, enabled: true, title: 'Antigravity' },
    { id: 'codex', found: true, enabled: true, title: 'Codex' },
  ];
  store.targetBySession.set('conv-3', 'antigravity');
  store.messagesByPair.set('conv-3:antigravity', [
    { id: 'u1', role: 'user', text: 'hi' },
    { id: 'a1', role: 'assistant', text: 'Hi!', adapterId: 'dsh' },
    { id: 'd1', role: 'tool', kind: 'agent_switch', text: 'Switched to Antigravity', adapterId: 'antigravity' },
  ]);
  const net = stubFetch({ handoff: { ...SWITCH_HANDOFF, sourceAdapterId: 'dsh' } });
  try {
    assert.equal(await switchAgentInPlace({ sessionId: 'conv-3', fromAdapterId: 'antigravity', toAdapterId: 'codex' }), true);
    const rows = store.messagesByPair.get('conv-3:codex');
    const dividers = rows.filter((r) => r.kind === 'agent_switch');
    assert.equal(dividers.length, 1, 'the silent pick leaves no divider behind');
    assert.doesNotMatch(dividers[0].text, /Antigravity/);
    assert.equal(rows[1].adapterId, 'dsh');
  } finally {
    net.restore();
  }
});
