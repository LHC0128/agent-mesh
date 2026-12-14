import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Permission events (`permission_requested` / `permission_decided`) must attach to their tool call
 * inside the collapsible execution log and settle cleanly once decided instead of leaking permanent
 * "◐ 等待授权：..." rows into the main timeline.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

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

function bindChatSession(store, dshId = 'dsh-1', adapterId = 'codex', acpSessionId = 'acp-1') {
  store.applySnapshot({
    adapters: [{ id: adapterId, title: adapterId, found: true, enabled: true, command: adapterId }],
    sessions: [{ session: { id: acpSessionId, status: 'busy', adapterId } }],
    pendingApprovals: [],
    bindings: { [dshId]: { adapterId, acpSessionId } },
  });
  const pair = `${dshId}:${adapterId}`;
  store.boundSessionByPair.set(pair, acpSessionId);
  return pair;
}

test('main chat attaches permission_requested/permission_decided to the tool row and clears 等待授权', () => {
  const { store, groupTranscriptItems } = loadClientModule().__testables;
  const pair = bindChatSession(store);
  try {
    store.appendMessage(pair, { role: 'user', text: 'check usage' });
    store.appendTurnEvent('acp-1', {
      type: 'tool_call',
      sessionId: 'acp-1',
      toolCallId: 'tc-1',
      title: 'pwsh agy usage --json',
      kind: 'execute',
      status: 'pending',
    });
    store.appendTurnEvent('acp-1', {
      type: 'permission_requested',
      sessionId: 'acp-1',
      toolCallId: 'tc-1',
      title: 'pwsh agy usage --json',
      kind: 'execute',
    });

    let messages = store.messagesByPair.get(pair) || [];
    assert.equal(messages.length, 2, 'permission_requested must update the existing tool row');
    assert.equal(messages[1].text, '等待授权：pwsh agy usage --json');
    assert.equal(messages[1].status, 'pending');

    store.appendTurnEvent('acp-1', {
      type: 'permission_decided',
      sessionId: 'acp-1',
      toolCallId: 'tc-1',
      outcome: 'allow_once',
    });

    messages = store.messagesByPair.get(pair) || [];
    assert.equal(messages.length, 2);
    assert.equal(messages[1].text, 'pwsh agy usage --json');
    assert.equal(messages[1].status, 'in_progress');

    store.appendTurnEvent('acp-1', {
      type: 'tool_update',
      sessionId: 'acp-1',
      toolCallId: 'tc-1',
      status: 'completed',
    });

    messages = store.messagesByPair.get(pair) || [];
    assert.equal(messages[1].status, 'completed');
    assert.equal(messages[1].text, 'pwsh agy usage --json');

    const grouped = groupTranscriptItems(messages);
    assert.deepEqual(
      grouped.map((item) => item.kind),
      ['message', 'log'],
      'resolved tool + permission events must fold inside the execution log',
    );
    assert.equal(grouped[1].entries.length, 1);
  } finally {
    store.release();
  }
});

test('consecutive auto-allowed shell commands stay folded in one execution log without top-level 等待授权', () => {
  const { store, groupTranscriptItems } = loadClientModule().__testables;
  const pair = bindChatSession(store);
  const commands = [
    'pwsh agy usage --json',
    'pwsh pnpm probe minimax --json',
    'pwsh Get-ChildItem packages/acp-core/src',
  ];

  try {
    store.appendMessage(pair, { role: 'user', text: 'probe clis' });
    commands.forEach((cmd, idx) => {
      const toolCallId = `tc-${idx + 1}`;
      store.appendTurnEvent('acp-1', {
        type: 'tool_call',
        sessionId: 'acp-1',
        toolCallId,
        title: cmd,
        kind: 'execute',
        status: 'pending',
      });
      store.appendTurnEvent('acp-1', {
        type: 'permission_requested',
        sessionId: 'acp-1',
        toolCallId,
        title: cmd,
        kind: 'execute',
      });
      store.appendTurnEvent('acp-1', {
        type: 'permission_decided',
        sessionId: 'acp-1',
        toolCallId,
        outcome: 'allow_once',
      });
      store.appendTurnEvent('acp-1', {
        type: 'tool_update',
        sessionId: 'acp-1',
        toolCallId,
        status: 'completed',
      });
    });

    const messages = store.messagesByPair.get(pair) || [];
    assert.equal(
      messages.some((m) => m.text.includes('等待授权') || m.status === 'pending'),
      false,
      'auto-allowed commands must never leave pending 等待授权 rows',
    );
    const grouped = groupTranscriptItems(messages);
    assert.deepEqual(grouped.map((item) => item.kind), ['message', 'log']);
    assert.equal(grouped[1].entries.length, 3);
    assert.equal(grouped[1].failed, 0);
  } finally {
    store.release();
  }
});

