import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Host path of every primitive-backed control: fake host components record the props the panel
// passes. The fallback markup is covered by the existing client tests, which load no primitives.

const HOST_NAMES = [
  'DisclosureRow', 'DiffBlock', 'CodeBlock', 'StateDot', 'QuotePreview', 'Menu', 'Switch', 'Checkbox',
  'Tag', 'ConnectionIndicator', 'TerminalBlock', 'TextShimmer', 'PathLabel',
  'IconChevronDownOutlineRegular', 'IconChevronUpOutlineRegular', 'IconCloseOutlineRegular',
];

function loadClient({ omit = [], relativeTime } = {}) {
  let loaded;
  const source = readFileSync(new URL('../ui/client.js', import.meta.url), 'utf8');
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
  const hooks = [];
  let index = 0;
  const nodes = [];
  const react = {
    Fragment: 'fragment',
    createElement(type, props, ...children) {
      const node = { type, props: props || {}, children };
      nodes.push(node);
      return node;
    },
    memo: (fn) => fn,
    useRef: (current = null) => ({ current }),
    useEffect() {},
    useState(value) {
      const at = index++;
      if (!(at in hooks)) hooks[at] = typeof value === 'function' ? value() : value;
      return [hooks[at], (next) => { hooks[at] = typeof next === 'function' ? next(hooks[at]) : next; }];
    },
  };
  const host = {};
  for (const name of HOST_NAMES) {
    if (omit.includes(name)) continue;
    host[name] = { [name]: function () { return null; } }[name];
  }
  if (relativeTime) host.relativeTime = relativeTime;
  const api = loaded.factory((name) => {
    if (name === 'react') return react;
    if (name.startsWith('@deepseek-ai/dsh-client-ui-primitives')) return host;
    return null;
  }).__testables;
  /** First render resets hooks; `again` keeps state set by the previous render's handlers. */
  const render = (component, props, again = false) => {
    nodes.length = 0;
    index = 0;
    if (!again) hooks.length = 0;
    component(props);
    return nodes.slice();
  };
  const of = (list, name) => list.filter((node) => node.type === host[name]);
  return { api, host, render, of };
}

const diffContent = [
  { type: 'diff', path: 'src/a.ts', oldText: 'const a = 1;\n', newText: 'const a = 2;\n' },
  { type: 'diff', path: 'src/b.ts', newText: 'new file\n' },
  { type: 'content', content: { type: 'text', text: 'tsc: ok' } },
];

test('tool rows hand ACP diffs to DiffBlock and text output to CodeBlock inside a native disclosure row', () => {
  const { api, render, of } = loadClient();
  const ToolRow = api.getToolRow();
  const nodes = render(ToolRow, { message: { id: 't1', text: 'Edit a.ts', status: 'completed', content: diffContent }, detailed: true });

  const [row] = of(nodes, 'DisclosureRow');
  assert.ok(row, 'the host disclosure row replaces the hand-made toggle');
  assert.equal(row.props.open, true);
  assert.equal(row.props.expandable, true);
  assert.equal(row.props.running, false);
  assert.equal(row.props.icon.props.state, 'done');

  const [diff] = of(nodes, 'DiffBlock');
  assert.deepEqual(diff.props.diffs, [
    { path: 'src/a.ts', oldText: 'const a = 1;\n', newText: 'const a = 2;\n' },
    { path: 'src/b.ts', oldText: null, newText: 'new file\n' },
  ], 'consecutive diffs share one card; a new file has no old text');
  assert.equal(diff.props.labels.expand(7), '展开其余 7 行');
  assert.equal(diff.props.labels.copy, '复制');

  const [code] = of(nodes, 'CodeBlock');
  assert.equal(code.props.code, 'tsc: ok');
  assert.equal(code.props.toolbarLabels.codeLabel, '代码');
  assert.ok(!nodes.some((node) => node.props.className === 'am-tool-detail'), 'no plain-text body beside the cards');
});

test('tool rows map every ACP status to a host state dot and fall back to plain text without a card primitive', () => {
  const { api, render, of } = loadClient({ omit: ['CodeBlock'] });
  const ToolRow = api.getToolRow();
  const state = (status) => of(render(ToolRow, { message: { id: 't', text: 'x', status } }), 'StateDot')[0].props.state;
  assert.equal(state('in_progress'), 'ongoing');
  assert.equal(state('failed'), 'error');
  assert.equal(state('completed'), 'done');
  assert.equal(state(undefined), 'idle');

  const nodes = render(ToolRow, { message: { id: 't', text: 'x', status: 'completed', content: diffContent }, detailed: true });
  assert.equal(of(nodes, 'DiffBlock').length, 0, 'half-rendered cards would hide output; the row falls back whole');
  assert.ok(nodes.some((node) => node.props.className === 'am-tool-detail'));
});

test('thinking and the execution log become native disclosure rows that shimmer while running', () => {
  const { api, render, of } = loadClient();
  const Thought = api.getThoughtBlock();
  const live = of(render(Thought, { text: '推理过程', streaming: true }), 'DisclosureRow')[0];
  assert.equal(live.props.title, '正在思考…', 'the host draws the chevron, so the title carries no glyph');
  assert.equal(live.props.running, true);
  assert.equal(live.props.open, false);
  live.props.onToggle();
  const opened = render(Thought, { text: '推理过程', streaming: true }, true);
  assert.ok(opened.some((node) => node.props.className === 'am-think-body'));
  assert.equal(of(render(Thought, { text: 't' }), 'DisclosureRow')[0].props.title, '已思考');

  const entries = [{ id: 'e1', role: 'tool', text: 'Run tsc', status: 'failed' }];
  const log = render(api.ExecutionLog, { entries, failed: 1, running: true });
  const root = log.find((node) => node.props.className === 'am-exec-log');
  assert.equal(root.props['data-host'], 'true');
  assert.equal(root.props['data-failed'], 'true');
  const [head] = of(log, 'DisclosureRow');
  assert.equal(head.props.running, true);
  assert.equal(head.props.headerAccessory.props.className, 'am-exec-log-alert', 'the failure badge stays visible while collapsed');
});

test('command output is the host terminal block with the tool title as its command line', () => {
  const { api, render, of } = loadClient();
  const ToolRow = api.getToolRow();
  const output = [{ type: 'content', content: { type: 'text', text: 'ok\n2 passed' } }];
  const done = of(render(ToolRow, { message: { id: 'x1', kind: 'execute', text: 'pnpm test', status: 'completed', content: output }, detailed: true }), 'TerminalBlock')[0];
  assert.equal(done.props.command, 'pnpm test');
  assert.equal(done.props.output, 'ok\n2 passed');
  assert.equal(done.props.running, false);
  assert.equal('exitCode' in done.props, false, 'ACP gives no exit code; a finished call reads as done');
  assert.equal(done.props.labels.exitCode(2), '退出码 2');
  const failed = of(render(ToolRow, { message: { id: 'x2', kind: 'execute', text: 'pnpm test', status: 'failed', content: output }, detailed: true }), 'TerminalBlock')[0];
  assert.equal(failed.props.exitCode, null, 'a failed call shows the host failure state');
  const live = of(render(ToolRow, { message: { id: 'x3', kind: 'execute', text: 'pnpm test', status: 'in_progress', content: output }, detailed: true }), 'TerminalBlock')[0];
  assert.equal(live.props.running, true);
  const edit = render(ToolRow, { message: { id: 'x4', kind: 'edit', text: 'Edit', status: 'completed', content: output }, detailed: true });
  assert.equal(of(edit, 'TerminalBlock').length, 0, 'only execute calls read as a terminal');
  assert.equal(of(edit, 'CodeBlock').length, 1);

  const plain = loadClient({ omit: ['TerminalBlock'] });
  const fallback = plain.render(plain.api.getToolRow(), { message: { id: 'x5', kind: 'execute', text: 'ls', status: 'completed', content: output }, detailed: true });
  assert.equal(plain.of(fallback, 'CodeBlock').length, 1, 'without a terminal primitive the output keeps its code card');
});

test('live status shimmers, paths clip natively and times use the host buckets', () => {
  const { api, host, render } = loadClient({ relativeTime: (from, now) => ({ unit: 'hours', n: Math.floor((now - from) / 3_600_000) }) });
  const shimmer = render(() => api.shimmerText('正在生成回复…', true, 'am-typing-label')).find((node) => node.type === host.TextShimmer);
  assert.equal(shimmer.props.active, true);
  assert.deepEqual(shimmer.children, ['正在生成回复…']);
  const path = render(() => api.pathLabel('D:/repo/.worktrees/a/src/index.ts')).find((node) => node.type === host.PathLabel);
  assert.equal(path.props.path, 'D:/repo/.worktrees/a/src/index.ts');
  const now = Date.parse('2026-12-16T12:00:00Z');
  assert.equal(api.formatAgo('2026-12-16T09:00:00Z', now), '3 小时前');
  assert.equal(api.formatAgo(undefined, now), '');

  const plain = loadClient({ omit: HOST_NAMES });
  assert.equal(plain.api.formatAgo(now - 5 * 60_000, now), '5 分钟前', 'the local buckets match the host ones');
  assert.equal(plain.api.formatAgo(now - 10_000, now), '刚刚');
  assert.equal(plain.api.shimmerText('x', true, 'am-typing-label').props.className, 'am-typing-label');
  assert.equal(plain.api.pathLabel('a/b.ts').props.title, 'a/b.ts');
});