test('handles out-of-order permission_requested and missing toolCallId gracefully', () => {
  const { store, groupTranscriptItems } = loadClientModule().__testables;
  const pair = bindChatSession(store);
  try {
    // Case A: permission_requested arrives before tool_call with the same toolCallId
    store.appendTurnEvent('acp-1', {
      type: 'permission_requested',
      sessionId: 'acp-1',
      toolCallId: 'tc-early',
      title: 'Write config.json',
      kind: 'edit',
    });
    store.appendTurnEvent('acp-1', {
      type: 'tool_call',
      sessionId: 'acp-1',
      toolCallId: 'tc-early',
      title: 'Write config.json',
      kind: 'edit',
      status: 'pending',
    });
    store.appendTurnEvent('acp-1', {
      type: 'permission_decided',
      sessionId: 'acp-1',
      toolCallId: 'tc-early',
      outcome: 'allow_once',
    });

    // Case B: permission_requested + permission_decided with empty toolCallId
    store.appendTurnEvent('acp-1', {
      type: 'permission_requested',
      sessionId: 'acp-1',
      toolCallId: '',
      title: 'Run diagnostic check',
      kind: 'execute',
    });
    let mid = store.messagesByPair.get(pair) || [];
    assert.ok(mid[1].toolCallId?.startsWith('perm:'), 'synthetic perm: id keeps record in ExecutionLog');

    store.appendTurnEvent('acp-1', {
      type: 'permission_decided',
      sessionId: 'acp-1',
      toolCallId: '',
      outcome: 'allow_once',
    });

    const messages = store.messagesByPair.get(pair) || [];
    assert.equal(messages.length, 2);
    assert.deepEqual(
      messages.map((m) => [m.text, m.status]),
      [
        ['Write config.json', 'in_progress'],
        ['Run diagnostic check', 'completed'],
      ],
    );
    const grouped = groupTranscriptItems(messages);
    assert.deepEqual(grouped.map((item) => item.kind), ['log']);
  } finally {
    store.release();
  }
});

test('rejected, cancelled, and errored permission decisions mark the tool row as failed', () => {
  const { store, groupTranscriptItems } = loadClientModule().__testables;
  const pair = bindChatSession(store);
  try {
    const cases = [
      { id: 'tc-r', title: 'Delete temp', outcome: 'reject_once', expectedPrefix: '已拒绝授权：' },
      { id: 'tc-c', title: 'Run deploy', outcome: 'cancelled', expectedPrefix: '已取消授权：' },
      { id: 'tc-e', title: 'Push branch', outcome: 'error', expectedPrefix: '授权异常：' },
    ];
    for (const c of cases) {
      store.appendTurnEvent('acp-1', {
        type: 'tool_call',
        sessionId: 'acp-1',
        toolCallId: c.id,
        title: c.title,
        kind: 'execute',
        status: 'pending',
      });
      store.appendTurnEvent('acp-1', {
        type: 'permission_requested',
        sessionId: 'acp-1',
        toolCallId: c.id,
        title: c.title,
        kind: 'execute',
      });
      store.appendTurnEvent('acp-1', {
        type: 'permission_decided',
        sessionId: 'acp-1',
        toolCallId: c.id,
        outcome: c.outcome,
      });
    }

    const messages = store.messagesByPair.get(pair) || [];
    assert.deepEqual(
      messages.map((m) => [m.text, m.status]),
      cases.map((c) => [`${c.expectedPrefix}${c.title}`, 'failed']),
    );
    const grouped = groupTranscriptItems(messages);
    assert.deepEqual(grouped.map((item) => item.kind), ['log']);
    assert.equal(grouped[0].failed, 3);
  } finally {
    store.release();
  }
});