test('plan steps use the host step dots', () => {
  const { api, render, of } = loadClient();
  const nodes = render(api.PlanBlock, { entries: [
    { content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }, { content: 'c', status: 'pending' },
  ] });
  assert.deepEqual(of(nodes, 'StateDot').map((dot) => [dot.props.state, dot.props.appearance]),
    [['done', 'step'], ['ongoing', 'step'], ['idle', 'step']]);
});

test('model, permission and agent switches open the host Menu with unique ids and owner-driven closing', () => {
  const { api, render, of } = loadClient();
  const writes = [];
  const modelProps = {
    caps: {
      models: { currentId: 'a', options: [{ id: 'a', label: 'A', group: 'G' }, { id: 'b', label: 'B' }] },
      efforts: { configId: 'reasoning_effort', currentId: 'high', options: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }] },
      // Modes are not offered in the composer menu: mode switching lives in the agent defaults.
      modes: { currentId: 'plan', options: [{ id: 'plan' }, { id: 'edit' }] },
    },
    onModelChange: (id) => writes.push(['model', id]),
    onEffortChange: (id) => writes.push(['effort', id]),
  };
  const closed = render(api.ModelConfigSwitch, modelProps);
  const [menu] = of(closed, 'Menu');
  assert.equal(menu.props.open, false);
  assert.equal(menu.props.anchor.props['data-role'], 'model-trigger', 'the existing trigger is the Menu anchor');
  assert.deepEqual(menu.props.items.map((item) => item.id), ['models', 'efforts'], 'modes never become a menu item');
  assert.deepEqual(menu.props.items[0].submenu.map((item) => item.id), ['models:b', 'models:group:G', 'models:a']);
  assert.equal(menu.props.items[0].submenu[1].type, 'label');
  assert.deepEqual(menu.props.items[1].submenu.map((item) => item.id), ['efforts:low', 'efforts:high']);
  assert.deepEqual(menu.props.selectedIds, ['models:a', 'efforts:high']);
  menu.props.anchor.props.onClick();
  const open = of(render(api.ModelConfigSwitch, modelProps, true), 'Menu')[0];
  assert.equal(open.props.open, true);
  open.props.onSelect('models:b');
  assert.deepEqual(writes, [['model', 'b']]);
  assert.equal(of(render(api.ModelConfigSwitch, modelProps, true), 'Menu')[0].props.open, false, 'selecting closes the menu');
  of(render(api.ModelConfigSwitch, modelProps, true), 'Menu')[0].props.onSelect('efforts:low');
  assert.deepEqual(writes, [['model', 'b'], ['effort', 'low']]);

  const picked = [];
  const perm = of(render(api.PermissionSwitch, {
    value: 'read_only', disabledPolicies: ['auto_allow'], onChange: (id) => picked.push(id),
  }), 'Menu')[0];
  assert.deepEqual(perm.props.items.map((item) => item.id), ['auto_allow', 'ask_user', 'read_only'],
    'the policy menu is a plain list: no heading label and no deny-all row');
  assert.ok(perm.props.items.every((item) => !('description' in item)), 'no explanatory rows in the policy menu');
  assert.equal(perm.props.items.some((item) => item.id === 'deny_all'), false);
  const autoAllow = perm.props.items.find((item) => item.id === 'auto_allow');
  assert.equal(autoAllow.disabled, true);
  perm.props.onSelect('auto_allow');
  perm.props.onSelect('read_only');
  assert.deepEqual(picked, ['read_only'], 'a capped policy can never be chosen');

  const legacy = of(render(api.PermissionSwitch, { value: 'deny_all', onChange() {} }), 'Menu')[0];
  assert.equal(legacy.props.selectedIds[0], 'ask_user', 'a legacy deny-all value falls back to a selectable policy');

  api.store.adapters = [{ id: 'codex', title: 'Codex', found: true, enabled: true }];
  const picks = [];
  const agent = of(render(api.AgentSwitch, { current: 'dsh', onPick: (id) => picks.push(id) }), 'Menu')[0];
  assert.deepEqual(agent.props.items.map((item) => item.id), ['dsh', 'codex']);
  assert.deepEqual(agent.props.selectedIds, ['dsh']);
  agent.props.onSelect('codex');
  assert.deepEqual(picks, ['codex']);
});

test('the popover dismiss hook leaves outside-click and Escape to the host Menu', () => {
  let loaded;
  const source = readFileSync(new URL('../ui/client.js', import.meta.url), 'utf8');
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
  const listeners = [];
  const previousDocument = globalThis.document;
  const fakeDocument = {
    addEventListener(name) { listeners.push(name); },
    removeEventListener() {},
  };
  globalThis.document = fakeDocument;
  try {
    const renderWithWrap = (hostMenu) => {
      listeners.length = 0;
      const wrap = hostMenu
        ? { getAttribute: (name) => (name === 'data-host-menu' ? 'true' : null), contains: () => false }
        : { getAttribute: () => null, contains: () => false };
      const react = {
        Fragment: 'fragment',
        createElement(type, props, ...children) { return { type, props: props || {}, children }; },
        memo: (fn) => fn,
        useRef: () => ({ current: wrap }),
        useState: () => [true, () => {}],
        useEffect: (fn) => fn(),
      };
      const host = hostMenu ? { Menu: function Menu() { return null; } } : {};
      const api = loaded.factory((name) => {
        if (name === 'react') return react;
        if (name.startsWith('@deepseek-ai/dsh-client-ui-primitives')) return host;
        return null;
      }).__testables;
      api.PermissionSwitch({ value: 'ask_user', onChange() {} });
      return listeners.slice();
    };
    assert.deepEqual(renderWithWrap(true), [], 'the host Menu already dismisses its own portaled submenu cards');
    assert.ok(renderWithWrap(false).includes('pointerdown'), 'the fallback card still dismisses on outside clicks');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('the handoff card is the host quote chip with the native summary and removal', () => {
  const { api, render, of } = loadClient();
  let removed = 0;
  const handoff = {
    id: 'handoff_1', sourceSessionId: 's1', sourceAdapterId: 'codex', mode: 'inline', messageCount: 4,
    totalChars: 120, preview: 'agreed plan', promptBlock: '<conversation_handoff>x</conversation_handoff>',
    createdAt: '2026-12-16T00:00:00.000Z',
  };
  const [quote] = of(render(api.HandoffCard, { handoff, onRemove: () => { removed += 1; } }), 'QuotePreview');
  assert.equal(quote.props.text, handoff.promptBlock);
  assert.deepEqual(quote.props.summary, api.handoffQuoteSummary(handoff), 'same summary the native composer quote uses');
  assert.equal(quote.props.removal.label, '移除交接上下文');
  quote.props.removal.onRemove();
  assert.equal(removed, 1);
});

test('the connection pill is the host indicator and reconnects on demand', () => {
  const { api, render, of } = loadClient();
  const { store } = api;
  let reconnects = 0;
  store.reconnectSse = () => { reconnects += 1; };
  store.sseState = 'open';
  assert.equal(of(render(api.ConnectionIndicator, {}), 'ConnectionIndicator').length, 0);
  store.sseState = 'error';
  store.es = {};
  const retrying = of(render(api.ConnectionIndicator, {}), 'ConnectionIndicator')[0];
  assert.equal(retrying.props.state, 'connecting');
  store.es = null;
  store.sseIssue = null;
  const closed = of(render(api.ConnectionIndicator, {}), 'ConnectionIndicator')[0];
  assert.equal(closed.props.state, 'disconnected');
  assert.equal(closed.props.disconnectedLabel, '实时连接已断开 · 点击重连');
  closed.props.onReconnect();
  assert.equal(reconnects, 1);
});

test('small atoms prefer host icons, tags, switches and checkboxes', () => {
  const { api, host, render } = loadClient();
  assert.equal(api.glyph('close').type, host.IconCloseOutlineRegular);
  assert.equal(api.tagLabel('beta').type, host.Tag);

  const flips = [];
  const wrapped = render(api.ToggleSwitch, { checked: false, label: 'Codex', onChange: (next) => flips.push(next) });
  const guard = wrapped.find((node) => node.props.className === 'am-switch-host');
  let stopped = false;
  guard.props.onClick({ stopPropagation: () => { stopped = true; } });
  assert.ok(stopped, 'the switch click must not reach the clickable agent row');
  const sw = wrapped.find((node) => node.type === host.Switch);
  sw.props.onChange(true);
  assert.deepEqual(flips, [true]);

  const check = render(api.CheckField, { checked: true, label: '锁定', onChange() {} }).find((node) => node.type === host.Checkbox);
  assert.equal(check.props.label, '锁定');
});

test('without primitives every atom keeps its previous text markup', () => {
  const { api } = loadClient({ omit: HOST_NAMES });
  assert.equal(api.glyph('close'), '×');
  assert.equal(api.tagLabel('beta').props.className, 'am-tag');
});