test('swarm live session feed and archived buildHistoryFeed resolve permission events identically', () => {
  const { store, buildHistoryFeed, groupTranscriptItems } = loadClientModule().__testables;
  const events = [
    { type: 'tool_call', sessionId: 'sw-1', toolCallId: 'tc-s1', title: 'pnpm check', kind: 'execute', status: 'pending' },
    { type: 'permission_requested', sessionId: 'sw-1', toolCallId: 'tc-s1', title: 'pnpm check', kind: 'execute' },
    { type: 'permission_decided', sessionId: 'sw-1', toolCallId: 'tc-s1', outcome: 'allow_always' },
    { type: 'tool_update', sessionId: 'sw-1', toolCallId: 'tc-s1', status: 'completed' },
  ];

  try {
    for (const ev of events) {
      store.appendSessionFeed('sw-1', ev);
    }
    const liveFeed = store.sessionFeedBySessionId.get('sw-1') || [];
    assert.equal(liveFeed.length, 1);
    assert.equal(liveFeed[0].text, 'pnpm check');
    assert.equal(liveFeed[0].status, 'completed');

    const historyFeed = buildHistoryFeed(events, 'sw-1');
    assert.equal(historyFeed.length, 1);
    assert.equal(historyFeed[0].text, 'pnpm check');
    assert.equal(historyFeed[0].status, 'completed');
    assert.deepEqual(groupTranscriptItems(historyFeed).map((i) => i.kind), ['log']);
  } finally {
    store.release();
  }
});

test('non-ACP panel status notices without toolCallId remain top-level timeline messages', () => {
  const { groupTranscriptItems } = loadClientModule().__testables;
  const grouped = groupTranscriptItems([
    { id: 'u1', role: 'user', text: '启动协同' },
    { id: 'n1', role: 'tool', text: '已向 @worker-a 直接派发任务', status: 'completed' },
  ]);
  assert.deepEqual(grouped.map((item) => item.kind), ['message', 'message']);
  assert.equal(grouped[1].message.text, '已向 @worker-a 直接派发任务');
});

test('ExecutionLog renders collapsed by default even while running', () => {
  const { ExecutionLog } = loadClientModule().__testables;
  const tree = ExecutionLog({
    entries: [{ id: 'c1', role: 'tool', toolCallId: 'tc-1', text: 'pwsh pnpm check', status: 'in_progress' }],
    failed: 0,
    running: true,
  });
  assert.equal(tree.props.className, 'am-exec-log');
  assert.equal(tree.props['data-open'], 'false');
});

test('legacy restored tool rows without toolCallId fold into ExecutionLog instead of fragmenting the timeline', () => {
  const { groupTranscriptItems } = loadClientModule().__testables;
  const restoredMessages = [
    { id: 'u1', role: 'user', text: '检查项目文件' },
    { id: 't1', role: 'thought', text: '先读配置文件' },
    { id: 'r1', role: 'tool', text: 'File /D:/Code/Agent 互联/packages/dsh-plugin-agent-mesh/src/web-panel.ts' },
    { id: 't2', role: 'thought', text: '继续读其它模块' },
    { id: 'r2', role: 'tool', text: 'File /D:/Code/Agent 互联/packages/dsh-plugin-agent-mesh/src/config-store.ts' },
    { id: 'r3', role: 'tool', text: 'Run exit_plan_mode' },
    { id: 'a1', role: 'assistant', text: '已完成检查。' },
  ];

  const grouped = groupTranscriptItems(restoredMessages);
  assert.deepEqual(
    grouped.map((item) => item.kind),
    ['message', 'log', 'message'],
    'all legacy restored tool calls and thoughts must fold into a single execution log',
  );
  assert.equal(grouped[1].entries.length, 5);
});

test('explicit panel_notice, swarm_receipt, and legacy panel status notices stay top-level while empty toolCallId gets synthetic id', () => {
  const { store, groupTranscriptItems } = loadClientModule().__testables;
  const pair = bindChatSession(store);
  try {
    store.appendTurnEvent('acp-1', {
      type: 'tool_call',
      sessionId: 'acp-1',
      toolCallId: '',
      title: 'File /D:/Code/Agent 互联/README.md',
      kind: 'read',
      status: 'completed',
    });
    const live = store.messagesByPair.get(pair) || [];
    assert.equal(live.length, 1);
    assert.ok(live[0].toolCallId?.startsWith('tool:'), 'empty toolCallId must get synthetic tool: id');

    const grouped = groupTranscriptItems([
      { id: 'u1', role: 'user', text: '测试通知' },
      ...live,
      { id: 'n1', role: 'tool', text: '已启动 Swarm 协同（2 成员）', kind: 'swarm_receipt' },
      { id: 'n2', role: 'tool', text: '已合并到 main', kind: 'panel_notice' },
      { id: 'n3', role: 'tool', text: '预检通过：可以合并' },
      { id: 'n4', role: 'tool', text: '已发送至 @worker-a。' },
    ]);
    assert.deepEqual(
      grouped.map((item) => item.kind),
      ['message', 'log', 'message', 'message', 'message', 'message'],
    );
  } finally {
    store.release();
  }
});

function collectElements(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
    return out;
  }
  out.push(node);
  if (typeof node.type === 'function') {
    collectElements(node.type(node.props || {}), out);
    return out;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) collectElements(child, out);
  }
  return out;
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.children);
  return '';
}

function loadStatefulClientModule() {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);
  let hookIndex = 0;
  const hookState = [];
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'Fragment',
    useState: (initial) => {
      const idx = hookIndex++;
      if (!(idx in hookState)) {
        hookState[idx] = typeof initial === 'function' ? initial() : initial;
      }
      return [
        hookState[idx],
        (next) => {
          hookState[idx] = typeof next === 'function' ? next(hookState[idx]) : next;
        },
      ];
    },
    useEffect: () => {},
    useRef: (initial) => {
      const idx = hookIndex++;
      if (!(idx in hookState)) hookState[idx] = { current: initial };
      return hookState[idx];
    },
  };
  const exports = loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    if (
      name === '@deepseek-ai/dsh-client-ui-primitives/client' ||
      name === '@deepseek-ai/dsh-client-ui-primitives'
    ) {
      return null;
    }
    assert.fail(`unexpected require(${name}) from client.js`);
  });
  return {
    exports,
    render: (fn, props) => {
      hookIndex = 0;
      return collectElements(fn(props));
    },
  };
}

test('filterSessionApprovals strictly scopes approvals to the active session', () => {
  const { filterSessionApprovals } = loadClientModule().__testables;
  const approvals = [
    { id: 'a1', sessionId: 'acp-1', adapterId: 'codex', title: 'cmd 1', options: [], createdAt: 't' },
    { id: 'a2', sessionId: 'acp-2', adapterId: 'codex', title: 'cmd 2', options: [], createdAt: 't' },
    { id: 'a3', sessionId: 'pending', adapterId: 'codex', title: 'cmd 3', options: [], createdAt: 't' },
  ];

  assert.deepEqual(
    filterSessionApprovals(approvals, 'acp-1', 'codex', true).map((a) => a.id),
    ['a1'],
    'bound session must only see its own approvals, never sibling sessions of the same adapter',
  );
  assert.deepEqual(
    filterSessionApprovals(approvals, '', 'codex', true).map((a) => a.id),
    ['a3'],
    'unbound busy session catches early pending approvals for its adapter',
  );
  assert.deepEqual(
    filterSessionApprovals(approvals, '', 'codex', false),
    [],
    'idle unbound session must not display approvals from other sessions',
  );
});

test('summarizeApprovalTitle and permissionKindLabel format compact approval headers', () => {
  const { summarizeApprovalTitle, permissionKindLabel } = loadClientModule().__testables;
  assert.equal(permissionKindLabel('execute'), '执行命令');
  assert.equal(permissionKindLabel('edit'), '修改文件');
  assert.equal(permissionKindLabel('unknown'), '工具授权');

  const short = summarizeApprovalTitle('pnpm check');
  assert.deepEqual(short, { summary: 'pnpm check', detail: null });

  const longCmd = "$env:AGY_CLI_DISABLE_AUTO_UPDATE='true';\n" + 'Write-Output "hello"; '.repeat(8);
  const long = summarizeApprovalTitle(longCmd);
  assert.ok(long.summary.endsWith('…'));
  assert.ok(!long.summary.includes('\n'));
  assert.equal(long.detail, longCmd.trim());
});

test('ApprovalQueueRows toggles full command detail on click without crowding the action bar', () => {
  const { exports, render } = loadStatefulClientModule();
  const { ApprovalQueueRows } = exports.__testables;
  const longCmd =
    "$env:AGY_CLI_DISABLE_AUTO_UPDATE='true'; Write-Output '=== agy usage ==='; " +
    '& (Get-Command agy).Source usage --json; Write-Output "done"; ' +
    'Get-ChildItem packages/dsh-plugin-agent-mesh/src -File';
  const approvals = [
    {
      id: 'ap-long',
      sessionId: 'acp-1',
      adapterId: 'codex',
      title: longCmd,
      kind: 'execute',
      options: [{ optionId: 'allow_once', name: '允许一次', kind: 'allow_once' }],
      createdAt: '2026-12-14T00:00:00Z',
    },
  ];

  let els = render(ApprovalQueueRows, { approvals });
  const row = els.find((el) => el.props.className === 'am-approval-row');
  assert.equal(row.props['data-expanded'], 'false');
  assert.equal(textOf(els.find((el) => el.props.className === 'am-approval-kind')), '执行命令');
  assert.equal(els.find((el) => el.props.className === 'am-approval-detail'), undefined);

  const toggle = els.find((el) => el.props.className === 'am-approval-toggle');
  assert.equal(textOf(toggle), '查看完整内容');
  toggle.props.onClick();

  els = render(ApprovalQueueRows, { approvals });
  assert.equal(els.find((el) => el.props.className === 'am-approval-row').props['data-expanded'], 'true');
  const detail = els.find((el) => el.props.className === 'am-approval-detail');
  assert.ok(detail);
  assert.equal(textOf(detail), longCmd);
  assert.equal(textOf(els.find((el) => el.props.className === 'am-approval-toggle')), '收起命令');

  els.find((el) => el.props.className === 'am-approval-toggle').props.onClick();
  els = render(ApprovalQueueRows, { approvals });
  assert.equal(els.find((el) => el.props.className === 'am-approval-detail'), undefined);
});

test('TranscriptView surfaces waiting-approval status while keeping ExecutionLog collapsed', () => {
  const { exports, render } = loadStatefulClientModule();
  const { TranscriptView } = exports.__testables;
  const els = render(TranscriptView, {
    messages: [
      { id: 'u1', role: 'user', text: '检查状态' },
      { id: 'c1', role: 'tool', toolCallId: 'tc-1', text: '等待授权：pwsh pnpm check', status: 'pending' },
    ],
    adapterId: 'codex',
    pair: 'dsh-wait:codex',
    busy: true,
    waitingApproval: true,
    phase: '等待你的授权',
  });

  const log = els.find((el) => el.props.className === 'am-exec-log');
  assert.equal(log.props['data-open'], 'false');
  const status = els.find((el) => el.props.className === 'am-turn-status');
  assert.ok(status);
  assert.equal(status.props['data-waiting-approval'], 'true');
  assert.ok(textOf(status).includes('等待你的授权'));
});
