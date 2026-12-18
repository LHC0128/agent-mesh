import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { waitFor, tick } from '../../../tools/test-support/wait.mjs';

test('a picked skill inserts the CLI its own sigil, never a doubled or missing one', () => {
  const { commandInsertText, matchCommandItems } = loadClientModule().__testables;

  // codex advertises both `$skill` entries and bare built-in commands in the same list.
  assert.equal(commandInsertText({ name: '$v1-full', rawName: '$v1-full' }), '$v1-full ');
  assert.equal(commandInsertText({ name: 'plan', rawName: 'plan' }), '/plan ');
  // claude advertises bare skill names, which still need the documented slash.
  assert.equal(commandInsertText({ name: 'ego-browser', rawName: 'ego-browser' }), '/ego-browser ');
  // Entries without a raw advertisement name fall back to the catalog name.
  assert.equal(commandInsertText({ name: 'swarm-skill' }), '/swarm-skill ');

  // Typing the clean name still finds the advertisement that carries the sigil.
  const hits = matchCommandItems(
    [
      { name: '$v1-full', rawName: '$v1-full', displayName: 'v1-full' },
      { name: 'plan', rawName: 'plan', displayName: 'plan' },
    ],
    'v1',
  );
  assert.deepEqual(hits.map((item) => item.rawName), ['$v1-full']);
});


test('the member skill board invokes each skill with its CLI own sigil', () => {
  const { skillInvokeText, SkillBoardTab } = loadClientModule().__testables;

  // The board reads the same catalog as the composer, so a disagreement would be a bug.
  assert.equal(typeof SkillBoardTab, 'function');
  assert.equal(skillInvokeText('$v1-full'), '$v1-full');
  assert.equal(skillInvokeText('/plan'), '/plan');
  // claude advertises bare names; codex mixes bare built-ins into the same list.
  assert.equal(skillInvokeText('plan'), '/plan');
  assert.equal(skillInvokeText('  ego-browser  '), '/ego-browser');
  assert.equal(skillInvokeText(''), '', 'a nameless row must not become a bare slash');
});


test('every built-in agent renders its flat avatar at every display size', () => {
  const { AgentLogo } = loadClientModule().__testables;
  const files = { dsh: 'DeepSeek', 'dsh-native': 'DeepSeek', claude: 'Claude', codex: 'Codex', qoder: 'Qoder', antigravity: 'Antigravity', minimax: 'MiniMax' };
  for (const [adapterId, name] of Object.entries(files)) {
    const png = readFileSync(path.join(uiDir, 'src', 'portraits', 'flat', `${name}.png`));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [128, 128]);
    for (const size of [14, 16, 18, 20, 24, 28, 32, 40, 48, 64]) {
      const img = renderTree(AgentLogo, { adapterId, size }).find((el) => el.type === 'img');
      assert.equal(img.props.src, `data:image/png;base64,${png.toString('base64')}`, `${adapterId}:${size}`);
      assert.equal(img.props.width, size);
      assert.equal(img.props.height, size);
    }
  }
});

test('one avatar per agent carries every state as a ring and badge layer', () => {
  const { AgentLogo } = loadClientModule().__testables;
  const files = { dsh: 'DeepSeek', 'dsh-native': 'DeepSeek', deepseek: 'DeepSeek', claude: 'Claude', codex: 'Codex', qoder: 'Qoder', antigravity: 'Antigravity', minimax: 'MiniMax' };
  for (const [adapterId, name] of Object.entries(files)) {
    const png = readFileSync(path.join(uiDir, 'src', 'portraits', 'flat', `${name}.png`));
    const src = `data:image/png;base64,${png.toString('base64')}`;
    const scenes = new Set();
    for (const scene of ['idle', 'thinking', 'working', 'waiting', 'done', 'error']) {
      const tree = renderTree(AgentLogo, { adapterId, scene, size: 36 });
      const img = tree.find((el) => el.type === 'img');
      assert.equal(img.props.src, src, `${adapterId}:${scene} must reuse the one avatar`);
      assert.equal(img.props.width, 36);
      const face = tree.find((el) => el.props?.className === 'am-face');
      assert.equal(face.props['data-scene'], scene, `${adapterId}:${scene}`);
      assert.ok(tree.some((el) => el.props?.className === 'am-ring'), `${adapterId}:${scene} needs a state ring`);
      assert.equal(
        tree.some((el) => el.props?.className === 'am-badge'),
        scene !== 'idle',
        `${adapterId}:${scene} badge`,
      );
      scenes.add(face.props['data-scene']);
    }
    assert.equal(scenes.size, 6);
  }
});

test('an Agent Mesh conversation targeting DSH shows its in-progress DeepSeek portrait in the sidebar row', () => {
  const client = loadClientModule();
  const ctx = createFakeCtx({
    sessions: {
      list: {
        getSnapshot: () => ({
          phase: 'ready',
          byId: {
            'bound-dsh': { blank: false, title: 'DeepSeek Harness' },
            'native-dsh': { blank: false, title: 'Native conversation' },
          },
        }),
        subscribe: () => () => {},
      },
      handleSessionStatus: () => {},
    },
    workspaces: {
      list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }), subscribe: () => () => {} },
    },
  });
  client.apply(ctx);
  const { store } = client.__testables;
  store.applySnapshot({
    bindings: {
      'bound-dsh': {
        adapterId: 'dsh',
        acpSessionId: 'acp-dsh',
        hasMessages: true,
        title: 'DeepSeek Harness',
      },
    },
    sessions: [{ session: { id: 'acp-dsh', adapterId: 'dsh', status: 'running' } }],
  });
  store.messagesByPair.set('bound-dsh:dsh', [
    { id: 'm-running', role: 'assistant', text: '', streaming: true },
  ]);

  const leading = ctx.slotRegistrations.find(
    ({ meta }) => meta.name === 'sidebar.session.row.leading' && meta.id === 'agent-mesh-logo',
  );
  assert.ok(leading, 'the sidebar row leading seat must be registered');
  const native = renderTree(leading.component, { sessionId: 'native-dsh' });
  assert.equal(
    native.some((el) => el.props?.className === 'am-row-logo'),
    false,
    'native DSH rows must not gain a plugin logo or touch their own ongoing indicator',
  );

  const row = renderTree(leading.component, { sessionId: 'bound-dsh' });
  const wrap = row.find((el) => el.props?.className === 'am-row-logo');
  assert.ok(wrap, 'a DSH-target Agent Mesh row must show the agent marker');
  assert.equal(wrap.props.title, 'DeepSeek Harness');
  const portrait = row.find((el) => el.type === 'img' && el.props['data-portrait'] === 'dsh');
  assert.ok(portrait, 'the marker must use the DeepSeek portrait');
  assert.equal(portrait.props['data-scene'], 'working', 'a running DSH-target chat shows the in-progress scene');
});

const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

function extractCssTemplate(source) {
  const marker = 'const CSS = `';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'client.js must keep its styles in a `const CSS = \\`...\\`` template');
  const from = start + marker.length;
  const end = source.indexOf('`;', from);
  assert.notEqual(end, -1, 'unterminated CSS template in client.js');
  const layout = source.match(/const HOST_LAYOUT = `([\s\S]*?)`;/);
  assert.ok(layout, 'host selectors must be isolated in the compatibility layer');
  assert.match(source, /return CSS \+ hostLayoutCss\(\)/);
  return source.slice(from, end) + layout[1];
}

function withoutStyles(source) {
  return source.replace(/const (?:CSS|HOST_LAYOUT) = `[\s\S]*?`;/g, '');
}

function ruleBody(css, selector) {
  const index = css.indexOf(`${selector}{`);
  assert.notEqual(index, -1, `missing CSS rule for ${selector}`);
  const end = css.indexOf('}', index);
  return css.slice(index + selector.length + 1, end);
}

const createdElements = [];
let hookIndex = 0;
const hookState = [];

function loadClientModule(options = {}) {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);
  assert.ok(loaded?.factory, 'client.js must register a module factory');
  const fakeReact = {
    createElement: (type, props, ...children) => {
      const element = { type, props: props || {}, children };
      createdElements.push(element);
      return element;
    },
    Fragment: 'Fragment',
    useState: (initial) => {
      const index = hookIndex++;
      if (!(index in hookState)) {
        hookState[index] = typeof initial === 'function' ? initial() : initial;
      }
      return [
        hookState[index],
        (next) => {
          hookState[index] = typeof next === 'function' ? next(hookState[index]) : next;
        },
      ];
    },
    useEffect: options.useEffect ?? (() => {}),
    useRef: () => ({ current: null }),
  };
  return loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    if (
      name === '@deepseek-ai/dsh-client-ui-primitives/client' ||
      name === '@deepseek-ai/dsh-client-ui-primitives'
    ) {
      if (options.primitives) return options.primitives(name);
      return options.hostMarkdownText ? { MarkdownText: options.hostMarkdownText } : null;
    }
    assert.fail(`unexpected require(${name}) from client.js`);
  });
}

test('host capabilities combine partial public exports without accepting React elements as components', () => {
  const { hostCapabilities } = loadClientModule({ primitives: (name) => name.endsWith('/client')
    ? { MarkdownText: () => null, DisclosureRow: { $$typeof: Symbol.for('react.element') } }
    : { UserMessageBubble: { $$typeof: Symbol.for('react.forward_ref'), render: () => null } },
  }).__testables;
  const caps = hostCapabilities();
  assert.deepEqual(Object.keys(caps).filter((name) => caps[name]), ['MarkdownText', 'UserMessageBubble']);
  assert.equal(caps.DisclosureRow, false, 'a React element is not a component');
  const bare = loadClientModule().__testables.hostCapabilities();
  assert.ok(Object.keys(bare).length > 3 && Object.values(bare).every((available) => available === false));
});

/** Renders a component with the fake React above; hooks restart for every render. */
function renderComponent(component, props) {
  createdElements.length = 0;
  hookIndex = 0;
  hookState.length = 0;
  component(props);
  return createdElements.slice();
}

/** Re-renders the same mounted component: hooks keep the state the previous render set. */
function rerenderComponent(component, props) {
  createdElements.length = 0;
  hookIndex = 0;
  component(props);
  return createdElements.slice();
}

function findElement(elements, predicate) {
  return elements.find((element) => predicate(element));
}

/**
 * Renders a component and every function component below it. The fake React records each created
 * element once per render, so descending into function components is all that is missing.
 */
function renderTree(component, props) {
  const out = [];
  const visitRender = (elements) => {
    for (const element of elements) {
      out.push(element);
      if (typeof element.type === 'function') {
        visitRender(renderComponent(element.type, element.props));
      }
    }
  };
  visitRender(renderComponent(component, props));
  return out;
}

function textOf(element) {
  return element.children.filter((child) => typeof child === 'string').join('');
}

function hasSwarmLabelAndIcon(el) {
  if (textOf(el) !== '协同') return false;
  const icon = el.children[0];
  if (typeof icon?.type !== 'function') return false;
  const svg = icon.type(icon.props);
  return svg.type === 'svg' && svg.children.filter((child) => child.type === 'circle').length === 3;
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

function jsonResponse(body, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body };
}

function createFakeCtx(services = {}) {
  const slotRegistrations = [];
  const injected = [];
  // Mirror DSH's Cordis SlotRegistry.prototype methods, which read `this.ctx` and throw if detached.
  const slots = {
    inject(_name, fn) {
      if (this !== slots) throw new TypeError("Cannot read properties of undefined (reading 'ctx')");
      fn();
      return () => {};
    },
    register(meta, component) {
      if (this !== slots) throw new TypeError("Cannot read properties of undefined (reading 'ctx')");
      slotRegistrations.push({ meta, component });
      return () => {};
    },
  };
  return {
    slotRegistrations,
    injected,
    locale: { bind: () => (key) => key, register: () => {} },
    effect: (fn) => {
      const cleanup = fn();
      return () => cleanup?.();
    },
    slots,
    inject: (deps, cb) => {
      injected.push({ deps, cb });
      return () => {};
    },
    get: (name) => services[name],
  };
}

const ADAPTERS = [
  { id: 'qoder', title: 'Qoder CLI', found: true, enabled: true, command: 'qoder' },
  { id: 'antigravity', title: 'Antigravity', found: true, enabled: true, command: 'agy' },
  { id: 'dsh', title: 'DeepSeek Harness', found: true, enabled: true, command: 'dsh' },
  { id: 'codex', title: 'Codex', found: false, enabled: true, command: 'codex' },
];

const SESSIONS = [
  {
    session: {
      id: 'acp-1',
      adapterId: 'qoder',
      status: 'idle',
      cwd: 'D:/repo',
      updatedAt: '2026-12-11T00:00:00.000Z',
    },
  },
  {
    session: {
      id: 'acp-2',
      adapterId: 'antigravity',
      status: 'running',
      cwd: 'D:/repo',
      updatedAt: '2026-12-11T00:01:00.000Z',
    },
  },
];

const BINDINGS = {
  'dsh-1': {
    adapterId: 'qoder',
    acpSessionId: 'acp-1',
    title: 'Qoder CLI',
    workspaceMode: 'inherit',
    messages: [{ id: 'm1', role: 'user', text: '把 parser 拆成三个模块' }],
  },
};

test('goal frames advance the live objective without rewinding the board or accepting stale versions', () => {
  const { store, SwarmObjectiveCard, splitSystemWrappers, SYSTEM_WRAPPER_LABELS } = loadClientModule().__testables;
  const detail = swarmDetail();
  store.swarms = [detail];
  let notified = 0;
  store.scheduleNotify = () => { notified++; };
  const current = {
    ...detail.swarm, goal: '交付新版解析器', boardHeadSeq: 1,
    objective: { ...detail.swarm.objective, revision: 2, updatedBy: 'coordinator',
      focus: '补齐边界用例', result: '已完成拆分', locked: true },
  };
  const frame = (swarm) => ({ type: 'swarm_goal', swarmId: swarm.id, swarm });
  assert.equal(store.applySwarmEvent(frame(current)), true);
  assert.equal(store.applySwarmEvent(frame(detail.swarm)), true);
  assert.equal(notified, 1);
  assert.equal(store.swarms[0].swarm.boardHeadSeq, 4);
  assert.equal(store.swarms[0].swarm.goal, current.goal);
  const view = renderComponent(SwarmObjectiveCard, { s: store, swarm: store.swarms[0].swarm });
  for (const label of ['交付新版解析器', '补齐边界用例', '已完成拆分', '已锁定', '解锁']) {
    assert.ok(view.some((el) => textOf(el) === label), label);
  }
  const closed = renderComponent(SwarmObjectiveCard, { s: store, swarm: { ...current, status: 'closed' } });
  assert.ok(closed.some((el) => textOf(el) === '已关闭'));
  assert.ok(!closed.some((el) => ['编辑', '解锁'].includes(textOf(el))));
  const [block] = splitSystemWrappers('<swarm_objective revision="2" locked="true">Goal</swarm_objective>');
  assert.equal(SYSTEM_WRAPPER_LABELS[block.tag], '协同目标');
});

test('goal editing pins the revision and refreshes a conflict without replaying the draft', async () => {
  const { store, SwarmObjectiveCard } = loadClientModule().__testables;
  store.swarms = [swarmDetail()];
  const latest = swarmDetail();
  latest.swarm.goal = '新版目标';
  latest.swarm.objective.revision = 1;
  const http = stubFetch((url) => url.endsWith('/goal')
    ? { ...jsonResponse({ error: 'conflict' }, false), status: 409 }
    : jsonResponse({ swarms: [latest] }));
  try {
    const props = () => ({ s: store, swarm: store.swarms[0].swarm });
    const render = () => rerenderComponent(SwarmObjectiveCard, props());
    const btn = (list, label) => list.find((el) => el.type === 'button' && textOf(el) === label);
    const initial = renderComponent(SwarmObjectiveCard, props());
    assert.ok(initial.some((el) => textOf(el) === '等待协调者更新'));
    btn(initial, '编辑').props.onClick();
    assert.equal(render().find((el) => el.props.type === 'checkbox').props.checked, true);
    render().find((el) => el.type === 'textarea').props.onChange({ target: { value: '我的草稿' } });
    assert.equal(btn(render(), '保存目标').props.disabled, true);
    render().find((el) => el.type === 'input' && !el.props.type).props.onChange({ target: { value: '缩小范围' } });
    await btn(render(), '保存目标').props.onClick();
    assert.deepEqual(http.calls.map((c) => c.url), ['/agent-mesh/api/swarms/swarm_1/goal', '/agent-mesh/api/swarms']);
    assert.equal(http.calls[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(http.calls[0].options.body), {
      expectedRevision: 0, goal: '我的草稿', reason: '缩小范围', locked: true,
    });
    const view = render();
    assert.ok(view.some((el) => textOf(el) === '新版目标'));
    assert.ok(view.some((el) => el.props.role === 'alert' && textOf(el).includes('版本冲突')));
    assert.equal(view.find((el) => el.type === 'textarea').props.value, '我的草稿');
    assert.ok(!btn(view, '保存目标'));
  } finally {
    http.restore();
  }
});

test('goal history confirms restore of a long original by revision and applies the POST without SSE', async () => {
  const { store, SwarmObjectiveCard } = loadClientModule().__testables;
  const detail = swarmDetail();
  const original = '原始需求'.repeat(100);
  const { objective } = detail.swarm;
  objective.originalGoal = original;
  objective.revision = 4;
  objective.history = [{ revision: 2, goal: detail.swarm.goal, updatedAt: objective.updatedAt,
    updatedBy: 'coordinator', reason: '首次整理' }];
  store.swarms = [detail];
  const http = stubFetch(() => jsonResponse({ ...detail, swarm: { ...detail.swarm, goal: original,
    objective: { ...objective, revision: 5 } } }));
  try {
    const props = { s: store, swarm: detail.swarm };
    const render = () => rerenderComponent(SwarmObjectiveCard, props);
    const click = (list, text) => list.find((el) => textOf(el) === text).props.onClick();
    click(renderComponent(SwarmObjectiveCard, props), '历史');
    assert.ok(render().some((el) => textOf(el) === '原因：首次整理'));
    click(render(), '恢复原始诉求');
    assert.equal(http.calls.length, 0);
    await click(render(), '确认恢复');
    assert.deepEqual(JSON.parse(http.calls[0].options.body), { expectedRevision: 4, restoreRevision: 0 });
    assert.equal(store.swarms[0].swarm.goal, original);
    assert.equal(store.swarms[0].swarm.objective.revision, 5);
  } finally {
    http.restore();
  }
});

function swarmDetail() {
  return {
    swarm: {
      id: 'swarm_1',
      title: null,
      goal: '并行实现 parser',
      objective: {
        originalGoal: '并行实现 parser', focus: null, result: null, revision: 0, locked: false,
        updatedAt: '2026-01-01T00:00:00Z', updatedBy: 'user', history: [],
      },
      status: 'active',
      attentionReason: null,
      boardHeadSeq: 4,
      permissionCeiling: 'workspace_full',
      allowedAdapters: ['qoder', 'antigravity'],
    },
    members: [
      {
        name: 'coordinator',
        memberId: 'm0',
        role: 'coordinator',
        depth: 0,
        spawnedBy: null,
        adapterId: 'antigravity',
        model: null,
        state: 'working',
        sessionId: 'acp-2',
        deliveredSeq: 4,
        ackedSeq: 4,
        pendingWakeSeq: 4,
        lastError: null,
      },
      {
        name: 'worker-a',
        memberId: 'm1',
        role: 'worker',
        depth: 1,
        spawnedBy: 'coordinator',
        adapterId: 'qoder',
        model: 'mmodel_latest',
        state: 'waiting',
        sessionId: 'acp-1',
        activeVersion: 2,
        sessionHistory: [
          {
            version: 1,
            sessionId: 'acp-1-old',
            worktreeCommit: 'a'.repeat(40),
            reason: null,
            createdAt: '2026-12-11T00:00:30.000Z',
          },
          {
            version: 2,
            sessionId: 'acp-1',
            worktreeCommit: 'b'.repeat(40),
            reason: 'rollover',
            createdAt: '2026-12-11T00:01:30.000Z',
          },
        ],
        deliveredSeq: 2,
        ackedSeq: 2,
        pendingWakeSeq: 2,
        lastError: null,
      },
      {
        name: 'worker-b',
        memberId: 'm2',
        role: 'worker',
        depth: 1,
        spawnedBy: 'coordinator',
        adapterId: 'qoder',
        model: null,
        state: 'queued',
        sessionId: 'acp-3',
        deliveredSeq: 2,
        ackedSeq: 2,
        pendingWakeSeq: 3,
        lastError: null,
      },
    ],
    edges: [
      {
        pairKey: 'coordinator|worker-a',
        textOnlyStreak: 2,
        totalHops: 4,
        paused: false,
        pauseReason: null,
        updatedAt: '2026-12-11T00:02:00.000Z',
      },
      {
        pairKey: 'coordinator|worker-b',
        textOnlyStreak: 9,
        totalHops: 2,
        paused: true,
        pauseReason: 'PING_PONG_TEXT_ONLY',
        updatedAt: '2026-12-11T00:03:00.000Z',
      },
    ],
    budget: { used: 4, limit: 20, remaining: 16 },
    board: [
      {
        seq: 1,
        id: 'b1',
        epoch: 1,
        sender: null,
        senderDepth: null,
        kind: 'brief',
        priority: 'normal',
        mentions: ['coordinator'],
        replyToSeq: null,
        body: '并行实现 parser',
        createdAt: '2026-12-11T00:00:00.000Z',
      },
      {
        seq: 2,
        id: 'b2',
        epoch: 1,
        sender: 'worker-a',
        senderDepth: 1,
        kind: 'question',
        priority: 'urgent',
        mentions: ['coordinator'],
        replyToSeq: null,
        body: '接口签名定了吗？',
        createdAt: '2026-12-11T00:01:00.000Z',
      },
      {
        seq: 3,
        id: 'b3',
        epoch: 1,
        sender: 'coordinator',
        senderDepth: 0,
        kind: 'directive',
        priority: 'normal',
        mentions: ['worker-a', 'worker-b'],
        replyToSeq: 2,
        body: '按 README 的签名',
        createdAt: '2026-12-11T00:02:00.000Z',
      },
      {
        seq: 4,
        id: 'b4',
        epoch: 1,
        sender: 'worker-b',
        senderDepth: 1,
        kind: 'status_update',
        priority: 'normal',
        mentions: ['coordinator'],
        replyToSeq: null,
        body: 'lexer 已完成',
        createdAt: '2026-12-11T00:03:00.000Z',
      },
    ],
    pendingRestores: [
      {
        swarmId: 'swarm_1',
        memberName: 'worker-a',
        sessionId: 'acp-1',
        adapterId: 'qoder',
        kind: 'model',
        previousValue: 'dfmodel',
        appliedValue: 'mmodel_latest',
        createdAt: '2026-12-11T00:01:00.000Z',
      },
    ],
    coordinatorSessionId: 'acp-2',
    filePath: 'C:/Users/test/.dsh/agent-mesh/swarms/swarm_1.json',
  };
}

function seedStore(store) {
  store.applySnapshot({
    adapters: ADAPTERS,
    settings: { defaultWorkspaceMode: 'worktree', defaultPermissionPolicy: 'ask_user' },
    sessions: SESSIONS,
    pendingApprovals: [
      {
        id: 'ap1',
        sessionId: 'acp-3',
        adapterId: 'qoder',
        title: '写文件 src/parser.ts',
        kind: 'edit',
        options: [{ optionId: 'allow', name: '允许', kind: 'allow_once' }],
      },
    ],
    bindings: BINDINGS,
  });
  store.swarms = [swarmDetail()];
  store.activityBySession.set('acp-2', {
    lastTool: { id: 't1', title: 'Read src/parser.ts', status: 'in_progress' },
    plan: [{ content: '拆分 lexer', status: 'in_progress' }],
  });
}

test('switch portraits follow only their session; older transcript portraits stay neutral', () => {
  const { store, AgentSwitch, TranscriptView } = loadClientModule().__testables;
  seedStore(store);
  const pair = 'dsh-1:qoder';
  store.boundSessionByPair.set(pair, 'acp-1');
  const messages = [{ id: 'prompt', role: 'user', text: 'go' }];
  store.messagesByPair.set(pair, messages);
  const scene = () => renderTree(AgentSwitch, { sessionId: 'dsh-1', current: 'qoder' })
    .find((el) => el.type === 'img').props['data-scene'];
  assert.equal(scene(), 'idle', 'approval on another Qoder session must not leak');
  store.busyPairs.add(pair);
  assert.equal(scene(), 'thinking');
  messages.push({ id: 'tool', role: 'tool', toolCallId: 't', status: 'in_progress', text: 'read' });
  assert.equal(scene(), 'working');
  store.pendingApprovals = [{ sessionId: 'acp-1' }];
  assert.equal(scene(), 'waiting');
  store.pendingApprovals = [];
  messages.push({ id: 'reply', role: 'assistant', text: 'ok', streaming: true });
  assert.equal(scene(), 'working');
  const faces = () => renderTree(TranscriptView, { adapterId: 'qoder', messages, busy: store.busyPairs.has(pair) })
    .filter((el) => el.type === 'img').map((el) => el.props['data-scene']);
  assert.deepEqual(faces(), ['working']);
  store.busyPairs.clear();
  messages.at(-1).streaming = false;
  assert.equal(scene(), 'done');
  messages.push({ id: 'next', role: 'user', text: 'again' }, { id: 'reply2', role: 'assistant', text: 'yes' });
  assert.deepEqual(faces(), [undefined, 'done']);
  messages.push({ id: 'err', role: 'error', text: 'oops' });
  assert.equal(scene(), 'error');
});

test('member card and topology distinguish waiting for teammates from operator approvals', () => {
  const { store, SwarmTopology, SwarmMemberCard } = loadClientModule().__testables;
  seedStore(store);
  const detail = swarmDetail();
  const member = detail.members[1];
  detail.board = [{ sender: member.name, seq: 4, mentions: ['coordinator'], kind: 'question', body: 'review?' }];
  member.pendingWakeSeq = member.deliveredSeq;
  const check = (expected) => {
    const props = { s: store, detail, member, swarmId: detail.swarm.id, members: detail.members.slice(0, 2), edges: [] };
    for (const component of [SwarmTopology, SwarmMemberCard]) {
      const img = renderTree(component, props).find((el) => el.props['data-portrait'] === 'qoder');
      assert.equal(img.props['data-scene'], expected);
    }
  };
  check('idle');
  detail.memberPhases = { [member.name]: 'awaiting_approval' };
  check('waiting');
  detail.memberPhases = {};
  detail.board[0].kind = 'result';
  check('done');
  member.state = 'working';
  check('working');
  member.state = 'failed';
  check('error');
});

const SESSION_SERVICES = {
  sessions: {
    list: {
      getSnapshot: () => ({
        phase: 'ready',
        current: 'dsh-1',
        byId: { 'dsh-1': { cwd: 'D:/repo', updatedAt: 2 } },
      }),
    },
  },
};


test('ui styles never declare a font shorthand with an `inherit` family', async () => {
  const clientSource = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const sources = [
    ['ui/client.js', extractCssTemplate(clientSource)],
    ['ui/styles.css', await fs.readFile(path.join(uiDir, 'styles.css'), 'utf8')],
  ];

  for (const [name, css] of sources) {
    for (const match of css.matchAll(/font\s*:\s*([^;{}]*)/g)) {
      const value = match[1].trim();
      if (value === 'inherit') continue;
      assert.ok(
        !/\binherit\b/.test(value),
        `${name}: \`font: ${value}\` is invalid CSS and the browser drops the whole declaration. ` +
          'Use font-size / line-height / font-weight longhands and font-family: inherit instead.',
      );
    }
  }
});

test('takeover composer geometry follows the DSH composer contract', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  assert.match(
    css,
    /\.am-composer,\.am-composer \*,\.am-status-row\{box-sizing:border-box\}/,
    'the composer subtree must be border-box, otherwise min-height plus padding overflows the DSH card height',
  );
  assert.match(ruleBody(css, '.am-composer'), /padding:8px 0 0/, 'card padding must match DSH (8px top)');
  assert.match(ruleBody(css, '.am-composer'), /gap:12px/, 'card gap must match DSH (12px)');
  assert.match(ruleBody(css, '.am-composer'), /border-radius:28px/, 'card radius must match DSH (28px)');
  assert.match(ruleBody(css, '.am-textarea'), /min-height:36px/, 'draft must start at one DSH line (36px)');
  assert.match(
    ruleBody(css, '.am-textarea'),
    /max-height:var\(--dsh-composer-text-max-height/,
    'the draft cap must come from the DSH token, not a hardcoded pixel value',
  );
  assert.match(ruleBody(css, '.am-bar'), /min-height:42px/, 'control row must match DSH (42px)');
  assert.match(ruleBody(css, '.am-bar'), /flex-wrap:nowrap/, 'the control row must stay one line');
  assert.doesNotMatch(
    source,
    /Math\.min\(\s*el\.scrollHeight/,
    'the auto-grow cap belongs to the CSS max-height token, not a JavaScript constant',
  );
});

test('right-pane tab type registers when sidebarRightTabs appears after apply', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx();
  moduleExports.apply(ctx);

  const late = ctx.injected.find((entry) => entry.deps.includes('sidebarRightTabs'));
  assert.ok(
    late,
    'the right-pane tab type must be registered through ctx.inject; an apply-time ctx.get finds nothing and the tab silently never exists',
  );

  const registered = [];
  late.cb({
    get: (name) =>
      name === 'sidebarRightTabs'
        ? {
            register: (definition) => {
              registered.push(definition);
              return () => {};
            },
          }
        : undefined,
    effect: (fn) => {
      fn();
      return () => {};
    },
  });

  assert.equal(
    registered.length,
    1,
    'the tab type must be registered from the injected scope (scope.get); reading the service from the root ctx at apply time finds nothing and the tab never exists',
  );
  assert.equal(registered[0].id, 'agent-mesh-chat');
  assert.equal(registered[0].kind, 'agent-mesh-chat');
  assert.equal(registered[0].priority, 'extension');
  assert.equal(registered[0].keepMounted, true);
  assert.equal(registered[0].patterns, undefined);

  const paneSlots = ctx.slotRegistrations.filter(
    (entry) =>
      entry.meta.name === 'sidebar.right.pane.tab' ||
      entry.meta.name === 'sidebar.right.pane.tab.title',
  );
  assert.equal(paneSlots.length, 2, 'both right-pane slots must be registered');
  for (const entry of paneSlots) {
    assert.equal(entry.meta.key, 'agent-mesh-chat', 'slot key must match the tab type id');
  }
});

test('every client request goes through the single apiJson wrapper', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const code = withoutStyles(source);
  assert.equal(
    (code.match(/\bfetch\(/g) || []).length,
    1,
    'client.js must keep exactly one fetch call, inside apiJson; a second one is a request that skips the shared headers and error handling',
  );

  const { apiJson, store } = loadClientModule().__testables;

  const ok = stubFetch(() => jsonResponse({ ok: true }));
  try {
    await apiJson('/agent-mesh/api/state');
    assert.equal(ok.calls.length, 1);
    assert.equal(ok.calls[0].options.headers['content-type'], 'application/json');
  } finally {
    ok.restore();
  }

  const failing = stubFetch(() =>
    jsonResponse({ error: "Missing required string field 'prompt'." }, false),
  );
  try {
    await assert.rejects(() => apiJson('/agent-mesh/api/ask', { method: 'POST', body: '{}' }));
    store.reportError('发送', new Error("Missing required string field 'prompt'."));
    const toast = store.toasts.at(-1);
    assert.equal(toast.source, '发送');
    assert.equal(toast.message, '发送失败：请求缺少必填内容');
    assert.ok(!toast.message.includes('prompt'), 'the UI must not leak protocol field names');
  } finally {
    failing.restore();
  }
});

test('merge keeps the strategy and commitMessage the console already sends', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  assert.equal(
    (source.match(/['"]\/merge['"]/g) || []).length,
    1,
    'Diff/Merge/Close must have one implementation; a second /merge call is a copy that can drop parameters again',
  );

  const { mergeSession, WorktreeActions, decideApproval } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({ ok: true, merged: true, targetBranch: 'main' }));
  try {
    await mergeSession('s1', { dryRun: true, strategy: 'squash', commitMessage: 'chore: merge' });
    assert.deepEqual(JSON.parse(fetcher.calls[0].options.body), {
      strategy: 'squash',
      dryRun: true,
      commitMessage: 'chore: merge',
    });
    await mergeSession('s1');
    await mergeSession('s1', { dryRun: 'false' });
    assert.ok(fetcher.calls.slice(1).every(call => JSON.parse(call.options.body).dryRun === true));
    const first = decideApproval('one', { outcome: 'cancelled' });
    await assert.rejects(decideApproval('one', { outcome: 'cancelled' }), { status: 409 });
    await first;
    assert.equal(fetcher.calls.filter(call => call.url.endsWith('/approvals/one')).length, 1);
  } finally {
    fetcher.restore();
  }

  const elements = renderComponent(WorktreeActions, {
    sessionId: 's1',
    worktree: true,
    onDiff() {},
    onMerge() {},
    onClosed() {},
  });
  const strategy = findElement(elements, (element) => element.type === 'select');
  assert.equal(findElement(elements, el => el.props.className === 'am-btn tiny primary').props.disabled, true);
  assert.deepEqual(
    strategy.children.map((option) => option.props.value),
    ['merge', 'ff-only', 'squash'],
    'the client must expose the merge strategy the parameters come from',
  );
  assert.ok(
    findElement(elements, (element) => element.type === 'input'),
    'the client must expose a commit message field',
  );
});

test('the SSE stream reports disconnects and merges session_status without refetching', () => {
  const { store, ConnectionIndicator, StatusPill } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({}));
  const instances = [];
  const previousEventSource = globalThis.EventSource;
  globalThis.EventSource = class {
    constructor(url) {
      this.url = url;
      instances.push(this);
    }

    close() {}
  };

  try {
    store.sessions = [{ session: { id: 's1', status: 'idle' } }];
    store.connectSse();
    const es = instances[0];
    assert.equal(typeof es.onerror, 'function', 'a disconnect without onerror is invisible to the user');

    es.onerror();
    es.onerror();
    assert.equal(store.sseState, 'error');
    assert.deepEqual(store.toasts, [], 'a disconnect is link state, never an entry of the notice queue');
    const down = renderComponent(ConnectionIndicator, {});
    assert.equal(findElement(down, (el) => el.props.className === 'am-conn')?.props.role, 'status');
    assert.match(findElement(down, (el) => el.type === StatusPill).props.label, /重连/);

    es.onopen();
    assert.equal(store.sseState, 'open');
    assert.deepEqual(renderComponent(ConnectionIndicator, {}), [], 'reconnecting must hide the indicator');

    es.onmessage({
      data: JSON.stringify({ type: 'session_status', sessionId: 's1', status: 'running' }),
    });
    assert.equal(store.sessions[0].session.status, 'running');
    assert.equal(
      fetcher.calls.length,
      0,
      'session_status must patch the session in place; refetching the whole state on every status event is what produced ~94 HTTP round trips per swarm start',
    );
  } finally {
    fetcher.restore();
    globalThis.EventSource = previousEventSource;
  }
});

test('changing warm mode resets throttling and reports interactive idle time without a live session', () => {
  const plugin = loadClientModule();
  plugin.apply(createFakeCtx(SESSION_SERVICES));
  const { store, StartupActivity } = plugin.__testables;
  const fetcher = stubFetch(() => jsonResponse({ status: 'warming' }));
  try {
    const choose = (interactiveWarmMode) => store.applySnapshot({ settings: { interactiveWarmMode }, sessions: [] });
    const hint = () => store.prewarmAgent('worker', 'project');
    choose('balanced');
    hint(); hint();
    assert.equal(fetcher.calls.length, 1);
    choose('economy');
    hint();
    assert.equal(fetcher.calls.length, 1);
    choose('balanced');
    hint();
    assert.equal(fetcher.calls.length, 2);
    const interactiveWarm = { mode: 'balanced', limit: 2, hits: 1, misses: 3, warming: 0,
      idle: [{ adapter: 'dsh', idleMs: 2000, retentionMs: 90000 }] };
    store.applySnapshot({ startup: { interactiveWarm, running: [], waiting: [], recent: [] } });
    const summary = renderTree(StartupActivity, {}).map(textOf).join(' ');
    assert.match(summary, /空闲进程 1/);
    assert.match(summary, /命中率 25%/);
    assert.match(summary, /已空闲 2.0 秒/);
  } finally {
    fetcher.restore();
  }
});

test('startup and approval events update visible phases without a refetch', () => {
  const plugin = loadClientModule();
  plugin.apply(createFakeCtx(SESSION_SERVICES));
  const { store, StartupActivity, ActiveSessionsSection } = plugin.__testables;
  seedStore(store);
  const previous = globalThis.EventSource;
  globalThis.EventSource = class { close() {} };
  try {
    store.connectSse();
    const push = (event) => store.es.onmessage({ data: JSON.stringify(event) });
    const rendered = (component) => renderTree(component, {}).map(textOf).join(' ');
    const job = { id: 1, adapter: 'dsh', priority: 'interactive', stage: 'initialize', elapsedMs: 1500, stageMs: { initialize: 1500 } };
    const stats = { active: 1, maxPerAdapter: 1, maxConcurrent: 2, running: [job], omitted: 0, recent: [],
      waiting: [{ ...job, id: 2, blockedBy: 'adapter_limit' }, { ...job, id: 3, blockedBy: 'global_limit' }] };
    store.applySnapshot({ startup: stats, sessions: [] });
    const live = rendered(StartupActivity);
    assert.match(live, /初始化握手/);
    assert.match(live, /同一智能体的启动名额已满/);
    assert.match(live, /全局启动名额已满/);
    push({ type: 'startup_updated', startup: { ...stats, active: 0, running: [], waiting: [], recent: [{ ...job, outcome: 'succeeded' }] } });
    assert.match(rendered(StartupActivity), /启动成功/);
    assert.doesNotMatch(rendered(StartupActivity), /名额已满/);
    const session = { id: 'live', adapterId: 'dsh', status: 'running', cwd: 'project' };
    push({ type: 'approval_requested', approval: { id: 'a', sessionId: 'live' }, view: { session, phase: 'awaiting_approval' } });
    assert.match(rendered(ActiveSessionsSection), /等待审批/);
    push({ type: 'approval_resolved', approvalId: 'a', view: { session, phase: 'running' } });
    assert.match(rendered(ActiveSessionsSection), /执行中/);
    assert.doesNotMatch(rendered(ActiveSessionsSection), /等待审批/);
  } finally {
    globalThis.EventSource = previous;
  }
});

test('every status badge is rendered by the single StatusPill', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const code = withoutStyles(source);
  for (const marker of ['am-pill', 'am-dot']) {
    assert.equal(
      (code.match(new RegExp(marker, 'g')) || []).length,
      1,
      `${marker} must only be built inside StatusPill; a second site is a second badge implementation`,
    );
  }

  const { StatusPill, STATUS_TONES, STATUS_LABELS } = loadClientModule().__testables;
  for (const status of Object.keys(STATUS_LABELS)) {
    assert.ok(STATUS_TONES[status], `status ${status} has a label but no tone`);
    const elements = renderComponent(StatusPill, { status });
    const pill = findElement(elements, (element) =>
      String(element.props.className || '').startsWith('am-pill'),
    );
    assert.equal(pill.type, 'span');
    assert.equal(pill.props.className, `am-pill ${STATUS_TONES[status]}`);
    assert.equal(textOf(pill), STATUS_LABELS[status]);
  }
});

test('the swarm view reads the lite snapshot and the inlined swarm detail', async () => {
  const { store } = loadClientModule().__testables;
  const fetcher = stubFetch((url) =>
    url.includes('/swarms')
      ? jsonResponse({ swarms: [swarmDetail()] })
      : jsonResponse({ adapters: ADAPTERS, sessions: SESSIONS, pendingApprovals: [], bindings: {} }),
  );

  try {
    await store.refreshState();
    assert.equal(
      fetcher.calls[0].url,
      '/agent-mesh/api/state?lite=1',
      'the client must ask for the lite snapshot; the full one ships every recent event and every bound message',
    );

    await store.refreshSwarms();
    assert.equal(store.swarms.length, 1);
    assert.equal(store.swarms[0].members.length, 3);
    const swarmCalls = fetcher.calls.filter((call) => call.url.includes('/api/swarms'));
    assert.equal(
      swarmCalls.length,
      1,
      'the detail is inlined in /api/swarms; a per-swarm follow-up request is the N+1 the contract removed',
    );
    assert.equal(swarmCalls[0].url, '/agent-mesh/api/swarms');
  } finally {
    fetcher.restore();
  }
});

/* ------------------------------------------------------------------ */
/* #6 unified attention inbox                                         */
/* ------------------------------------------------------------------ */

/** Four pending interruptions, one per category, shaped exactly like the backend projection. */
function inboxFixture() {
  return {
    generatedAt: '2026-12-11T00:06:00.000Z',
    counts: { permission: 1, blocker: 1, proposal: 1, deliverable: 1, total: 4 },
    items: [
      {
        id: 'permission:ap1',
        kind: 'permission',
        priority: 0,
        swarmId: 'swarm_1',
        memberName: 'coordinator',
        requestedBy: 'coordinator',
        adapterId: 'antigravity',
        title: '写文件 src/parser.ts',
        summary: '等待你批准或拒绝该 ACP 工具调用（edit，会话 acp-2）',
        createdAt: '2026-12-11T00:00:10.000Z',
        actions: [
          { kind: 'approval', label: '允许', approvalId: 'ap1', optionId: 'allow', tone: 'allow' },
          { kind: 'approval', label: '拒绝', approvalId: 'ap1', optionId: 'reject', tone: 'deny' },
          { kind: 'locate', label: '定位节点', swarmId: 'swarm_1', memberName: 'coordinator' },
        ],
      },
      {
        id: 'blocker:swarm_1:2',
        kind: 'blocker',
        priority: 1,
        swarmId: 'swarm_1',
        memberName: 'worker-a',
        requestedBy: 'worker-a',
        adapterId: 'qoder',
        title: '未结案提问 #2',
        summary: '接口签名定了吗？',
        createdAt: '2026-12-11T00:01:00.000Z',
        actions: [
          { kind: 'reply_blocker', label: '回复', swarmId: 'swarm_1', memberName: 'worker-a', seq: 2 },
          { kind: 'locate', label: '定位节点', swarmId: 'swarm_1', memberName: 'worker-a' },
        ],
      },
      {
        id: 'proposal:swarm_1:ghost',
        kind: 'proposal',
        priority: 2,
        swarmId: 'swarm_1',
        memberName: 'ghost',
        requestedBy: 'coordinator',
        adapterId: 'qoder',
        title: '待批提案：@ghost',
        summary: '起草迁移方案（由 @coordinator 提案）',
        createdAt: '2026-12-11T00:02:00.000Z',
        actions: [
          { kind: 'approve_proposal', label: '批准并启动', swarmId: 'swarm_1', memberName: 'ghost', mode: 'start' },
          { kind: 'approve_proposal', label: '仅创建停驻', swarmId: 'swarm_1', memberName: 'ghost', mode: 'waiting' },
          { kind: 'discard_proposal', label: '驳回', swarmId: 'swarm_1', memberName: 'ghost' },
          { kind: 'locate', label: '定位节点', swarmId: 'swarm_1', memberName: 'ghost' },
        ],
      },
      {
        id: 'deliverable:swarm_1:worker-a',
        kind: 'deliverable',
        priority: 3,
        swarmId: 'swarm_1',
        memberName: 'worker-a',
        requestedBy: 'worker-a',
        adapterId: 'qoder',
        title: '待合并交付：@worker-a',
        summary: 'WorktreeGate 已通过（结果，42ms，2 个文件待合并）',
        createdAt: '2026-12-11T00:05:00.000Z',
        actions: [
          { kind: 'view_diff', label: '看 Diff', swarmId: 'swarm_1', memberName: 'worker-a', sessionId: 'acp-1' },
          { kind: 'merge_dry_run', label: '合并预检', swarmId: 'swarm_1', memberName: 'worker-a', sessionId: 'acp-1' },
          { kind: 'locate', label: '定位节点', swarmId: 'swarm_1', memberName: 'worker-a' },
        ],
      },
    ],
  };
}

test('the attention inbox bar shows the total and every category at both workbench scales', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  assert.match(
    ruleBody(css, '.am-inbox'),
    /flex-direction:column/,
    'the inbox is a real bar above the workbench body, not an inline text',
  );
  assert.match(
    ruleBody(css, '.am-inbox-drawer'),
    /display:none/,
    'the drawer starts collapsed and is revealed by data-open',
  );
  assert.match(ruleBody(css, '.am-inbox[data-open="true"] .am-inbox-drawer'), /display:flex/);
  assert.match(ruleBody(css, '.am-inbox-item'), /border-radius/);
  assert.match(ruleBody(css, '.am-inbox-badge'), /border-radius/);

  const moduleExports = loadClientModule();
  const { store, SwarmWorkbench, AttentionInbox } = moduleExports.__testables;
  seedStore(store);
  store.inbox = inboxFixture();
  store.rightSwarmId = 'swarm_1';
  store.rightSwarmTab = 'graph';

  const dock = renderTree(SwarmWorkbench, { variant: 'dock' });
  const bar = findElement(dock, (element) => element.props['data-role'] === 'attention-inbox');
  assert.ok(bar, 'the inbox must sit at the top of the dock workbench');
  assert.equal(bar.props['data-empty'], 'false');
  assert.equal(bar.props['data-open'], 'true', 'pending items auto-open the inbox drawer');
  const badge = findElement(dock, (element) => element.props.className === 'am-inbox-badge');
  assert.equal(textOf(badge), '4', 'the top bar shows the total pending count');
  const chips = dock.filter((element) => element.props.className === 'am-inbox-chip');
  assert.deepEqual(
    chips.map((element) => element.props['data-kind']),
    ['permission', 'blocker', 'proposal', 'deliverable'],
    'the top bar shows every category in the stable priority order',
  );
  assert.deepEqual(chips.map((element) => element.props['data-count']), ['1', '1', '1', '1']);

  const items = dock.filter((element) => element.props.className === 'am-inbox-item');
  assert.equal(items.length, 4, 'the drawer lists one row per pending interruption');
  assert.deepEqual(items.map((element) => element.props['data-kind']), [
    'permission',
    'blocker',
    'proposal',
    'deliverable',
  ]);
  assert.equal(items[0].props['data-id'], 'permission:ap1');
  const subjectTexts = dock
    .filter((element) => element.props.className === 'am-inbox-subject')
    .map((element) => textOf(element));
  assert.ok(subjectTexts.includes('@coordinator'));
  assert.ok(subjectTexts.includes('@worker-a'));
  assert.ok(
    dock.some(
      (element) => element.props.className === 'am-inbox-vendor' && textOf(element) === 'Antigravity',
    ),
    'every row names its vendor',
  );
  const kindTexts = dock
    .filter((element) => element.props.className === 'am-inbox-kind')
    .map((element) => textOf(element));
  assert.deepEqual(kindTexts, ['权限审批', '阻塞提问', '待批提案', '待合并交付']);
  assert.ok(
    dock.some(
      (element) =>
        element.props.className === 'am-inbox-requester' && textOf(element) === '发起 @coordinator',
    ),
    'a proposal row names the proposer, not only the proposed node',
  );
  assert.ok(
    dock.some(
      (element) =>
        element.props.className === 'am-inbox-item-title' && textOf(element).includes('写文件'),
    ),
  );
  assert.ok(
    dock.some(
      (element) =>
        element.props.className === 'am-inbox-item-summary' && textOf(element).includes('接口签名'),
    ),
  );
  const actionLabels = dock
    .filter((element) => element.type === 'button' && element.props['data-action'])
    .map((element) => textOf(element));
  for (const label of ['允许', '拒绝', '回复', '批准并启动', '仅创建停驻', '驳回', '看 Diff', '合并预检']) {
    assert.ok(actionLabels.includes(label), 'missing direct action ' + label);
  }

  // Both scales mount the same component over the same store projection.
  const full = renderTree(SwarmWorkbench, { variant: 'full' });
  const fullBar = findElement(full, (element) => element.props['data-role'] === 'attention-inbox');
  assert.ok(fullBar, 'the full-canvas workbench must mount the same inbox');
  assert.equal(
    full.filter((element) => element.props.className === 'am-inbox-item').length,
    4,
  );

  // A standalone render proves the component owns no hidden fetch/state: it renders from props.
  const standalone = renderTree(AttentionInbox, {
    inbox: inboxFixture(),
    pending: '',
    onAction() {},
  });
  assert.equal(standalone.filter((element) => element.props.className === 'am-inbox-item').length, 4);
  const toggle = findElement(standalone, (element) => element.props['data-role'] === 'inbox-toggle');
  assert.equal(toggle.props['aria-expanded'], 'true');
  toggle.props.onClick();
  assert.equal(typeof toggle.props.onClick, 'function', 'the toggle stays an interactive control');

  // Empty projection: the bar collapses quietly while keeping the empty explanation inside its drawer.
  const empty = renderTree(AttentionInbox, {
    inbox: {
      items: [],
      counts: { permission: 0, blocker: 0, proposal: 0, deliverable: 0, total: 0 },
      generatedAt: '2026-12-11T00:06:00.000Z',
    },
    pending: '',
    onAction() {},
  });
  const emptyBar = findElement(empty, (element) => element.props['data-role'] === 'attention-inbox');
  assert.equal(emptyBar.props['data-empty'], 'true');
  assert.equal(emptyBar.props['data-open'], 'false', 'an empty inbox stays quietly collapsed');
  assert.ok(empty.some((element) => element.props.className === 'am-inbox-empty'));

  // The initial SSE snapshot carries the projection; no extra request is needed to render it.
  store.inbox = null;
  store.applySnapshot({ inbox: inboxFixture() });
  assert.equal(store.inbox.counts.total, 4);
});

test('the attention inbox follows the selected swarm, including a manual dropdown switch', async () => {
  const moduleExports = loadClientModule();
  const { store, SwarmWorkbench, scopeInboxForSwarm } = moduleExports.__testables;
  seedStore(store);

  const makeSwarm = (id, conversationId, coordinatorSessionId, memberSessionId) => {
    const detail = swarmDetail();
    detail.swarm.id = id;
    detail.conversationId = conversationId;
    detail.coordinatorSessionId = coordinatorSessionId;
    detail.members = detail.members.map((member, index) => ({
      ...member,
      sessionId: index === 0 ? coordinatorSessionId : index === 1 ? memberSessionId : `${memberSessionId}-b`,
    }));
    return detail;
  };
  const swarmA = makeSwarm('swarm_a', 'dsh-A', 'acp-a', 'acp-a-worker');
  const swarmB = makeSwarm('swarm_b', 'dsh-B', 'acp-b', 'acp-b-worker');
  store.swarms = [swarmA, swarmB];
  store.targetBySession.clear();
  store.boundSessionByPair.clear();
  store.rightSwarmId = null;
  store.rightSwarmBySession.clear();
  store.rightSwarmOwnerSessionId = null;
  store.rightSwarmTab = 'graph';
  store.rightInspectMember = null;

  const row = (id, kind, swarmId, sessionId) => ({
    id,
    kind,
    priority: kind === 'permission' ? 0 : kind === 'blocker' ? 1 : 3,
    swarmId,
    sessionId,
    memberName: swarmId ? 'worker-a' : null,
    requestedBy: swarmId ? 'worker-a' : null,
    adapterId: 'qoder',
    title: id,
    summary: id,
    createdAt: '2026-12-11T00:00:00.000Z',
    actions: [],
  });
  const globalInbox = {
    generatedAt: '2026-12-11T00:06:00.000Z',
    counts: { permission: 5, blocker: 2, proposal: 0, deliverable: 1, total: 8 },
    items: [
      row('permission:swarm_a', 'permission', 'swarm_a', 'acp-a'),
      row('blocker:swarm_a:1', 'blocker', 'swarm_a', null),
      row('deliverable:swarm_a:worker-a', 'deliverable', 'swarm_a', null),
      row('permission:swarm_b', 'permission', 'swarm_b', 'acp-b'),
      row('blocker:swarm_b:2', 'blocker', 'swarm_b', null),
      row('permission:host-a-member', 'permission', null, 'acp-a-worker'),
      row('permission:host-stranger', 'permission', null, 'acp-stranger'),
      row('permission:host-pending', 'permission', null, 'pending'),
    ],
  };
  store.inbox = globalInbox;

  // Pure scoping: rows follow their swarm; an unmapped approval follows the selected swarm's
  // coordinator/member sessions; another swarm's or an unattributed row never appears.
  assert.equal(scopeInboxForSwarm(null, swarmA), null);
  assert.equal(
    scopeInboxForSwarm(globalInbox, null),
    globalInbox,
    'no selected swarm keeps the global projection',
  );
  const scopedA = scopeInboxForSwarm(globalInbox, swarmA);
  assert.deepEqual(
    scopedA.items.map((item) => item.id),
    ['permission:swarm_a', 'blocker:swarm_a:1', 'deliverable:swarm_a:worker-a', 'permission:host-a-member'],
    'only rows of the selected swarm and its own sessions remain',
  );
  assert.deepEqual(scopedA.counts, { permission: 2, blocker: 1, proposal: 0, deliverable: 1, total: 4 });
  assert.deepEqual(
    scopeInboxForSwarm(globalInbox, swarmB).items.map((item) => item.id),
    ['permission:swarm_b', 'blocker:swarm_b:2'],
  );

  // The workbench renders the selected swarm's inbox; a dropdown switch moves both together.
  const fetcher = stubFetch(() => jsonResponse({}));
  try {
    const treeFor = () => renderTree(SwarmWorkbench, { variant: 'dock', sessionId: 'dsh-A' });
    const idsFor = (tree) =>
      tree
        .filter((element) => element.props.className === 'am-inbox-item')
        .map((element) => element.props['data-id']);
    assert.deepEqual(idsFor(treeFor()), [
      'permission:swarm_a',
      'blocker:swarm_a:1',
      'deliverable:swarm_a:worker-a',
      'permission:host-a-member',
    ]);
    const badge = findElement(treeFor(), (element) => element.props.className === 'am-inbox-badge');
    assert.equal(textOf(badge), '4', 'the total badge counts only the selected swarm');
    const chips = treeFor().filter((element) => element.props.className === 'am-inbox-chip');
    assert.deepEqual(chips.map((element) => element.props['data-count']), ['2', '1', '0', '1']);

    const picker = findElement(
      treeFor(),
      (element) => element.type === 'select' && element.props.value === 'swarm_a',
    );
    assert.ok(picker, 'the swarm dropdown must be present for a manual switch');
    picker.props.onChange({ target: { value: 'swarm_b' } });
    assert.equal(store.selectedSwarmForSession('dsh-A')?.swarm.id, 'swarm_b');
    assert.deepEqual(
      idsFor(treeFor()),
      ['permission:swarm_b', 'blocker:swarm_b:2'],
      'the inbox follows the swarm picked in the dropdown',
    );
    const switchedBadge = findElement(treeFor(), (element) => element.props.className === 'am-inbox-badge');
    assert.equal(textOf(switchedBadge), '2');
  } finally {
    fetcher.restore();
  }
});

test('inbox actions reuse the existing routes and locate the matching work-graph node', async () => {
  const moduleExports = loadClientModule();
  const { store, SwarmWorkbench } = moduleExports.__testables;
  seedStore(store);
  store.inbox = inboxFixture();
  store.rightSwarmId = 'swarm_1';
  store.rightSwarmTab = 'graph';
  store.rightInspectMember = null;
  const calls = [];
  const fetcher = stubFetch((url, options = {}) => {
    const target = String(url);
    calls.push({
      url: target,
      method: options.method || 'GET',
      body: options.body ? JSON.parse(options.body) : null,
    });
    if (target.endsWith('/agent-mesh/api/inbox')) return jsonResponse(store.inbox);
    if (target.endsWith('/agent-mesh/api/swarms')) {
      return jsonResponse({ swarms: store.swarms, recovered: [] });
    }
    if (target.includes('/sessions/acp-1/diff')) {
      return jsonResponse({ branch: 'agent-mesh/worker-a', diffText: 'diff --git a/x b/x' });
    }
    if (target.includes('/sessions/acp-1/merge')) {
      return jsonResponse({ ok: true, targetBranch: 'main', conflictedFiles: [] });
    }
    return jsonResponse({ ok: true, member: { name: 'ghost', state: 'spawning' } });
  });
  try {
    // #14: the dock carries the DSH session; inbox navigation must move that pane's focus too.
    const elements = renderTree(SwarmWorkbench, { variant: 'dock', sessionId: 'dsh-1' });
    const actionButton = (action, label) =>
      findElement(
        elements,
        (element) =>
          element.type === 'button' &&
          element.props['data-action'] === action &&
          textOf(element) === label,
      );

    assert.ok(actionButton('approval', '允许'), 'permission allow is a direct action');
    actionButton('approval', '允许').props.onClick();
    const approvalCall = await waitFor(
      () => calls.find((call) => call.method === 'POST' && call.url.endsWith('/agent-mesh/api/approvals/ap1')),
      { label: 'approval POST' },
    );
    assert.ok(approvalCall, 'the allow button must reuse the approval route');
    assert.deepEqual(approvalCall.body, { outcome: 'selected', optionId: 'allow' });

    actionButton('approve_proposal', '批准并启动').props.onClick();
    const approveCall = await waitFor(
      () => calls.find((call) => call.method === 'POST' && call.url.endsWith('/swarms/swarm_1/proposals/approve')),
      { label: 'proposal approve POST' },
    );
    assert.ok(approveCall);
    assert.deepEqual(approveCall.body, { names: ['ghost'], mode: 'start' });

    actionButton('discard_proposal', '驳回').props.onClick();
    const discardCall = await waitFor(
      () => calls.find((call) => call.method === 'POST' && call.url.endsWith('/swarms/swarm_1/proposals/discard')),
      { label: 'proposal discard POST' },
    );
    assert.ok(discardCall);
    assert.deepEqual(discardCall.body, { names: ['ghost'] });

    const locateButton = (keyPrefix) =>
      findElement(
        elements,
        (element) =>
          element.type === 'button' &&
          element.props['data-action'] === 'locate' &&
          String(element.props.key || '').startsWith(keyPrefix),
      );
    locateButton('blocker:').props.onClick();
    assert.equal(store.rightSwarmTab, 'graph', 'a blocker locate keeps the right work graph visible while focusing left chat');
    assert.equal(store.rightInspectMember, 'worker-a');
    assert.equal(
      store.focusedMemberName('dsh-1'),
      'worker-a',
      '#14: locating from the inbox focuses the same member in the left main conversation',
    );

    actionButton('reply_blocker', '回复').props.onClick();
    assert.equal(store.rightSwarmTab, 'board', 'reply opens the board composer');
    assert.equal(store.rightInspectMember, 'worker-a');

    locateButton('proposal:').props.onClick();
    assert.equal(store.rightSwarmTab, 'graph', 'a proposal has no session yet: locate the graph node');
    assert.equal(store.rightInspectMember, 'ghost');

    actionButton('view_diff', '看 Diff').props.onClick();
    // The drawer opens once the diff response lands, so wait for both the request and the drawer.
    await waitFor(
      () =>
        calls.some((call) => call.method === 'GET' && call.url.endsWith('/sessions/acp-1/diff')) &&
        store.rightInspectMember === 'worker-a',
      { label: 'the diff action to reuse the session diff endpoint and open the worker-a drawer' },
    );
    assert.equal(store.rightSwarmTab, 'graph', 'diff drawer stays on the work graph in dock mode');
    assert.equal(store.rightInspectMember, 'worker-a');

    actionButton('merge_dry_run', '合并预检').props.onClick();
    const mergeCall = await waitFor(
      () => calls.find((call) => call.method === 'POST' && call.url.endsWith('/sessions/acp-1/merge')),
      { label: 'merge dry-run POST' },
    );
    assert.ok(mergeCall, 'the merge action reuses the existing merge endpoint');
    assert.equal(mergeCall.body.dryRun, true, 'the inbox merge entry must stay a conservative dry-run');
    assert.equal(store.rightSwarmTab, 'graph', 'merge precheck drawer surfaces above the work graph');
    assert.equal(store.rightInspectMember, 'worker-a');
  } finally {
    fetcher.restore();
  }
});


test('starting a swarm defaults to the current session, discovered adapters and the last prompt', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, SwarmStartForm } = moduleExports.__testables;
  seedStore(store);
  // The state snapshot carries binding metadata only, so the pane restores the transcript from
  // the bindings endpoint before the last prompt can be read off it (transcript-restore.test.mjs).
  store.messagesByPair.set('dsh-1:qoder', [
    { id: 'm1', role: 'user', text: '把 parser 拆成三个模块' },
  ]);

  const elements = renderComponent(SwarmStartForm, {});

  const selects = elements.filter((element) => element.type === 'select');
  assert.equal(
    selects.length,
    2,
    'coordinator plus autonomy; a permission ceiling control is a step the default removes',
  );
  assert.equal(
    selects[0].props.value,
    'acp-1',
    'the coordinator must default to the mesh session bound to the current DSH session',
  );
  assert.equal(
    selects[1].props['data-role'],
    'autonomy',
    'the start form must expose the operator autonomy gate',
  );
  assert.equal(selects[1].props.value, 'autonomous', 'autonomous stays the default (zero regression)');

  const chips = elements.filter((element) => element.props.className === 'am-chip-toggle');
  assert.deepEqual(
    chips.map((chip) => textOf(chip)),
    ['Qoder CLI', 'Antigravity', 'DeepSeek Harness'],
    'adapters come from discovery as chips; a comma separated free text field lets a typo through',
  );
  assert.ok(
    chips.every((chip) => chip.props['data-on'] === 'true'),
    'every discovered adapter starts allowed, which is what the backend would pick by default',
  );
  assert.equal(
    elements.filter((element) => element.type === 'input').length,
    0,
    'the start form must not reintroduce a free text field',
  );

  const goal = findElement(elements, (element) => element.type === 'textarea');
  assert.equal(goal.props.value, '把 parser 拆成三个模块');

  const submit = findElement(
    elements,
    (element) => element.type === 'button' && element.props.className === 'am-btn primary',
  );
  assert.equal(submit.props.disabled, false);

  const fetcher = stubFetch(() => jsonResponse(swarmDetail()));
  try {
    submit.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const call = fetcher.calls.find((entry) => entry.url === '/agent-mesh/api/swarms');
    assert.ok(call, 'the start button must post to the swarm collection');
    assert.equal(call.options.method, 'POST');
    assert.deepEqual(
      JSON.parse(call.options.body),
      {
        coordinatorSessionId: 'acp-1',
        goal: '把 parser 拆成三个模块',
        allowedAdapters: ['qoder', 'antigravity', 'dsh'],
        autonomyMode: 'autonomous',
      },
      'one click sends the defaults; a permission ceiling or title in the body is a step the user never took',
    );
  } finally {
    fetcher.restore();
  }
});

test('the shared work graph shows signal direction, urgency and what every member is blocked on', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, SwarmWorkbench, directedEdges, memberSignals } = moduleExports.__testables;
  seedStore(store);
  const detail = store.swarms[0];

  const edges = directedEdges(detail);
  assert.deepEqual(
    edges.map((edge) => `${edge.from}->${edge.to}`),
    ['coordinator->worker-a', 'worker-b->coordinator'],
    'the newest board post between a pair decides which way the arrow points',
  );
  assert.equal(edges[1].paused, true);

  const workerA = detail.members.find((member) => member.name === 'worker-a');
  assert.equal(memberSignals(workerA, detail, store).blocked, '等协调者回复');
  const workerB = detail.members.find((member) => member.name === 'worker-b');
  const workerBSignals = memberSignals(workerB, detail, store);
  assert.equal(workerBSignals.blocked, '等待审批：写文件 src/parser.ts');
  assert.equal(workerBSignals.waitingFor, 'coordinator');
  const coordinator = detail.members.find((member) => member.name === 'coordinator');
  const coordinatorSignals = memberSignals(coordinator, detail, store);
  assert.equal(coordinatorSignals.doing, 'Read src/parser.ts');
  assert.equal(coordinatorSignals.plan, '拆分 lexer');

  // The full-canvas page now hosts the same workbench as the right dock: the graph tab is the
  // topology plus in-place node cards, the board tab is the message list.
  store.rightSwarmId = detail.swarm.id;
  store.rightSwarmTab = 'graph';
  const graphElements = renderTree(SwarmWorkbench, { variant: 'full' });

  const svg = findElement(graphElements, (element) => element.type === 'svg');
  assert.ok(svg, 'the topology must be drawn, not described');
  const nodes = graphElements.filter((element) => element.props.className === 'am-topo-node');
  assert.equal(nodes.length, 3);
  const edgeEls = graphElements.filter((element) =>
    String(element.props.className || '').includes('am-topo-edge'),
  );
  assert.equal(edgeEls.length, 2);
  assert.ok(
    edgeEls.every((edge) => edge.type === 'path'),
    'all topology edges must use unified smooth SVG paths (never mixing straight lines and curves)',
  );
  assert.ok(
    edgeEls.every((edge) => String(edge.props.markerEnd || '').startsWith('url(#am-arrow-')),
    'a directed edge must carry an arrow head, otherwise the picture does not say who sends to whom',
  );
  assert.ok(
    edgeEls.some((edge) => String(edge.props.className).includes('paused')),
    'a paused pair must be visible in the topology',
  );

  store.rightSwarmTab = 'board';
  const boardElements = renderTree(SwarmWorkbench, { variant: 'full' });
  const urgent = boardElements.filter(
    (element) => element.props.className === 'am-post' && element.props['data-urgent'] === 'true',
  );
  assert.equal(urgent.length, 1);
  const urgentPill = boardElements.find(
    (element) =>
      String(element.props.className || '').startsWith('am-pill') && textOf(element) === '紧急',
  );
  assert.ok(urgentPill, 'an urgent post must be marked with the shared status badge');

  const arrows = boardElements.filter((element) => textOf(element) === '→');
  assert.equal(arrows.length, 4, 'every visible post shows sender → mentions');
  store.rightSwarmTab = 'graph';
});

test('swarm events and session views merge in place instead of refetching', () => {
  const { store } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({}));
  const instances = [];
  const previousEventSource = globalThis.EventSource;
  globalThis.EventSource = class {
    constructor(url) {
      this.url = url;
      instances.push(this);
    }

    close() {}
  };

  try {
    store.sessions = [{ session: { id: 'acp-1', adapterId: 'qoder', status: 'idle' } }];
    store.swarms = [swarmDetail()];
    store.connectSse();
    const es = instances[0];

    es.onmessage({
      data: JSON.stringify({
        type: 'session_spawned',
        session: { id: 'acp-9' },
        view: { session: { id: 'acp-9', adapterId: 'dsh', status: 'running' } },
      }),
    });
    assert.equal(store.sessions.length, 2);
    assert.equal(store.sessions[1].session.id, 'acp-9');

    es.onmessage({
      data: JSON.stringify({
        type: 'swarm_board_posted',
        swarmId: 'swarm_1',
        message: {
          seq: 5,
          id: 'b5',
          epoch: 1,
          sender: 'coordinator',
          senderDepth: 0,
          kind: 'directive',
          priority: 'normal',
          mentions: ['worker-a'],
          replyToSeq: null,
          body: '继续',
          createdAt: '2026-12-11T00:04:00.000Z',
        },
        plannedWakes: [],
        skipped: [],
        breakers: [],
        warnings: [],
        breakerMessages: [],
        boardHeadSeq: 5,
        timestamp: '2026-12-11T00:04:00.000Z',
      }),
    });
    assert.equal(store.swarms[0].board.length, 5);
    assert.equal(store.swarms[0].swarm.boardHeadSeq, 5);

    es.onmessage({
      data: JSON.stringify({
        type: 'swarm_member_state',
        swarmId: 'swarm_1',
        member: { ...store.swarms[0].members[1], state: 'working' },
        timestamp: '2026-12-11T00:05:00.000Z',
      }),
    });
    assert.equal(
      store.swarms[0].members.find((member) => member.name === 'worker-a').state,
      'working',
    );

    es.onmessage({
      data: JSON.stringify({
        type: 'swarm_budget',
        swarmId: 'swarm_1',
        status: 'needs_attention',
        attentionReason: '预算用尽',
        budget: { used: 20, limit: 20, remaining: 0 },
        timestamp: '2026-12-11T00:06:00.000Z',
      }),
    });
    assert.equal(store.swarms[0].swarm.status, 'needs_attention');
    assert.equal(store.swarms[0].budget.used, 20);

    es.onmessage({
      data: JSON.stringify({
        type: 'swarm_turn',
        swarmId: 'swarm_1',
        memberName: 'worker-a',
        phase: 'started',
        sessionId: 'acp-1',
        timestamp: '2026-12-11T00:07:00.000Z',
      }),
    });

    assert.equal(
      fetcher.calls.length,
      0,
      'a swarm event carries what the view needs; refetching per event is what produced ~94 HTTP round trips per swarm start',
    );
  } finally {
    fetcher.restore();
    globalThis.EventSource = previousEventSource;
  }
});

test('every registered component renders headlessly against a full snapshot', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  seedStore(moduleExports.__testables.store);

  const registrations = ctx.slotRegistrations;
  assert.ok(registrations.length >= 7, 'the six slot registrations plus the composer takeover');

  for (const entry of registrations) {
    const injected = typeof entry.meta.inject === 'function' ? entry.meta.inject('dsh-1') : {};
    const props = { ...injected, sessionId: 'dsh-1', matched: { sessionId: 'dsh-1' } };
    assert.doesNotThrow(
      () => renderTree(entry.component, props),
      `slot ${entry.meta.name} threw while rendering`,
    );
  }

  const board = registrations.find((entry) => entry.meta.name === 'main');
  const boardElements = renderTree(board.component, { ctx });
  const tabs = boardElements
    .filter((element) => element.props.className === 'am-tab')
    .map((element) => textOf(element));
  assert.ok(
    tabs.some((label) => label.startsWith('协同')),
    'the swarm view must be reachable from the board page, not only from the old browser console',
  );
});

test('layout widths stay uniform across settings, tabs, agents, and single-line switcher items', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  const code = withoutStyles(source);

  assert.match(ruleBody(css, '.am-page'), /width:100%/, 'settings page must fill width to avoid jumping per tab/agent');
  assert.match(ruleBody(css, '.am-board'), /width:100%/, 'board page must fill width to avoid jumping across tabs');
  assert.match(ruleBody(css, '.am-roster'), /width:100%/);
  assert.match(ruleBody(css, '.am-profile'), /width:100%/);
  assert.match(ruleBody(css, '.am-defaults'), /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(ruleBody(css, '.am-switch'), /white-space:nowrap/);
  assert.match(ruleBody(css, '.am-menu-item'), /white-space:nowrap/);
  assert.match(ruleBody(css, '.am-menu-item'), /height:34px/);

  assert.doesNotMatch(code, /本机主控/, 'UI should not render the redundant 本机主控 badge');
  assert.doesNotMatch(code, /ACP v1/, 'UI should not render redundant ACP v1 protocol labels');

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const {
    store,
    AgentSwitch,
    AgentRoster,
    MeshConversation,
    extractCaps,
    MODE_LABELS,
    PERMISSION_POLICY_OPTIONS,
  } = moduleExports.__testables;
  seedStore(store);

  // AgentRoster must key AgentProfileCard by adapter id and omit onStart in Settings mode.
  const rosterElements = renderComponent(AgentRoster, {});
  const profileCardEl = findElement(
    rosterElements,
    (el) => typeof el.type === 'function' && el.type.name === 'AgentProfileCard',
  );
  assert.ok(profileCardEl, 'AgentRoster must render AgentProfileCard');
  assert.equal(profileCardEl.props.key, ADAPTERS[0].id);
  assert.equal(profileCardEl.props.onStart, undefined);

  // Grouped configOptions (e.g. DSH model groups) must flatten cleanly without "undefined" ids.
  const groupedCaps = extractCaps(
    {
      capabilities: {
        modes: null,
        models: null,
        configOptions: [
          {
            id: 'model',
            category: 'model',
            currentValue: '["deepseek-official","deepseek-v4-flash"]',
            options: [
              {
                group: 'deepseek-official',
                name: 'DeepSeek',
                options: [
                  { value: '["deepseek-official","deepseek-v4-flash"]', name: 'deepseek-v4-flash' },
                  { value: '["deepseek-official","deepseek-v4-pro"]', name: 'DeepSeek-V4-Pro' },
                ],
              },
            ],
          },
        ],
      },
    },
    null,
  );
  assert.equal(groupedCaps.models.options.length, 2);
  assert.equal(groupedCaps.models.options[0].id, '["deepseek-official","deepseek-v4-flash"]');
  assert.equal(groupedCaps.models.options[0].group, 'DeepSeek');

  // The policy answers the agent's requests; the mode decides whether it asks. Distinct names keep
  // "完全访问权限" (an agent mode) from reading as the policy that allows everything.
  assert.equal(MODE_LABELS.yolo, '完全访问权限');
  assert.equal(PERMISSION_POLICY_OPTIONS.find((item) => item.id === 'auto_allow')?.label, '全部放行');

  // MeshConversation exposes a DSH-native PermissionSwitch (no raw <select> in composer bar).
  const convElements = renderTree(MeshConversation, { sessionId: 'dsh-1' });
  const permTrigger = findElement(
    convElements,
    (el) => el.type === 'button' && el.props['data-permission'] !== undefined,
  );
  assert.ok(permTrigger, 'MeshConversation must expose a DSH-native PermissionSwitch trigger');
  assert.equal(
    convElements.filter((el) => el.type === 'select').length,
    0,
    'MeshConversation composer bar must not render cramped raw <select> dropdowns',
  );
  assert.doesNotMatch(code, /右侧并排/, 'redundant 右侧并排 button must be removed');
  assert.doesNotMatch(code, /并排对话/, 'redundant 并排对话 mode must be removed');

  // AgentSwitch renders a single-line trigger without redundant hints.
  const switchElements = renderComponent(AgentSwitch, { current: 'dsh', onPick() {} });
  const trigger = findElement(switchElements, (el) => el.props.className === 'am-switch');
  assert.ok(trigger);
});

test('swarm quick-start, @Agent slot config, hierarchy tree and right-side swarm dock work cleanly', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const {
    store,
    SwarmComposerBar,
    AgentSlotPopover,
    RightPaneSwarm,
    RightPaneConversation,
    parseMentionedMembers,
    sortMembersTree,
  } = moduleExports.__testables;
  seedStore(store);

  // Add a depth-2 sub-agent spawned by worker-a to verify full tree & live inspector visibility.
  const detail = store.swarms[0];
  detail.members.push({
    name: 'sub-lint',
    memberId: 'm3',
    role: 'worker',
    depth: 2,
    spawnedBy: 'worker-a',
    adapterId: 'dsh',
    model: 'deepseek-v4-pro',
    reasoningEffort: 'high',
    permission: 'read_only',
    workspaceMode: 'inherit',
    state: 'working',
    sessionId: 'acp-sub-1',
    deliveredSeq: 3,
    ackedSeq: 3,
    pendingWakeSeq: 4,
    lastError: null,
  });

  // Hierarchy ordering places depth-2 sub-agent immediately below its parent worker-a.
  const ordered = sortMembersTree(detail.members);
  const workerAIdx = ordered.findIndex((m) => m.name === 'worker-a');
  assert.equal(ordered[workerAIdx + 1]?.name, 'sub-lint');

  // Mention parser extracts @all and specific member names.
  assert.deepEqual(parseMentionedMembers('@worker-a 把测试补齐 @sub-lint 检查类型', detail.members), [
    'worker-a',
    'sub-lint',
  ]);
  assert.deepEqual(parseMentionedMembers('@all 同步进度', detail.members), ['all']);

  // Live SSE turn events for a sub-agent (not bound to a DSH sidebar session) feed into sessionFeedBySessionId.
  store.appendTurnEvent('acp-sub-1', {
    type: 'tool_call',
    sessionId: 'acp-sub-1',
    toolCallId: 'tc-sub',
    title: 'Run eslint src/parser.ts',
    status: 'in_progress',
  });
  store.appendTurnEvent('acp-sub-1', {
    type: 'text_delta',
    sessionId: 'acp-sub-1',
    text: '正在检查 lint 问题…',
  });
  assert.equal((store.sessionFeedBySessionId.get('acp-sub-1') || []).length, 2);

  // SwarmComposerBar & AgentSlotPopover support adding @Agent slots and configuring model + reasoning effort.
  const slot = store.addSwarmSlot('dsh-1', 'qoder');
  assert.ok(slot);
  store.updateSwarmSlot('dsh-1', slot.id, {
    model: 'mmodel_latest',
    reasoningEffort: 'high',
  });
  const barElements = renderTree(SwarmComposerBar, {
    sessionId: 'dsh-1',
    activeSwarm: null,
    draftState: store.getSwarmDraft('dsh-1'),
    editingSlotId: slot.id,
    onEditSlot() {},
    onOpenDock() {},
    onAddAgent() {},
  });
  assert.ok(
    barElements.some((el) => el.props.className === 'am-slot-chip'),
    'SwarmComposerBar must render editable @Agent slot chips',
  );

  // Give qoder capabilities so AgentSlotPopover renders model select and reasoning effort pills.
  store.adapters = store.adapters.map((a) =>
    a.id === 'qoder'
      ? {
          ...a,
          capabilities: {
            models: { availableModels: [{ modelId: 'mmodel_latest', name: 'MiniMax-M4' }] },
            configOptions: [
              {
                id: 'reasoning_effort',
                category: 'thought_level',
                currentValue: 'high',
                options: [
                  { value: 'low', name: 'Low' },
                  { value: 'high', name: 'High' },
                ],
              },
            ],
          },
        }
      : a,
  );
  const popElements = renderTree(AgentSlotPopover, {
    slot: store.getSwarmDraft('dsh-1').slots[0],
    onUpdate() {},
    onRemove() {},
    onClose() {},
  });
  assert.ok(
    popElements.some((el) => el.props.className === 'am-effort-pills'),
    'AgentSlotPopover must render reasoning effort pills when supported by the adapter',
  );

  // RightPaneSwarm renders graph, board, members, and sub-agent activity tabs without throwing.
  store.setRightPaneState({
    mode: 'swarm',
    swarmId: 'swarm_1',
    tab: 'graph',
    memberName: 'sub-lint',
  });
  for (const tab of ['graph', 'board', 'members', 'activity']) {
    store.setRightPaneState({ tab });
    const paneElements = renderTree(RightPaneConversation, { sessionId: 'dsh-1' });
    assert.ok(paneElements.length > 0, `RightPaneSwarm tab "${tab}" must render`);
    if (tab === 'graph') {
      assert.ok(
        paneElements.some((el) => el.props.className === 'am-topo-spawn'),
        'graph tab must connect sub-agents with spawn hierarchy paths',
      );
      assert.ok(
        paneElements.some((el) => el.props['data-depth'] === '2'),
        'graph tab must display depth-2 sub-agents in the hierarchy',
      );
    }
    if (tab === 'activity') {
      assert.ok(
        paneElements.some(
          (el) =>
            el.type === 'p' &&
            el.children
              .flat(Infinity)
              .filter((c) => typeof c === 'string')
              .join('')
              .includes('正在检查 lint 问题'),
        ),
        'activity tab must stream live text output of depth-2 sub-agents',
      );
      const liveLog = paneElements.find(
        (el) => typeof el.type === 'function' && el.type.name === 'ExecutionLog',
      );
      assert.ok(liveLog, 'activity tab must fold live tool calls into the execution log');
      assert.deepEqual(
        liveLog.props.entries.map((entry) => entry.text),
        ['Run eslint src/parser.ts'],
        'live tool calls of depth-2 sub-agents must still stream into the folded log',
      );
      assert.ok(
        paneElements.some((el) => el.props.className === 'am-exec-log' && el.props['data-open'] === 'false'),
        'the sub-agent activity log must default to collapsed so raw rows do not flood the tab',
      );
      assert.equal(
        paneElements.some((el) => el.props.className === 'am-tool'),
        false,
        'raw tool rows must not leak into the activity timeline before the log is expanded',
      );
    }
  }
});

test('partial snapshot merges keep existing state, capabilities_updated patches in place, and selectors filter updates', () => {
  const { store } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({}));
  const instances = [];
  const previousEventSource = globalThis.EventSource;
  globalThis.EventSource = class {
    constructor(url) {
      this.url = url;
      instances.push(this);
    }
    close() {}
  };

  try {
    seedStore(store);
    store.connectSse();
    const es = instances[0];

    // Partial bindings_updated SSE frame must NOT wipe adapters or sessions.
    es.onmessage({
      data: JSON.stringify({
        type: 'bindings_updated',
        bindings: {
          ...BINDINGS,
          'dsh-2': { adapterId: 'antigravity', title: 'New', workspaceMode: 'inherit' },
        },
      }),
    });
    assert.equal(store.adapters.length, ADAPTERS.length, 'bindings_updated must preserve adapters');
    assert.equal(store.sessions.length, SESSIONS.length, 'bindings_updated must preserve sessions');
    assert.equal(store.targetFor('dsh-2'), 'antigravity');

    // capabilities_updated SSE frame patches the matching adapter with 0 HTTP round trips.
    es.onmessage({
      data: JSON.stringify({
        type: 'capabilities_updated',
        adapterId: 'qoder',
        capabilities: {
          modes: null,
          models: { availableModels: [{ modelId: 'fast-1', name: 'Fast 1' }] },
          configOptions: null,
          updatedAt: '2026-12-11T00:10:00.000Z',
        },
      }),
    });
    assert.equal(
      store.adapters.find((a) => a.id === 'qoder')?.capabilities?.models?.availableModels?.[0]?.modelId,
      'fast-1',
    );
    assert.equal(fetcher.calls.length, 0, 'in-place SSE patches must trigger zero HTTP refetches');
  } finally {
    fetcher.restore();
    globalThis.EventSource = previousEventSource;
  }
});

test('quick Swarm from native DSH keeps DSH as coordinator instead of forcing Antigravity', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, ComposerAgentSwitch } = moduleExports.__testables;
  store.applySnapshot({
    adapters: ADAPTERS,
    sessions: [],
    pendingApprovals: [],
    bindings: {},
  });

  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    const elements = renderComponent(ComposerAgentSwitch, {
      sessionId: 'dsh-new',
      useSession: (sel) => sel({ blank: true }),
    });
    const quickBtn = findElement(
      elements,
      (el) => el.type === 'button' && hasSwarmLabelAndIcon(el),
    );
    assert.ok(quickBtn, 'ComposerAgentSwitch must render the quick Swarm button');

    await quickBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(
      store.targetFor('dsh-new'),
      'dsh',
      'quick Swarm from a DSH session must keep dsh instead of hardcoding antigravity',
    );
    assert.equal(
      store.isExternal('dsh-new'),
      true,
      'explicit dsh takeover must activate MeshConversation so Swarm composer is visible',
    );
    assert.equal(store.getSwarmDraft('dsh-new').active, true);
  } finally {
    fetcher.restore();
  }
});

test('SwarmStartForm allows starting a swarm with any discovered adapter even when no session is open', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, SwarmStartForm } = moduleExports.__testables;
  store.applySnapshot({
    adapters: ADAPTERS,
    sessions: [],
    pendingApprovals: [],
    bindings: {},
  });
  store.messagesByPair.set('dsh-1:dsh', [{ id: 'm1', role: 'user', text: '并行排查构建问题' }]);

  const elements = renderComponent(SwarmStartForm, {});
  const select = findElement(elements, (el) => el.type === 'select');
  assert.ok(select, 'SwarmStartForm must render coordinator selector when adapters are available');
  const optionValues = elements
    .filter((el) => el.type === 'option')
    .map((el) => el.props.value);
  assert.deepEqual(
    optionValues.filter((value) => String(value).startsWith('adapter:')),
    ['adapter:qoder', 'adapter:antigravity', 'adapter:dsh'],
    'every ready adapter must be selectable as a fresh Swarm coordinator',
  );
  assert.deepEqual(
    optionValues.filter((value) => !String(value).startsWith('adapter:')),
    ['autonomous', 'supervised'],
    'the start form offers the two clear autonomy modes (autonomous vs supervised)',
  );
  assert.equal(select.props.value, 'adapter:qoder');

  const submit = findElement(
    elements,
    (el) => el.type === 'button' && el.props.className === 'am-btn primary',
  );
  assert.equal(submit.props.disabled, false);

  const fetcher = stubFetch(() => jsonResponse(swarmDetail()));
  try {
    submit.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const call = fetcher.calls.find((entry) => entry.url === '/agent-mesh/api/swarms');
    assert.ok(call, 'submitting with an adapter coordinator must POST /agent-mesh/api/swarms');
    assert.deepEqual(JSON.parse(call.options.body), {
      coordinatorAdapterId: 'qoder',
      cwd: 'D:/repo',
      goal: '并行排查构建问题',
      allowedAdapters: ['qoder', 'antigravity', 'dsh'],
      autonomyMode: 'autonomous',
    });
  } finally {
    fetcher.restore();
  }
});

test('MeshConversation starts Swarm under any agent (dsh/qoder/antigravity) without leaking stale session IDs or passive capabilities', async () => {
  for (const adapterId of ['dsh', 'qoder', 'antigravity']) {
    const moduleExports = loadClientModule();
    const ctx = createFakeCtx(SESSION_SERVICES);
    moduleExports.apply(ctx);
    const { store, MeshConversation } = moduleExports.__testables;
    const adaptersWithCaps = ADAPTERS.map((a) => ({
      ...a,
      capabilities: {
        modes: a.id === 'dsh' ? null : { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }] },
        models: { currentModelId: `${a.id}-passive-model`, availableModels: [{ modelId: `${a.id}-passive-model`, name: 'Passive' }] },
        configOptions: null,
      },
    }));
    store.applySnapshot({
      adapters: adaptersWithCaps,
      sessions: [
        {
          session: { id: 'acp-closed', adapterId, status: 'closed', cwd: 'D:/repo' },
          worktree: null,
        },
      ],
      pendingApprovals: [],
      bindings: {},
    });
    store.targetBySession.set('dsh-1', adapterId);
    store.boundSessionByPair.set(`dsh-1:${adapterId}`, 'acp-closed');
    store.setSwarmDraft('dsh-1', { active: true });

    const elements = renderComponent(MeshConversation, { sessionId: 'dsh-1' });
    const composer = findElement(
      elements,
      (el) => typeof el.type === 'function' && typeof el.props?.onSwarmSend === 'function',
    );
    assert.ok(composer, `MeshConversation must pass onSwarmSend to MeshComposer for ${adapterId}`);
    assert.equal(composer.props.swarmMode, true);

    const fetcher = stubFetch((url) =>
      url.includes('/api/swarms')
        ? jsonResponse({
            ...swarmDetail(),
            coordinatorSessionId: `acp-live-${adapterId}`,
          })
        : jsonResponse({ ok: true }),
    );
    try {
      await composer.props.onSwarmSend(`由 ${adapterId} 主持协同`);
      const swarmCall = await waitFor(
        () => fetcher.calls.find((entry) => entry.url === '/agent-mesh/api/swarms' && entry.options.method === 'POST'),
        { label: `Swarm start POST for ${adapterId}` },
      );
      assert.ok(swarmCall, `Swarm start POST must fire for ${adapterId}`);
      const body = JSON.parse(swarmCall.options.body);
      assert.equal(
        body.coordinatorSessionId,
        undefined,
        `closed/stale boundSessionId must not be sent as coordinatorSessionId for ${adapterId}`,
      );
      assert.equal(body.coordinatorAdapterId, adapterId);
      assert.equal(
        body.coordinatorModelId,
        undefined,
        `passive capability currentModelId must not be forced on ${adapterId}`,
      );
      assert.equal(
        body.coordinatorModeId,
        undefined,
        `passive capability currentModeId must not be forced on ${adapterId}`,
      );
      assert.equal(body.goal, `由 ${adapterId} 主持协同`);
      assert.equal(body.conversationId, 'dsh-1');
      const save = fetcher.calls.find((entry) => entry.url === '/agent-mesh/api/bindings/dsh-1');
      assert.ok(save && fetcher.calls.indexOf(save) < fetcher.calls.indexOf(swarmCall));
      assert.equal(JSON.parse(save.options.body).messages.at(-1).text, body.goal);
      assert.equal(store.messagesByPair.get(`dsh-1:${adapterId}`).at(-1).kind, 'swarm_receipt');
    } finally {
      fetcher.restore();
    }
  }
});

test('DSH-native styling, right sidebar Swarm dock, and unified Model/Permission/Workspace controls match DSH philosophy', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  assert.match(
    css,
    /:root,\.am-root\{--am-radius-xs:6px/,
    'design tokens must live on :root so ComposerAgentSwitch inside DSH native composer inherits radii, padding and typography',
  );
  assert.match(
    css,
    /\.am-root\{font-family:var\(--dsw-font-family,var\(--dsw-font-family-sans,inherit\)\)/,
    'UI must inherit DSH native font family instead of overriding with a mismatched system stack',
  );
  assert.match(
    ruleBody(css, '.am-tool-btn'),
    /border:0/,
    'inline composer controls must use DSH borderless ghost pills',
  );

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);

  // betterSidebar registers "协同看板" with icon + description (not the duplicate AgentMeshBoardPage).
  const betterEntry = ctx.injected.find((entry) => entry.deps.includes('betterSidebar'));
  assert.ok(betterEntry, 'betterSidebar tab must be registered via ctx.inject');
  const registeredTabs = [];
  betterEntry.cb({
    get: (name) =>
      name === 'betterSidebar'
        ? {
            registerTab: (desc) => {
              registeredTabs.push(desc);
              return () => {};
            },
          }
        : undefined,
    effect: (fn) => {
      fn();
      return () => {};
    },
  });
  assert.equal(registeredTabs.length, 1);
  assert.equal(registeredTabs[0].title(), '协同看板');
  assert.ok(registeredTabs[0].description(), 'right sidebar card must declare a description');
  assert.equal(typeof registeredTabs[0].icon, 'function', 'right sidebar card must provide an icon');

  const { ModelConfigSwitch, PermissionSwitch, WorktreeToggle, ComposerAgentSwitch, store } =
    moduleExports.__testables;
  seedStore(store);

  // ComposerAgentSwitch wraps native composer buttons in .am-inline-tools with .am-tool-btn.
  const nativeBar = renderTree(ComposerAgentSwitch, {
    sessionId: 'dsh-new',
    useSession: (sel) => sel({ blank: true }),
  });
  assert.ok(
    nativeBar.some((el) => el.props.className === 'am-inline-tools'),
    'native composer controls must be wrapped in .am-inline-tools for unified DSH typography',
  );
  assert.ok(
    nativeBar.some((el) => el.props.className === 'am-tool-btn' && hasSwarmLabelAndIcon(el)),
    'quick Swarm button in native composer must use DSH ghost .am-tool-btn',
  );

  // ModelConfigSwitch renders unified trigger showing model + effort.
  const modelEls = renderTree(ModelConfigSwitch, {
    caps: {
      models: {
        currentId: 'deepseek-flash',
        options: [
          { id: 'deepseek-flash', label: 'deepseek-flash' },
          { id: 'deepseek-pro', label: 'deepseek-pro' },
        ],
      },
      efforts: {
        configId: 'reasoning_effort',
        currentId: 'high',
        options: [
          { id: 'low', label: 'Low' },
          { id: 'high', label: 'High' },
        ],
      },
      modes: null,
    },
    isProbing: false,
    currentModelId: 'deepseek-flash',
    currentEffortId: 'high',
    onModelChange() {},
    onEffortChange() {},
  });
  const modelTrigger = findElement(modelEls, (el) => el.props.className === 'am-tool-btn');
  assert.ok(modelTrigger, 'ModelConfigSwitch must render a DSH ghost trigger');
  assert.ok(
    modelEls.some((el) => el.type === 'span' && textOf(el) === 'deepseek-flash'),
    'trigger must display active model name',
  );
  assert.ok(
    modelEls.some((el) => el.props.className === 'am-cfg-trigger-effort' && textOf(el) === '高'),
    'trigger must display active reasoning effort next to model name',
  );

  // PermissionSwitch & WorktreeToggle render clean DSH ghost triggers.
  const permEls = renderTree(PermissionSwitch, { value: 'auto_allow', onChange() {} });
  assert.ok(
    permEls.some((el) => el.props['data-permission'] === 'auto_allow'),
    'PermissionSwitch must surface current permission policy',
  );
  const wsEls = renderTree(WorktreeToggle, { mode: 'worktree', onChange() {} });
  assert.ok(
    wsEls.some((el) => el.props.className === 'am-tool-btn' && el.props['data-on'] === 'true'),
    'WorktreeToggle must render DSH ghost trigger with active state',
  );
});

test('composer controls keep the DSH order: permission, agent, swarm, workspace, then model at the trailing end', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const {
    store,
    MeshConversation,
    ComposerAgentSwitch,
    PermissionSwitch,
    AgentSwitch,
    ModelConfigSwitch,
    WorktreeToggle,
  } = moduleExports.__testables;
  const adaptersWithCaps = ADAPTERS.map((adapter) => adapter.id === 'qoder'
    ? {
        ...adapter,
        capabilities: {
          modes: null,
          models: {
            currentModelId: 'qoder-model',
            availableModels: [{ modelId: 'qoder-model', name: 'Qoder Model' }],
          },
          configOptions: null,
        },
      }
    : adapter);
  store.applySnapshot({
    adapters: adaptersWithCaps,
    settings: { defaultWorkspaceMode: 'inherit', defaultPermissionPolicy: 'ask_user' },
    sessions: [],
    pendingApprovals: [],
    bindings: {},
  });
  store.targetBySession.set('dsh-order', 'qoder');

  const tree = renderTree(MeshConversation, { sessionId: 'dsh-order' });
  const indexOf = (predicate, name) => {
    const index = tree.findIndex(predicate);
    assert.notEqual(index, -1, `${name} must render`);
    return index;
  };
  const perm = indexOf((el) => el.type === PermissionSwitch, 'PermissionSwitch');
  const agent = indexOf((el) => el.type === AgentSwitch, 'AgentSwitch');
  const swarm = indexOf(
    (el) => el.props?.className === 'am-tool-btn am-swarm-toggle',
    'swarm toggle',
  );
  const workspace = indexOf((el) => el.type === WorktreeToggle, 'WorktreeToggle');
  const model = indexOf((el) => el.type === ModelConfigSwitch, 'ModelConfigSwitch');
  const send = indexOf((el) => el.props?.className === 'am-send-circle', 'send button');
  assert.ok(perm < agent, 'permission must be the left-most control after attach');
  assert.ok(agent < swarm, 'agent switch must sit left of the swarm toggle');
  assert.ok(swarm < workspace, 'swarm toggle must sit left of the workspace selector');
  assert.ok(workspace < model, 'workspace selector must sit left of the model selector');
  assert.ok(model < send, 'model selector must trail next to the send button like DSH');
  const bar = tree.find((el) => el.props?.className === 'am-bar');
  assert.ok(bar, 'composer bar must render');
  const groups = bar.children.filter((child) => child?.props?.className === 'am-ctrl-group');
  assert.equal(groups.length, 2, 'composer bar keeps a left controls group and a trailing group');
  assert.equal(
    groups[1].children[0]?.type,
    ModelConfigSwitch,
    'model selector must live in the trailing group next to send, not between the left controls',
  );
  assert.equal(groups[1].children.at(-1)?.props?.className, 'am-send-circle');
  const leftFragment = groups[0].children.find((child) => child?.type === 'Fragment');
  assert.ok(leftFragment, 'left controls render through the controls fragment');
  assert.deepEqual(
    leftFragment.children.filter(Boolean).map((child) => (
      child.type === PermissionSwitch || child.type === AgentSwitch || child.type === WorktreeToggle
        ? child.type
        : child.props?.className
    )),
    [PermissionSwitch, AgentSwitch, 'am-tool-btn am-swarm-toggle', WorktreeToggle],
    'left group order must be permission → agent → swarm → workspace',
  );

  // The DSH native composer renders permission before its input.left slot and model at the
  // trailing seat; the injected slot keeps agent → swarm → workspace in the same order.
  const native = renderTree(ComposerAgentSwitch, {
    sessionId: 'dsh-order',
    useSession: (selector) => selector({ blank: true }),
  });
  const nativeOf = (predicate, name) => {
    const index = native.findIndex(predicate);
    assert.notEqual(index, -1, `${name} must render in the native composer`);
    return index;
  };
  const nativeAgent = nativeOf((el) => el.type === AgentSwitch, 'native AgentSwitch');
  const nativeSwarm = nativeOf(
    (el) => el.props?.className === 'am-tool-btn' && hasSwarmLabelAndIcon(el),
    'native swarm button',
  );
  const nativeWorkspace = nativeOf((el) => el.type === WorktreeToggle, 'native WorktreeToggle');
  assert.ok(nativeAgent < nativeSwarm && nativeSwarm < nativeWorkspace);
});

test('archiving or deleting a DSH session automatically closes its ACP session and dependent swarm', async () => {
  const sessionListeners = new Set();
  const workspaceListeners = new Set();
  let sessionsSnap = {
    phase: 'ready',
    current: 'dsh-1',
    byId: {
      'dsh-1': { cwd: 'D:/repo', displayTitle: '重构解析器', updatedAt: 2 },
      'dsh-2': { cwd: 'D:/repo', displayTitle: '清理任务', updatedAt: 3 },
    },
  };
  let workspacesSnap = {
    items: [{ workspaceId: 'w1', path: 'D:/repo', sessionIds: ['dsh-1', 'dsh-2'] }],
    archivedSessionIds: [],
    pinnedSessionIds: [],
  };

  const services = {
    sessions: {
      list: {
        getSnapshot: () => sessionsSnap,
        subscribe: (fn) => {
          sessionListeners.add(fn);
          return () => sessionListeners.delete(fn);
        },
      },
    },
    workspaces: {
      list: {
        getSnapshot: () => workspacesSnap,
        subscribe: (fn) => {
          workspaceListeners.add(fn);
          return () => workspaceListeners.delete(fn);
        },
      },
    },
  };

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(services);
  moduleExports.apply(ctx);
  const { store } = moduleExports.__testables;

  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    store.applySnapshot({
      adapters: ADAPTERS,
      sessions: [
        { session: { id: 'acp-1', adapterId: 'dsh', status: 'idle', cwd: 'D:/repo' } },
        { session: { id: 'acp-2', adapterId: 'dsh', status: 'idle', cwd: 'D:/repo' } },
      ],
      pendingApprovals: [],
      bindings: {
        'dsh-1': {
          adapterId: 'dsh',
          acpSessionId: 'acp-1',
          title: '重构解析器',
          workspaceMode: 'worktree',
          messages: [{ id: 'm1', role: 'user', text: 'hello' }],
        },
        'dsh-2': {
          adapterId: 'dsh',
          acpSessionId: 'acp-2',
          title: '清理任务',
          workspaceMode: 'inherit',
          messages: [],
        },
      },
    });
    store.swarms = [{ ...swarmDetail(), coordinatorSessionId: 'acp-1' }];

    // 1. Archive dsh-1 via DSH workspaces.list store notification.
    workspacesSnap = { ...workspacesSnap, archivedSessionIds: ['dsh-1'] };
    for (const fn of workspaceListeners) fn();
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.ok(
      fetcher.calls.some((c) => c.url === '/agent-mesh/api/swarms/swarm_1/hibernate'),
      'archiving a DSH session must preserve its swarm for explicit cold resume',
    );
    const archiveCloseCall = fetcher.calls.find(
      (c) => c.url === '/agent-mesh/api/sessions/acp-1/close',
    );
    assert.ok(archiveCloseCall, 'archiving a DSH session must close its live ACP session');
    assert.equal(
      JSON.parse(archiveCloseCall.options.body).removeWorktree,
      false,
      'archiving a DSH session must not destroy its git worktree',
    );
    const clearBindingCall = fetcher.calls.find(
      (c) => c.url === '/agent-mesh/api/bindings/dsh-1' && c.options.method === 'POST',
    );
    assert.ok(clearBindingCall, 'archiving must clear stale acpSessionId while keeping binding history');
    assert.equal(JSON.parse(clearBindingCall.options.body).acpSessionId, '');
    assert.equal(
      fetcher.calls.some(
        (c) => c.url === '/agent-mesh/api/bindings/dsh-1' && c.options.method === 'DELETE',
      ),
      false,
      'archiving must not delete the binding record',
    );
    assert.equal(
      store.sessions.find((v) => v.session.id === 'acp-1')?.session.status,
      'closed',
      'closed archived ACP session must immediately leave the running list',
    );

    // 2. Delete dsh-2 via DSH sessions.list store notification.
    sessionsSnap = {
      ...sessionsSnap,
      byId: { 'dsh-1': sessionsSnap.byId['dsh-1'] },
    };
    for (const fn of sessionListeners) fn();
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.ok(
      fetcher.calls.some((c) => c.url === '/agent-mesh/api/sessions/acp-2/close'),
      'deleting a DSH session must close its live ACP session',
    );
    assert.ok(
      fetcher.calls.some(
        (c) => c.url === '/agent-mesh/api/bindings/dsh-2' && c.options.method === 'DELETE',
      ),
      'deleting a DSH session must remove its binding record',
    );
  } finally {
    fetcher.restore();
  }
});

test('RightPaneSwarm running session cards support click-to-open for linked chats and direct close for all sessions', async () => {
  const openedSessions = [];
  const services = {
    ...SESSION_SERVICES,
    workspaces: {
      list: {
        getSnapshot: () => ({ items: [], archivedSessionIds: [], pinnedSessionIds: [] }),
      },
    },
    uiWorkspace: {
      openSession: (id) => openedSessions.push(id),
    },
  };

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(services);
  moduleExports.apply(ctx);
  const { store, RightPaneSwarm } = moduleExports.__testables;

  store.applySnapshot({
    adapters: ADAPTERS,
    sessions: [
      { session: { id: 'acp-1', adapterId: 'dsh', status: 'idle', cwd: 'D:/repo' } },
      { session: { id: 'acp-orphan', adapterId: 'dsh', status: 'idle', cwd: 'D:/repo' } },
    ],
    pendingApprovals: [],
    bindings: {
      'dsh-1': {
        adapterId: 'dsh',
        acpSessionId: 'acp-1',
        title: '关联对话',
        workspaceMode: 'inherit',
        messages: [],
      },
    },
  });
  store.swarms = [];

  const elements = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
  const cards = elements.filter((el) => el.props.className === 'am-tree-row');
  assert.equal(cards.length, 2, 'both running sessions must appear in the dock fallback');

  const linkedCard = cards.find((el) => el.props.key === 'acp-1');
  const orphanCard = cards.find((el) => el.props.key === 'acp-orphan');
  assert.equal(linkedCard.props['data-clickable'], 'true');
  assert.equal(typeof linkedCard.props.onClick, 'function');
  assert.equal(orphanCard.props['data-clickable'], undefined);
  assert.equal(orphanCard.props.onClick, undefined);

  // Clicking the linked card opens its DSH conversation.
  linkedCard.props.onClick();
  assert.deepEqual(openedSessions, ['dsh-1']);

  // Every card has a direct close button; clicking close on the orphan session closes it immediately.
  const closeButtons = elements.filter(
    (el) => el.type === 'button' && textOf(el) === '关闭',
  );
  assert.equal(closeButtons.length, 2, 'every running session card must expose a close button');

  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    closeButtons[1].props.onClick({ stopPropagation() {} });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(
      fetcher.calls.some((c) => c.url === '/agent-mesh/api/sessions/acp-orphan/close'),
      'clicking close on an orphan session card must close its ACP session',
    );
    assert.equal(
      store.sessions.find((v) => v.session.id === 'acp-orphan')?.session.status,
      'closed',
    );
  } finally {
    fetcher.restore();
  }
});

test('switching back to native DSH via setTarget closes the live session, keeps its worktree, and forgets the shown rows', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store } = moduleExports.__testables;

  store.applySnapshot({
    adapters: ADAPTERS,
    sessions: [{
      session: { id: 'acp-1', adapterId: 'qoder', status: 'idle', cwd: 'D:/repo-wt' },
      workspaceMode: 'worktree',
      worktree: { id: 'wt-1', repoRoot: 'D:/repo', worktreePath: 'D:/repo-wt', branch: 'mesh/qoder', baseCommit: 'abc', createdAt: '2026-12-16T00:00:00Z' },
    }],
    pendingApprovals: [],
    bindings: { 'dsh-1': { ...BINDINGS['dsh-1'], workspaceMode: 'worktree' } },
  });
  store.messagesByPair.set('dsh-1:qoder', [{ id: 'm1', role: 'user', text: 'old' }]);
  store.messagesByPair.set('dsh-1:claude', [{ id: 'm0', role: 'assistant', text: 'older' }]);
  store.messagesByPair.set('dsh-2:qoder', [{ id: 'x', role: 'user', text: 'other chat' }]);
  store.planByPair.set('dsh-1:qoder', [{ content: 'step', status: 'pending' }]);
  store.pendingHandoffBySession.set('dsh-1', { id: 'handoff_000000000000' });

  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    await store.setTarget('dsh-1', 'dsh');
    assert.ok(
      fetcher.calls.some((c) => c.url === '/agent-mesh/api/sessions/acp-1/close'),
      'switching back to native DSH must close the bound ACP session',
    );
    assert.ok(
      fetcher.calls.some(
        (c) => c.url === '/agent-mesh/api/bindings/dsh-1' && c.options.method === 'DELETE',
      ),
      'switching back to native DSH must delete the binding',
    );
    const close = fetcher.calls.find((c) => c.url === '/agent-mesh/api/sessions/acp-1/close');
    assert.equal(JSON.parse(close.options.body).removeWorktree, false, 'handing back to DSH never deletes a worktree');
    assert.equal(store.messagesByPair.has('dsh-1:qoder'), false);
    assert.equal(store.messagesByPair.has('dsh-1:claude'), false);
    assert.equal(store.planByPair.has('dsh-1:qoder'), false);
    assert.equal(store.pendingHandoffBySession.has('dsh-1'), false);
    assert.equal(store.messagesByPair.get('dsh-2:qoder').length, 1, 'other conversations are untouched');
  } finally {
    fetcher.restore();
  }
});

test('multi-@ triggers after CJK/punctuation, multi-DSH slots, inline agent pills, and picker keyboard navigation', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  // @ popup must sit above AgentSlotPopover so the second @ picker is never hidden underneath.
  const popZ = Number(/z-index:(\d+)/.exec(ruleBody(css, '.am-pop'))?.[1] || 0);
  const slotPopZ = Number(/z-index:(\d+)/.exec(ruleBody(css, '.am-slot-pop'))?.[1] || 0);
  assert.ok(popZ > slotPopZ, `.am-pop z-index (${popZ}) must exceed .am-slot-pop (${slotPopZ})`);
  assert.match(ruleBody(css, '.am-mention-pill'), /border-radius:var\(--am-radius-pill\)/);
  assert.match(ruleBody(css, '.am-editor'), /white-space:pre-wrap/);

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const {
    store,
    matchMentionTrigger,
    resolveSwarmSlots,
    parseMentionedMembers,
    SwarmComposerBar,
    MeshComposer,
  } = moduleExports.__testables;
  seedStore(store);

  // 1. matchMentionTrigger fires on 1st @, 2nd @ after Chinese text, punctuation, or space, and ignores emails.
  assert.deepEqual(matchMentionTrigger('@'), { query: '', atOffset: 0 });
  assert.deepEqual(matchMentionTrigger('你来安排@'), { query: '', atOffset: 4 });
  assert.deepEqual(matchMentionTrigger('你来安排@Deep'), { query: 'Deep', atOffset: 4 });
  assert.deepEqual(matchMentionTrigger('让@DSH给@qod'), { query: 'qod', atOffset: 6 });
  assert.deepEqual(matchMentionTrigger('请，@dsh'), { query: 'dsh', atOffset: 2 });
  assert.equal(matchMentionTrigger('user@example.com'), null);

  // 2. parseMentionedMembers works inside Chinese text without requiring an ASCII space before @.
  const detail = swarmDetail();
  assert.deepEqual(parseMentionedMembers('让@worker-a检查，再让@worker-b修复', detail.members), [
    'worker-a',
    'worker-b',
  ]);

  // 3. Adding two DSH slots creates two independent slots with disambiguated labels and suggested names.
  store.setSwarmDraft('dsh-multi', { active: true, slots: [] });
  const slot1 = store.addSwarmSlot('dsh-multi', 'dsh');
  const slot2 = store.addSwarmSlot('dsh-multi', 'dsh');
  assert.ok(slot1 && slot2 && slot1.id !== slot2.id, 'must allow multiple DSH slots');
  store.updateSwarmSlot('dsh-multi', slot1.id, { model: 'deepseek-chat' });
  store.updateSwarmSlot('dsh-multi', slot2.id, { model: 'deepseek-reasoner', permission: 'read_only', workspaceMode: 'inherit' });

  const resolved = resolveSwarmSlots(store.getSwarmDraft('dsh-multi').slots);
  assert.equal(resolved.slotsPayload.length, 2);
  assert.equal(resolved.slotsPayload[0].name, 'dsh-1');
  assert.equal(resolved.slotsPayload[1].name, 'dsh-2');
  assert.equal(resolved.slotsPayload[0].model, 'deepseek-chat');
  assert.equal(resolved.slotsPayload[1].model, 'deepseek-reasoner');
  assert.equal(resolved.labelById.get(slot1.id), 'DeepSeek Harness #1');
  assert.equal(resolved.labelById.get(slot2.id), 'DeepSeek Harness #2');

  // 4. MeshComposer renders rich contentEditable .am-editor with placeholder metadata.
  const composerEls = renderTree(MeshComposer, {
    sessionId: 'dsh-multi',
    adapterId: 'dsh',
    adapterTitle: 'DeepSeek Harness',
    pair: 'dsh-multi:dsh',
    busy: false,
    cwd: 'D:/repo',
    promptCaps: null,
    commands: [],
    queue: [],
    swarmMode: true,
    activeSwarm: null,
    swarmDraft: store.getSwarmDraft('dsh-multi'),
    onSwarmSend() {},
    onSend() {},
  });
  const editorEl = findElement(
    composerEls,
    (el) => el.type === 'div' && el.props.className === 'am-textarea am-editor',
  );
  assert.ok(editorEl, 'MeshComposer must render the rich contentEditable .am-editor');
  assert.equal(editorEl.props.contentEditable, true);
  assert.equal(typeof editorEl.props.onKeyDown, 'function');
  assert.equal(typeof editorEl.props.onCompositionEnd, 'function');

  // 5. SwarmComposerBar +@Agent picker supports keyboard navigation (ArrowDown / Enter).
  const added = [];
  const barEls = renderTree(SwarmComposerBar, {
    sessionId: 'dsh-multi',
    activeSwarm: null,
    draftState: store.getSwarmDraft('dsh-multi'),
    editingSlotId: null,
    onEditSlot() {},
    onOpenDock() {},
    onAddAgent: (adapter) => added.push(adapter.id),
  });
  const pickerWrap = findElement(
    barEls,
    (el) => el.props.className === 'am-switch-wrap' && typeof el.props.onKeyDown === 'function',
  );
  assert.ok(pickerWrap, 'SwarmComposerBar +@Agent wrapper must handle keyboard navigation');
});

test('popup highlight uses explicit RGBA contrast, topology renders pixel avatar nodes with statuses, and Open switches panel/session via property services', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  // 1. Hover & active highlight in @ popup must not rely on near-white --dsw-alias-bg-layer-2;
  //    either an explicit RGBA or the theme-aware accent tint keeps contrast in both themes.
  for (const selector of ['.am-pop-item:hover', '.am-pop-item[data-active="true"]', '.am-menu-item[data-active="true"]']) {
    assert.match(
      ruleBody(css, selector),
      /background:(rgba\(|var\(--am-accent-tint\)|var\(--am-fill-)/,
      selector + ' highlight must use a theme-safe tint, not the near-white bg-layer-2 surface',
    );
  }

  // 1b. Both agent pickers (@ popup and +@Agent menu) show the agent avatar, never upscaled pixel art.
  assert.doesNotMatch(css, /image-rendering:pixelated/, 'avatars must stay smooth instead of upscaled pixel art');
  assert.match(ruleBody(css, '.am-face'), /border-radius:50%/);
  for (const scene of ['thinking', 'working', 'waiting', 'done', 'error']) {
    assert.match(ruleBody(css, `.am-face[data-scene=${scene}]>.am-ring`), /border|background/, `${scene} needs its own ring`);
  }
  assert.match(
    ruleBody(css, '.am-face[data-scene=waiting]>.am-ring'),
    /animation:am-face-waiting/,
    'only waiting for an operator breathes',
  );
  assert.match(
    source,
    /entryKind === ["']adapter["']\s*\?\s*h\(AgentFace, \{ adapterId: item\.adapter\.id, size: 18 \}\)/,
    '@ popup adapter rows must render the AgentFace avatar',
  );
  assert.match(
    source,
    /entryKind === ["']member["']\s*\?\s*h\(AgentFace, \{ adapterId: item\.adapterId, size: 18 \}\)/,
    '@ popup member rows must render the AgentFace avatar',
  );
  assert.match(
    source,
    /h\(AgentFace, \{ adapterId: adapter\.id, size: 18 \}\)/,
    '+@Agent picker rows must render the AgentFace avatar',
  );

  // 2. SwarmTopology renders circular avatar badges, @name handles, status dots, and Chinese status labels.
  const moduleExports = loadClientModule();
  const opened = [];
  const selectedPanels = [];
  const propertyCtx = {
    ...createFakeCtx({}),
    uiWorkspace: { openSession: (id) => opened.push(id) },
    layout: { selectPanel: (panel) => selectedPanels.push(panel) },
    sessions: {
      list: {
        getSnapshot: () => ({
          phase: 'ready',
          current: 'dsh-other',
          byId: { 'dsh-1': { cwd: 'D:/repo', displayTitle: 'Qoder 任务' } },
        }),
      },
    },
    workspaces: {
      list: {
        getSnapshot: () => ({ items: [], archivedSessionIds: [], pinnedSessionIds: [] }),
      },
    },
  };
  moduleExports.apply(propertyCtx);
  const { store, SwarmTopology, RightPaneSwarm, AgentSlotPopover } = moduleExports.__testables;
  seedStore(store);

  const detail = swarmDetail();
  const topoEls = renderTree(SwarmTopology, {
    id: detail.swarm.id,
    members: detail.members,
    edges: [],
  });
  assert.equal(
    topoEls.filter((el) => el.props.className === 'am-topo-avatar-bg').length,
    3,
    'every member in SwarmTopology must render a circular avatar badge',
  );
  assert.equal(
    topoEls.filter((el) => el.props.className === 'am-topo-status-dot').length,
    3,
    'every member in SwarmTopology must render a colored status dot',
  );
  const statusTexts = topoEls
    .filter((el) => el.props.className === 'am-topo-status')
    .map((el) => textOf(el));
  assert.ok(statusTexts.includes('工作中'), 'working member must display 工作中');
  assert.ok(statusTexts.includes('待命中'), 'waiting member must display 待命中');
  assert.ok(statusTexts.includes('等待中'), 'queued member must display 等待中');
  const nameTexts = topoEls
    .filter((el) => el.props.className === 'am-topo-name')
    .map((el) => textOf(el));
  assert.ok(nameTexts.includes('@coordinator'), 'topology node must show @coordinator handle');

  // 2b. RightPaneSwarm collaboration graph tab surfaces Goal, optional Charter, member scopeSummary, and turn count.
  const enrichedDetail = swarmDetail();
  enrichedDetail.swarm.goal = 'Build multi-agent telemetry sync pipeline';
  enrichedDetail.swarm.charter = 'Shared contract: packages/core/types.ts';
  enrichedDetail.members[1].scopeSummary = 'Implement parser module';
  enrichedDetail.members[1].sessionTurnCount = 9;
  store.swarms = [enrichedDetail];
  store.rightSwarmId = enrichedDetail.swarm.id;
  store.rightSwarmTab = 'graph';
  const graphPaneEls = renderTree(RightPaneSwarm, { sessionId: 'dsh-other' });
  assert.ok(
    graphPaneEls.some(
      (el) =>
        el.props.className === 'am-topo-goal-text' &&
        textOf(el).includes('Build multi-agent telemetry sync pipeline'),
    ),
    'collaboration graph tab must display the swarm goal',
  );
  assert.ok(
    graphPaneEls.some(
      (el) =>
        el.props.className === 'am-topo-charter-text' &&
        textOf(el).includes('Shared contract: packages/core/types.ts'),
    ),
    'collaboration graph tab must display the shared charter when set',
  );
  assert.ok(
    graphPaneEls.some(
      (el) =>
        (el.props.className === 'am-topo-card-summary' ||
          el.props.className === 'am-topo-card-scope') &&
        deepText(el).includes('Implement parser module'),
    ),
    'collaboration graph tab must display each member scopeSummary directly on its node card',
  );
  assert.ok(
    graphPaneEls.some(
      (el) =>
        el.props.className === 'am-topo-chip' && textOf(el).includes('9 轮·建议新会话'),
    ),
    'collaboration graph tab must highlight members past the rollover turn threshold',
  );
  const enrichedTopoEls = renderTree(SwarmTopology, {
    id: enrichedDetail.swarm.id,
    members: enrichedDetail.members,
    edges: [],
  });
  assert.ok(
    enrichedTopoEls.some(
      (el) =>
        el.props.className === 'am-topo-node' &&
        String(el.props.title || '').includes('分工：Implement parser module') &&
        String(el.props.title || '').includes('9 轮'),
    ),
    'SwarmTopology node tooltips must include scopeSummary and sessionTurnCount',
  );

  // 3. Clicking 打开 in RightPaneSwarm opens the session via property-exposed uiWorkspace AND clears panel via layout.selectPanel(null).
  store.swarms = [];
  const paneEls = renderTree(RightPaneSwarm, { sessionId: 'dsh-other' });
  const openBtn = findElement(paneEls, (el) => el.type === 'button' && textOf(el) === '打开');
  assert.ok(openBtn, 'RightPaneSwarm must render 打开 button for linked session');
  openBtn.props.onClick({ stopPropagation() {} });
  assert.deepEqual(opened, ['dsh-1']);
  assert.deepEqual(selectedPanels, [null]);

  // 4. AgentSlotPopover exposes custom member naming with Enter-to-close and shows slotLabel in header.
  let closed = false;
  let updatedName = '';
  const popEls = renderTree(AgentSlotPopover, {
    slot: { id: 's1', adapterId: 'dsh', name: '', model: '', reasoningEffort: '', permission: 'workspace_full', workspaceMode: 'worktree' },
    slotLabel: 'DeepSeek Harness #1',
    suggestedName: 'dsh-1',
    onUpdate: (patch) => {
      if (patch.name !== undefined) updatedName = patch.name;
    },
    onRemove() {},
    onClose: () => {
      closed = true;
    },
  });
  assert.ok(
    popEls.some((el) => textOf(el).includes('DeepSeek Harness #1')),
    'AgentSlotPopover header must display the disambiguated slotLabel',
  );
  const nameInput = findElement(
    popEls,
    (el) => el.type === 'input' && String(el.props.placeholder || '').includes('dsh-1'),
  );
  assert.ok(nameInput, 'AgentSlotPopover must show suggestedName in the custom name input placeholder');
  nameInput.props.onChange({ target: { value: 'calc-a' } });
  assert.equal(updatedName, 'calc-a');
  nameInput.props.onKeyDown({ key: 'Enter', preventDefault() {}, nativeEvent: { isComposing: false } });
  assert.equal(closed, true, 'pressing Enter in the name input must close the popover');
});

test('AgentRoster uses Plan A card gallery with auto-save profile drawer, collapsible CLI path, and renamed 智能体 tab', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  assert.doesNotMatch(source, /'成员档案'/, 'settings/board tabs should be renamed to 智能体');
  assert.doesNotMatch(source, /'成员与子 Agent 层级'/, 'graph tab should not duplicate the member hierarchy list');

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, AgentRoster, AgentProfileCard } = moduleExports.__testables;
  seedStore(store);

  // 1. AgentRoster renders installed agents in .am-agent-grid, collapses missing CLI behind a toggle,
  // and stays configuration-focused without a workspace selector or inline "新建会话" buttons.
  const rosterTree = renderTree(AgentRoster, {});
  const cards = rosterTree.filter((el) => el.props.className === 'am-agent-card');
  assert.equal(cards.length, 3, 'card gallery must render all 3 installed agents by default');
  assert.equal(
    rosterTree.some((el) => textOf(el).includes('本机已就绪')),
    false,
    'AgentRoster no longer renders the roster summary line',
  );
  assert.equal(
    rosterTree.some((el) => el.type === 'select' && el.props.title === '新会话所在工作区'),
    false,
    'AgentRoster must not render the redundant workspace selector',
  );
  assert.equal(
    rosterTree.some((el) => el.type === 'button' && textOf(el).trim() === '新建会话'),
    false,
    'AgentRoster cards must not render inline 新建会话 buttons',
  );
  const moreBtn = findElement(rosterTree, (el) => el.props.className === 'am-agent-more-btn');
  assert.ok(moreBtn, 'uninstalled optional CLIs must be collapsed behind a toggle button');
  assert.match(textOf(moreBtn), /1 个未安装/);

  // 2. AgentProfileCard hides CLI path inside collapsible Advanced section and auto-saves permission pill clicks.
  const profileTree = renderTree(AgentProfileCard, { adapter: ADAPTERS[0] });
  assert.equal(
    profileTree.some((el) => el.type === 'button' && textOf(el).trim() === '新建会话'),
    false,
    'AgentProfileCard must not render inline 新建会话 button',
  );
  assert.ok(
    profileTree.some((el) => el.props.className === 'am-adv-toggle'),
    'AgentProfileCard must collapse CLI path under an Advanced toggle',
  );
  assert.equal(
    profileTree.some((el) => el.props.className === 'am-mono'),
    false,
    'raw CLI command line must stay hidden until Advanced is expanded',
  );
  const autoAllowBtn = findElement(
    profileTree,
    (el) => el.props.className === 'am-chip-toggle' && textOf(el).includes('全部放行'),
  );
  assert.ok(autoAllowBtn, 'AgentProfileCard must render segmented permission pill buttons');
  assert.equal(
    profileTree.some((el) => textOf(el).includes('全部拒绝')),
    false,
    'deny-all is no longer offered as a permission policy',
  );
  assert.equal(
    profileTree.some((el) => textOf(el).includes('运行模式')),
    false,
    'native CLI modes are no longer labelled as run mode',
  );
  assert.ok(
    profileTree.some((el) => textOf(el) === '权限策略'),
    'native CLI modes are labelled permission policy',
  );
  assert.ok(
    profileTree.some((el) => textOf(el) === '工具执行审批策略'),
    'the mesh answer policy keeps a distinct approval-policy label',
  );

  const fetcher = stubFetch(() => jsonResponse({ settings: { adapters: { qoder: { permissionPolicy: 'auto_allow' } } } }));
  try {
    autoAllowBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const saveCall = fetcher.calls.find((c) => c.url === '/agent-mesh/api/config' && c.options.method === 'POST');
    assert.ok(saveCall, 'clicking a preference pill must auto-save immediately');
    assert.equal(JSON.parse(saveCall.options.body).adapters.qoder.permissionPolicy, 'auto_allow');
  } finally {
    fetcher.restore();
  }
});


test('global defaults edit and save the swarm worker ceiling with the other defaults', async () => {
  const { store, GlobalDefaultsSection } = loadClientModule().__testables;
  store.settings = {
    interactiveWarmMode: 'balanced',
    defaultPermissionPolicy: 'ask_user',
    defaultWorkspaceMode: 'inherit',
    defaultCwd: '',
    maxActiveWorkers: 10,
    adapters: {},
  };
  const fetcher = stubFetch(() => jsonResponse({
    settings: { ...store.settings, maxActiveWorkers: 12 },
    adapters: [],
  }));
  try {
    const findInput = (tree) => tree.find(
      (el) => el.type === 'input' && el.props['aria-label'] === 'Worker 数量上限',
    );
    const initial = renderComponent(GlobalDefaultsSection, {});
    assert.ok(
      initial.some((el) => el.props.className === 'am-row-title' && textOf(el) === 'Worker 数量上限'),
      'the worker ceiling row belongs to the global defaults list',
    );
    const input = findInput(initial);
    assert.equal(input.props.type, 'number');
    assert.equal(input.props.min, 1);
    assert.equal(input.props.value, '10', 'the default ceiling renders as 10');

    input.props.onChange({ target: { value: '0' } });
    findInput(rerenderComponent(GlobalDefaultsSection, {})).props.onBlur();
    assert.equal(
      findInput(rerenderComponent(GlobalDefaultsSection, {})).props.value,
      '10',
      'an invalid entry falls back to the saved draft value on blur',
    );

    findInput(rerenderComponent(GlobalDefaultsSection, {}))
      .props.onChange({ target: { value: '12' } });
    const edited = rerenderComponent(GlobalDefaultsSection, {});
    assert.equal(findInput(edited).props.value, '12');
    edited.find((el) => el.type === 'button' && textOf(el) === '保存更改').props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const saveCall = fetcher.calls.find((c) => c.url === '/agent-mesh/api/config' && c.options.method === 'POST');
    assert.ok(saveCall, 'saving global defaults posts the settings');
    assert.equal(JSON.parse(saveCall.options.body).maxActiveWorkers, 12);
    assert.equal(store.settings.maxActiveWorkers, 12, 'the saved ceiling replaces the store settings');
  } finally {
    fetcher.restore();
  }
});

test('raw tool calls and thinking fold into one collapsed execution log per burst and stay stable while the agent streams', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { TranscriptView, ExecutionLog, groupTranscriptItems, store } = moduleExports.__testables;

  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  const messages = [
    { id: 'u1', role: 'user', text: '构建为什么失败？' },
    { id: 'k1', role: 'thought', text: '先读构建日志' },
    {
      id: 'c1',
      role: 'tool',
      toolCallId: 'tc-1',
      text: 'read build.log',
      status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'TS2345: 参数类型不匹配' } }],
    },
    {
      id: 'c2',
      role: 'tool',
      toolCallId: 'tc-2',
      text: 'pwsh pnpm check',
      status: 'failed',
      content: [{ type: 'content', content: { type: 'text', text: 'exit code 1' } }],
    },
    { id: 's1', role: 'assistant', text: '类型检查失败。' },
    // Panel status notice: it has no ACP toolCallId, so it is an answer to the user, not raw noise.
    { id: 'n1', role: 'tool', text: '已向 @worker-a 直接派发任务', status: 'completed' },
    { id: 'c3', role: 'tool', toolCallId: 'tc-3', text: 'read tsconfig.json', status: 'completed' },
    { id: 's2', role: 'assistant', text: '原因在 noUnusedLocals。' },
  ];

  // 1. Grouping: every contiguous run of raw records becomes one log item; answers stay in the
  // timeline so the conversation keeps its order.
  const grouped = groupTranscriptItems(messages);
  assert.deepEqual(
    grouped.map((item) => item.kind),
    ['message', 'log', 'message', 'message', 'log', 'message'],
    'raw tool/thought records must fold into execution-log items between visible messages',
  );
  assert.equal(grouped[1].entries.length, 3, 'thinking and tool calls of one burst share a single log');
  assert.equal(grouped[1].failed, 1, 'failed tool calls must be counted for the collapsed header');
  assert.equal(grouped[4].key, 'log:c3', 'a burst is identified by its first record (stable React key)');
  assert.equal(grouped[3].message.text, '已向 @worker-a 直接派发任务', 'panel notices must stay in the timeline');

  // 2. Default collapsed: the timeline mounts only the bar, never the raw rows.
  const tree = renderTree(TranscriptView, { messages, adapterId: 'dsh' });
  const logs = tree.filter((el) => el.props.className === 'am-exec-log');
  assert.equal(logs.length, 2, 'each burst must render exactly one execution-log area');
  assert.deepEqual(logs.map((el) => el.props['data-open']), ['false', 'false'], 'execution logs must default to collapsed');
  assert.deepEqual(logs.map((el) => el.props['data-failed']), ['true', 'false'], 'tool failures must flag the collapsed area');
  assert.equal(
    tree.filter((el) => el.props.className === 'am-exec-log-body').length,
    0,
    'a collapsed log must not mount raw records at all',
  );
  assert.equal(
    tree.filter((el) => el.props.className === 'am-tool').length,
    1,
    'only the panel status notice may keep a visible tool row; raw ACP calls must stay folded',
  );
  assert.ok(
    tree.some((el) => el.type === 'span' && textOf(el).includes('已向 @worker-a 直接派发任务')),
    'panel status notices (no ACP toolCallId) must stay readable without expanding the log',
  );
  assert.equal(tree.filter((el) => el.props.className === 'am-msg assistant').length, 2, 'assistant answers must stay in the timeline');
  assert.deepEqual(
    tree.filter((el) => el.props.className === 'am-exec-log-title').map(textOf),
    ['执行日志', '执行日志'],
  );
  assert.deepEqual(
    tree.filter((el) => el.props.className === 'am-exec-log-meta').map(textOf),
    ['· 3 条', '· 1 条'],
    'the collapsed header must report how many records are folded away',
  );
  const errorBadge = findElement(tree, (el) => el.props.className === 'am-exec-log-alert');
  assert.ok(errorBadge, 'a failed tool call must surface an error badge on the collapsed header');
  assert.match(textOf(errorBadge), /1 项失败/);

  // 3. Stability while streaming: an arriving record must neither remount the burst nor expand it.
  const streamed = [
    ...messages.slice(0, 4),
    { id: 'c2b', role: 'tool', toolCallId: 'tc-2b', text: 'grep -n noUnusedLocals', status: 'completed' },
    ...messages.slice(4),
  ];
  assert.equal(
    groupTranscriptItems(streamed)[1].key,
    grouped[1].key,
    'a streaming burst must keep its key, otherwise React remounts the log and resets its state',
  );
  const streamedTree = renderTree(TranscriptView, { messages: streamed, adapterId: 'dsh' });
  assert.equal(
    streamedTree.filter((el) => el.props.className === 'am-exec-log-body').length,
    0,
    'new records must not auto-expand a collapsed execution log',
  );
  assert.deepEqual(
    streamedTree.filter((el) => el.props.className === 'am-exec-log-meta').map(textOf),
    ['· 4 条', '· 1 条'],
  );

  // 4. While the agent is still running, the collapsed header says so.
  const busyTree = renderTree(TranscriptView, {
    messages: [
      ...messages.slice(0, 4),
      { id: 'c4', role: 'tool', toolCallId: 'tc-4', text: '继续执行', status: 'in_progress' },
    ],
    adapterId: 'dsh',
    busy: true,
  });
  const runningBadge = findElement(busyTree, (el) => el.props.className === 'am-exec-log-running');
  assert.ok(runningBadge, 'the collapsed header must show running state while the turn is active');
  assert.match(textOf(runningBadge), /运行中/);

  // 5. Expansion is pure UI state: no backend call, no store notification, no execution change.
  const fetcher = stubFetch(() => {
    throw new Error('toggling the execution log must never call the backend');
  });
  const notifications = [];
  const originalNotify = store.notify;
  store.notify = () => {
    notifications.push(1);
  };
  try {
    createdElements.length = 0;
    hookIndex = 0;
    hookState.length = 0;
    ExecutionLog({ entries: grouped[1].entries, failed: grouped[1].failed });
    assert.equal(
      createdElements.some((el) => el.props.className === 'am-exec-log-body'),
      false,
      'the execution log must start collapsed',
    );
    const head = findElement(createdElements, (el) => el.props.className === 'am-exec-log-head');
    assert.equal(head.props['aria-expanded'], 'false');
    head.props.onClick();
    createdElements.length = 0;
    hookIndex = 0; // same hookState: this is a re-render of the same mounted component
    ExecutionLog({ entries: grouped[1].entries, failed: grouped[1].failed });
    assert.equal(
      findElement(createdElements, (el) => el.props.className === 'am-exec-log-head').props['aria-expanded'],
      'true',
      'clicking the header must expand the log',
    );
    const expandedBody = findElement(createdElements, (el) => el.props.className === 'am-exec-log-body');
    assert.ok(expandedBody, 'the expanded log must render the complete record list');

    // 6. Original records survive expansion: thinking text, tool params (title), results and errors.
    const rows = expandedBody.children.filter((child) => typeof child.type === 'function');
    assert.equal(rows.length, 3, 'every raw record of the burst must be rendered when expanded');
    const renderedRows = rows.flatMap((row) => renderComponent(row.type, row.props));
    assert.deepEqual(
      renderedRows.filter((el) => el.props.className === 'am-think-body').map(textOf),
      ['先读构建日志'],
      'thinking text must be preserved inside the expanded log',
    );
    assert.deepEqual(
      renderedRows.filter((el) => el.props.className === 'am-tool-detail').map(textOf),
      ['TS2345: 参数类型不匹配', 'exit code 1'],
      'tool result bodies must stay visible in the expanded log',
    );
    assert.ok(
      renderedRows.some((el) => el.props.className === 'am-tool' && el.props['data-status'] === 'failed'),
      'a failed tool call must keep its error status in the expanded log',
    );
    assert.ok(
      renderedRows.some((el) => textOf(el).includes('pwsh pnpm check')),
      'the tool call title (command/params) must be preserved',
    );

    // 7. Expanding/collapsing stays stable while more records stream in.
    createdElements.length = 0;
    hookIndex = 0;
    ExecutionLog({
      entries: [
        ...grouped[1].entries,
        { id: 'c9', role: 'tool', toolCallId: 'tc-9', text: 'late record', status: 'completed' },
      ],
      failed: 1,
    });
    assert.ok(
      findElement(createdElements, (el) => el.props.className === 'am-exec-log-body'),
      'an expanded log must not collapse when new records arrive',
    );
    createdElements.length = 0;
    hookIndex = 0;
    hookState.length = 0;
    ExecutionLog({ entries: grouped[1].entries.slice(0, 1), failed: 0 });
    createdElements.length = 0;
    hookIndex = 0;
    ExecutionLog({ entries: grouped[1].entries, failed: 1 });
    assert.equal(
      createdElements.some((el) => el.props.className === 'am-exec-log-body'),
      false,
      'a collapsed log must stay collapsed when new records arrive',
    );

    assert.equal(fetcher.calls.length, 0, 'expanding/collapsing must never touch the backend');
    assert.equal(notifications.length, 0, 'expanding/collapsing must never touch the mesh store');
  } finally {
    store.notify = originalNotify;
    fetcher.restore();
  }

  // 8. Styling reuses the panel's existing collapse visual language and stays dependency-free.
  assert.match(ruleBody(css, '.am-exec-log-head'), /cursor:pointer/, 'the collapsed header must look clickable');
  assert.match(ruleBody(css, '.am-exec-log-alert'), /var\(--am-danger\)/, 'the error badge must use the semantic danger colour');
  assert.match(ruleBody(css, '.am-exec-log-body'), /overflow:auto/, 'the expanded record list must scroll instead of flooding the pane');
});

test('ACP commands and skills survive the session/new binding race and reach the slash menu', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, MeshConversation, MeshComposer } = moduleExports.__testables;

  // 1. Qoder announces available_commands_update right after session/new, before any DSH
  //    conversation is bound to the ACP session. Pair-keyed storage would drop that frame.
  const snapshotWithoutBinding = {
    adapters: ADAPTERS,
    settings: { defaultWorkspaceMode: 'inherit', defaultPermissionPolicy: 'ask_user' },
    sessions: [
      {
        session: {
          id: 'acp-cmd-1',
          adapterId: 'qoder',
          status: 'idle',
          cwd: 'D:/repo',
          updatedAt: '2026-12-11T00:00:00.000Z',
        },
      },
    ],
    pendingApprovals: [],
    bindings: {},
  };
  store.applySnapshot(snapshotWithoutBinding);
  assert.equal(store.findPairByBoundSession('acp-cmd-1'), null, 'precondition: nothing is bound yet');

  store.appendTurnEvent('acp-cmd-1', {
    type: 'commands_update',
    sessionId: 'acp-cmd-1',
    commands: [{ name: 'in-your-own-words', description: 'Restate the request' }],
  });
  assert.equal(
    (store.commandsBySession.get('acp-cmd-1') || []).length,
    1,
    'commands must be kept by ACP session id even when no DSH conversation is bound',
  );

  // 2. Binding later must not lose them: the composer hands them to the slash menu.
  store.applySnapshot({
    ...snapshotWithoutBinding,
    bindings: {
      'dsh-1': {
        adapterId: 'qoder',
        acpSessionId: 'acp-cmd-1',
        title: 'Qoder CLI',
        cwd: 'D:/repo',
        workspaceMode: 'inherit',
        messages: [],
      },
    },
  });
  assert.equal(store.findPairByBoundSession('acp-cmd-1'), 'dsh-1:qoder');

  const elements = renderTree(MeshConversation, { sessionId: 'dsh-1' });
  const composer = findElement(elements, (el) => el.type === MeshComposer);
  assert.ok(composer, 'MeshConversation must render the composer');
  assert.deepEqual(
    (composer.props.commands || []).map((entry) => entry.name),
    ['in-your-own-words'],
    'the CLI-announced skill must be offered in the composer slash menu',
  );
});

test('chat transcript groups prompts into turns with live execution status and a completion summary', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { TranscriptView, groupTranscriptItems, groupTranscriptTurns } = moduleExports.__testables;

  const flatText = (element) =>
    (element?.children || [])
      .map((child) => {
        if (child === null || child === undefined || child === false) return '';
        return typeof child === 'string' ? child : textOf(child);
      })
      .join('');

  const messages = [
    { id: 'u1', role: 'user', text: '修复类型错误' },
    { id: 'c1', role: 'tool', toolCallId: 'tc-1', text: 'read parser.ts', status: 'completed' },
    { id: 's1', role: 'assistant', text: '已修复。' },
    { id: 'u2', role: 'user', text: '再补两个用例' },
    { id: 'c2', role: 'tool', toolCallId: 'tc-2', text: 'read parser.test.ts', status: 'failed' },
    { id: 's2', role: 'assistant', text: '正在补充…', streaming: true },
  ];

  // Turns: every prompt opens one; the records that follow belong to it.
  const turns = groupTranscriptTurns(groupTranscriptItems(messages));
  assert.equal(turns.length, 2, 'every user prompt must start a turn');
  assert.deepEqual(turns[0].items.map((item) => item.kind), ['message', 'log', 'message']);
  assert.equal(turns[1].user?.id, 'u2', 'the turn must own the prompt that started it');

  // A finished turn: one muted row with status, tool count, failure count and reply size.
  const doneTree = renderTree(TranscriptView, { messages: messages.slice(0, 3), adapterId: 'qoder' });
  const done = findElement(doneTree, (el) => el.props.className === 'am-turn-done');
  assert.ok(done, 'a finished turn must render a completion summary');
  assert.equal(done.props['data-state'], 'done');
  const doneText = flatText(done);
  assert.match(doneText, /完成/);
  assert.match(doneText, /工具 1 次/);
  assert.match(doneText, /回复/, 'the summary must include the reply size');
  assert.equal(
    findElement(doneTree, (el) => el.props.className === 'am-turn-status'),
    undefined,
    'a finished turn must not keep a running indicator',
  );

  // The streaming turn: caret at the end of the answer plus a live phase/time row.
  const busyTree = renderTree(TranscriptView, { messages, adapterId: 'qoder', busy: true });
  assert.ok(
    busyTree.some((el) => el.props.className === 'am-stream-caret'),
    'a streaming answer must end with a blinking caret',
  );
  const live = findElement(busyTree, (el) => el.props.className === 'am-turn-status');
  assert.ok(live, 'the running turn must expose execution status');
  assert.match(flatText(live), /正在输出回复|正在执行|正在思考/);
  assert.equal(
    findElement(busyTree, (el) => el.props.className === 'am-turn-done'),
    undefined,
    'the running turn must not claim completion',
  );
  assert.equal(
    busyTree.filter((el) => el.props.className === 'am-msg user').length,
    2,
    'each prompt stays a right-side bubble',
  );

  // Before the first token there is a dedicated loading indicator instead of a bare answer.
  const waitingTree = renderTree(TranscriptView, {
    messages: [{ id: 'u3', role: 'user', text: '在吗' }],
    adapterId: 'qoder',
    busy: true,
  });
  const typing = findElement(waitingTree, (el) => el.props['data-typing'] === 'true');
  assert.ok(typing, 'waiting for the first token must show a loading indicator');
  assert.ok(
    findElement(waitingTree, (el) => el.props.className === 'am-typing-dots'),
    'the loading indicator must render animated dots',
  );

  // Style contract: separated bubbles, a status column aligned with the answer and a responsive layout.
  assert.match(ruleBody(css, '.am-msg.user'), /align-self:flex-end/, 'user messages must sit on the right');
  assert.match(
    ruleBody(css, '.am-msg.user'),
    /border-radius:16px 16px 5px 16px/,
    'the user bubble needs the asymmetric corner that marks the sender',
  );
  assert.match(ruleBody(css, '.am-msg.assistant'), /display:grid/, 'assistant rows align avatar and prose on one grid');
  assert.match(ruleBody(css, '.am-turn-status'), /margin-left:calc/, 'status text aligns with the answer column');
  assert.match(ruleBody(css, '.am-turn-done'), /font-size:var\(--am-text-xs\)/, 'the completion row stays a quiet meta line');
  assert.match(css, /@media \(max-width:560px\)/, 'narrow screens must reflow the composer and status rows');
  assert.match(css, /prefers-reduced-motion/, 'animations must respect the reduced-motion preference');
});

test('user bubble and code surfaces stay visible on the white DSH light theme', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  // DSH's light theme maps --dsw-alias-bg-layer-2 to #fff (an elevated surface, not a tint).
  // Using it as a bubble/code fill paints white on white, which is exactly what the desktop app
  // showed: the completion row rendered but the bubbles looked like plain native messages.
  assert.match(
    css,
    /--am-fill-subtle:var\(--dsw-alias-interactive-bg-hover/,
    'the panel needs one theme-aware subtle fill token instead of the white bg-layer-2',
  );
  assert.match(ruleBody(css, '.am-msg.user'), /--am-fill-subtle/, 'the user bubble must be tinted, not white');
  assert.doesNotMatch(ruleBody(css, '.am-msg.user'), /bg-layer-2/, 'bg-layer-2 is #fff in the light theme');
  assert.match(ruleBody(css, '.am-md code'), /--am-fill-subtle/, 'inline code must keep its tint on white');
  assert.match(ruleBody(css, '.am-md pre'), /--am-fill-subtle/, 'code blocks must keep their tint on white');
  assert.match(ruleBody(css, '.am-tool-detail'), /--am-fill-subtle/, 'expanded tool output must keep its tint');
});

test('panel palette tracks the DSH light theme and body[data-ds-dark-theme]', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  // DSH projects the active theme onto body[data-ds-dark-theme] and writes the alias tokens inline
  // on body; the panel must hook the same marker instead of guessing from prefers-color-scheme (a
  // dark OS with DSH light theme must stay light). The semantic block lives on body, the same
  // element that carries the tokens, so panel roots and native-composer controls both resolve it.
  assert.match(
    css,
    /body\{\n  --am-fill-subtle:var\(--dsw-alias-interactive-bg-hover/,
    'semantic palette must live on body, where DSH writes the theme tokens it references',
  );
  assert.match(
    css,
    /body\[data-ds-dark-theme\]\{[^}]*--am-ok:var\(--dsw-static-green-400/,
    'dark mode must lift the success text tone above the light-only #15803d',
  );
  assert.match(
    css,
    /body\[data-ds-dark-theme\]\{[^}]*--am-warn:var\(--dsw-static-amber-400/,
    'dark mode must lift the warning text tone',
  );

  // Status text and tints go through the semantic tokens, never a fixed light-only hex.
  for (const [selector, token] of [
    ['.am-pill.ok', '--am-ok'],
    ['.am-pill.warn', '--am-warn'],
    ['.am-pill.err', '--am-danger'],
    ['.am-turn-done-mark', '--am-ok-tint'],
    ['.am-exec-log-alert', '--am-danger'],
    ['.am-notice-row[data-severity="error"]', '--am-danger'],
    ['.am-notice-row[data-severity="warning"]', '--am-warn'],
  ]) {
    assert.match(
      ruleBody(css, selector),
      new RegExp('var\\(\\s*' + token),
      selector + ' must use the semantic ' + token + ' token so both themes stay legible',
    );
  }
  assert.match(ruleBody(css, '.am-turn-done-mark'), /var\(--am-ok\)/, 'the done glyph must use the success text tone');

  // DSH's light theme maps bg-layer-2/3 to #fff (elevated surfaces, not tints), so a fill built
  // from them disappears on white. Every tinted surface uses --am-fill-* instead.
  for (const selector of [
    '.am-md code',
    '.am-md pre',
    '.am-tool-detail',
    '.am-btn[data-on="true"]',
    '.am-meter-bar',
    '.am-seg',
    '.am-topo-chip',
    '.am-topo-roster-item:hover',
    '.am-post-kind',
    '.am-diff-box',
  ]) {
    assert.doesNotMatch(
      ruleBody(css, selector),
      /bg-layer-[23]/,
      selector + ' must not paint a white elevated surface where a tint is expected',
    );
    assert.match(ruleBody(css, selector), /--am-fill-(subtle|strong)/, selector + ' must use the theme-aware fill token');
  }

  // Tinted status backgrounds follow the DSH state palette, which flips with the theme.
  assert.match(ruleBody(css, '.am-post-kind[data-kind="result"]'), /var\(--am-ok-tint\)/);
  assert.match(ruleBody(css, '.am-post-kind[data-kind="question"]'), /var\(--am-warn-tint\)/);
  assert.match(ruleBody(css, '.am-post-kind[data-kind="blocker"]'), /var\(--am-danger-tint\)/);
  assert.match(ruleBody(css, '.am-topo-chip[data-tone="ok"]'), /var\(--am-ok-tint\)/);
  assert.match(ruleBody(css, '.am-turn-done[data-state="failed"] .am-turn-done-mark'), /var\(--am-danger-tint\)/);
});


test('turn timing survives switching away and back instead of restarting', () => {
  const moduleExports = loadClientModule();
  const { turnTimers } = moduleExports.__testables;
  turnTimers.reset();

  const start = turnTimers.noteActive('dsh-1:qoder', 'u1', 1_000);
  assert.equal(start, 1_000);
  assert.equal(
    turnTimers.noteActive('dsh-1:qoder', 'u1', 5_000),
    1_000,
    're-entering a running turn must keep the original start instead of restarting at zero',
  );
  assert.equal(turnTimers.startedAt('dsh-1:qoder', 'u1'), 1_000);

  // Another session never shares another session's clock, even for the same turn id.
  assert.equal(turnTimers.noteActive('dsh-1:antigravity', 'u1', 2_000), 2_000);
  assert.equal(turnTimers.startedAt('dsh-1:qoder', 'u1'), 1_000);

  assert.equal(turnTimers.noteFinished('dsh-1:qoder', 'u1', 9_000), 8_000);
  assert.equal(turnTimers.startedAt('dsh-1:qoder', 'u1'), undefined);
  assert.equal(
    turnTimers.duration('dsh-1:qoder', 'u1'),
    8_000,
    'the measured duration must survive remounts so the completion row does not lose it',
  );
  turnTimers.reset();

  // A turn that finished while the pane was closed has no measured end; the host-reported last
  // turn duration is shown instead of a fabricated zero or a guessed wall-clock span.
  const { TranscriptView } = moduleExports.__testables;
  const tree = renderTree(TranscriptView, {
    messages: [
      { id: 'u-fallback', role: 'user', text: '补测试' },
      { id: 's-fallback', role: 'assistant', text: '完成。' },
    ],
    adapterId: 'qoder',
    pair: 'dsh-fallback:qoder',
    lastTurnMs: 8_420,
  });
  const done = findElement(tree, (el) => el.props.className === 'am-turn-done');
  assert.ok(done, 'a finished turn must render its completion row after a remount');
  const doneText = (done.children || [])
    .map((child) => (typeof child === 'string' ? child : (child?.children || []).filter((c) => typeof c === 'string').join('')))
    .join('');
  assert.match(doneText, /用时 8\.4s/, 'the completion row must fall back to the host-reported duration');
  turnTimers.reset();
});
+

test('the stream reveal spreads one transport burst over continuous frames', () => {
  const { streamReveal } = loadClientModule().__testables;
  streamReveal.reset();
  const model = streamReveal.create('');
  const burst = '模型一次性输出了整段内容，'.repeat(8);
  streamReveal.push(model, burst);
  const steps = [];
  let now = 0;
  let previous = 0;
  for (let frame = 0; frame < 180 && model.shown < burst.length; frame += 1) {
    now += 1000 / 60;
    const advanced = streamReveal.advance(model, now);
    steps.push(advanced);
    assert.ok(model.shown >= previous, 'the reveal cursor never moves backwards');
    previous = model.shown;
    assert.ok(model.shown <= burst.length, 'revealing never runs ahead of the transport');
    assert.equal(
      streamReveal.safeIndex(burst, model.shown),
      model.shown,
      'every frame must end on a grapheme boundary',
    );
  }
  assert.equal(model.shown, burst.length, 'the whole burst is eventually visible');
  assert.ok(
    steps[0] > 0 && steps[0] < burst.length / 4,
    'the first frame starts typing instead of painting the whole burst',
  );
  assert.ok(Math.max(...steps) <= 16, 'no frame may dump an unreadable wall of characters');
  assert.ok(
    steps.filter((count) => count > 0).length >= 12,
    'a burst must be spread over many frames instead of a few jumps',
  );
  assert.ok(
    steps.slice(0, 4).every((count) => count > 0),
    'motion starts on the first frames instead of waiting for an easing ramp',
  );
});


test('the stream reveal keeps moving between uneven transport chunks', () => {
  const { streamReveal } = loadClientModule().__testables;
  streamReveal.reset();
  const model = streamReveal.create('');
  let received = '';
  let sent = 0;
  let stalls = 0;
  let worstStall = 0;
  let now = 0;
  for (let frame = 0; frame < 300; frame += 1) {
    if (frame % 18 === 0 && sent < 10) {
      received += '网络抖动块'.repeat(4);
      streamReveal.push(model, received);
      sent += 1;
    }
    now += 1000 / 60;
    const backlogBefore = streamReveal.backlog(model);
    const advanced = streamReveal.advance(model, now);
    if (backlogBefore > 4 && advanced === 0) {
      stalls += 1;
      worstStall = Math.max(worstStall, stalls);
    } else {
      stalls = 0;
    }
  }
  assert.equal(sent, 10, 'the fixture must deliver every chunk');
  assert.ok(worstStall <= 1, 'a queued backlog must never visibly freeze for several frames');
  for (let frame = 0; frame < 120 && model.shown < received.length; frame += 1) {
    now += 1000 / 60;
    streamReveal.advance(model, now);
  }
  assert.equal(model.shown, received.length, 'the queued tail drains even after the transport stops');
});


test('the stream reveal never splits a grapheme across frames', () => {
  const { streamReveal } = loadClientModule().__testables;
  streamReveal.reset();
  const text = 'A\u{1F469}\u200D\u{1F680}e\u0301\u{1F1E8}\u{1F1F3}B';
  const model = streamReveal.create('');
  streamReveal.push(model, text);
  const prefixes = [];
  let now = 0;
  for (let frame = 0; frame < 400 && model.shown < text.length; frame += 1) {
    now += 1000 / 60;
    streamReveal.advance(model, now);
    prefixes.push(streamReveal.text(model));
  }
  assert.equal(model.shown, text.length, 'the whole text is revealed');
  for (const prefix of prefixes) {
    assert.equal(
      streamReveal.safeIndex(text, prefix.length),
      prefix.length,
      'a frame must never end inside an emoji, a mark or a flag',
    );
    assert.doesNotMatch(prefix, /[\uD800-\uDBFF]$/u, 'a lone high surrogate must never reach the DOM');
  }
});


test('the stream reveal snaps for a whole dump, reduced motion and a background return', () => {
  const { streamReveal } = loadClientModule().__testables;
  streamReveal.reset();
  const dump = 'x'.repeat(2_000);
  const dumped = streamReveal.create('');
  streamReveal.push(dumped, dump);
  assert.equal(
    streamReveal.advance(dumped, 16.67),
    dump.length,
    'a whole answer that lands in one chunk is painted at once instead of lagging behind',
  );
  const reduced = streamReveal.create('');
  streamReveal.push(reduced, '慢动作');
  assert.equal(
    streamReveal.advance(reduced, 16.67, { reducedMotion: true }),
    '慢动作'.length,
    'prefers-reduced-motion must reveal instantly',
  );
  const tabbed = streamReveal.create('');
  streamReveal.push(tabbed, 'y'.repeat(400));
  streamReveal.advance(tabbed, 16.67);
  const huge = streamReveal.advance(tabbed, 60_000);
  assert.ok(huge > 0, 'the reveal resumes after the tab returns');
  assert.ok(huge <= 40, 'a long background pause must not dump the backlog into one frame');
});


test('the reveal clock notifies only watched streams and settles a closed pane', () => {
  const { streamReveal } = loadClientModule().__testables;
  streamReveal.reset();
  const scope = 'chat:dsh-1:qoder';
  streamReveal.pushText(scope, '第一段');
  assert.equal(streamReveal.read(scope), '第一段', 'an unwatched stream shows what already arrived');
  const seen = [];
  const unsubscribe = streamReveal.subscribe(scope, () => seen.push(streamReveal.read(scope)));
  streamReveal.pushText(scope, '第一段，第二句');
  assert.equal(streamReveal.read(scope), '第一段', 'a watched stream waits for its animation clock');
  assert.equal(seen.length, 0, 'pushing text must never repaint synchronously');
  for (let frame = 1; frame <= 20; frame += 1) streamReveal.tick(1_000 + frame * 16.67);
  assert.ok(seen.length > 0, 'the clock wakes the watched row');
  assert.ok(seen[seen.length - 1].length > '第一段'.length, 'the row grows while the clock runs');
  unsubscribe();
  assert.equal(
    streamReveal.read(scope),
    '第一段，第二句',
    'closing the pane keeps the arrived text visible instead of hiding it',
  );
  for (let frame = 1; frame <= 5; frame += 1) streamReveal.tick(2_000 + frame * 16.67);
  assert.equal(
    streamReveal.read(scope),
    '第一段，第二句',
    'a remount must never replay a backlog that is already on screen',
  );
});


test('token growth updates the answer without notifying every panel subscriber', () => {
  const moduleExports = loadClientModule();
  const { store, streamReveal } = moduleExports.__testables;
  streamReveal.reset();
  const pair = 'dsh-stream:qoder';
  const streamed = { id: 'a-stream', role: 'assistant', text: '已有', streaming: true };
  const scope = `chat:${pair}\u0000${streamed.id}`;
  store.messagesByPair.set(pair, [
    { id: 'u-stream', role: 'user', text: '继续' },
    streamed,
  ]);
  streamReveal.seed(scope, streamed.text);
  const scheduled = [];
  const originalSchedule = store.scheduleNotify;
  store.scheduleNotify = () => scheduled.push(1);
  const seen = [];
  const unsubscribe = streamReveal.subscribe(scope, () => seen.push(1));
  try {
    store.appendMessage(pair, { role: 'assistant', text: '，增量', streaming: true });
    assert.equal(scheduled.length, 0, 'token growth must not repaint every store subscriber');
    assert.equal(
      store.messagesByPair.get(pair).at(-1).text,
      '已有，增量',
      'the transcript still keeps the complete text for persistence and the completion summary',
    );
    assert.equal(streamReveal.read(scope), '已有', 'the visible prefix follows the reveal clock');
    for (let frame = 1; frame <= 40; frame += 1) streamReveal.tick(2_000 + frame * 16.67);
    assert.equal(streamReveal.read(scope), '已有，增量', 'the clock catches up with the received text');
    assert.ok(seen.length > 0, 'the watched row was repainted by the clock');
    store.appendMessage(pair, { role: 'tool', toolCallId: 't-1', text: 'read', status: 'completed' });
    store.appendMessage(pair, { role: 'assistant', text: '第二段', streaming: true });
    assert.ok(scheduled.length >= 1, 'a brand-new answer still notifies once so its row can mount');
    assert.equal(
      store.messagesByPair.get(pair).filter((m) => m.role === 'assistant' && m.streaming).length,
      1,
      'only the newest answer may keep a live caret',
    );
  } finally {
    unsubscribe();
    store.scheduleNotify = originalSchedule;
  }
});
+

test('a live answer renders the reveal prefix while the transcript itself stays quiet', () => {
  const moduleExports = loadClientModule();
  const { store, streamReveal, TranscriptView } = moduleExports.__testables;
  streamReveal.reset();
  const pair = 'dsh-render:qoder';
  const scope = `chat:${pair}`;
  const key = `${scope}\u0000a-live`;
  store.messagesByPair.set(pair, [
    { id: 'u-live', role: 'user', text: '开始' },
    { id: 'a-live', role: 'assistant', text: '', streaming: true },
  ]);
  const unsubscribe = streamReveal.subscribe(key, () => {});
  const scheduled = [];
  const original = store.scheduleNotify;
  store.scheduleNotify = () => scheduled.push(1);
  // The fake createElement keeps spread token arrays nested; real React flattens them. Walk both
  // strings and elements so this reads the text a browser would paint.
  const flatten = (node, out) => {
    if (typeof node === 'string') out.push(node);
    else if (Array.isArray(node)) node.forEach((child) => flatten(child, out));
    else if (node && typeof node === 'object' && Array.isArray(node.children)) {
      node.children.forEach((child) => flatten(child, out));
    }
  };
  const paragraphText = (tree) =>
    tree
      .filter((element) => element.type === 'p')
      .map((element) => {
        const out = [];
        element.children.forEach((child) => flatten(child, out));
        return out.join('');
      })
      .join('');
  const render = () =>
    renderTree(TranscriptView, {
      messages: store.messagesByPair.get(pair),
      adapterId: 'qoder',
      pair,
      streamScope: scope,
      busy: true,
    });
  try {
    store.appendMessage(pair, { role: 'assistant', text: '从', streaming: true });
    assert.equal(scheduled.length, 0, 'a token must never schedule a transcript repaint');
    assert.equal(streamReveal.read(key), '', 'the clock has not revealed the token yet');
    for (let frame = 1; frame <= 6; frame += 1) streamReveal.tick(1_000 + frame * 16.67);
    assert.equal(streamReveal.read(key), '从', 'the clock reveals the queued character');
    assert.equal(paragraphText(render()), '从', 'the transcript body renders the revealed prefix');
    store.appendMessage(pair, { role: 'assistant', text: '前', streaming: true });
    assert.equal(scheduled.length, 0, 'the next token keeps the transcript quiet too');
    assert.equal(paragraphText(render()), '从', 'the DOM still shows only the revealed prefix');
    for (let frame = 7; frame <= 20; frame += 1) streamReveal.tick(1_000 + frame * 16.67);
    assert.equal(streamReveal.read(key), '从前', 'the clock catches up with the second token');
    assert.equal(paragraphText(render()), '从前', 'the answer finishes on screen');
  } finally {
    unsubscribe();
    store.scheduleNotify = original;
  }
});



test('streaming markdown reuses completed blocks instead of reparsing the answer', () => {
  const { parseMarkdownProgress } = loadClientModule().__testables;
  const normalized = (blocks) =>
    blocks.map((block) =>
      block.type === 'code'
        ? { type: 'code', code: block.code }
        : { type: 'para', lines: block.lines },
    );
  const first = parseMarkdownProgress('第一段。');
  assert.equal(first.stable.length, 0, 'nothing is final before a block closes');
  const second = parseMarkdownProgress('第一段。\n\n第二段开头', first);
  assert.equal(second.stable.length, 1, 'a blank line closes the first paragraph');
  const third = parseMarkdownProgress('第一段。\n\n第二段开头，继续。\n\n第三段', second);
  assert.equal(third.stable[0], second.stable[0], 'a completed block keeps its object identity');
  assert.equal(third.stable[1].type, 'para');
  assert.deepEqual(
    third.blocks.map((block) => block.key),
    third.blocks.map((_, index) => `md-${index}`),
    'block keys stay positional and unique as the answer grows',
  );
  const full = parseMarkdownProgress('第一段。\n\n第二段开头，继续。\n\n第三段');
  assert.deepEqual(
    normalized(third.blocks),
    normalized(full.blocks),
    'incremental parsing must render exactly the same blocks as a full parse',
  );

  const open = parseMarkdownProgress('说明：\n\n```ts\nconst a = 1;\n');
  assert.equal(open.stable.length, 1, 'an open fence is still a changing tail');
  const closed = parseMarkdownProgress('说明：\n\n```ts\nconst a = 1;\n```\n\n结尾', open);
  assert.equal(closed.stable.length, 2, 'the closed fence becomes a finished block');
  assert.equal(closed.stable[1].type, 'code');
  assert.equal(closed.stable[1].code, 'const a = 1;');
  assert.ok(closed.safeEnd > open.safeEnd, 'a closing fence advances the safe boundary');

  // The whole document grows in small steps, including blank lines around a fence. The rendered
  // blocks must never drift from a full parse (a stray <br> or a lost paragraph is a layout jump).
  const document = [
    '# 标题',
    '',
    '第一段 **加粗** 与 \u0060code\u0060。',
    '',
    '\u0060\u0060\u0060ts',
    'const a = 1;',
    'export default a;',
    '\u0060\u0060\u0060',
    '',
    '围栏后的段落，不能带多余空行。',
    '',
    '最后一段。',
  ].join('\n');
  let growing = null;
  for (let end = 1; end <= document.length; end += 3) {
    growing = parseMarkdownProgress(document.slice(0, end), growing);
  }
  growing = parseMarkdownProgress(document, growing);
  assert.deepEqual(
    normalized(growing.blocks),
    normalized(parseMarkdownProgress(document).blocks),
    'a growing answer with fences and blank lines must match a full parse exactly',
  );
});


test('the streaming scroller follows only its own element and reserves its gutter', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  assert.match(
    ruleBody(css, '.am-mesh-body'),
    /scrollbar-gutter:stable/,
    'reserving the gutter keeps the text from rewrapping when the answer starts to overflow',
  );
  assert.match(ruleBody(css, '.am-stream-caret'), /width:2px/, 'the caret keeps a fixed footprint');
  assert.equal(source.includes('bottomRef'), false, 'the transcript must not scroll a host sentinel into view');
  assert.match(
    source,
    /el\.scrollTop = el\.scrollHeight/,
    'sticky scrolling writes the transcript scroller directly, not every host ancestor',
  );
});

test('the conversation takeover fills the native scrollport with the swarm strip above the transcript', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  const takeover = '[data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane))';
  assert.match(ruleBody(css, '.am-mesh'), /width:min\(var\(--dsh-composer-card-max-width/);
  assert.match(ruleBody(css, '.am-mesh:not(.am-mesh-pane) > :is(.am-plan,.am-scroll-wrap,.am-mesh-body)'), /max-width:var\(--dsh-chat-content-width/);
  assert.match(ruleBody(css, '.am-plan'), /max-height:min\(25%,25dvh\);overflow:auto/, 'long plans must scroll independently of the transcript');
  assert.match(
    ruleBody(css, takeover),
    /margin-top:0/,
    'the elected conversation must not ride the sticky composer compact seat with an auto top margin',
  );
  assert.match(
    ruleBody(css, takeover),
    /flex:1 1 auto/,
    'the seat must fill the native scrollport so the first message starts at the top',
  );
  assert.match(
    ruleBody(css, '[data-conversation-scroll]:has(> [data-composer-seat] .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane))'),
    /justify-content:flex-start/,
    'the hero phase centres the composer stack; a started takeover must stay top-aligned',
  );
  assert.match(
    ruleBody(
      css,
      '[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) [data-slot="conversation.session"]',
    ),
    /display:none\s*!important/,
    'DSH sets inline display:contents on conversation.session; !important is required so its empty viewArea does not steal half the scrollport height above the takeover',
  );
  assert.match(
    ruleBody(
      css,
      '[data-conversation-content] [data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)',
    ),
    /padding-top:12px/,
    'a started takeover keeps native top breathing room below the conversation tab bar',
  );
  assert.match(
    ruleBody(
      css,
      '[data-conversation-content] [data-conversation-scroll] > [data-composer-seat]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) .am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)',
    ),
    /padding-bottom:0/,
    'started takeovers (coordinator and focused member) share bottom clearance via .am-status-row',
  );
  assert.equal(
    css.includes('.am-mesh-focus{padding-bottom:14px}'),
    false,
    'focused member chat no longer needs a separate padding-bottom workaround now that it renders .am-status-row',
  );
  assert.match(
    ruleBody(css, '.am-swarm-strip'),
    /flex:none/,
    'the swarm strip is the pinned header of the takeover, never a shrinking transcript row',
  );

  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation } = moduleExports.__testables;
  seedStore(store);
  store.targetBySession.set('dsh-1', 'qoder');
  store.boundSessionByPair.set('dsh-1:qoder', 'acp-2');
  store.messagesByPair.set('dsh-1:qoder', [{ id: 'm1', role: 'user', text: '并行实现 parser' }]);
  const elements = renderTree(MeshConversation, { sessionId: 'dsh-1' });
  const root = elements.find(
    (element) =>
      typeof element.props.className === 'string' &&
      element.props.className.includes('am-mesh') &&
      element.props.className.includes('am-root'),
  );
  assert.ok(root, 'the conversation must render its takeover root');
  const stripIndex = root.children.findIndex(
    (child) => child && child.props && child.props.className === 'am-swarm-strip',
  );
  const transcriptIndex = root.children.findIndex(
    (child) => child && typeof child.type === 'function' && child.type.name === 'TranscriptView',
  );
  assert.ok(stripIndex >= 0, 'an active swarm must render the status strip');
  assert.ok(transcriptIndex >= 0, 'the takeover must render the transcript');
  assert.ok(
    stripIndex < transcriptIndex,
    'the strip is the pinned sibling above the transcript, not part of the scrolling message flow',
  );
  assert.equal(root.props.className.includes('am-mesh-blank'), false);
});

test('swarm receipt keeps the member clock live until idle and surfaces an undelivered result', () => {
  const client = loadClientModule();
  client.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation, MeshComposer, turnTimers, TranscriptView } = client.__testables;
  seedStore(store);
  const pair = 'dsh-1:qoder';
  store.targetBySession.set('dsh-1', 'qoder');
  store.boundSessionByPair.set(pair, 'acp-2');
  const detail = swarmDetail();
  detail.coordinatorSessionId = 'acp-2';
  detail.members = detail.members.slice(0, 2);
  store.upsertSwarm(detail);
  const [coord, worker] = detail.members;
  const messages = [
    { id: 'u1', role: 'user', text: '请汇报' },
    { id: 'r1', role: 'tool', text: '已启动 Swarm 协同', kind: 'swarm_receipt' },
  ];
  store.messagesByPair.set(pair, messages);
  const render = () => renderTree(MeshConversation, { sessionId: 'dsh-1' });
  const update = (member, state) => store.applySwarmEvent({
    type: 'swarm_member_state', swarmId: detail.swarm.id, member: { ...member, state },
  });
  turnTimers.reset();
  turnTimers.noteActive(pair, 'u1', Date.now() - 17_400);
  const active = render();
  assert.ok(active.some((el) => textOf(el).includes('@coordinator 工作中')));
  assert.ok(active.some((el) => el.props.className === 'am-turn-status-time' && /^17\./.test(textOf(el))));
  assert.ok(!active.some((el) => el.props.className === 'am-turn-done'));
  assert.equal(active.find((el) => el.type === MeshComposer).props.busy, false);
  update(worker, 'working');
  update(coord, 'waiting');
  assert.ok(render().some((el) => textOf(el).includes('@worker-a 工作中')));
  store.applySwarmEvent({
    type: 'swarm_board_posted', swarmId: detail.swarm.id, boardHeadSeq: 5,
    message: { seq: 5, kind: 'result', sender: worker.name, mentions: [], body: '结果' },
  });
  update(worker, 'waiting');
  const idle = render();
  assert.ok(idle.some((el) => textOf(el).includes('结果 #5 尚未送达协调者')));
  assert.ok(!idle.some((el) => el.props.className === 'am-turn-done'));
  update({ ...coord, deliveredSeq: 5 }, 'waiting');
  assert.ok(render().some((el) => textOf(el).includes('当前无成员在执行')));
  const closed = renderTree(TranscriptView, { messages, adapterId: 'qoder' });
  assert.ok(!closed.some((el) => el.props.className === 'am-turn-done'));
});

test('idle swarm shows a matched board result once, even after a later status post or follow-up', () => {
  const client = loadClientModule();
  client.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation, TranscriptView } = client.__testables;
  seedStore(store);
  const detail = store.swarms[0];
  for (const member of detail.members) member.state = 'waiting';
  detail.board[0].body += '\n\n<user_assigned_agents>\nworker-a\n</user_assigned_agents>';
  detail.board.push(
    { seq: 5, sender: 'worker-a', kind: 'result', body: '工作成果', replyToSeq: 3 },
    { seq: 6, sender: 'coordinator', kind: 'ack', body: '已收到' },
  );
  const pair = 'dsh-1:qoder';
  store.boundSessionByPair.set(pair, 'acp-2');
  const question = { id: 'u1', role: 'user', text: detail.swarm.goal };
  store.messagesByPair.set(pair, [question]);
  const render = () => renderTree(MeshConversation, { sessionId: 'dsh-1' });
  const messages = () => render().find((el) => el.type === TranscriptView).props.messages;
  const idle = render();
  assert.ok(idle.some((el) => textOf(el).includes('@worker-a · 看板结果 #5')));
  assert.ok(idle.some((el) => textOf(el).includes('待命')));
  assert.deepEqual(messages().map((m) => m.text), [question.text, '工作成果']);
  assert.deepEqual(store.messagesByPair.get(pair), [question], 'projection leaves the real chat untouched');
  store.appendMessage(pair, { role: 'user', text: '再问一件事' });
  assert.deepEqual(messages().map((m) => m.text), [question.text, '工作成果', '再问一件事']);
  store.messagesByPair.set(pair, [question, { id: 'a1', role: 'assistant', text: '汇总答复' }]);
  assert.deepEqual(messages().map((m) => m.text), [question.text, '汇总答复']);
});

test('coordinator and worker streams settle independently and a new turn starts a new answer', () => {
  const { store } = loadClientModule().__testables;
  seedStore(store);
  const pair = 'dsh-1:qoder';
  store.boundSessionByPair.set(pair, 'acp-2');
  store.appendTurnEvent('acp-2', { type: 'text_delta', text: '第一' });
  store.appendTurnEvent('acp-2', { type: 'text_delta', text: '段' });
  store.appendTurnEvent('acp-1', { type: 'text_delta', text: '成员回复' });
  store.applySwarmEvent({ type: 'swarm_turn', swarmId: 'swarm_1', memberName: 'worker-a', phase: 'failed' });
  assert.equal(store.sessionFeedBySessionId.get('acp-1')[0].streaming, false);
  assert.equal(store.messagesByPair.get(pair)[0].streaming, true);
  store.applySwarmEvent({
    type: 'swarm_turn', swarmId: 'swarm_1', memberName: 'coordinator', sessionId: 'acp-2', phase: 'settled',
  });
  assert.equal(store.messagesByPair.get(pair)[0].streaming, false);
  store.appendTurnEvent('acp-2', { type: 'text_delta', text: '第二段' });
  assert.deepEqual(store.messagesByPair.get(pair).map((m) => m.text), ['第一段', '第二段']);
});

test('a fresh sidebar reveals started agent chats before selection without fetching transcripts', () => {
  const statusCalls = [];
  const ctx = createFakeCtx({ sessions: {
    list: {
      getSnapshot: () => ({ phase: 'ready', current: 'native', byId: {
        native: {}, saved: { blank: true }, draft: { blank: true },
      } }),
      subscribe: () => () => {},
    },
    handleSessionStatus: (id, running) => statusCalls.push([id, running]),
  } });
  const client = loadClientModule();
  client.apply(ctx);
  const { store } = client.__testables;
  const bindings = {
    saved: { adapterId: 'qoder', hasMessages: true },
    draft: { adapterId: 'codex', hasMessages: false },
  };
  store.applySnapshot({ bindings });
  store.applySnapshot({ bindings });
  assert.deepEqual(statusCalls, [['saved', true], ['saved', false]]);
  assert.equal(store.messagesByPair.size, 0);
  const composer = ctx.slotRegistrations.find(({ meta }) => meta.name === 'conversation.composer');
  assert.deepEqual(composer.meta.select({ sessionId: 'saved' }), { sessionId: 'saved' });
  assert.equal(composer.meta.select({ sessionId: 'native' }), null);
});

test('an external question stays inside the Mesh conversation and answers through the host carrier', async () => {
  const client = loadClientModule();
  const ctx = createFakeCtx();
  client.apply(ctx);
  const { store, MeshConversation, PendingQuestionCard, pendingQuestionOf } = client.__testables;
  seedStore(store);
  store.messagesByPair.set('dsh-1:qoder', [
    { id: 'u1', role: 'user', text: '帮我看看' },
    { id: 'a1', role: 'assistant', text: '在看' },
  ]);
  const composer = ctx.slotRegistrations.find(({ meta }) => meta.name === 'conversation.composer');
  assert.equal(composer.meta.priority, -1, 'the takeover must precede the host question entry in the chain');

  const answered = [];
  const dismissed = [];
  const pending = {
    kind: 'question',
    key: 'question:dsh-1:c1',
    questions: [{
      id: 'q1', question: '选哪个方案？', header: 'Qoder CLI · 方案',
      options: [{ label: '方案 A' }, { label: '方案 B', description: '推荐' }],
    }],
    answer: async (payload) => { answered.push(payload); },
    dismiss: async () => { dismissed.push(true); },
    snapshot: () => ({ channel: 'waterfall', closed: false }),
    subscribe: () => () => {},
  };
  assert.equal(pendingQuestionOf(pending).questions[0].question, '选哪个方案？');
  assert.equal(pendingQuestionOf({ ...pending, kind: 'plan-review' }), null);
  assert.equal(pendingQuestionOf({ ...pending, review: [] }), null);
  assert.equal(
    pendingQuestionOf({ ...pending, questions: [{ id: 'q1', question: 'x', intent: { kind: 'approval' } }] }),
    null,
    'specialized host presentations must stay with the host entry',
  );

  const matched = composer.meta.select({ sessionId: 'dsh-1', pendingInteraction: pending });
  assert.equal(matched.sessionId, 'dsh-1');
  assert.equal(matched.pendingQuestion.questions.length, 1);
  assert.equal(composer.meta.select({ sessionId: 'dsh-1' }).pendingQuestion, undefined);
  assert.equal(
    composer.meta.select({ sessionId: 'dsh-1', pendingInteraction: { kind: 'approval' } }),
    null,
    'unknown interactions still yield the seat to the host',
  );
  assert.equal(composer.meta.select({ sessionId: 'native', pendingInteraction: pending }), null);

  const view = renderTree(MeshConversation, { sessionId: 'dsh-1', matched });
  assert.ok(view.some((el) => el.props?.className === 'am-turn'), 'the transcript must stay mounted while the answer is pending');
  assert.ok(view.some((el) => el.props?.className === 'am-question-card'), 'the pending question renders inside the Mesh conversation');

  const props = { question: matched.pendingQuestion };
  renderComponent(PendingQuestionCard, props);
  let tree = rerenderComponent(PendingQuestionCard, props);
  tree.find((el) => el.props?.['aria-label'] === '方案 B').props.onClick();
  tree = rerenderComponent(PendingQuestionCard, props);
  assert.equal(tree.find((el) => el.props?.['aria-label'] === '方案 B').props['data-selected'], 'true');
  tree.find((el) => el.props?.className === 'am-btn tiny primary').props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(answered, [{ answers: [{ id: 'q1', selected: ['方案 B'] }] }]);
  assert.equal(dismissed.length, 0);

  answered.length = 0;
  renderComponent(PendingQuestionCard, props);
  rerenderComponent(PendingQuestionCard, props)
    .find((el) => el.props?.className === 'am-question-skip').props.onClick();
  assert.equal(
    rerenderComponent(PendingQuestionCard, props).some((el) => el.props?.className === 'am-question-skipped'),
    true,
    'a skipped question must show its skipped state',
  );
  rerenderComponent(PendingQuestionCard, props)
    .find((el) => el.props?.className === 'am-btn tiny primary').props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(answered, [{ answers: [{ id: 'q1', selected: [] }] }]);

  answered.length = 0;
  const cancelProps = { question: pendingQuestionOf({ ...pending, key: 'question:dsh-1:c2' }) };
  renderComponent(PendingQuestionCard, cancelProps);
  rerenderComponent(PendingQuestionCard, cancelProps)
    .find((el) => el.props?.className === 'am-btn tiny').props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(dismissed.length, 1);
  assert.equal(answered.length, 0);
});

test('binding-set changes re-run composer takeover selection without replacing the durable entry', () => {
  const client = loadClientModule();
  const ctx = createFakeCtx();
  client.apply(ctx);
  const { store } = client.__testables;
  const entries = () => ctx.slotRegistrations.filter(({ meta }) => meta.name === 'conversation.composer');
  store.applySnapshot({ bindings: { 'dsh-1': { adapterId: 'qoder' } } });
  assert.equal(entries().length, 1);
  const main = entries()[0];
  store.applySnapshot({ bindings: { 'dsh-1': { adapterId: 'qoder' }, 'dsh-2': { adapterId: 'codex' } } });
  const after = entries();
  const electors = after.filter(({ meta }) => meta.select({ sessionId: 'dsh-1' }) !== null);
  assert.equal(electors.length, 1, 'exactly one entry elects for a bound session');
  assert.equal(electors[0], main, 'the elected entry keeps its identity across binding-set changes');
  assert.deepEqual(main.meta.select({ sessionId: 'dsh-2' }), { sessionId: 'dsh-2' }, 'the selector reads the live binding set');
  assert.ok(
    after.length > 1 && after.slice(1).every(({ meta }) => meta.select({ sessionId: 'dsh-2' }) === null),
    'the transient version-bump entries must decline every session',
  );
  store.applySnapshot({ bindings: {} });
  assert.equal(main.meta.select({ sessionId: 'dsh-1' }), null);
});

test('store.appendMessage is the single owner of hero-to-active row engagement on the first message', () => {
  const statusCalls = [];
  const sessionsSvc = {
    list: {
      getSnapshot: () => ({
        phase: 'ready',
        current: 'dsh-new',
        byId: { 'dsh-new': { cwd: 'D:/repo', updatedAt: 1 } },
      }),
      subscribe: () => () => {},
    },
    handleSessionStatus: (id, running) => statusCalls.push([id, running]),
  };
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx({ sessions: sessionsSvc }));
  const { store } = moduleExports.__testables;
  store.targetBySession.set('dsh-new', 'qoder');

  // Before any message arrives, the blank session stays in hero phase (no engagement nudge).
  assert.equal(statusCalls.length, 0, 'a blank bound session must not exit hero phase before its first message');

  // Appending the very first message (through any caller) engages the host row immediately.
  store.appendMessage('dsh-new:qoder', { role: 'user', text: 'hello' });
  assert.deepEqual(
    statusCalls,
    [
      ['dsh-new', true],
      ['dsh-new', false],
    ],
    'the 0 -> 1 message transition must exit hero phase once without per-caller keepRowsVisible wiring',
  );

  // Subsequent messages on the same session must not re-nudge.
  store.appendMessage('dsh-new:qoder', { role: 'assistant', text: 'hi' });
  assert.equal(statusCalls.length, 2, 'subsequent messages must not re-trigger hero engagement');
});



test('the work graph and member roster render dashed proposals with batch approve, park and discard actions', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  assert.match(
    ruleBody(css, '.am-proposal-card'),
    /border:1px dashed/,
    'a proposal card must be visually distinct from an active member card',
  );
  assert.match(ruleBody(css, '.am-tree-row[data-proposed="true"]'), /dashed/);
  assert.match(
    ruleBody(css, '.am-topo-node[data-state=proposed]'),
    /dashed/,
    'the topology must draw a proposed member as a dashed ghost card',
  );
  assert.match(
    ruleBody(css, '.am-topo-node[data-state=proposed] .am-topo-avatar-bg'),
    /dashed/,
    'the proposed node avatar keeps a dashed ring',
  );

  const { SwarmGraphTab, SwarmMembersTab } = loadClientModule().__testables;
  const detail = swarmDetail();
  const proposed = {
    name: 'ghost',
    memberId: 'm9',
    role: 'worker',
    depth: 1,
    spawnedBy: 'coordinator',
    adapterId: 'qoder',
    model: null,
    reasoningEffort: null,
    permission: 'workspace_full',
    workspaceMode: 'worktree',
    sessionId: null,
    worktreePath: null,
    branch: null,
    state: 'proposed',
    deliveredSeq: 2,
    ackedSeq: 2,
    pendingWakeSeq: 2,
    brief: '起草迁移方案',
    joinGroup: 'batch-1',
    lastError: null,
    updatedAt: '2026-12-11T00:04:00.000Z',
  };
  const parked = {
    ...proposed,
    name: 'parked',
    memberId: 'm10',
    state: 'waiting',
    joinGroup: null,
    brief: '停驻待启动',
  };
  detail.members.push(proposed, parked);

  const actions = [];
  const proposals = {
    autonomyMode: 'supervised',
    setAutonomyMode: (mode) => actions.push(['autonomy', mode]),
    pending: '',
    feedback: '请拆成两个小任务',
    setFeedback: (next) => actions.push(['feedback', next]),
    proposedMembers: [proposed],
    parkedMembers: [parked],
    proposalAdapters: ADAPTERS,
    approve: (names, mode) => actions.push(['approve', names, mode]),
    discard: (names) => actions.push(['discard', names]),
    startParked: (name) => actions.push(['startParked', name]),
    updateProposal: (name, patch) => actions.push(['updateProposal', name, patch]),
    deleteProposal: (name) => actions.push(['deleteProposal', name]),
  };
  const graphElements = renderTree(SwarmGraphTab, {
    swarm: detail.swarm,
    detail,
    proposals,
    orderedMembers: detail.members,
    inspectedMember: null,
    goalExpanded: false,
    setGoalExpanded() {},
    diffState: { member: '', text: '' },
    setDiffState() {},
    inspectMember() {},
  });

  const proposedCard = findElement(
    graphElements,
    (el) => el.props.className === 'am-proposal-card' && el.props['data-proposed'] === 'true',
  );
  assert.ok(proposedCard, 'the graph must render a dashed proposal card');
  assert.ok(
    graphElements.some(
      (el) => el.props.className === 'am-row-title' && textOf(el).includes('@ghost'),
    ),
    'the proposal card must name the proposed member',
  );
  assert.ok(
    graphElements.some(
      (el) => el.props.className === 'am-topo-node' && el.props['data-state'] === 'proposed',
    ),
    'the topology keeps the proposal visible as a ghost node card',
  );
  const buttonByText = (text) =>
    findElement(graphElements, (el) => el.type === 'button' && textOf(el) === text);

  buttonByText('批准并启动').props.onClick();
  assert.deepEqual(actions.pop(), ['approve', undefined, 'start']);
  buttonByText('仅创建停驻').props.onClick();
  assert.deepEqual(actions.pop(), ['approve', undefined, 'waiting']);
  buttonByText('驳回并反馈').props.onClick();
  assert.deepEqual(actions.pop(), ['discard', undefined]);
  buttonByText('启动').props.onClick();
  assert.deepEqual(actions.pop(), ['startParked', 'parked']);

  const feedback = findElement(
    graphElements,
    (el) => el.type === 'input' && el.props['data-role'] === 'proposal-feedback',
  );
  assert.equal(feedback.props.value, '请拆成两个小任务');
  feedback.props.onChange({ target: { value: '范围再小一点' } });
  assert.deepEqual(actions.pop(), ['feedback', '范围再小一点']);

  const membersElements = renderTree(SwarmMembersTab, {
    s: {
      activityBySession: new Map(),
      pendingApprovals: [],
      swarmWarnings: new Map(),
      selectedMemberVersion: () => 1,
    },
    swarm: detail.swarm,
    detail,
    proposals,
    orderedMembers: detail.members,
    inspectedMember: null,
    tab: 'members',
    pending: '',
    run: async () => {},
    inspectMember() {},
    openMemberBoard() {},
    openMemberDiff() {},
    addOpen: false,
    setAddOpen() {},
    setNewAdapterId() {},
    newName: '',
    setNewName() {},
    newModel: '',
    setNewModel() {},
    newEffort: '',
    setNewEffort() {},
    newPerm: 'workspace_full',
    setNewPerm() {},
    newWs: 'worktree',
    setNewWs() {},
    newBrief: '',
    setNewBrief() {},
    readyAdapters: ADAPTERS.filter((adapter) => adapter.found),
    effectiveAddAdapterId: 'qoder',
    addCaps: { models: null, efforts: null },
    spawnNewMember() {},
    diffState: { member: '', text: '' },
    setDiffState() {},
  });
  assert.ok(
    membersElements.some(
      (el) => el.props.className === 'am-proposal-card' && el.props['data-proposed'] === 'true',
    ),
    'the members tab must also surface pending proposals',
  );
  assert.ok(
    membersElements.some((el) => el.type === 'button' && textOf(el) === '仅创建停驻'),
    'the batch park action must be reachable from the member roster',
  );
});

test('a dashed ghost card expands into an inline editor that saves every field and deletes only itself', () => {
  const { SwarmProposalCard } = loadClientModule().__testables;
  const member = {
    name: 'ghost',
    memberId: 'm9',
    role: 'worker',
    depth: 1,
    spawnedBy: 'coordinator',
    adapterId: 'qoder',
    model: 'mmodel_latest',
    reasoningEffort: 'low',
    permission: 'workspace_full',
    workspaceMode: 'worktree',
    sessionId: null,
    worktreePath: null,
    branch: null,
    state: 'proposed',
    deliveredSeq: 2,
    ackedSeq: 2,
    pendingWakeSeq: 2,
    brief: '起草迁移方案',
    joinGroup: 'batch-1',
    lastError: null,
    updatedAt: '2026-12-11T00:04:00.000Z',
  };
  const calls = [];
  const props = {
    member,
    adapters: ADAPTERS.filter((adapter) => adapter.found),
    pending: '',
    onSave: (name, patch) => calls.push(['save', name, patch]),
    onDelete: (name) => calls.push(['delete', name]),
    onApprove: (name, mode) => calls.push(['approve', name, mode]),
  };

  createdElements.length = 0;
  hookIndex = 0;
  hookState.length = 0;
  SwarmProposalCard(props);
  assert.equal(
    createdElements.some((el) => el.props['data-role'] === 'proposal-editor'),
    false,
    'a ghost card starts collapsed',
  );
  const toggle = findElement(createdElements, (el) => el.props['data-role'] === 'proposal-edit-toggle');
  assert.ok(toggle, 'the card header must be the expand affordance');
  toggle.props.onClick();

  createdElements.length = 0;
  hookIndex = 0; // same hookState: this is a re-render of the same ghost card
  SwarmProposalCard(props);
  const editor = findElement(createdElements, (el) => el.props['data-role'] === 'proposal-editor');
  assert.ok(editor, 'clicking the dashed card must expand the inline editor');
  const field = (name) =>
    findElement(createdElements, (el) => el.props['data-field'] === name);
  assert.equal(field('adapterId').props.value, 'qoder');
  assert.equal(field('model').props.value, 'mmodel_latest');
  assert.equal(field('reasoningEffort').props.value, 'low');
  assert.equal(field('permission').props.value, 'workspace_full');
  assert.equal(field('workspaceMode').props.value, 'worktree');
  assert.equal(field('brief').props.value, '起草迁移方案');

  field('adapterId').props.onChange({ target: { value: 'antigravity' } });
  field('model').props.onChange({ target: { value: 'fake-model-b' } });
  field('reasoningEffort').props.onChange({ target: { value: 'high' } });
  field('permission').props.onChange({ target: { value: 'read_only' } });
  field('workspaceMode').props.onChange({ target: { value: 'inherit' } });
  field('brief').props.onChange({ target: { value: '修订后的迁移简报' } });

  createdElements.length = 0;
  hookIndex = 0;
  SwarmProposalCard(props);
  assert.equal(field('adapterId').props.value, 'antigravity');
  assert.equal(field('permission').props.value, 'read_only');
  assert.equal(field('workspaceMode').props.value, 'inherit');
  assert.equal(field('brief').props.value, '修订后的迁移简报');
  findElement(createdElements, (el) => el.props['data-action'] === 'save-proposal').props.onClick();
  assert.deepEqual(calls.pop(), [
    'save',
    'ghost',
    {
      adapterId: 'antigravity',
      model: 'fake-model-b',
      reasoningEffort: 'high',
      permission: 'read_only',
      workspaceMode: 'inherit',
      brief: '修订后的迁移简报',
    },
  ]);

  findElement(createdElements, (el) => el.props['data-action'] === 'delete-proposal').props.onClick();
  assert.deepEqual(calls.pop(), ['delete', 'ghost']);
  findElement(createdElements, (el) => el.props['data-action'] === 'approve-proposal').props.onClick();
  assert.deepEqual(calls.pop(), ['approve', 'ghost', 'start']);
  findElement(createdElements, (el) => el.props['data-action'] === 'park-proposal').props.onClick();
  assert.deepEqual(calls.pop(), ['approve', 'ghost', 'waiting']);

  findElement(createdElements, (el) => el.props['data-action'] === 'collapse-proposal').props.onClick();
  createdElements.length = 0;
  hookIndex = 0;
  SwarmProposalCard(props);
  assert.equal(
    createdElements.some((el) => el.props['data-role'] === 'proposal-editor'),
    false,
    'cancel must collapse the drawer without saving',
  );
});

test('the workflow PATCHes and single-DELETEs a ghost card and surfaces a structured rejection', async () => {
  const { store, SwarmWorkbench, SwarmProposalCard, RightPaneConversation } =
    loadClientModule().__testables;
  seedStore(store);
  const detail = store.swarms[0];
  detail.members.push({
    name: 'ghost',
    memberId: 'm9',
    role: 'worker',
    depth: 1,
    spawnedBy: 'coordinator',
    adapterId: 'qoder',
    model: null,
    reasoningEffort: null,
    permission: 'workspace_full',
    workspaceMode: 'worktree',
    sessionId: null,
    worktreePath: null,
    branch: null,
    state: 'proposed',
    deliveredSeq: 2,
    ackedSeq: 2,
    pendingWakeSeq: 2,
    brief: '待审草案',
    lastError: null,
    updatedAt: '2026-12-11T00:04:00.000Z',
  });
  store.rightSwarmId = detail.swarm.id;
  store.rightSwarmTab = 'graph';
  store.toasts = [];

  const patchUrl = `/agent-mesh/api/swarms/${detail.swarm.id}/members/ghost/proposal`;
  const fetcher = stubFetch((url, options) => {
    if (url === patchUrl && options.method === 'PATCH') {
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: 'Member "ghost" is not a pending proposal (state: waiting).',
          code: 'STATE_CONFLICT',
        }),
      };
    }
    return jsonResponse({ swarms: store.swarms, recovered: [] });
  });
  try {
    const tree = renderTree(SwarmWorkbench, { variant: 'full' });
    const card = findElement(tree, (el) => el.type === SwarmProposalCard);
    assert.ok(card, 'the workbench must render the shared ghost card');
    card.props.onSave('ghost', {
      adapterId: 'antigravity',
      model: 'fake-model-b',
      reasoningEffort: 'high',
      permission: 'read_only',
      workspaceMode: 'inherit',
      brief: '修订后的迁移简报',
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const patchCall = fetcher.calls.find(
      (entry) => entry.url === patchUrl && entry.options.method === 'PATCH',
    );
    assert.ok(patchCall, 'the editor save must call the PATCH proposal route');
    assert.deepEqual(JSON.parse(patchCall.options.body), {
      adapterId: 'antigravity',
      model: 'fake-model-b',
      reasoningEffort: 'high',
      permission: 'read_only',
      workspaceMode: 'inherit',
      brief: '修订后的迁移简报',
    });
    const rejected = store.toasts.at(-1);
    assert.equal(rejected.source, '保存草案修改');
    assert.match(rejected.message, /保存草案修改失败/);
    assert.match(rejected.message, /not a pending proposal/);
    assert.equal(rejected.retry, undefined, 'a swarm mutation is never replayed from its notice');
    const paneTree = renderTree(RightPaneConversation, { sessionId: 'dsh-1' });
    const errorRow = findElement(paneTree, (el) => el.props.className === 'am-toast am-error-inline');
    assert.ok(errorRow, 'the shared notice stack must make the rejected edit visible');
    const errorText = findElement(paneTree, (el) => el.props.className === 'am-toast-msg');
    assert.match(textOf(errorText), /not a pending proposal/);

    fetcher.restore();
    const deleteFetcher = stubFetch((url, options) => {
      if (url === patchUrl && options.method === 'DELETE') {
        return jsonResponse({ discardedNames: ['ghost'] });
      }
      return jsonResponse({ swarms: store.swarms, recovered: [] });
    });
    try {
      card.props.onDelete('ghost');
      await new Promise((resolve) => setTimeout(resolve, 20));
      const deleteCall = deleteFetcher.calls.find(
        (entry) => entry.url === patchUrl && entry.options.method === 'DELETE',
      );
      assert.ok(deleteCall, 'the single-card delete button must call the DELETE proposal route');
      assert.ok(
        deleteFetcher.calls.some((entry) => entry.url === '/agent-mesh/api/swarms'),
        'a successful delete must refresh the work graph',
      );
    } finally {
      deleteFetcher.restore();
    }
  } finally {
    fetcher.restore();
  }
});





/** Detail fixture for the #5 direct-manipulation surface: one working node, one paused node, one depth-2 child. */
function pausableDetail() {
  const detail = swarmDetail();
  detail.swarm.autonomyMode = 'autonomous';
  detail.gates = {
    'worker-a': {
      kind: 'result',
      passed: true,
      durationMs: 42,
      failedCommand: null,
      changedFiles: 2,
      unmerged: true,
      at: '2026-12-11T00:05:00.000Z',
    },
  };
  detail.members[0].state = 'working';
  detail.members[1].state = 'working';
  detail.members[1].worktreePath = 'D:/repo/.agent-mesh-worktrees/repo/worker-a';
  detail.members[1].branch = 'agent-mesh/worker-a';
  detail.members[2].state = 'stopped';
  detail.members.push({
    name: 'sub-lint',
    memberId: 'm3',
    role: 'worker',
    depth: 2,
    spawnedBy: 'worker-a',
    adapterId: 'dsh',
    model: null,
    reasoningEffort: null,
    permission: 'read_only',
    workspaceMode: 'inherit',
    sessionId: 'acp-sub-1',
    worktreePath: null,
    branch: null,
    state: 'waiting',
    deliveredSeq: 3,
    ackedSeq: 3,
    pendingWakeSeq: 3,
    lastError: null,
  });
  return detail;
}

test('active node cards expose pause/resume, + 子节点 and the green gate Diff & Merge shortcut', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, SwarmMemberCard } = moduleExports.__testables;
  seedStore(store);
  const detail = pausableDetail();
  store.swarms = [detail];
  store.rightSwarmId = detail.swarm.id;

  const calls = [];
  const card = (member) =>
    renderTree(SwarmMemberCard, {
      s: store,
      swarmId: detail.swarm.id,
      member,
      detail,
      compact: false,
      selected: false,
      pending: '',
      selectedVersion: member.activeVersion ?? 1,
      run: async () => {},
      onInspect: (name) => calls.push(['inspect', name]),
      onOpenBoard: (name) => calls.push(['board', name]),
      onOpenDiff: (target) => calls.push(['diff', target.name]),
      onSelectVersion: (name, version) => calls.push(['version', name, version]),
      onPause: (name) => calls.push(['pause', name]),
      onResume: (name) => calls.push(['resume', name]),
      onAddChild: (name) => calls.push(['child', name]),
      onDiffMerge: (target) => calls.push(['diffMerge', target.name]),
    });

  const workerA = card(detail.members[1]);
  const pauseBtn = findElement(
    workerA,
    (el) => el.type === 'button' && el.props['data-role'] === 'pause',
  );
  assert.ok(pauseBtn, 'a working node card must offer 暂停');
  assert.equal(textOf(pauseBtn), '暂停');
  pauseBtn.props.onClick();
  assert.deepEqual(calls.pop(), ['pause', 'worker-a']);

  const childBtn = findElement(
    workerA,
    (el) => el.type === 'button' && el.props['data-role'] === 'add-child',
  );
  assert.ok(childBtn, 'a depth-1 card must offer + 子节点');
  assert.equal(textOf(childBtn), '+ 子节点');
  childBtn.props.onClick();
  assert.deepEqual(calls.pop(), ['child', 'worker-a']);

  // Green gate badge + one-click Diff & Merge, both derived from the runtime gate evidence.
  const badge = findElement(workerA, (el) => el.props['data-role'] === 'gate');
  assert.ok(badge, 'a passed gate with unmerged work must show the green badge');
  assert.equal(textOf(badge), '门禁通过');
  const diffMerge = findElement(
    workerA,
    (el) => el.type === 'button' && el.props['data-role'] === 'diff-merge',
  );
  assert.ok(diffMerge, 'the green gate must expose the Diff & Merge shortcut');
  diffMerge.props.onClick();
  assert.deepEqual(calls.pop(), ['diffMerge', 'worker-a']);
  assert.ok(
    workerA.some((el) => String(el.props.className).split(' ').includes('am-row-hint') && textOf(el).includes('Worktree 状态')),
    'the card must surface the member worktree state',
  );

  // A paused member can be resumed and never shows the green gate shortcut again.
  const workerB = card(detail.members[2]);
  const resumeBtn = findElement(
    workerB,
    (el) => el.type === 'button' && el.props['data-role'] === 'resume',
  );
  assert.ok(resumeBtn, 'a stopped member must offer 继续');
  assert.equal(textOf(resumeBtn), '继续');
  resumeBtn.props.onClick();
  assert.deepEqual(calls.pop(), ['resume', 'worker-b']);
  assert.equal(
    workerB.some((el) => el.props['data-role'] === 'gate'),
    false,
    'a member without gate evidence must not show the badge',
  );
  const pausedRow = findElement(
    workerB,
    (el) => el.props.className === 'am-tree-row',
  );
  assert.equal(pausedRow.props['data-paused'], 'true', 'a paused node is visibly marked');

  // Depth 2 is the ceiling: no + 子节点; the coordinator is never pausable.
  const subLint = card(detail.members[3]);
  assert.equal(
    subLint.some((el) => el.type === 'button' && el.props['data-role'] === 'add-child'),
    false,
    'a depth-2 node must not offer + 子节点',
  );
  const coordinator = card(detail.members[0]);
  assert.equal(
    coordinator.some(
      (el) => el.type === 'button' && (el.props['data-role'] === 'pause' || el.props['data-role'] === 'resume'),
    ),
    false,
    'the coordinator must never be pausable from a card',
  );

  // A failed gate or a clean worktree is not a green gate.
  detail.gates['worker-a'] = { ...detail.gates['worker-a'], unmerged: false };
  const cleanA = card(detail.members[1]);
  assert.equal(cleanA.some((el) => el.props['data-role'] === 'gate'), false);
  assert.equal(
    cleanA.some((el) => el.type === 'button' && el.props['data-role'] === 'diff-merge'),
    false,
    'nothing left to merge must hide the shortcut',
  );
  detail.gates['worker-a'] = { ...detail.gates['worker-a'], passed: false, unmerged: true };
  const failedA = card(detail.members[1]);
  assert.equal(failedA.some((el) => el.props['data-role'] === 'gate'), false);
  assert.ok(
    failedA.some((el) => el.props['data-kind'] === 'gate' && textOf(el).includes('门禁未通过')),
    'a failed gate must stay visible as a normal hint line',
  );
});

test('member card and activity tab switch session versions in read-only mode without ACP calls', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, RightPaneConversation } = moduleExports.__testables;
  seedStore(store);

  const fetcher = stubFetch((url) =>
    url.endsWith('/members/worker-a/versions/1')
      ? jsonResponse({
          swarmId: 'swarm_1',
          memberName: 'worker-a',
          version: 1,
          sessionId: 'acp-1-old',
          worktreeCommit: 'a'.repeat(40),
          reason: null,
          createdAt: '2026-12-11T00:00:30.000Z',
          activeVersion: 2,
          active: false,
          source: 'archive',
          events: [
            { type: 'text_delta', sessionId: 'acp-1-old', text: '历史版本回复' },
            {
              type: 'tool_call',
              sessionId: 'acp-1-old',
              toolCallId: 't-old',
              title: 'Read parser.ts',
              status: 'completed',
            },
          ],
        })
      : jsonResponse({}),
  );
  try {
    store.setRightPaneState({
      mode: 'swarm',
      swarmId: 'swarm_1',
      tab: 'members',
      memberName: 'worker-a',
    });
    const membersPane = renderTree(RightPaneConversation, { sessionId: 'dsh-1' });
    const cardSelect = membersPane.find(
      (element) =>
        element.type === 'select' &&
        String(element.props.className || '').includes('am-version-select'),
    );
    assert.ok(cardSelect, 'member card must expose a session version dropdown');
    assert.deepEqual(
      cardSelect.children
        .filter((element) => element.type === 'option')
        .map((element) => element.props.value),
      ['1', '2'],
    );
    cardSelect.props.onChange({ target: { value: '1' } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(store.rightSwarmTab, 'activity', 'picking a version opens the read-only activity view');

    assert.equal(fetcher.calls.length, 1);
    assert.equal(
      fetcher.calls[0].url,
      '/agent-mesh/api/swarms/swarm_1/members/worker-a/versions/1',
      'the historical selection must read the archive endpoint',
    );
    assert.ok(
      fetcher.calls.every((call) => !call.url.includes('/ask') && !call.url.includes('/rollover')),
      'viewing history must not trigger any ACP call',
    );

    const historyPane = renderTree(RightPaneConversation, { sessionId: 'dsh-1' });
    const banner = historyPane.find((element) =>
      String(element.props.className || '').includes('am-history-banner'),
    );
    assert.ok(banner, 'read-only history mode must show its banner');
    const bannerText = banner.children
      .flat(Infinity)
      .filter((child) => typeof child === 'string')
      .join('');
    assert.ok(bannerText.includes('只读回看 v1'), bannerText);
    assert.ok(bannerText.includes('a'.repeat(12)), 'the commit anchor must be visible');
    assert.ok(
      historyPane.some(
        (element) =>
          element.type === 'p' &&
          element.children.flat(Infinity).join('').includes('历史版本回复'),
      ),
      'the archived transcript must render',
    );
    assert.equal(
      historyPane.some(
        (element) =>
          element.type === 'input' &&
          String(element.props.placeholder || '').includes('追加指令'),
      ),
      false,
      'read-only history must not offer a live input',
    );

    const versionSelect = historyPane.find(
      (element) =>
        element.type === 'select' &&
        String(element.props.className || '').includes('am-version-select'),
    );
    assert.ok(versionSelect, 'activity tab must expose the same version dropdown');
    versionSelect.props.onChange({ target: { value: '2' } });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const livePane = renderTree(RightPaneConversation, { sessionId: 'dsh-1' });
    assert.equal(
      livePane.some((element) => String(element.props.className || '').includes('am-history-banner')),
      false,
      'selecting the current version restores the live view',
    );
    assert.ok(
      livePane.some(
        (element) =>
          element.type === 'input' &&
          String(element.props.placeholder || '').includes('追加指令'),
      ),
      'the live input returns with the active version',
    );
  } finally {
    fetcher.restore();
  }
});


/** Flattens every string a rendered element would paint, including nested components. */
function deepText(node) {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(deepText).join('');
  if (typeof node === 'object' && Array.isArray(node.children)) {
    return node.children.map(deepText).join('');
  }
  return '';
}


function graphNode(elements, memberName) {
  return elements.find(
    (element) =>
      element.props.className === 'am-topo-node' &&
      (String(element.props.title || '').includes('@' + memberName) ||
        deepText(element).includes('@' + memberName)),
  );
}


/** The shared fixture plus a worktree branch, which is what exposes the Diff entry. */
function focusedSwarmDetail() {
  const detail = swarmDetail();
  const workerA = detail.members.find((member) => member.name === 'worker-a');
  workerA.branch = 'mesh/worker-a';
  workerA.worktreePath = 'D:/repo/.worktrees/worker-a';
  return detail;
}


test('cold coordinator: continue routes to the original graph before ACP exists, and dock selection isolates legacy graphs', async () => {
  const mod = loadClientModule();
  mod.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation, SwarmWorkbench } = mod.__testables;
  seedStore(store);
  store.boundSessionByPair.clear();
  const detail = focusedSwarmDetail();
  detail.conversationId = 'dsh-1';
  detail.coordinatorSessionId = '';
  detail.coldResume = { archivedSessions: 1 };
  detail.memberPhases = { coordinator: 'parked' };
  const coord = detail.members[0];
  Object.assign(coord, { adapterId: 'qoder', state: 'waiting', sessionId: null });
  store.swarms = [detail];
  store.sseState = 'open';
  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    assert.equal(store.findSwarmForSession('other'), null);
    const composer = renderComponent(MeshConversation, { sessionId: 'dsh-1' }).find(e => e.props.onSwarmSend);
    assert.equal(composer.props.activeSwarm.swarm.id, 'swarm_1');
    composer.props.onSwarmSend('刚刚任务中断了，继续吧');
    const posts = fetcher.calls.filter(call => call.options?.method === 'POST');
    assert.deepEqual(posts.map(call => call.url), ['/agent-mesh/api/swarms/swarm_1/send']);
    assert.deepEqual(JSON.parse(posts[0].options.body).mentions, ['coordinator']);
    store.applySwarmEvent({ type: 'swarm_member_state', swarmId: 'swarm_1', member: { ...coord, sessionId: 'new' } });
    assert.equal(store.swarms[0].coordinatorSessionId, 'new');
    assert.equal(store.swarms[0].memberPhases.coordinator, undefined);
    const old = focusedSwarmDetail();
    old.swarm.id = 'old';
    old.coordinatorSessionId = '';
    old.members[0].sessionId = null;
    old.members[0].state = 'waiting';
    old.coldResume = detail.coldResume;
    old.memberPhases = { coordinator: 'parked' };
    store.swarms.push(old);
    const props = { variant: 'dock', sessionId: 'dsh-1' };
    const picker = renderComponent(SwarmWorkbench, props).find(e => e.type === 'select' && e.props.value === 'swarm_1');
    picker.props.onChange({ target: { value: 'old' } });
    const focus = renderComponent(MeshConversation, props).find(e => e.props.member?.role === 'coordinator');
    assert.equal(focus.props.swarmId, 'old');
    assert.equal(store.findSwarmForSession('dsh-1').swarm.id, 'swarm_1');
    assert.equal(store.boundSessionByPair.size, 0);
  } finally { fetcher.restore(); }
});

test('clicking a graph node focuses that member in the main conversation and highlights the same node', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, RightPaneSwarm, MeshConversation } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [focusedSwarmDetail()];

  const fetcher = stubFetch((url) => {
    if (url === '/agent-mesh/api/sessions/acp-1') {
      return jsonResponse({
        session: {
          id: 'acp-1',
          adapterId: 'qoder',
          status: 'idle',
          recentEvents: [
            { type: 'text_delta', sessionId: 'acp-1', text: '历史轨迹：已完成 lexer' },
            {
              type: 'tool_call',
              sessionId: 'acp-1',
              toolCallId: 'history-tool',
              title: 'Read src/parser.ts',
              status: 'completed',
            },
          ],
        },
      });
    }
    if (url === '/agent-mesh/api/sessions/acp-2') {
      return jsonResponse({
        session: { id: 'acp-2', adapterId: 'antigravity', status: 'idle', recentEvents: [] },
      });
    }
    return jsonResponse({ ok: true });
  });
  try {
    store.setRightPaneState({ mode: 'swarm', swarmId: 'swarm_1', tab: 'graph', memberName: null });
    const pane = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const workerNode = graphNode(pane, 'worker-a');
    assert.ok(workerNode, 'the collaboration graph must draw a clickable @worker-a node');
    assert.equal(typeof workerNode.props.onClick, 'function');
    workerNode.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.equal(store.focusedMemberName('dsh-1'), 'worker-a');
    assert.equal(store.rightInspectMember, 'worker-a', 'the right pane inspects what it focused');
    assert.equal(
      store.rightSwarmTab,
      'graph',
      'clicking a graph node focuses the left main conversation without hiding the right work graph',
    );
    assert.ok(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/sessions/acp-1'),
      'focusing a member that owns a session must load its history',
    );
    const feed = store.sessionFeedBySessionId.get('acp-1') || [];
    assert.equal(feed.length, 2);
    assert.ok(feed.some((entry) => entry.text.includes('历史轨迹：已完成 lexer')));

    const highlighted = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const selectedNodes = highlighted.filter(
      (element) =>
        element.props.className === 'am-topo-node' && element.props['data-selected'] === 'true',
    );
    assert.equal(selectedNodes.length, 1, 'exactly one graph node is the focused member');
    assert.ok(deepText(selectedNodes[0]).includes('@worker-a'));

    const left = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    const focusBar = left.find((element) => element.props['data-role'] === 'member-focus-bar');
    assert.ok(focusBar, 'a focused worker renders its focus banner above the transcript');
    assert.equal(focusBar.props['data-member'], 'worker-a');
    assert.equal(focusBar.props['data-adapter'], 'qoder');
    const focusText = left.map(deepText).join('');
    for (const marker of ['@worker-a', 'Qoder CLI', '待命', 'mmodel_latest', 'mesh/worker-a']) {
      assert.ok(focusText.includes(marker), 'focus banner must show ' + marker + ': ' + focusText);
    }
    assert.ok(
      left.map(deepText).join('').includes('历史轨迹：已完成 lexer'),
      'the left pane renders the focused member session history',
    );

    store.appendTurnEvent('acp-1', { type: 'text_delta', sessionId: 'acp-1', text: '实时增量片段' });
    const streamingLeft = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    assert.ok(
      streamingLeft.map(deepText).join('').includes('实时增量片段'),
      'the focused view keeps receiving the live member feed',
    );

    store.setRightPaneState({ tab: 'graph' });
    const coordinatorNode = graphNode(
      renderTree(RightPaneSwarm, { sessionId: 'dsh-1' }),
      'coordinator',
    );
    assert.ok(coordinatorNode);
    coordinatorNode.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(
      store.focusedMemberName('dsh-1'),
      'coordinator',
      'clicking the coordinator returns focus to the main conversation',
    );
    const backLeft = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    assert.equal(
      backLeft.some((element) => element.props['data-role'] === 'member-focus-bar'),
      false,
      'coordinator focus removes the worker banner',
    );
    assert.ok(
      backLeft.some((element) => typeof element.type === 'function' && element.type.name === 'MeshComposer'),
      'the coordinator main composer is back',
    );

    assert.equal(store.swarms[0].coordinatorSessionId, 'acp-2', 'focus never rewrites the coordinator session');
    assert.equal(store.bindings['dsh-1'].acpSessionId, 'acp-1', 'focus never rewrites the saved binding');
    assert.equal(
      fetcher.calls.some((call) => call.url.includes('/bindings')),
      false,
      'focus is pure view state: no binding read or write',
    );
    assert.equal(fetcher.calls.some((call) => call.url.includes('/ask')), false);
  } finally {
    fetcher.restore();
  }
});


test('a focused worker banner offers Diff and returns to the coordinator without touching routing or bindings', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation, SwarmMemberFocusView } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [focusedSwarmDetail()];
  const fetcher = stubFetch((url) => {
    if (url === '/agent-mesh/api/sessions/acp-1/diff') {
      return jsonResponse({
        branch: 'mesh/worker-a',
        diffText: 'diff --git a/src/parser.ts b/src/parser.ts\n+const lexer = 1;',
      });
    }
    if (url === '/agent-mesh/api/sessions/acp-1') {
      return jsonResponse({ session: { id: 'acp-1', recentEvents: [] } });
    }
    return jsonResponse({ ok: true });
  });
  try {
    assert.equal(store.focusSwarmMember('dsh-1', 'worker-a'), true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const member = store.swarms[0].members.find((entry) => entry.name === 'worker-a');
    createdElements.length = 0;
    hookIndex = 0;
    hookState.length = 0;
    SwarmMemberFocusView({ member, onBack() {} });
    const focusView = createdElements.slice();
    const diffButton = findElement(
      focusView,
      (element) => element.props['data-role'] === 'member-focus-diff',
    );
    assert.ok(diffButton, 'a member with a worktree exposes the Diff entry');
    diffButton.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/sessions/acp-1/diff'),
      'Diff reuses the existing session diff endpoint',
    );
    createdElements.length = 0;
    hookIndex = 0; // same hookState: this is a re-render of the same mounted focus pane
    SwarmMemberFocusView({ member, onBack() {} });
    const withDiff = createdElements.slice();
    const diffBox = findElement(withDiff, (element) => element.props.className === 'am-diff-box');
    assert.ok(diffBox && deepText(diffBox).includes('+const lexer = 1;'));

    const composerShell = withDiff.find(
      (element) => element.props['data-role'] === 'member-focus-composer',
    );
    assert.ok(
      composerShell && String(composerShell.props.className || '').includes('am-composer'),
      'the focused worker composer follows the DSH/coordinator .am-composer design language',
    );
    const routePill = withDiff.find(
      (element) => element.props['data-role'] === 'member-focus-route',
    );
    assert.ok(routePill && deepText(routePill).includes('@worker-a'), 'route pill names the focused target');
    const routingInput = withDiff.find(
      (element) => element.type === 'textarea' && element.props['data-role'] === 'member-focus-input',
    );
    assert.ok(routingInput, 'the focused worker composer exposes a multi-line textarea');
    assert.notEqual(routingInput.props.disabled, true, 'the focused input is usable, not a disabled stand-in');
    assert.ok(
      withDiff.some((element) => element.props['data-role'] === 'member-focus-feedback'),
      'the focused composer shows its routing/queue state',
    );
    assert.ok(
      withDiff.every(
        (element) => !(typeof element.type === 'function' && element.type.name === 'MeshComposer'),
      ),
      'no routing composer may be mounted while a worker is focused',
    );
    assert.equal(
      withDiff.some(
        (element) =>
          element.props.className === 'am-swarm-bar' || element.props.className === 'am-slot-row',
      ),
      false,
      'a non-coordinator focus never shows the @Agent slot picker',
    );

    const wired = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    const back = wired.find((element) => element.props['data-role'] === 'member-focus-back');
    assert.ok(back);
    assert.equal(deepText(back), '返回协调者');
    back.props.onClick();
    assert.equal(store.memberFocusBySession.size, 0);
    assert.equal(store.rightInspectMember, null);
    assert.equal(store.focusedMemberName('dsh-1'), 'coordinator');
    const after = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    assert.equal(after.some((element) => element.props['data-role'] === 'member-focus-bar'), false);
    assert.ok(
      after.some((element) => typeof element.type === 'function' && element.type.name === 'MeshComposer'),
    );

    assert.equal(store.swarms[0].coordinatorSessionId, 'acp-2');
    assert.equal(store.bindings['dsh-1'].acpSessionId, 'acp-1');
    assert.equal(fetcher.calls.some((call) => call.url.includes('/bindings')), false);
  } finally {
    fetcher.restore();
  }
});


test('a focused worker sends one board /send to itself, and body @ is only a reference', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, SwarmMemberFocusView } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [focusedSwarmDetail()];
  const detail = store.swarms[0];
  const worker = detail.members.find((member) => member.name === 'worker-a');
  const propsFor = (member) => ({
    member,
    members: detail.members,
    swarmId: 'swarm_1',
    onBack() {},
  });
  const fetcher = stubFetch((url) => {
    if (url === '/agent-mesh/api/swarms/swarm_1/send') {
      return jsonResponse({ seq: 7, plannedWakes: [], skipped: [], warnings: [], breakers: [] });
    }
    if (url === '/agent-mesh/api/swarms') {
      return jsonResponse({ swarms: [detail], recovered: [] });
    }
    return jsonResponse({ ok: true });
  });
  const sendCalls = () =>
    fetcher.calls.filter((call) => call.url === '/agent-mesh/api/swarms/swarm_1/send');
  const lastBody = () => JSON.parse(sendCalls().at(-1).options.body);
  const sendOnce = async (view) => {
    const send = view.find((element) => element.props['data-role'] === 'member-focus-send');
    assert.ok(send, 'the focused composer has a send button');
    send.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  try {
    // 1. No explicit mention: the board mention is the focused worker, and nothing is spawned.
    let view = renderComponent(SwarmMemberFocusView, propsFor(worker));
    let input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    assert.ok(input, 'the focused worker owns a real send input');
    assert.notEqual(input.props.disabled, true);
    input.props.onChange({ target: { value: '请补充 parser 测试' } });
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    await sendOnce(view);
    assert.equal(sendCalls().length, 1, 'one send is exactly one board post');
    assert.deepEqual(lastBody(), { body: '请补充 parser 测试', mentions: ['worker-a'] });
    assert.equal(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/swarms/swarm_1/members'),
      false,
      'a focused send must never call the direct-dispatch (member spawn) route',
    );
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    let feedback = view.find((element) => element.props['data-role'] === 'member-focus-feedback');
    assert.ok(deepText(feedback).includes('已发送至 @worker-a'), deepText(feedback));
    input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    assert.equal(input.props.value, '', 'a successful send clears the draft');

    // 2. A body @member is a reference: the focused worker stays the recipient.
    input.props.onChange({ target: { value: '@worker-b 请接手接口' } });
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    await sendOnce(view);
    assert.deepEqual(lastBody(), { body: '@worker-b 请接手接口', mentions: ['worker-a'] });

    // 3. @all is plain text too; no broadcast is derived from the body.
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    input.props.onChange({ target: { value: '@all 汇总一下进度' } });
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    await sendOnce(view);
    assert.deepEqual(lastBody(), { body: '@all 汇总一下进度', mentions: ['worker-a'] });
    assert.ok(
      fetcher.calls.every((call) => !call.url.endsWith('/members')),
      'no direct-dispatch route may fire for any focused send',
    );
  } finally {
    fetcher.restore();
  }
});


test('focused send state gates: working queues, killed/stopped block with a return path, failed retries with the reason', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, SwarmMemberFocusView } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [focusedSwarmDetail()];
  const detail = store.swarms[0];
  const worker = detail.members.find((member) => member.name === 'worker-a');
  const propsFor = (member) => ({
    member,
    members: detail.members,
    swarmId: 'swarm_1',
    onBack() {},
  });
  const fetcher = stubFetch((url) => {
    if (url === '/agent-mesh/api/swarms/swarm_1/send') {
      return jsonResponse({ seq: 8, plannedWakes: [], skipped: [], warnings: [], breakers: [] });
    }
    if (url === '/agent-mesh/api/swarms') {
      return jsonResponse({ swarms: [detail], recovered: [] });
    }
    return jsonResponse({ ok: true });
  });
  const sendCalls = () =>
    fetcher.calls.filter((call) => call.url === '/agent-mesh/api/swarms/swarm_1/send');
  const feedbackText = (view) =>
    deepText(view.find((element) => element.props['data-role'] === 'member-focus-feedback'));
  const sendButton = (view) =>
    view.find((element) => element.props['data-role'] === 'member-focus-send');
  try {
    // working: sending is allowed and the feedback says it is queued behind the running turn.
    worker.state = 'working';
    worker.lastError = null;
    let view = renderComponent(SwarmMemberFocusView, propsFor(worker));
    assert.ok(feedbackText(view).includes('消息已入队，将在本轮结束后自动送达'), feedbackText(view));
    let input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    input.props.onChange({ target: { value: '本轮结束后看这个' } });
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    await sendButton(view).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(JSON.parse(sendCalls().at(-1).options.body), {
      body: '本轮结束后看这个',
      mentions: ['worker-a'],
    });
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    assert.ok(feedbackText(view).includes('消息已入队'), feedbackText(view));

    // killed: every draft is blocked with one-click way back; a body @name cannot route around it.
    worker.state = 'killed';
    view = renderComponent(SwarmMemberFocusView, propsFor(worker));
    assert.ok(feedbackText(view).includes('已被终止'), feedbackText(view));
    assert.ok(feedbackText(view).includes('返回协调者'), feedbackText(view));
    const returnButton = view.find(
      (element) => element.props['data-role'] === 'member-focus-return',
    );
    assert.ok(returnButton, 'a killed focus offers the return-to-coordinator action');
    let back = 0;
    const killedProps = { ...propsFor(worker), onBack: () => { back += 1; } };
    view = renderComponent(SwarmMemberFocusView, killedProps);
    input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    input.props.onChange({ target: { value: '还能发吗' } });
    view = rerenderComponent(SwarmMemberFocusView, killedProps);
    assert.equal(sendButton(view).props.disabled, true, 'a killed member cannot receive a send');
    view.find((element) => element.props['data-role'] === 'member-focus-return').props.onClick();
    assert.equal(back, 1, 'the blocked composer returns to the coordinator in one click');
    input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    input.props.onChange({ target: { value: '@worker-b 接替收尾' } });
    view = rerenderComponent(SwarmMemberFocusView, killedProps);
    assert.equal(
      sendButton(view).props.disabled,
      true,
      'a body @name stays a reference and cannot escape a killed focus',
    );

    // stopped: same hard block, distinct wording.
    worker.state = 'stopped';
    view = renderComponent(SwarmMemberFocusView, propsFor(worker));
    assert.ok(feedbackText(view).includes('已暂停'), feedbackText(view));
    assert.ok(feedbackText(view).includes('返回协调者'), feedbackText(view));

    // failed: keep the failure reason visible, but allow a retry that wakes the member again.
    worker.state = 'failed';
    worker.lastError = '断言失败：parser 崩溃';
    view = renderComponent(SwarmMemberFocusView, propsFor(worker));
    assert.ok(feedbackText(view).includes('断言失败：parser 崩溃'), feedbackText(view));
    assert.ok(feedbackText(view).includes('唤醒'), feedbackText(view));
    input = view.find((element) => element.props['data-role'] === 'member-focus-input');
    input.props.onChange({ target: { value: '重试解析器' } });
    view = rerenderComponent(SwarmMemberFocusView, propsFor(worker));
    assert.equal(sendButton(view).props.disabled, false, 'a failed member may be retried');
    await sendButton(view).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(JSON.parse(sendCalls().at(-1).options.body), {
      body: '重试解析器',
      mentions: ['worker-a'],
    });
  } finally {
    fetcher.restore();
  }
});


test('coordinator focus sends to the coordinator with one @Agent chip as slots, and body @ is only a reference', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [focusedSwarmDetail()];
  store.setSwarmDraft('dsh-1', {
    active: true,
    slots: [
      {
        id: 'slot-1',
        adapterId: 'qoder',
        name: '',
        model: '',
        reasoningEffort: '',
        permission: 'workspace_full',
        workspaceMode: 'worktree',
      },
    ],
  });
  assert.equal(store.focusedMemberName('dsh-1'), 'coordinator', 'no worker pin keeps the coordinator focus');
  const fetcher = stubFetch((url) => {
    if (url === '/agent-mesh/api/swarms/swarm_1/send') {
      return jsonResponse({ seq: 9, plannedWakes: [], skipped: [], warnings: [], breakers: [] });
    }
    if (url === '/agent-mesh/api/swarms') {
      return jsonResponse({ swarms: [store.swarms[0]], recovered: [] });
    }
    return jsonResponse({ ok: true });
  });
  try {
    const elements = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    const composer = elements.find(
      (element) => typeof element.type === 'function' && element.type.name === 'MeshComposer',
    );
    assert.ok(composer, 'coordinator focus keeps the shared main composer');
    composer.props.onSwarmSend('只把这一项交给 qoder');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const sends = fetcher.calls.filter(
      (call) => call.url === '/agent-mesh/api/swarms/swarm_1/send',
    );
    assert.equal(sends.length, 1);
    const body = JSON.parse(sends[0].options.body);
    assert.equal(body.fromConversation, true);
    assert.deepEqual(body.mentions, ['coordinator']);
    assert.equal(body.slots.length, 1, 'the lone @Agent chip travels as slots on the same board post');
    assert.equal(body.slots[0].adapterId, 'qoder');
    assert.equal(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/swarms/swarm_1/members'),
      false,
      'the lone chip must never become a spawnSwarmMember direct dispatch',
    );
    const transcript = [...store.messagesByPair.entries()].find(([key]) => key.startsWith('dsh-1:'));
    assert.ok(
      (transcript?.[1] || []).some(
        (message) => message.role === 'tool' && String(message.text).includes('消息已入队'),
      ),
      'a working coordinator reports the queued-after-turn feedback',
    );

    // A body @member stays a reference: the coordinator remains the recipient.
    composer.props.onSwarmSend('@worker-a 补充边界用例');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const referenced = JSON.parse(
      fetcher.calls.filter((call) => call.url === '/agent-mesh/api/swarms/swarm_1/send').at(-1)
        .options.body,
    );
    assert.deepEqual(referenced.mentions, ['coordinator']);
    assert.equal(referenced.body, '@worker-a 补充边界用例');
    assert.equal(referenced.slots.length, 1, 'coordinator focus still applies the slot preference');

    // @all is plain text too; it never broadcasts from the conversation composer.
    composer.props.onSwarmSend('@all 汇总阻塞项');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const broadcast = JSON.parse(
      fetcher.calls.filter((call) => call.url === '/agent-mesh/api/swarms/swarm_1/send').at(-1)
        .options.body,
    );
    assert.deepEqual(broadcast.mentions, ['coordinator']);
    assert.equal(broadcast.body, '@all 汇总阻塞项');
    assert.equal(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/swarms/swarm_1/members'),
      false,
      'the lone chip must never become a spawnSwarmMember direct dispatch',
    );
  } finally {
    fetcher.restore();
  }
});

test('member focus falls back to the coordinator on a vanished member, another DSH session, or a closed swarm', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation } = moduleExports.__testables;
  seedStore(store);
  // Bind the DSH session to the coordinator's session, so the swarm stays resolvable after a worker vanishes.
  store.boundSessionByPair.set('dsh-1:qoder', 'acp-2');
  const fetcher = stubFetch(() => jsonResponse({ session: { recentEvents: [] } }));
  try {
    assert.equal(store.focusSwarmMember('dsh-1', 'worker-a'), true);
    assert.equal(store.focusedMemberName('dsh-1'), 'worker-a');

    // 1. The focused member disappears from the swarm: the pin is pruned, the view falls back.
    store.swarms = [
      {
        ...store.swarms[0],
        members: store.swarms[0].members.filter((member) => member.name !== 'worker-a'),
      },
    ];
    assert.equal(store.pruneSwarmFocus(), true);
    assert.equal(store.memberFocusBySession.size, 0);
    assert.equal(store.focusedMemberName('dsh-1'), 'coordinator');
    assert.equal(
      renderTree(MeshConversation, { sessionId: 'dsh-1' }).some(
        (element) => element.props['data-role'] === 'member-focus-bar',
      ),
      false,
    );

    // 2. Focus is per DSH session, so another session keeps its own default (coordinator).
    store.swarms = [swarmDetail()];
    assert.equal(store.focusSwarmMember('dsh-1', 'worker-b'), true);
    assert.equal(store.focusedMemberName('dsh-1'), 'worker-b');
    assert.equal(store.focusedMemberName('dsh-2'), '');
    assert.equal(
      renderTree(MeshConversation, { sessionId: 'dsh-2' }).some(
        (element) => element.props['data-role'] === 'member-focus-bar',
      ),
      false,
    );

    // 3. A pin left over from another swarm never leaks into the new swarm.
    store.memberFocusBySession.set('dsh-1', { swarmId: 'swarm_other', memberName: 'worker-b' });
    assert.equal(store.focusedMemberName('dsh-1'), 'coordinator');

    // 4. Closing the swarm releases the pin and the takeover returns to the coordinator.
    store.focusSwarmMember('dsh-1', 'worker-b');
    store.applySwarmEvent({ type: 'swarm_shutdown', swarmId: 'swarm_1' });
    assert.equal(store.swarms.length, 0);
    assert.equal(store.memberFocusBySession.size, 0);
    assert.equal(store.focusedMemberName('dsh-1'), '');
    assert.equal(
      renderTree(MeshConversation, { sessionId: 'dsh-1' }).some(
        (element) => element.props['data-role'] === 'member-focus-bar',
      ),
      false,
    );
    assert.equal(store.bindings['dsh-1'].acpSessionId, 'acp-1', 'falling back never clears the saved binding');
    assert.equal(fetcher.calls.some((call) => call.url.includes('/bindings')), false);
  } finally {
    fetcher.restore();
  }
});


test('system prompt wrappers fold into compact cards and expand to the untouched original text', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, TranscriptView, SystemWrapperCard, splitSystemWrappers, summarizeSystemWrapper } =
    moduleExports.__testables;

  const rawProtocol = [
    '<swarm_protocol role="worker" name="worker-a">',
    'You are a member of an Agent Mesh swarm.',
    'Never call wait_agent.',
    '</swarm_protocol>',
  ].join('\n');
  const rawCharter = '\u003cswarm_charter\u003e\nShared contract / boundaries:\nkeep edits scoped.\n\u003c/swarm_charter\u003e';
  const rawDelta = [
    '\u003cswarm_board_delta from_seq="1" to_seq="3"\u003e',
    'The messages below were posted since your last turn.',
    '#2 · coordinator · directive · worker-a',
    '继续实现 parser',
    '\u003c/swarm_board_delta\u003e',
  ].join('\n');
  const rawHandoff = [
    '\u003crollover_handoff member="worker-a" branch="mesh/worker-a"\u003e',
    'Your ACP session was rotated to a fresh context window.',
    '\u003c/rollover_handoff\u003e',
  ].join('\n');

  const segments = splitSystemWrappers(
    '前言\n\n' + rawProtocol + '\n\n中间说明\n\n' + rawCharter + '\n\n' + rawDelta + '\n\n' + rawHandoff + '\n\n最终结论',
  );
  assert.deepEqual(
    segments.map((segment) => segment.kind),
    ['text', 'wrapper', 'text', 'wrapper', 'wrapper', 'wrapper', 'text'],
    'every closed wrapper becomes its own segment, surrounding prose stays visible',
  );
  assert.equal(segments[1].tag, 'swarm_protocol');
  assert.equal(segments[1].raw, rawProtocol, 'the raw wrapper is preserved byte for byte');
  assert.equal(segments[1].body.includes('\u003cswarm_protocol'), false);
  assert.equal(
    summarizeSystemWrapper('swarm_board_delta', ' from_seq="1" to_seq="3"', '#1 a\n#2 b'),
    '看板增量 #1-#3 · 2 行',
  );
  assert.equal(
    summarizeSystemWrapper('swarm_protocol', ' role="worker" name="worker-a"', 'x'),
    '协作协议 · worker-a · 1 行',
  );
  assert.deepEqual(
    splitSystemWrappers('\u003cswarm_protocol role="worker"\u003estill streaming'),
    [{ kind: 'text', text: '\u003cswarm_protocol role="worker"\u003estill streaming' }],
    'an unclosed wrapper stays plain text instead of swallowing the rest of the answer',
  );

  const messages = [
    { id: 'u-wrap', role: 'user', text: '把任务做完\n\n' + rawProtocol },
    {
      id: 'a-wrap',
      role: 'assistant',
      text:
        rawCharter +
        '\n\n中间说明\n\n' +
        rawDelta +
        '\n\n' +
        rawHandoff +
        '\n\n最终结论：已完成',
    },
  ];
  const before = JSON.stringify(messages);
  const fetcher = stubFetch(() => {
    throw new Error('folding system wrappers must stay a pure render');
  });
  const notifications = [];
  const originalNotify = store.notify;
  store.notify = () => {
    notifications.push(1);
  };
  try {
    const tree = renderTree(TranscriptView, { messages, adapterId: 'qoder' });
    const cards = tree.filter((element) => element.props.className === 'am-sys-wrap');
    assert.equal(cards.length, 4, 'each injected wrapper folds into one compact card');
    assert.deepEqual(cards.map((card) => card.props['data-open']), ['false', 'false', 'false', 'false']);
    assert.equal(
      tree.filter((element) => element.props.className === 'am-sys-wrap-raw').length,
      0,
      'a folded wrapper must not mount its raw text at all',
    );
    const painted = tree.map(deepText).join('');
    assert.ok(painted.includes('最终结论：已完成'), 'the human answer stays readable');
    assert.ok(painted.includes('中间说明'), 'prose around the wrappers stays visible');
    assert.equal(painted.includes('You are a member of an Agent Mesh swarm.'), false);
    assert.equal(painted.includes('Shared contract / boundaries:'), false);
    assert.ok(painted.includes('系统注入 · 协作协议'));
    assert.ok(painted.includes('看板增量'));
    const userBubble = tree.find((element) => element.props.className === 'am-msg user');
    assert.ok(userBubble, 'the injected prompt stays in the transcript');
    assert.ok(
      userBubble.children.some((child) => child && child.props && child.props.tag === 'swarm_protocol'),
      'the injected wrapper stays inside the prompt bubble as a folded card',
    );
    assert.equal(JSON.stringify(messages), before, 'rendering never rewrites the message data');
    assert.equal(fetcher.calls.length, 0);
    assert.equal(notifications.length, 0);

    createdElements.length = 0;
    hookIndex = 0;
    hookState.length = 0;
    SystemWrapperCard({
      tag: 'swarm_protocol',
      attrs: ' role="worker" name="worker-a"',
      body: 'You are a member of an Agent Mesh swarm.',
      raw: rawProtocol,
    });
    assert.equal(
      findElement(createdElements, (element) => element.props.className === 'am-sys-wrap')
        .props['data-open'],
      'false',
      'a wrapper card starts folded',
    );
    const toggle = findElement(
      createdElements,
      (element) => element.props.className === 'am-sys-wrap-toggle',
    );
    assert.equal(toggle.props['aria-expanded'], 'false');
    toggle.props.onClick();
    createdElements.length = 0;
    hookIndex = 0;
    SystemWrapperCard({
      tag: 'swarm_protocol',
      attrs: ' role="worker" name="worker-a"',
      body: 'You are a member of an Agent Mesh swarm.',
      raw: rawProtocol,
    });
    assert.equal(
      findElement(createdElements, (element) => element.props.className === 'am-sys-wrap')
        .props['data-open'],
      'true',
    );
    const expandedRaw = findElement(
      createdElements,
      (element) => element.props.className === 'am-sys-wrap-raw',
    );
    assert.ok(expandedRaw, 'expanding mounts the original wrapper text');
    assert.equal(textOf(expandedRaw), rawProtocol, 'expansion shows the untouched original, tags included');
    assert.equal(fetcher.calls.length, 0, 'expanding never touches the backend');
    assert.equal(notifications.length, 0, 'expanding never touches the store');
  } finally {
    store.notify = originalNotify;
    fetcher.restore();
  }

  const css = extractCssTemplate(readFileSync(path.join(uiDir, 'client.js'), 'utf8'));
  assert.match(ruleBody(css, '.am-sys-wrap'), /border:0\.5px dashed/);
  assert.match(ruleBody(css, '.am-sys-wrap-toggle'), /cursor:pointer/);
  assert.match(ruleBody(css, '.am-sys-wrap-raw'), /overflow:auto/);
  assert.match(ruleBody(css, '.am-focus-bar'), /--am-accent-tint/);
  assert.match(ruleBody(css, '.am-composer'), /border-radius:28px/);
  assert.match(ruleBody(css, '.am-focus-input:disabled'), /cursor:not-allowed/);
});


test('the work graph lists interrupted swarms, mounts one only on click and offers 继续 per parked node', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, RightPaneSwarm } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [];
  store.rightSwarmId = null;

  const recoveredView = {
    swarmId: 'swarm_0123456789abcdef',
    projectId: 'D:/repo',
    title: '恢复演示',
    goal: '恢复崩溃前的 parser 协同',
    status: 'active',
    displayStatus: 'interrupted',
    boardHeadSeq: 7,
    memberCount: 3,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:10:00.000Z',
    filePath: 'C:/swarms/swarm_0123456789abcdef.json',
  };
  store.recovered = [recoveredView];

  const recoveredElements = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
  const recoveredPanel = findElement(
    recoveredElements,
    (element) => element.props['data-role'] === 'recovered-swarms',
  );
  assert.ok(recoveredPanel, 'the workspace must list interrupted swarms from the read-only scan');
  assert.ok(
    recoveredElements.some(
      (element) =>
        element.props.className === 'am-topo-label' && textOf(element) === '中断的协同 1',
    ),
    'the panel must count the interrupted swarms',
  );
  assert.ok(
    recoveredElements.some(
      (element) =>
        element.props.className === 'am-proposal-brief' &&
        textOf(element).includes('恢复崩溃前的 parser 协同'),
    ),
    'the row must show the goal',
  );
  assert.ok(
    recoveredElements.some(
      (element) => element.props.className === 'am-dim' && textOf(element).includes('3 成员'),
    ),
    'the row must show the member count',
  );
  assert.ok(
    recoveredElements.some(
      (element) =>
        element.props.className === 'am-row-hint' &&
        textOf(element).includes('2026-12-11T00:10:00.000Z'),
    ),
    'the row must show updatedAt',
  );
  const resumeButton = findElement(
    recoveredElements,
    (element) => element.type === 'button' && element.props['data-action'] === 'resume-recovered',
  );
  assert.ok(resumeButton, 'every interrupted swarm needs a 恢复到工作图 button');
  assert.equal(textOf(resumeButton), '恢复到工作图');

  const mountedDetail = swarmDetail();
  mountedDetail.swarm.id = recoveredView.swarmId;
  mountedDetail.coordinatorSessionId = '';
  mountedDetail.coldResume = {
    resumedAt: '2026-12-11T00:20:00.000Z',
    archivedSessions: 2,
  };
  mountedDetail.worktreeHealth = {
    'worker-a': { state: 'missing', message: 'worktree directory D:/wt-worker-a no longer exists' },
  };
  // A cold-resumed node has no live session and is parked in waiting.
  mountedDetail.memberPhases = { 'worker-a': 'parked' };
  mountedDetail.members[1] = {
    ...mountedDetail.members[1],
    brief: 'already delivered before interruption',
    sessionId: null,
    state: 'waiting',
  };

  const fetcher = stubFetch((url) => {
    if (url === '/agent-mesh/api/swarms') {
      return jsonResponse({ swarms: [mountedDetail], recovered: [] });
    }
    if (url.endsWith('/members/worker-a/resume')) {
      const started = { ...mountedDetail.members[1], sessionId: 'acp-resumed', state: 'queued' };
      mountedDetail.members[1] = started;
      return jsonResponse({
        swarmId: recoveredView.swarmId,
        member: started,
        sessionId: 'acp-resumed',
        worktreePath: 'D:/wt-worker-a',
        branch: 'agent-mesh/worker-a',
      });
    }
    if (url.endsWith('/resume')) return jsonResponse(mountedDetail);
    return jsonResponse({});
  });
  try {
    resumeButton.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const mountCall = fetcher.calls.find(
      (call) => call.url === `/agent-mesh/api/swarms/recovered/${recoveredView.swarmId}/resume`,
    );
    assert.ok(mountCall, '恢复到工作图 must call the explicit cold-resume endpoint');
    assert.equal(mountCall.options.method, 'POST');
    assert.deepEqual(store.recovered, [], 'a mounted swarm leaves the interrupted list');
    assert.ok(
      store.swarms.some((entry) => entry.swarm.id === recoveredView.swarmId),
      'the mounted detail enters the live swarm list',
    );
    assert.equal(store.rightSwarmId, recoveredView.swarmId, 'the pane switches to the mounted graph');
    assert.equal(store.rightSwarmTab, 'graph');

    const graphElements = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    assert.ok(graphElements.some((el) => textOf(el) === '等待恢复'));
    const healthRows = findElement(
      graphElements,
      (element) => element.props['data-role'] === 'worktree-health',
    );
    assert.ok(healthRows, 'a missing worktree must render an explicit warning row');
    const healthText = healthRows.children.map((child) => textOf(child)).join(' ');
    assert.ok(healthText.includes('@worker-a'), healthText);
    assert.ok(healthText.includes('缺失'), healthText);
    // Product decision (2026-12-18): the cold-resume banner was removed; the parked state shows
    // on each node ("waiting", the continue button) instead of as a standing notice.
    assert.ok(
      !graphElements.some((element) => element.props['data-role'] === 'cold-resume'),
      'the graph no longer carries a cold-resume banner',
    );

    const continueButton = findElement(
      graphElements,
      (element) =>
        element.type === 'button' && element.props['data-action'] === 'resume-cold-member',
    );
    assert.ok(continueButton, 'a parked recovered node must offer 继续');
    assert.equal(textOf(continueButton), '继续');
    continueButton.props.onClick({ stopPropagation() {} });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const memberCall = fetcher.calls.find(
      (call) =>
        call.url ===
        `/agent-mesh/api/swarms/${recoveredView.swarmId}/members/worker-a/resume`,
    );
    assert.ok(memberCall, '继续 must call the lazy member resume endpoint');
    assert.equal(memberCall.options.method, 'POST');
    assert.equal(
      store.swarms[0].members.find((member) => member.name === 'worker-a').sessionId,
      'acp-resumed',
      'the started session is patched back into the roster',
    );
  } finally {
    fetcher.restore();
  }
});


test('the work graph pauses members over HTTP, prefills + 子节点 and reuses one workbench at both scales', async () => {
  const moduleExports = loadClientModule();
  const panels = [];
  const ctx = createFakeCtx({
    ...SESSION_SERVICES,
    layout: { selectPanel: (panel) => panels.push(panel) },
  });
  moduleExports.apply(ctx);
  const {
    store,
    RightPaneSwarm,
    SwarmSection,
    SwarmWorkbench,
    SwarmMembersTab,
    buildSpawnPayload,
  } = moduleExports.__testables;
  seedStore(store);
  const detail = pausableDetail();
  // One pausable working node, one depth-2 child and the coordinator: enough to disambiguate.
  detail.members = detail.members.filter((member) => member.name !== 'worker-b');
  store.swarms = [detail];
  store.rightSwarmId = detail.swarm.id;
  store.rightInspectMember = 'worker-a';
  store.rightSwarmTab = 'members';

  const fetcher = stubFetch((url, options = {}) => {
    if (url.endsWith('/members/worker-a/pause')) {
      return jsonResponse({
        swarmId: detail.swarm.id,
        member: { ...detail.members[1], state: 'stopped' },
        cancelledTurn: true,
        wakeScheduled: false,
      });
    }
    if (url.endsWith('/members/worker-a/resume')) {
      return jsonResponse({
        swarmId: detail.swarm.id,
        member: { ...detail.members[1], state: 'waiting' },
        cancelledTurn: false,
        wakeScheduled: true,
      });
    }
    if (url.endsWith('/diff')) {
      return jsonResponse({ branch: 'agent-mesh/worker-a', diffText: '+const x = 1;' });
    }
    if (url.endsWith('/merge') && options.method === 'POST') {
      return jsonResponse({ ok: true, merged: false, targetBranch: 'main' });
    }
    return jsonResponse({});
  });
  try {
    // 1. 暂停/继续 drive the real HTTP routes and patch the roster in place.
    const pauseTree = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const pauseBtn = findElement(
      pauseTree,
      (el) => el.type === 'button' && el.props['data-role'] === 'pause',
    );
    assert.ok(pauseBtn, 'the dock work graph must expose 暂停 on the active node card');
    pauseBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(
      fetcher.calls.some((call) => call.url.endsWith('/members/worker-a/pause')),
      '暂停 must POST the member pause route',
    );
    assert.equal(
      store.swarms[0].members.find((member) => member.name === 'worker-a').state,
      'stopped',
      'the pause response patches the roster without refetching the swarm',
    );

    const resumeTree = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const resumeBtn = findElement(
      resumeTree,
      (el) => el.type === 'button' && el.props['data-role'] === 'resume',
    );
    assert.ok(resumeBtn, 'a stopped node must render 继续');
    resumeBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(fetcher.calls.some((call) => call.url.endsWith('/members/worker-a/resume')));
    assert.equal(
      store.swarms[0].members.find((member) => member.name === 'worker-a').state,
      'waiting',
    );

    // 2. The green gate shortcut reads the diff and runs a dry-run merge only.
    const gateTree = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const diffMerge = findElement(
      gateTree,
      (el) => el.type === 'button' && el.props['data-role'] === 'diff-merge',
    );
    assert.ok(diffMerge, 'a passed gate with unmerged work must expose Diff & 合并');
    diffMerge.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(fetcher.calls.some((call) => call.url.endsWith('/sessions/acp-1/diff')));
    const mergeCall = fetcher.calls.find(
      (call) => call.url.endsWith('/sessions/acp-1/merge') && call.options.method === 'POST',
    );
    assert.ok(mergeCall, 'the shortcut must run the merge precheck');
    assert.equal(
      JSON.parse(mergeCall.options.body).dryRun,
      true,
      'the destructive merge keeps its conservative default: precheck only',
    );

    // 3. "+ 子节点" opens the inline quick-add drawer directly on the work graph without leaving the tree.
    const addChildTree = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const addChild = findElement(
      addChildTree,
      (el) => el.type === 'button' && el.props['data-role'] === 'add-child',
    );
    assert.ok(addChild, 'the active node card must offer + 子节点');
    addChild.props.onClick();
    assert.equal(store.rightSwarmTab, 'graph', 'the child prefill stays on the work graph');

    const parentValues = [];
    const spawnCalls = [];
    const memberForm = renderTree(SwarmMembersTab, {
      s: store,
      swarm: detail.swarm,
      detail,
      proposals: {
        autonomyMode: 'autonomous',
        setAutonomyMode() {},
        pending: '',
        feedback: '',
        setFeedback() {},
        proposedMembers: [],
        parkedMembers: [],
        proposalAdapters: [],
        approve() {},
        discard() {},
        startParked() {},
        updateProposal() {},
        deleteProposal() {},
      },
      orderedMembers: detail.members,
      inspectedMember: detail.members[1],
      tab: 'members',
      pending: '',
      selectVersion() {},
      run: async () => {},
      inspectMember() {},
      openMemberBoard() {},
      openMemberDiff() {},
      addOpen: true,
      setAddOpen() {},
      setNewAdapterId() {},
      newName: '',
      setNewName() {},
      newModel: '',
      setNewModel() {},
      newEffort: '',
      setNewEffort() {},
      newPerm: 'workspace_full',
      setNewPerm() {},
      newWs: 'worktree',
      setNewWs() {},
      newBrief: 'child work',
      setNewBrief() {},
      newParent: 'worker-a',
      setNewParent: (next) => parentValues.push(next),
      readyAdapters: ADAPTERS.filter((adapter) => adapter.found),
      effectiveAddAdapterId: 'qoder',
      addCaps: { models: null, efforts: null },
      spawnNewMember: () => spawnCalls.push('spawn'),
      diffState: { member: '', text: '' },
      setDiffState() {},
    });
    const parentSelect = findElement(
      memberForm,
      (el) => el.type === 'select' && el.props['data-role'] === 'spawn-parent',
    );
    assert.ok(parentSelect, 'the dispatch form must expose the parent node');
    assert.equal(parentSelect.props.value, 'worker-a', '+ 子节点 prefills the parent node');
    assert.deepEqual(
      parentSelect.children
        .filter((el) => el.type === 'option')
        .map((el) => el.props.value),
      ['coordinator', 'worker-a'],
      'only nodes below the depth ceiling can be parents',
    );
    const dispatch = findElement(memberForm, (el) => el.type === 'button' && textOf(el) === '立即派发');
    assert.ok(dispatch);
    dispatch.props.onClick();
    assert.deepEqual(spawnCalls, ['spawn']);
    assert.equal(
      buildSpawnPayload({
        adapterId: 'qoder',
        brief: 'child work',
        parent: 'worker-a',
        permission: 'workspace_full',
        workspaceMode: 'worktree',
      }).spawnedBy,
      'worker-a',
      'the dispatch body must carry the prefilled parent',
    );
    assert.equal(
      buildSpawnPayload({
        adapterId: 'qoder',
        brief: 'top level work',
        parent: '',
        permission: 'workspace_full',
        workspaceMode: 'worktree',
      }).spawnedBy,
      'coordinator',
      'an empty parent falls back to the coordinator',
    );

    // 4. Both scales mount the *same* workbench and share the selected node.
    store.rightSwarmTab = 'graph';
    store.rightInspectMember = 'worker-a';
    const dockTree = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const fullTree = renderTree(SwarmSection, {});
    assert.ok(
      dockTree.some((el) => el.type === SwarmWorkbench),
      'the right dock must host the shared workbench',
    );
    assert.ok(
      fullTree.some((el) => el.type === SwarmWorkbench),
      'the full-canvas page must host the same workbench, not a second shell',
    );
    assert.equal(
      dockTree.filter((el) => el.type === 'svg' && String(el.props.className || '').includes('am-topo')).length,
      1,
      'the dock renders exactly one topology edge layer',
    );
    assert.equal(
      fullTree.filter((el) => el.type === 'svg' && String(el.props.className || '').includes('am-topo')).length,
      1,
      'the full page renders exactly one topology edge layer',
    );
    assert.ok(
      fullTree.some((el) => el.props['data-role'] === 'dual-pane-workbench'),
      'the full page renders a dual-pane layout keeping the graph and side inspector visible together',
    );
    const selectedNodeName = (tree) => {
      const node = tree.find(
        (el) =>
          el.props.className === 'am-topo-node' &&
          el.props['data-selected'] === 'true',
      );
      if (!node) return null;
      return String(node.props.title || '') || deepText(node);
    };
    assert.match(String(selectedNodeName(dockTree)), /@worker-a/, 'the dock marks the selected node');
    assert.match(String(selectedNodeName(fullTree)), /@worker-a/, 'the full page marks the same node');

    store.rightInspectMember = 'coordinator';
    const dockTree2 = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
    const fullTree2 = renderTree(SwarmSection, {});
    assert.match(String(selectedNodeName(dockTree2)), /@coordinator/);
    assert.match(String(selectedNodeName(fullTree2)), /@coordinator/);

    // 5. 放大 asks the host for the full-canvas page; the full page has no 放大 button of its own.
    assert.ok(
      dockTree2.some((el) => el.props['data-role'] === 'expand'),
      'the dock must offer 放大',
    );
    assert.equal(
      fullTree2.some((el) => el.props['data-role'] === 'expand'),
      false,
      'the full page must not recurse into another 放大',
    );
    findElement(dockTree2, (el) => el.props['data-role'] === 'expand').props.onClick();
    assert.deepEqual(panels, ['agent-mesh'], '放大 opens the registered full-canvas page');
  } finally {
    fetcher.restore();
  }
});

test('mixed-initiative UX polish: composer autonomy toggle, ghost-card click-to-edit, inline quick-add child, and two-step safe merge', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, SwarmComposerBar, MeshConversation, SwarmGraphTab } = moduleExports.__testables;
  seedStore(store);

  // 1. Primary chat composer bar renders a single slim toggle (派发需审批 <-> 自动派发) without redundant text/buttons.
  store.swarms = [];
  store.setSwarmDraft('dsh-1', { active: true });
  const barEls = renderTree(SwarmComposerBar, {
    sessionId: 'dsh-1',
    activeSwarm: null,
    draftState: store.getSwarmDraft('dsh-1'),
    editingSlotId: null,
    onEditSlot() {},
    onAddAgent() {},
  });
  const autonomyBtn = findElement(
    barEls,
    (el) => el.type === 'button' && el.props['data-role'] === 'draft-autonomy',
  );
  assert.ok(autonomyBtn, 'SwarmComposerBar must expose the single autonomy toggle button');
  assert.equal(autonomyBtn.props['data-mode'], 'supervised', 'chat quick-start defaults to supervised');
  assert.ok(deepText(autonomyBtn).includes('派发需审批'));
  const barText = barEls.map(deepText).join('');
  assert.equal(barText.includes('权限上限'), false, 'redundant permission ceiling button is removed');
  assert.equal(barText.includes('退出协同'), false, 'redundant exit button is removed');
  assert.equal(barText.includes('Swarm 协同模式'), false, 'verbose intro text is removed');
  autonomyBtn.props.onClick();
  assert.equal(store.getSwarmDraft('dsh-1').autonomyMode, 'autonomous');

  const convEls = renderComponent(MeshConversation, { sessionId: 'dsh-1' });
  const composer = findElement(
    convEls,
    (el) => typeof el.type === 'function' && typeof el.props?.onSwarmSend === 'function',
  );
  const startCalls = [];
  const fetcher = stubFetch((url, options = {}) => {
    if (url === '/agent-mesh/api/swarms' && options.method === 'POST') {
      startCalls.push(JSON.parse(options.body));
      return jsonResponse({ ...swarmDetail(), coordinatorSessionId: 'acp-1' });
    }
    return jsonResponse({ ok: true });
  });
  try {
    await composer.props.onSwarmSend('先出方案再执行');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(startCalls.length, 1);
    assert.equal(
      startCalls[0].autonomyMode,
      'autonomous',
      'MeshConversation must forward the toggled autonomyMode from SwarmComposerBar',
    );
  } finally {
    fetcher.restore();
  }

  // 2. Clicking a proposed ghost card on the work graph selects it for inline edit without switching tabs.
  const detail = swarmDetail();
  const ghost = {
    ...detail.members[1],
    name: 'ghost-ui',
    memberId: 'm-ghost',
    state: 'proposed',
    sessionId: null,
    worktreePath: null,
    branch: null,
    brief: '重构面板布局',
  };
  detail.members.push(ghost);
  const events = [];
  const graphEls = renderTree(SwarmGraphTab, {
    swarm: detail.swarm,
    detail,
    proposals: {
      autonomyMode: 'supervised',
      setAutonomyMode() {},
      pending: '',
      feedback: '',
      setFeedback() {},
      proposedMembers: [ghost],
      parkedMembers: [],
      proposalAdapters: ADAPTERS,
      approve() {},
      discard() {},
      startParked() {},
      updateProposal() {},
      deleteProposal() {},
    },
    orderedMembers: detail.members,
    inspectedMember: detail.members[0],
    editingProposalName: null,
    onEditProposal: (name) => events.push(['editProposal', name]),
    quickAdd: {
      open: true,
      parent: 'worker-a',
      adapterId: 'qoder',
      name: '',
      model: '',
      effort: '',
      permission: 'workspace_full',
      workspaceMode: 'worktree',
      brief: '实现测试',
      readyAdapters: ADAPTERS.filter((a) => a.found),
      caps: { models: null, efforts: null },
      pending: '',
      setAdapterId() {},
      setName() {},
      setModel() {},
      setEffort() {},
      setPermission() {},
      setWorkspaceMode() {},
      setBrief() {},
      onSubmit: () => events.push(['submitQuickChild']),
      onClose: () => events.push(['closeQuickChild']),
    },
    onConfirmMerge: (member, sid) => events.push(['confirmMerge', member, sid]),
    goalExpanded: false,
    setGoalExpanded() {},
    diffState: {
      member: 'worker-a',
      sessionId: 'acp-1',
      text: '+export const ok = true;',
      precheckOk: true,
      precheckVerdict: '预检通过：可干净合并回 main',
      merged: false,
    },
    setDiffState() {},
    inspectMember: (name, tab) => events.push(['inspect', name, tab]),
  });

  const ghostCard = graphNode(graphEls, 'ghost-ui');
  assert.ok(ghostCard, 'ghost card renders directly on the graph');
  ghostCard.props.onClick();
  assert.deepEqual(events.shift(), ['editProposal', 'ghost-ui']);

  // 3. Inline quick-add child drawer renders right on the graph and submits.
  const quickAddDrawer = findElement(graphEls, (el) => el.props['data-role'] === 'quick-add-child');
  assert.ok(quickAddDrawer, 'quick-add child drawer renders directly on the work graph');
  const submitChildBtn = findElement(
    graphEls,
    (el) => el.type === 'button' && el.props['data-action'] === 'submit-quick-child',
  );
  submitChildBtn.props.onClick();
  assert.deepEqual(events.shift(), ['submitQuickChild']);

  // 4. Diff drawer keeps merge behind explicit confirmation: request-merge first, never auto-merging.
  const reqMergeBtn = findElement(
    graphEls,
    (el) => el.type === 'button' && el.props['data-action'] === 'request-merge',
  );
  assert.ok(reqMergeBtn, 'a clean precheck surfaces the two-step merge confirmation button');
  assert.equal(
    graphEls.some((el) => el.type === 'button' && el.props['data-action'] === 'execute-merge'),
    false,
    'execute-merge must stay hidden until the operator clicks 确认合并回主分支',
  );
});

test('swarm history remains available without live sessions; explicit hibernate releases the live row', async () => {
  const { store, SwarmWorkbench } = loadClientModule().__testables;
  seedStore(store);
  const calls = [];
  store.swarmAction = async (id, route) => { calls.push([id, route]); return {}; };
  store.swarms[0].swarm.projectId = 'D:/协同 A';
  const props = { variant: 'full' };
  const root = renderComponent(SwarmWorkbench, props);
  root.find(e => e.props['data-action'] === 'hibernate-swarm').props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [['swarm_1', '/hibernate']]);
  assert.equal(store.swarms.length, 0);
  assert.ok(rerenderComponent(SwarmWorkbench, props).some(e => e.props.projectId === 'D:/协同 A'));
  store.sessions = [];
  for (const variant of ['full', 'dock']) {
    const empty = renderComponent(SwarmWorkbench, { variant });
    assert.ok(empty.some(e => e.props['data-action'] === 'swarm-history'));
    assert.ok(!empty.some(e => e.props['data-action'] === 'hibernate-swarm'));
  }
});

test('history pages start on every project, filter by the caller project, stay read only and fetch a version only after member selection', async (t) => {
  let capture = false;
  let lastUrl;
  let cleanup;
  const { store, SwarmWorkbench } = loadClientModule({
    useEffect: (effect, deps) => {
      if (!capture || lastUrl === deps[0]) return;
      cleanup?.();
      lastUrl = deps[0];
      cleanup = effect();
    },
  }).__testables;
  seedStore(store);
  const projectId = 'D:/协同 & A';
  store.swarms[0].swarm.projectId = projectId;
  const props = { variant: 'dock' };
  const root = renderComponent(SwarmWorkbench, props);
  root.find(e => e.props['data-action'] === 'swarm-history').props.onClick();
  const list = rerenderComponent(SwarmWorkbench, props).find(e => e.props.projectId === projectId);
  assert.ok(list);
  const calls = [];
  const resumes = [];
  const row = { swarmId: 'swarm_old', projectId, title: '旧任务', displayStatus: 'closed' };
  const snapshot = { swarm: { id: row.swarmId, ...row }, members: [
    { name: 'worker', adapterId: 'cli', sessionHistory: [{ version: 1 }], activeVersion: 2 },
  ] };
  const detail = { snapshot, displayStatus: 'closed', hasMore: true, messages: [{ seq: 42, body: '旧留言' }] };
  const transcript = { items: [{ role: 'user', text: '旧对话' }], nextBefore: 'opaque+/=', partial: true };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new URL(url, 'http://localhost');
    calls.push({ request, method: options.method || 'GET', signal: options.signal });
    const data = request.pathname.endsWith('/transcript') ? transcript
      : request.pathname.endsWith('/swarms/history') ? { items: [row], total: 11 } : detail;
    return { ok: true, json: async () => data };
  });
  capture = true;
  t.after(() => cleanup?.());
  const page = async (node, render = renderComponent) => {
    render(node.type, node.props);
    await new Promise(resolve => setImmediate(resolve));
    return rerenderComponent(node.type, node.props);
  };
  const param = key => calls.at(-1).request.searchParams.get(key);
  const click = (els, text) => els.find(e => textOf(e) === text).props.onClick();
  let els = await page(list);
  // Product decision (2026-12-18): history opens on every project; the caller's project is a filter.
  assert.equal(param('projectId'), null);
  assert.equal(calls.length, 1);
  click(els, '当前项目');
  els = await page(list, rerenderComponent);
  assert.equal(param('projectId'), projectId);
  assert.equal(calls.length, 2);
  click(els, '下一页');
  els = await page(list, rerenderComponent);
  assert.equal(param('offset'), '10');
  assert.equal(calls[0].signal.aborted, true);
  click(els, '查看记录');
  const board = rerenderComponent(list.type, list.props).find(e => e.props.swarmId === row.swarmId);
  board.props.onResume = id => resumes.push(id);
  els = await page(board);
  assert.ok(els.some(e => textOf(e) === '旧留言'));
  assert.ok(!els.some(e => e.props['data-action'] === 'resume-history' || e.type === 'textarea'));
  assert.equal(calls.length, 4);
  click(els, '更早留言');
  els = await page(board, rerenderComponent);
  assert.equal(param('beforeSeq'), '42');
  els.find(e => e.type === 'select').props.onChange({ target: { value: 'worker' } });
  els = rerenderComponent(board.type, board.props);
  assert.equal(els.find(e => e.props.name === 'worker').props.version, 2);
  els.find(e => e.props['aria-label'] === '对话版本').props.onChange({ target: { value: '1' } });
  const chat = rerenderComponent(board.type, board.props).find(e => e.props.name === 'worker');
  els = await page(chat);
  assert.equal(param('member'), 'worker');
  assert.equal(param('version'), '1');
  assert.ok(els.some(e => textOf(e) === '旧对话'));
  assert.ok(els.some(e => textOf(e).includes('归档不完整')));
  click(els, '更早对话');
  await page(chat, rerenderComponent);
  assert.equal(param('before'), transcript.nextBefore);
  detail.displayStatus = 'sleeping';
  els = await page(board);
  assert.ok(calls.every(c => c.method === 'GET' && c.request.pathname.includes('/history')));
  assert.deepEqual(resumes, []);
  els.find(e => e.props['data-action'] === 'resume-history').props.onClick();
  assert.deepEqual(resumes, [row.swarmId]);
});

test('the right dock follows each DSH conversation swarm and isolates manual picks per conversation', () => {
  const moduleExports = loadClientModule();
  const { store, RightPaneSwarm, SwarmWorkbench } = moduleExports.__testables;
  seedStore(store);

  const makeSwarm = (id, conversationId, label) => {
    const detail = swarmDetail();
    detail.swarm.id = id;
    detail.conversationId = conversationId;
    detail.swarm.title = `协同 ${label}`;
    detail.swarm.goal = `协同目标 ${label}`;
    detail.swarm.objective.originalGoal = detail.swarm.goal;
    detail.coordinatorSessionId = '';
    detail.members[0].sessionId = '';
    return detail;
  };
  const swarmA = makeSwarm('swarm_a', 'dsh-A', '甲');
  const swarmB = makeSwarm('swarm_b', 'dsh-B', '乙');
  store.bindings = {};
  store.targetBySession.clear();
  store.boundSessionByPair.clear();
  store.swarms = [swarmA, swarmB];
  store.rightSwarmBySession.clear();
  store.rightSwarmOwnerSessionId = null;
  store.rightSwarmId = null;
  store.rightSwarmTab = 'graph';
  store.rightInspectMember = null;

  const goalFor = (sessionId) =>
    renderTree(RightPaneSwarm, { sessionId })
      .filter((element) => element.props.className === 'am-topo-goal-text')
      .map(textOf)
      .join(' ');

  // The shared selection belongs to conversation B, as if B's swarm was opened last.
  store.setRightPaneState({ mode: 'swarm', swarmId: 'swarm_b', forSessionId: 'dsh-B' });
  assert.equal(store.selectedSwarmForSession('dsh-A')?.swarm.id, 'swarm_a');
  assert.equal(store.selectedSwarmForSession('dsh-B')?.swarm.id, 'swarm_b');
  assert.match(goalFor('dsh-A'), /协同目标 甲/);
  assert.doesNotMatch(goalFor('dsh-A'), /协同目标 乙/);
  assert.match(goalFor('dsh-B'), /协同目标 乙/);

  // A conversation without a linked swarm gets its own empty board, never the last chat's swarm.
  assert.equal(store.selectedSwarmForSession('dsh-none'), null);
  const empty = renderTree(RightPaneSwarm, { sessionId: 'dsh-none' });
  assert.ok(
    empty.some((element) => element.props.className === 'am-empty-card'),
    'a conversation without a swarm must show the empty board',
  );
  assert.equal(
    empty.some((element) => element.props.className === 'am-topo-goal-text'),
    false,
    'another conversation swarm must not leak into the empty board',
  );

  // Manual picks in one dock only override that conversation; the other dock keeps its link.
  const dockA = renderTree(SwarmWorkbench, { variant: 'dock', sessionId: 'dsh-A' });
  const pickerA = findElement(
    dockA,
    (element) => element.type === 'select' && element.props.value === 'swarm_a',
  );
  assert.ok(pickerA, 'the dock dropdown starts on the conversation linked swarm');
  pickerA.props.onChange({ target: { value: 'swarm_b' } });
  assert.equal(store.selectedSwarmForSession('dsh-A')?.swarm.id, 'swarm_b');
  assert.equal(store.selectedSwarmForSession('dsh-B')?.swarm.id, 'swarm_b');
  assert.match(goalFor('dsh-A'), /协同目标 乙/);

  const dockB = renderTree(SwarmWorkbench, { variant: 'dock', sessionId: 'dsh-B' });
  const pickerB = findElement(
    dockB,
    (element) => element.type === 'select' && element.props.value === 'swarm_b',
  );
  assert.ok(pickerB, 'conversation B still renders its own selected swarm');
  pickerB.props.onChange({ target: { value: 'swarm_a' } });
  assert.equal(store.selectedSwarmForSession('dsh-A')?.swarm.id, 'swarm_b');
  assert.equal(store.selectedSwarmForSession('dsh-B')?.swarm.id, 'swarm_a');
  assert.equal(store.selectedSwarmForSession('dsh-none'), null);
  assert.match(goalFor('dsh-A'), /协同目标 乙/);
  assert.match(goalFor('dsh-B'), /协同目标 甲/);
});

test('swarm efficiency panel stays collapsed in both workbenches and follows the selected swarm', () => {
  const { SwarmWorkbench, store } = loadClientModule().__testables;
  seedStore(store);
  store.rightSwarmId = 'swarm_1';
  for (const variant of ['dock', 'full']) {
    const root = renderComponent(SwarmWorkbench, { variant });
    const header = root.find(e => typeof e.type === 'function' && e.props.setTab && e.props.swarmId);
    assert.ok(header);
    const button = els => els.find(e => e.props.className === 'am-eff-toggle');
    const closed = renderComponent(header.type, header.props);
    assert.equal(button(closed).props['aria-expanded'], false);
    assert.equal(closed.filter(e => typeof e.type === 'function').length, 0);
    button(closed).props.onClick();
    const panel = els => els.find(e => typeof e.type === 'function');
    const opened = rerenderComponent(header.type, header.props);
    assert.equal(button(opened).props['aria-expanded'], true);
    assert.equal(panel(opened).props.key, 'swarm_1');
    const switched = rerenderComponent(header.type, { ...header.props, swarmId: 'another' });
    assert.equal(panel(switched).props.key, 'another', 'changing swarms remounts the panel with no previous data');
    button(switched).props.onClick();
    assert.equal(panel(rerenderComponent(header.type, header.props)), undefined);
  }
});

test('swarm efficiency panel reports partial usage, preserves last snapshot on error and aborts on close', async () => {
  let capture = false;
  let cleanup;
  let lastDeps;
  const { store, SwarmWorkbench } = loadClientModule({
    useEffect: (effect, deps) => {
      if (!capture || lastDeps?.every((value, i) => value === deps[i])) return;
      cleanup?.();
      lastDeps = deps;
      cleanup = effect();
    },
  }).__testables;
  seedStore(store);
  const root = renderComponent(SwarmWorkbench, { variant: 'dock' });
  const header = root.find(e => e.props.setTab && e.props.swarmId);
  const props = { ...header.props, swarmId: '甲 / 1' };
  renderComponent(header.type, props).find(e => e.props.className === 'am-eff-toggle').props.onClick();
  const panel = rerenderComponent(header.type, props).find(e => typeof e.type === 'function');
  const reportedUsage = { totalTokens: 900, inputTokens: 800, outputTokens: 100 };
  const data = {
    swarmId: props.swarmId,
    runtime: {
      startedAt: '2026-01-01T00:00:00Z',
      totals: { attempts: 3, completed: 2, inFlight: 1, cancelled: 0, failed: 0, promptChars: 1500, peakPromptChars: 900,
        failedToolCalls: 2, zeroUsageTurns: 1,
        firstEvents: 2, firstEventMs: 300, toolTurns: 0, toolBusyMs: 0,
        posts: 3, foldedPosts: 9, foldedBodyChars: 600, usageTurns: 1, reportedUsage },
      members: [
        { name: 'leader', role: 'coordinator', attempts: 1, promptChars: 300, usageTurns: 0, reportedUsage: null },
        { name: 'tester', role: 'worker', attempts: 2, promptChars: 1200, usageTurns: 1, reportedUsage },
      ],
    },
    reviews: { completeHistory: false, assigned: 2, passed: 1, pending: 1, returned: 3, submitted: 4,
      firstPass: 0, passedAfterRework: 1, undelivered: 1 },
  };
  const delayed = Promise.withResolvers();
  const replies = [jsonResponse(data), jsonResponse({}, false), delayed.promise];
  const fetcher = stubFetch(() => replies.shift());
  const labels = els => els.map(textOf).join('|');
  const rerender = () => rerenderComponent(panel.type, panel.props);
  try {
    capture = true;
    const loading = renderComponent(panel.type, panel.props);
    assert.equal(loading.find(e => e.type === 'button').props.disabled, true);
    const shown = await waitFor(() => {
      const els = rerender();
      return /回合返回 2/.test(labels(els)) && els;
    }, { label: 'metrics snapshot rendered' });
    const text = labels(shown);
    assert.equal(fetcher.calls.length, 1);
    assert.equal(fetcher.calls[0].url, `/agent-mesh/api/swarms/${encodeURIComponent(props.swarmId)}/metrics`);
    assert.deepEqual(shown.filter(e => e.props.scope === 'row').map(textOf), ['tester', 'leader']);
    assert.match(text, /回合返回 2/);
    assert.match(text, /工具调用失败 2 次/);
    assert.match(text, /发送到首事件：150 ms（2 次）/);
    assert.match(text, /工具占用：暂无样本/);
    assert.match(text, /1 个回合返回全零用量，未计入统计，不代表免费/);
    for (const label of ['未上报', '900（1/2 回合）', '1/3 回合', '折叠 75%', '历史不完整', '返工后通过 1 项', '1 次交接未送达']) {
      assert.ok(text.includes(label), label);
    }
    shown.find(e => textOf(e) === '刷新').props.onClick();
    rerender();
    const failed = await waitFor(() => {
      const els = rerender();
      return /仍显示上次结果/.test(labels(els)) && els;
    }, { label: 'refresh failure notice' });
    assert.match(labels(failed), /仍显示上次结果/);
    assert.match(labels(failed), /tester/);
    failed.find(e => textOf(e) === '重试').props.onClick();
    rerender();
    assert.equal(fetcher.calls.length, 3);
    cleanup();
    assert.equal(fetcher.calls[2].options.signal.aborted, true);
    delayed.resolve(jsonResponse({ ...data, runtime: { ...data.runtime, members: [] } }));
    await delayed.promise;
    await tick();
    assert.match(labels(rerender()), /tester/, 'a late response cannot overwrite the snapshot');
  } finally {
    cleanup?.();
    fetcher.restore();
  }
});

test('right dock slims to Graph + Board, graph cards host rollover/retire, focus view switches versions, and skills move to project-scoped Settings', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, RightPaneSwarm, SwarmWorkbench, ProjectSkillCatalogSection } = moduleExports.__testables;
  seedStore(store);
  const detail = swarmDetail();
  detail.members[1].sessionHistory = [
    { version: 1, sessionId: 'acp-old', worktreeCommit: '1234567890ab', reason: 'rollover', createdAt: '2026-12-11T00:01:00.000Z' },
    { version: 2, sessionId: 'acp-1', worktreeCommit: 'abcdef123456', reason: null, createdAt: '2026-12-11T00:05:00.000Z' },
  ];
  detail.members[1].activeVersion = 2;
  store.swarms = [detail];
  store.rightSwarmId = detail.swarm.id;
  store.rightSwarmTab = 'graph';
  store.rightInspectMember = 'worker-a';

  // 1. Right dock exposes ONLY 工作图 + 看板 tabs; 实时过程 / 成员 / 技能 are gone from dock.
  const dockEls = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
  const dockTabLabels = dockEls
    .filter((el) => el.type === 'button' && el.props.className === 'am-tab')
    .map((el) => textOf(el));
  assert.equal(dockTabLabels.length, 2, 'right dock keeps only 2 pure tabs');
  assert.equal(dockTabLabels[0], '工作图');
  assert.match(dockTabLabels[1], /^看板/);

  // 2. Selected active graph node exposes 新会话 & 移除 in a single row and moves version badge to header.
  const rolloverBtn = dockEls.find((el) => el.type === 'button' && el.props['data-role'] === 'rollover');
  assert.ok(rolloverBtn, 'selected worker node on graph exposes 新会话');
  assert.equal(textOf(rolloverBtn), '新会话');
  const verPill = dockEls.find((el) => el.type === 'button' && el.props['data-role'] === 'open-versions');
  assert.ok(verPill, 'multi-version worker renders version badge');
  assert.equal(verPill.props.className, 'am-topo-ver-pill', 'version badge lives in card header, not action bar');
  const css = extractCssTemplate(await fs.readFile(path.join(uiDir, 'client.js'), 'utf8'));
  const actionsRule = ruleBody(css, '.am-topo-actions');
  assert.match(actionsRule, /flex-wrap:nowrap/, 'node card action buttons must stay on a single row');
  assert.ok(
    dockEls.some((el) => el.type === 'button' && el.props['data-role'] === 'retire'),
    'selected worker node on graph exposes 移除',
  );

  // 3. Full-screen dual-pane workbench keeps only 实时过程 + 看板 on its right inspector column.
  const fullEls = renderTree(SwarmWorkbench, { variant: 'full' });
  const fullTabLabels = fullEls
    .filter((el) => el.type === 'button' && el.props.className === 'am-tab')
    .map((el) => textOf(el));
  assert.equal(fullTabLabels.length, 2, 'full-screen right inspector keeps only 实时过程 + 看板');
  assert.equal(fullTabLabels[0], '实时过程');
  assert.match(fullTabLabels[1], /^看板/);

  // 4. ProjectSkillCatalogSection lets the user pick a project directory and shows enabled CLIs.
  const skillEls = renderTree(ProjectSkillCatalogSection, {});
  const projectSelect = findElement(
    skillEls,
    (el) => el.type === 'select' && el.props['data-role'] === 'skill-project-select',
  );
  assert.ok(projectSelect, 'ProjectSkillCatalogSection exposes a project directory selector');
  assert.ok(
    skillEls.some((el) => el.props['data-adapter'] === 'qoder'),
    'ProjectSkillCatalogSection renders a card for each discovered enabled CLI',
  );
});

test('openRightPane falls back across betterSidebar, sidebarRight.openTab and openTabIn without failing prematurely', () => {
  const moduleExports = loadClientModule();
  const calls = [];
  const baseServices = {
    ...SESSION_SERVICES,
    betterSidebar: {
      isTabEnabled: () => true,
      openTab: (tab, target) => {
        calls.push(['betterSidebar', tab, target]);
        throw new Error('betterSidebar unavailable');
      },
    },
    sidebarRight: {
      openTab: (tabId, options) => {
        calls.push(['sidebarRight.openTab', tabId, options]);
        throw new Error('sidebarRight: no session surface is mounted');
      },
      openTabIn: (sessionId, tabId, options) => {
        calls.push(['sidebarRight.openTabIn', sessionId, tabId, options]);
      },
    },
  };
  const ctx = createFakeCtx(baseServices);
  moduleExports.apply(ctx);
  const { openRightPane } = moduleExports.__testables;

  const err1 = openRightPane({ mode: 'swarm', dshSessionId: 'dsh-1', swarmId: 'sw-1', tab: 'graph' });
  assert.equal(err1, '', 'falling through to sidebarRight.openTabIn must succeed');
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['betterSidebar', 'sidebarRight.openTab', 'sidebarRight.openTabIn'],
  );

  // When betterSidebar has disabled the tab, skip it and use sidebarRight.openTab directly.
  calls.length = 0;
  baseServices.betterSidebar.isTabEnabled = () => false;
  baseServices.sidebarRight.openTab = (tabId, options) => {
    calls.push(['sidebarRight.openTab', tabId, options]);
  };
  const err2 = openRightPane({ mode: 'swarm', dshSessionId: 'dsh-1', swarmId: 'sw-1', tab: 'graph' });
  assert.equal(err2, '');
  assert.deepEqual(calls.map((c) => c[0]), ['sidebarRight.openTab']);

  // Only return the failure message if every available opener throws.
  baseServices.sidebarRight.openTab = () => {
    throw new Error('boom');
  };
  baseServices.sidebarRight.openTabIn = () => {
    throw new Error('boom2');
  };
  const err3 = openRightPane({ mode: 'swarm', dshSessionId: 'dsh-1', swarmId: 'sw-1', tab: 'graph' });
  assert.equal(err3, '打开右侧面板失败');
});

test('searchProjectFiles returns local error without polluting the global notice queue', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { searchProjectFiles, store } = moduleExports.__testables;
  seedStore(store);
  store.toasts = [];

  const stub = stubFetch(() =>
    jsonResponse({ error: 'Project file root is outside the allowed roots' }, false),
  );
  try {
    const result = await searchProjectFiles('D:\\Code\\other', 'app');
    assert.deepEqual(result.files, []);
    assert.match(result.error || '', /搜索项目文件失败/);
    assert.deepEqual(
      store.toasts,
      [],
      '@ file search error must stay local to the mention menu and never leak into the notice queue',
    );
  } finally {
    stub.restore();
  }
});

test('applySwarmEvent(swarm_started) preserves already-known workers', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store } = moduleExports.__testables;
  seedStore(store);
  const detail = swarmDetail();
  store.swarms = [detail];

  const coordOnly = detail.members[0];
  store.applySwarmEvent({
    type: 'swarm_started',
    swarmId: detail.swarm.id,
    swarm: detail.swarm,
    members: [coordOnly],
    budget: detail.budget,
    coordinatorSessionId: detail.coordinatorSessionId,
    timestamp: new Date().toISOString(),
  });

  const updated = store.swarms.find((entry) => entry.swarm.id === detail.swarm.id);
  assert.ok(updated);
  assert.deepEqual(
    updated.members.map((m) => m.name),
    ['coordinator', 'worker-a', 'worker-b'],
    'a delayed swarm_started event must not wipe out an already-registered worker',
  );
});

test('SSE ask_bound binds unbound pairs and reused idle sessions before /ask resolves, and orphan tool_update renders', () => {
  const { store } = loadClientModule().__testables;
  const instances = [];
  const previousEventSource = globalThis.EventSource;
  globalThis.EventSource = class {
    constructor(url) {
      this.url = url;
      instances.push(this);
    }
    close() {}
  };

  try {
    seedStore(store);
    // Simulate a prior idle session still bound to another pair before quickAsk reuses it.
    store.boundSessionByPair.set('dsh-old:qoder', 'acp-first');
    store.connectSse();
    const es = instances[0];

    const pair = 'dsh-new:qoder';
    assert.equal(store.findPairByBoundSession('acp-first'), 'dsh-old:qoder');

    es.onmessage({
      data: JSON.stringify({
        type: 'ask_bound',
        requestKey: pair,
        sessionId: 'acp-first',
        adapterId: 'qoder',
        reused: true,
        view: {
          session: {
            id: 'acp-first',
            adapterId: 'qoder',
            status: 'running',
            cwd: 'D:/repo',
            updatedAt: '2026-12-14T00:00:00.000Z',
          },
          workspaceMode: 'inherit',
        },
      }),
    });

    assert.equal(
      store.boundSessionByPair.get('dsh-old:qoder'),
      undefined,
      'ask_bound must clear stale pair bindings when an idle session is reused',
    );
    assert.equal(store.boundSessionByPair.get(pair), 'acp-first');
    assert.equal(store.findPairByBoundSession('acp-first'), pair);

    for (const event of [
      { type: 'thought_delta', sessionId: 'acp-first', text: '先检查文件' },
      { type: 'tool_call', sessionId: 'acp-first', toolCallId: 'tc-1', title: 'read package.json', status: 'in_progress' },
      { type: 'tool_update', sessionId: 'acp-first', toolCallId: 'tc-1', status: 'completed' },
      { type: 'tool_update', sessionId: 'acp-first', toolCallId: 'tc-orphan', title: 'late tool', status: 'completed' },
      { type: 'text_delta', sessionId: 'acp-first', text: '正在输出答案' },
    ]) {
      es.onmessage({
        data: JSON.stringify({
          type: 'turn_event',
          sessionId: 'acp-first',
          event,
        }),
      });
    }

    const msgs = store.messagesByPair.get(pair) || [];
    assert.deepEqual(
      msgs.map((m) => [m.role, m.text, m.status || '']),
      [
        ['thought', '先检查文件', ''],
        ['tool', 'read package.json', 'completed'],
        ['tool', 'late tool', 'completed'],
        ['assistant', '正在输出答案', ''],
      ],
      'all live turn_events (including orphan tool_update) must land on the newly bound pair before /ask returns',
    );
  } finally {
    globalThis.EventSource = previousEventSource;
  }
});

test('ExecutionLog defaults to collapsed while running, expands on user toggle, and preserves user choice', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { ExecutionLog } = moduleExports.__testables;

  const entries = [
    { id: 't1', role: 'thought', text: '分析需求与上下文', streaming: true },
    { id: 'c1', role: 'tool', toolCallId: 'tc-1', text: 'read src/index.ts', status: 'in_progress' },
  ];

  // 1. Running log starts collapsed while surfacing the running badge on the header.
  createdElements.length = 0;
  hookIndex = 0;
  hookState.length = 0;
  ExecutionLog({ entries, failed: 0, running: true });
  const liveRoot = findElement(createdElements, (el) => el.props.className === 'am-exec-log');
  assert.equal(liveRoot.props['data-open'], 'false', 'running execution log must default to collapsed');
  const liveHead = findElement(createdElements, (el) => el.props.className === 'am-exec-log-head');
  assert.equal(liveHead.props['aria-expanded'], 'false');
  const runningBadge = findElement(createdElements, (el) => el.props.className === 'am-exec-log-running');
  assert.ok(runningBadge, 'collapsed running log must keep its 运行中 badge visible');
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log-body'),
    undefined,
    'collapsed running execution log must not mount its body until expanded',
  );

  // 2. Clicking the header expands it and renders live thinking + tool rows.
  liveHead.props.onClick();
  createdElements.length = 0;
  hookIndex = 0;
  ExecutionLog({ entries, failed: 0, running: true });
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log').props['data-open'],
    'true',
    'clicking the header must expand the running execution log',
  );
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log-head').props['aria-expanded'],
    'true',
  );
  const liveBody = findElement(createdElements, (el) => el.props.className === 'am-exec-log-body');
  assert.ok(liveBody, 'expanded running execution log must mount its body');
  const liveRows = liveBody.children
    .filter((child) => typeof child.type === 'function')
    .flatMap((row) => renderComponent(row.type, row.props));
  assert.ok(
    liveRows.some((el) => el.props.className === 'am-think-body' && textOf(el) === '分析需求与上下文'),
    'live thought text must be visible when expanded',
  );
  assert.ok(
    liveRows.some((el) => el.props.className === 'am-tool' && el.props['data-status'] === 'in_progress'),
    'live tool call status must be visible when expanded',
  );
  assert.ok(
    liveRows.some((el) => textOf(el).includes('read src/index.ts')),
    'live tool call title must be visible when expanded',
  );
  // Tail thought while streaming uses the live thinking label.
  const tailThoughtEls = renderComponent(
    liveBody.children.find((child) => typeof child.type === 'function').type,
    { text: '继续思考', defaultOpen: true, streaming: true },
  );
  assert.ok(
    tailThoughtEls.some((el) => el.props.className === 'am-think-toggle' && textOf(el) === '▾ 正在思考…'),
    'streaming tail thought must show 正在思考… label',
  );

  // 3. Streaming in a new record keeps the user's expanded state intact; clicking again collapses it
  // and keeps it collapsed as more records stream in and after completion.
  createdElements.length = 0;
  hookIndex = 0;
  ExecutionLog({
    entries: [...entries, { id: 'c2', role: 'tool', toolCallId: 'tc-2', text: 'grep foo', status: 'in_progress' }],
    failed: 0,
    running: true,
  });
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log').props['data-open'],
    'true',
    'user-expanded running log must stay open as new records stream in',
  );

  findElement(createdElements, (el) => el.props.className === 'am-exec-log-head').props.onClick();

  createdElements.length = 0;
  hookIndex = 0;
  ExecutionLog({
    entries: [
      ...entries,
      { id: 'c2', role: 'tool', toolCallId: 'tc-2', text: 'grep foo', status: 'in_progress' },
      { id: 'c3', role: 'tool', toolCallId: 'tc-3', text: 'read README.md', status: 'in_progress' },
    ],
    failed: 0,
    running: true,
  });
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log').props['data-open'],
    'false',
    'user-collapsed running log must stay collapsed as new records stream in',
  );
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log-body'),
    undefined,
  );

  createdElements.length = 0;
  hookIndex = 0;
  ExecutionLog({
    entries: [
      { id: 't1', role: 'thought', text: '分析需求与上下文', streaming: false },
      { id: 'c1', role: 'tool', toolCallId: 'tc-1', text: 'read src/index.ts', status: 'completed' },
    ],
    failed: 0,
    running: false,
  });
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log').props['data-open'],
    'false',
    'collapsed log must stay collapsed after completion',
  );
  assert.equal(
    findElement(createdElements, (el) => el.props.className === 'am-exec-log-body'),
    undefined,
  );
});

test('command popup CSS keeps command names unwrapped and truncates long descriptions', async () => {
  const clientSource = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(clientSource);
  assert.match(ruleBody(css, '.am-pop'), /overflow-x:hidden/, '.am-pop must prevent horizontal overflow');
  assert.match(ruleBody(css, '.am-pop-item'), /min-width:0/, '.am-pop-item must allow shrinking');
  // Native DSH slash-menu metrics: 13px name over a 12px description, 34px rows, 12px inner radius.
  const row = ruleBody(css, '.am-pop-item');
  assert.match(row, /padding:6px 8px/, 'menu rows must use the native slash-menu padding');
  assert.match(row, /min-height:34px/, 'menu rows must match the native 34px height');
  assert.match(row, /font-size:var\(--am-text-md\)/, 'menu names must use the native 13px size');
  assert.match(row, /border-radius:var\(--am-radius-md\)/, 'menu rows must use the native 12px radius');
  assert.match(ruleBody(css, '.am-pop-cmd-hint'), /font-size:var\(--am-text-sm\)/, 'menu details must use the native 12px size');
  // One pill must not out-rank the other: every @agent capsule shares the text middle line.
  assert.match(ruleBody(css, '.am-mention-pill'), /vertical-align:middle/, 'mention pills must share one vertical anchor');
  assert.match(ruleBody(css, '.am-mention-pill.in-msg'), /vertical-align:middle/, 'in-message pills must share the same anchor');
  const cmdName = ruleBody(css, '.am-pop-cmd-name');
  assert.match(cmdName, /white-space:nowrap/, 'command names must stay single-line');
  assert.match(cmdName, /flex:0 0 auto/, 'command names must not collapse to 1-char columns');
  const cmdHint = ruleBody(css, '.am-pop-cmd-hint');
  assert.match(cmdHint, /min-width:0/);
  assert.match(cmdHint, /text-overflow:ellipsis/);
  assert.doesNotMatch(cmdHint, /flex:none/, 'command descriptions must shrink instead of crushing names');
});

test('$ trigger matching, sigil filtering, cursor attachment, and busy interject + rewind UI', () => {
  const mod = loadClientModule();
  const {
    matchDollarTrigger,
    filterCommandsBySigil,
    attachCursorToLatestUserMessage,
    sliceMessagesBefore,
    MeshComposer,
    TranscriptView,
  } = mod.__testables;

  assert.deepEqual(matchDollarTrigger('$ego'), { query: 'ego', atOffset: 0 });
  assert.deepEqual(matchDollarTrigger('请使用 $ego-b'), { query: 'ego-b', atOffset: 4 });
  assert.equal(matchDollarTrigger('foo$bar'), null);

  const mixed = [
    { name: 'swarm', source: 'plugin' },
    { name: 'compact', source: 'catalog' },
    { name: '$ego-browser', rawName: '$ego-browser', kind: 'skill', source: 'catalog' },
    { name: 'verify-agent-mesh', kind: 'skill', originScope: 'project', source: 'catalog' },
  ];
  assert.deepEqual(
    filterCommandsBySigil(mixed, '$').map((item) => item.name),
    ['$ego-browser', 'verify-agent-mesh'],
  );
  assert.equal(filterCommandsBySigil(mixed, '/').length, 4);

  const msgs = [
    { id: 'u1', role: 'user', text: 'first' },
    { id: 'a1', role: 'assistant', text: 'reply 1' },
    { id: 'u2', role: 'user', text: 'second' },
  ];
  const withCursor = attachCursorToLatestUserMessage(msgs, 'before-msg-2', { fork: {} });
  assert.equal(withCursor?.[2].cursorId, 'before-msg-2');
  assert.deepEqual(
    sliceMessagesBefore(withCursor, 'u2').kept.map((m) => m.id),
    ['u1', 'a1'],
  );

  // Transcript renders rewind action on user messages with cursorId when idle, hidden when busy
  const idleTranscript = renderTree(TranscriptView, {
    messages: withCursor,
    adapterId: 'codex',
    busy: false,
    onRewind() {},
  });
  assert.equal(
    idleTranscript.some((el) => el.type === 'button' && el.props.className === 'am-msg-action-btn'),
    true,
  );
  const busyTranscript = renderTree(TranscriptView, {
    messages: withCursor,
    adapterId: 'codex',
    busy: true,
    onRewind() {},
  });
  assert.equal(
    busyTranscript.some((el) => el.type === 'button' && el.props.className === 'am-msg-action-btn'),
    false,
  );

  // Composer keeps Stop button and shows Interject button when busy with draft
  const composerProps = {
    sessionId: 'dsh-1',
    adapterId: 'codex',
    cwd: 'D:/repo',
    queue: [],
    busy: true,
    supportsNativeSteering: true,
    onSend() {},
    onInterject() {},
    onQueue() {},
    onCancel() {},
    onSteer() {},
    onDequeue() {},
  };
  renderComponent(MeshComposer, composerProps);
  hookState[1] = '请改用方案B';
  const busyEls = rerenderComponent(MeshComposer, composerProps);
  assert.ok(
    findElement(busyEls, (el) => el.type === 'button' && el.props.className === 'am-interject-btn'),
    'busy composer with draft must expose the interject button',
  );
  assert.ok(
    findElement(busyEls, (el) => el.type === 'button' && el.props.className === 'am-send-circle'),
    'busy composer must keep the stop button',
  );
});

test('board page scrolls vertically, skill rows prevent overflow, and skills view is single-agent categorized with collapsible sync strip', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);

  // 1. Vertical scrolling & overflow protection CSS
  const scrollRule = ruleBody(css, '.am-board-scroll');
  assert.match(scrollRule, /overflow-y:auto/, 'full-canvas board page must scroll vertically');
  assert.match(scrollRule, /min-height:0/, 'board scroll container must allow shrinking in flex hosts');
  const rowRule = ruleBody(css, '.am-skill-row');
  assert.match(rowRule, /min-width:0/, 'skill row must allow child truncation');
  const nameRule = ruleBody(css, '.am-skill-name');
  assert.match(nameRule, /min-width:0/, 'skill name must allow shrinking');
  assert.match(nameRule, /overflow:hidden/, 'skill name must clip rather than spill into adjacent columns');
  assert.match(nameRule, /text-overflow:ellipsis/, 'skill name must ellipsize long names');

  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const {
    store,
    SkillSyncSection,
    ProjectSkillCatalogSection,
    classifySkillCategory,
    groupCatalogSkills,
    ensureSkillCatalog,
  } = moduleExports.__testables;
  seedStore(store);

  // 2. Board page wraps .am-board inside .am-board-scroll
  const board = ctx.slotRegistrations.find((entry) => entry.meta.name === 'main');
  const boardEls = renderComponent(board.component, { ctx });
  const scrollWrap = findElement(
    boardEls,
    (el) => typeof el.props.className === 'string' && el.props.className.includes('am-board-scroll'),
  );
  assert.ok(scrollWrap, 'AgentMeshBoardPage must wrap .am-board inside .am-board-scroll');
  assert.ok(
    findElement(boardEls, (el) => el.props.className === 'am-board'),
    'AgentMeshBoardPage keeps .am-board container',
  );
  assert.equal(
    boardEls.some((el) => textOf(el).includes('连接档案')),
    false,
    'AgentMeshBoardPage no longer renders the profiles/defaults/sessions subtitle',
  );

  // 3. Pure classification & search helpers split project / global / native cleanly
  const sampleSkills = [
    { rawName: 'repo-only', displayName: 'repo-only', description: 'Local project helper', confidence: 'confirmed', originScope: 'project' },
    { rawName: 'ego-browser', displayName: 'ego-browser', description: 'Shared web automation', confidence: 'confirmed', originScope: 'global' },
    { rawName: 'forge-team:frontend-design-direction', displayName: 'forge-team:frontend-design-direction', description: 'Plugin UI skill', confidence: 'confirmed' },
  ];
  assert.equal(classifySkillCategory(sampleSkills[0]), 'project');
  assert.equal(classifySkillCategory(sampleSkills[1]), 'global');
  assert.equal(classifySkillCategory(sampleSkills[2]), 'native');

  const grouped = groupCatalogSkills(sampleSkills);
  assert.deepEqual(
    grouped.map((g) => [g.id, g.skills.length]),
    [['project', 1], ['global', 1], ['native', 1]],
  );
  const searched = groupCatalogSkills(sampleSkills, 'FORGE-TEAM');
  assert.deepEqual(
    searched.map((g) => g.skills.length),
    [0, 0, 1],
    'search query filters case-insensitively across categories',
  );

  // 4. ProjectSkillCatalogSection renders single-agent tabs & omits redundant uniform confidence tags
  const cwd = 'D:/repo';
  const fetcher = stubFetch(async (url) => {
    const u = new URL(url, 'http://127.0.0.1');
    const adapterId = u.searchParams.get('adapterId');
    const payload =
      adapterId === 'qoder'
        ? {
            adapterId: 'qoder',
            cwd,
            updatedAt: '2026-12-14T00:00:00.000Z',
            advertisesCommands: true,
            skills: sampleSkills,
          }
        : {
            adapterId,
            cwd,
            updatedAt: '2026-12-14T00:00:00.000Z',
            advertisesCommands: true,
            skills: [
              { rawName: 'mixed-a', displayName: 'mixed-a', description: 'A', confidence: 'confirmed', originScope: 'global' },
              { rawName: 'mixed-b', displayName: 'mixed-b', description: 'B', confidence: 'expected' },
            ],
          };
    return { ok: true, status: 200, async json() { return payload; } };
  });
  try {
    await ensureSkillCatalog('qoder', cwd);
    await ensureSkillCatalog('antigravity', cwd);
    await ensureSkillCatalog('dsh', cwd);
  } finally {
    fetcher.restore();
  }

  const uniformEls = renderComponent(ProjectSkillCatalogSection, {});
  const agentTabs = uniformEls.filter((el) => el.props['data-role'] === 'skill-agent-tab');
  assert.equal(agentTabs.length, store.adapters.filter((a) => a.found && a.enabled).length);
  const activePanels = uniformEls.filter((el) => el.props['data-role'] === 'skill-agent-panel');
  assert.equal(activePanels.length, 1, 'only one agent skill panel is rendered at a time');
  assert.equal(
    uniformEls.some((el) => el.props.className === 'am-skill-adapter-grid'),
    false,
    'multi-column cross-agent grid must be removed',
  );
  const catTabs = uniformEls.filter((el) => el.props['data-role'] === 'skill-category-tab');
  assert.deepEqual(
    catTabs.map((el) => el.props['data-category']),
    ['all', 'project', 'global', 'native'],
  );
  const uniformRows = uniformEls.filter((el) => el.props.className === 'am-skill-row');
  assert.equal(uniformRows.length, 3);
  assert.equal(
    uniformRows.some((row) => row.children.some((c) => c && c.props?.className === 'am-skill-meta')),
    false,
    'uniform confidence must be shown once in header rather than repeated on every row',
  );

  // Switching to an agent with mixed confidence renders per-row confidence badges
  const agyTab = agentTabs.find((el) => el.props['data-adapter'] === 'antigravity');
  assert.ok(agyTab, 'antigravity tab exists');
  agyTab.props.onClick();
  const mixedEls = rerenderComponent(ProjectSkillCatalogSection, {});
  const mixedPanel = findElement(mixedEls, (el) => el.props['data-role'] === 'skill-agent-panel');
  assert.equal(mixedPanel.props['data-adapter'], 'antigravity');
  const mixedRows = mixedEls.filter((el) => el.props.className === 'am-skill-row');
  assert.equal(mixedRows.length, 2);
  assert.equal(
    mixedRows.every((row) => row.children.some((c) => c && c.props?.className === 'am-skill-meta')),
    true,
    'mixed confidence levels render per-row confidence tags',
  );

  // 5. SkillSyncSection defaults to collapsed strip while surfacing conflict alerts
  store.skillsReport = {
    scope: 'global',
    sourceDir: 'C:\\Users\\test\\.agents\\skills',
    sourceExists: true,
    skills: [{ name: 'ego-browser' }],
    issues: [],
    targets: [
      {
        target: { id: 'dsh', label: 'DeepSeek Harness (global)', targetDir: 'C:\\Users\\test\\dsh\\skills', native: true },
        counts: { native: 1, redundant: 0, conflict: 0, linked: 0, missing: 0 },
        entries: [{ name: 'ego-browser', state: 'native' }],
      },
      {
        target: { id: 'antigravity', label: 'Antigravity (global)', targetDir: 'C:\\Users\\test\\.gemini\\config\\skills', native: true },
        counts: { native: 0, redundant: 0, conflict: 1, linked: 0, missing: 0 },
        entries: [{ name: 'ego-browser', state: 'conflict', reason: '目标目录已有同名真实目录' }],
      },
    ],
  };
  const syncCollapsed = renderComponent(SkillSyncSection, {});
  const syncToggle = findElement(syncCollapsed, (el) => el.props['data-role'] === 'skill-sync-details-toggle');
  assert.ok(syncToggle, 'SkillSyncSection exposes expand/collapse toggle');
  assert.equal(syncToggle.props['aria-expanded'], 'false', 'SkillSyncSection collapses details by default');
  assert.equal(
    syncCollapsed.some((el) => el.props['data-role'] === 'skill-sync-details'),
    false,
    'target entry rows are hidden while collapsed',
  );
  const alertBox = findElement(syncCollapsed, (el) => el.props['data-role'] === 'skill-sync-alerts');
  assert.ok(alertBox, 'collapsed SkillSyncSection still surfaces conflict alerts');
  assert.match(textOf(alertBox.children[0]), /Antigravity \(global\) \/ ego-browser/);

  syncToggle.props.onClick();
  const syncExpanded = rerenderComponent(SkillSyncSection, {});
  assert.ok(
    findElement(syncExpanded, (el) => el.props['data-role'] === 'skill-sync-details'),
    'clicking toggle expands the detailed target breakdown',
  );
});

test('worker focus view aligns composer layout with coordinator and exposes model & permission controls', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, SwarmMemberFocusView, ModelConfigSwitch, PermissionSwitch } = moduleExports.__testables;
  seedStore(store);

  const workerSession = {
    session: {
      id: 'acp-1',
      adapterId: 'qoder',
      status: 'idle',
      cwd: 'D:/repo',
      updatedAt: '2026-12-11T00:00:00.000Z',
      models: {
        currentModelId: '["opencode-go","deepseek-v4.1-flash"]',
        availableModels: [
          { modelId: '["opencode-go","deepseek-v4.1-flash"]', name: 'DeepSeek V4.1 Flash' },
          { modelId: 'qwen-coder', name: 'Qwen Coder' },
        ],
      },
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: '默认' },
          { id: 'plan', name: '计划' },
        ],
      },
      configOptions: [
        {
          id: 'reasoning_effort',
          category: 'thought_level',
          currentValue: 'medium',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
          ],
        },
      ],
      metadata: { permissionPolicy: 'ask_user' },
    },
  };
  store.sessions = [workerSession];
  const detail = focusedSwarmDetail();
  const worker = detail.members.find((m) => m.name === 'worker-a');
  worker.model = '["opencode-go","deepseek-v4.1-flash"]';
  worker.reasoningEffort = 'medium';
  worker.permission = 'workspace_full';
  store.swarms = [detail];

  const fetcher = stubFetch((url) => {
    if (url.endsWith('/model') || url.endsWith('/config-option') || url.endsWith('/mode') || url.endsWith('/permission-policy')) {
      return jsonResponse({ ok: true, session: workerSession });
    }
    return jsonResponse({ ok: true });
  });

  try {
    const props = {
      member: worker,
      members: detail.members,
      swarmId: 'swarm_1',
      permissionCeiling: 'workspace_full',
      onBack() {},
    };
    const els = renderComponent(SwarmMemberFocusView, props);
    assert.ok(
      els.some((el) => el.props.className === 'am-focus-composer-bar'),
      'worker focus composer renders top context bar like coordinator',
    );
    assert.ok(
      els.some((el) => el.props.className === 'am-status-row'),
      'worker focus renders .am-status-row below composer for aligned bottom clearance',
    );
    assert.equal(
      els.some((el) => el.props.className === 'am-swarm-bar' || el.props.className === 'am-slot-row'),
      false,
      'worker focus never renders swarm slot bars',
    );

    const meta = findElement(els, (el) => el.props.className === 'am-focus-meta');
    assert.ok(meta, 'focus header shows scope metadata');
    assert.ok(
      deepText(meta).includes('DeepSeek V4.1 Flash'),
      `expected readable model label in header, got: ${deepText(meta)}`,
    );
    assert.equal(
      deepText(meta).includes('["opencode-go"'),
      false,
      'raw JSON model array must not leak into focus header',
    );

    const modelSwitch = findElement(els, (el) => el.type === ModelConfigSwitch);
    const permSwitch = findElement(els, (el) => el.type === PermissionSwitch);
    assert.ok(modelSwitch, 'worker focus renders ModelConfigSwitch');
    assert.ok(permSwitch, 'worker focus renders PermissionSwitch');
    const focusBar = findElement(els, (el) => el.props.className === 'am-bar');
    const focusGroups = focusBar.children.filter((child) => child?.props?.className?.includes('am-ctrl-group'));
    assert.equal(focusGroups[0].children[0], permSwitch, 'worker focus keeps permission left-most');
    assert.equal(focusGroups[1].children[0], modelSwitch, 'worker focus puts the model selector trailing next to send');
    assert.equal(modelSwitch.props.disabled, false);
    assert.equal(permSwitch.props.disabled, false);
    assert.equal(permSwitch.props.value, 'ask_user');

    await modelSwitch.props.onModelChange('qwen-coder');
    await modelSwitch.props.onEffortChange('high');
    await permSwitch.props.onChange('auto_allow');

    assert.ok(fetcher.calls.some((c) => c.url === '/agent-mesh/api/sessions/acp-1/model'));
    assert.ok(fetcher.calls.some((c) => c.url === '/agent-mesh/api/sessions/acp-1/config-option'));
    assert.ok(fetcher.calls.some((c) => c.url === '/agent-mesh/api/sessions/acp-1/permission-policy'));
    assert.equal(modelSwitch.props.onModeChange, undefined, 'worker focus no longer offers a mode switch');

    // Under read_only ceiling, auto_allow and ask_user must be disabled in PermissionSwitch
    const roEls = renderComponent(SwarmMemberFocusView, {
      ...props,
      permissionCeiling: 'read_only',
    });
    const roPermSwitch = findElement(roEls, (el) => el.type === PermissionSwitch);
    assert.deepEqual(roPermSwitch.props.disabledPolicies, ['auto_allow', 'ask_user']);
    const permMenu = renderComponent(PermissionSwitch, roPermSwitch.props);
    const permTrigger = findElement(permMenu, (el) => el.type === 'button' && el.props['data-permission']);
    permTrigger.props.onClick();
    const openPermMenu = rerenderComponent(PermissionSwitch, roPermSwitch.props);
    const autoAllowOpt = findElement(
      openPermMenu,
      (el) => el.type === 'button' && el.props['data-value'] === 'auto_allow',
    );
    const readOnlyOpt = findElement(
      openPermMenu,
      (el) => el.type === 'button' && el.props['data-value'] === 'read_only',
    );
    assert.equal(autoAllowOpt.props.disabled, true);
    assert.equal(readOnlyOpt.props.disabled, false);

    // Killed or sessionless workers keep switches disabled
    const killedEls = renderComponent(SwarmMemberFocusView, {
      ...props,
      member: { ...worker, state: 'killed' },
    });
    assert.equal(findElement(killedEls, (el) => el.type === ModelConfigSwitch).props.disabled, true);
    assert.equal(findElement(killedEls, (el) => el.type === PermissionSwitch).props.disabled, true);

    // Raw JSON fallback without option label still strips brackets cleanly
    store.sessions = [];
    const fallbackEls = renderComponent(SwarmMemberFocusView, props);
    const fallbackMeta = findElement(fallbackEls, (el) => el.props.className === 'am-focus-meta');
    assert.ok(deepText(fallbackMeta).includes('deepseek-v4.1-flash'), deepText(fallbackMeta));
    assert.equal(deepText(fallbackMeta).includes('["opencode-go"'), false);

    const css = extractCssTemplate(readFileSync(path.join(uiDir, 'client.js'), 'utf8'));
    assert.equal(
      /overflow:hidden/.test(ruleBody(css, '.am-focus-bar-left')),
      false,
      '.am-focus-bar-left must not clip upward model/permission popovers',
    );
    assert.match(ruleBody(css, '.am-mesh-focus > .am-empty-card'), /margin:auto 0/);
    assert.match(ruleBody(css, '.am-focus-composer-bar'), /border-bottom:0\.5px solid/);
  } finally {
    fetcher.restore();
  }
});

test('narrow composer compresses agent switch to logo-only and keeps worker empty-state composer bottom-anchored', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, AgentSwitch, SwarmMemberFocusView } = moduleExports.__testables;
  seedStore(store);
  const detail = focusedSwarmDetail();
  const workingWorker = {
    ...detail.members.find((m) => m.name === 'worker-a'),
    state: 'working',
  };
  store.sessionFeedBySessionId.set('acp-1', []);

  // AgentSwitch wraps its label in .am-switch-label and keeps agent name in title for narrow logo-only mode
  const switchEls = renderComponent(AgentSwitch, { current: 'dsh', onPick() {} });
  const trigger = findElement(switchEls, (el) => el.type === 'button' && el.props.className === 'am-switch');
  assert.ok(trigger, 'AgentSwitch renders trigger button');
  assert.ok(String(trigger.props.title || '').includes('DeepSeek Harness'));
  assert.ok(
    findElement(switchEls, (el) => el.props.className === 'am-switch-label'),
    'AgentSwitch wraps label in .am-switch-label so narrow @container can collapse it to logo-only',
  );

  // Worker empty state wraps .am-empty-card inside .am-focus-empty so composer remains bottom-anchored
  const focusEls = renderComponent(SwarmMemberFocusView, {
    member: workingWorker,
    members: detail.members,
    swarmId: 'swarm_1',
    onBack() {},
  });
  const emptyWrap = findElement(focusEls, (el) => el.props.className === 'am-focus-empty');
  assert.ok(emptyWrap, 'empty worker transcript must render inside .am-focus-empty flex filler');
  assert.ok(
    findElement(focusEls, (el) => el.props.className === 'am-empty-card'),
    'empty state card remains present inside .am-focus-empty',
  );

  const css = extractCssTemplate(readFileSync(path.join(uiDir, 'client.js'), 'utf8'));
  assert.match(ruleBody(css, '.am-composer'), /container-type:inline-size/);
  assert.match(ruleBody(css, '.am-composer'), /container-name:am-composer/);
  assert.match(ruleBody(css, '[data-role="model-switch"]'), /min-width:0/);
  assert.match(ruleBody(css, '[data-role="model-trigger"]'), /overflow:hidden/);
  assert.match(ruleBody(css, '.am-model-label'), /text-overflow:ellipsis/);
  assert.match(ruleBody(css, '.am-focus-empty'), /flex:1 1 auto/);
  assert.match(ruleBody(css, '.am-focus-composer'), /margin-top:auto/);
  assert.match(css, /\.am-inline-tools\[data-compact="true"\] :is\(.am-switch-label,.am-ws-label,.am-switch-caret\)\{display:none\}/);
  assert.ok(css.includes('@container am-composer (max-width:760px){.am-bar :is(.am-switch-label,.am-ws-label,.am-swarm-toggle-label,'));
  assert.ok(css.includes('@container am-composer (max-width:560px)'));
  assert.ok(css.includes('@container am-composer (max-width:460px)'));
  assert.ok(css.includes('.am-cfg-trigger-effort{display:none}'));
  assert.ok(css.includes('@container am-composer (max-width:360px)'));
  assert.ok(css.includes('.am-perm-label'));
});

test('Markdown delegates to DSH host MarkdownText when provided and falls back cleanly with headings/lists/quotes', () => {
  // 1. Plain function host MarkdownText
  const calls = [];
  function FakeHostMarkdown(props) {
    calls.push(props);
    return null;
  }
  const withFnHost = loadClientModule({ hostMarkdownText: FakeHostMarkdown });
  const MarkdownFn = withFnHost.__testables.getMarkdown();
  const latexSample = '## 含时薛定谔方程\n\n$$i\\hbar\\frac{\\partial\\psi}{\\partial t} = \\hat{H}\\psi$$';
  const fnEls = renderComponent(MarkdownFn, { text: latexSample, streaming: false });
  assert.ok(findElement(fnEls, (el) => el.props.className === 'am-md-host'));
  assert.ok(findElement(fnEls, (el) => el.type === FakeHostMarkdown));
  assert.equal(calls.length, 0); // createElement records element; verify props on element
  const hostEl = findElement(fnEls, (el) => el.type === FakeHostMarkdown);
  assert.equal(hostEl.props.text, latexSample);
  assert.equal(hostEl.props.labels.code.copyLabel, '复制');
  assert.equal(hostEl.props.streaming, false, 'a settled message never asks the host parser to stream');

  // 2. React.memo()-style object host MarkdownText
  const memoHost = {
    $$typeof: Symbol.for('react.memo'),
    type: FakeHostMarkdown,
    compare: null,
  };
  const withMemoHost = loadClientModule({ hostMarkdownText: memoHost });
  const MarkdownMemo = withMemoHost.__testables.getMarkdown();
  const memoEls = renderComponent(MarkdownMemo, { text: '# 标题\n\n$E=mc^2$', streaming: true });
  const memoHostEl = findElement(memoEls, (el) => el.type === memoHost);
  assert.ok(memoHostEl);
  assert.equal(memoHostEl.props.streaming, true, 'the host parser must parse incrementally while the answer streams');
  assert.equal(
    findElement(memoEls, (el) => el.props.className === 'am-stream-caret'),
    undefined,
    'the host markdown root is block-level, so a sibling caret would land on the next line',
  );
  const grownEls = renderComponent(MarkdownMemo, { text: '# 标题\n\n$E=mc^2$ + 1', streaming: true });
  assert.equal(
    findElement(grownEls, (el) => el.type === memoHost).props.labels,
    memoHostEl.props.labels,
    'labels must keep their identity or the host drops its streaming parse cache',
  );
  const settledEls = renderComponent(MarkdownMemo, { text: '# 标题\n\n$E=mc^2$ + 1', streaming: false });
  assert.equal(
    findElement(settledEls, (el) => el.type === memoHost).props.streaming,
    false,
    'a finished answer hands the host back to its full render so fences and math settle',
  );
  const waitingEls = renderComponent(MarkdownMemo, { text: '', streaming: true });
  assert.ok(
    findElement(waitingEls, (el) => el.props.className === 'am-stream-caret'),
    'an empty streaming answer keeps the waiting caret',
  );

  // 3. Fallback parser when host MarkdownText is unavailable
  const noHost = loadClientModule();
  const { parseMarkdownProgress, getMarkdown } = noHost.__testables;
  const doc = [
    '# 主标题',
    '',
    '## 二级标题',
    '',
    '---',
    '',
    '- 第一项 **加粗**',
    '- 第二项 `code`',
    '',
    '1. 有序一',
    '2. 有序二',
    '',
    '> 引用内容',
  ].join('\n');
  const full = parseMarkdownProgress(doc);
  assert.deepEqual(
    full.blocks.map((b) => b.type),
    ['heading', 'heading', 'hr', 'list', 'list', 'quote'],
  );
  assert.equal(full.blocks[0].level, 1);
  assert.equal(full.blocks[1].level, 2);
  assert.equal(full.blocks[3].ordered, false);
  assert.equal(full.blocks[4].ordered, true);

  let growing = null;
  for (let end = 1; end <= doc.length; end += 4) {
    growing = parseMarkdownProgress(doc.slice(0, end), growing);
  }
  growing = parseMarkdownProgress(doc, growing);
  assert.deepEqual(
    growing.blocks.map((b) => ({ type: b.type, key: b.key, lines: b.lines })),
    full.blocks.map((b) => ({ type: b.type, key: b.key, lines: b.lines })),
    'incremental fallback parse must match full parse',
  );

  const MarkdownFallback = getMarkdown();
  const fallbackEls = renderTree(MarkdownFallback, { text: doc, streaming: false });
  assert.ok(fallbackEls.some((el) => el.type === 'h1'));
  assert.ok(fallbackEls.some((el) => el.type === 'h2'));
  assert.ok(fallbackEls.some((el) => el.type === 'hr'));
  assert.ok(fallbackEls.some((el) => el.type === 'ul'));
  assert.ok(fallbackEls.some((el) => el.type === 'ol'));
  assert.ok(fallbackEls.some((el) => el.type === 'blockquote'));

  const css = extractCssTemplate(readFileSync(path.join(uiDir, 'client.js'), 'utf8'));
  assert.match(ruleBody(css, '.am-md-host'), /white-space:normal/);
});

test('AgentRoster and AgentProfileCard render subscription quotas cleanly and manually refresh without toggling cards', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const {
    store,
    AgentRoster,
    AgentProfileCard,
    quotaTone,
    formatCompactBucketLabel,
    formatQuotaResetCountdown,
  } = moduleExports.__testables;

  assert.equal(quotaTone(80), 'ok');
  assert.equal(quotaTone(20), 'warn');
  assert.equal(quotaTone(0), 'err');
  for (const [group, bucket, multiGroup, want] of [
    ['Gemini Models', { id: 'b1', label: '5 小时窗口', window: '5h' }, true, 'Gemini · 5h'],
    ['Codex', { id: 'b2', label: '周窗口', window: 'weekly' }, false, '周 窗口'],
    ['OpenCode Go', { id: 'b3', label: '月窗口', window: 'monthly' }, false, '月 窗口'],
  ]) {
    assert.equal(formatCompactBucketLabel(group, { ...bucket, remainingPercent: 60, usedPercent: 40 }, multiGroup), want);
  }
  const baseMs = Date.parse('2026-12-14T00:00:00.000Z');
  assert.equal(formatQuotaResetCountdown('2026-12-14T02:20:00.000Z', baseMs), '2 小时 20 分后重置');
  assert.equal(formatQuotaResetCountdown('2026-12-16T04:00:00.000Z', baseMs), '2 天 4 小时后重置');
  assert.equal(formatQuotaResetCountdown('2026-12-14T00:00:30.000Z', baseMs), '即将重置');

  store.settings = { defaultPermissionPolicy: 'ask_user', defaultWorkspaceMode: 'inherit', defaultCwd: '', adapters: {} };
  store.adapters = [
    {
      id: 'antigravity',
      title: 'Antigravity',
      tier: 'native-acp',
      protocol: 'ACP v1',
      primary: true,
      found: true,
      enabled: true,
      command: 'agy',
      args: ['acp', '--stdio'],
      quotaSupport: 'full',
      quota: {
        adapterId: 'antigravity',
        support: 'full',
        status: 'ok',
        plan: 'Google AI Pro',
        source: 'agy usage --json',
        groups: [
          {
            id: 'g-0',
            name: 'Gemini Models',
            description: 'Gemini 4 Neon / Carbon',
            buckets: [
              { id: 'gem-5h', label: '5 小时窗口', window: '5h', remainingPercent: 62, usedPercent: 38, resetAt: '2026-12-14T12:00:00Z' },
            ],
          },
          {
            id: 'g-1',
            name: 'Claude and GPT models',
            buckets: [
              { id: '3p-w', label: '周窗口', window: 'weekly', remainingPercent: 48, usedPercent: 52 },
            ],
          },
        ],
        fetchedAt: new Date().toISOString(),
      },
    },
    {
      id: 'codex',
      title: 'Codex',
      tier: 'official-acp-adapter',
      protocol: 'ACP v1',
      primary: false,
      found: true,
      enabled: true,
      command: 'codex-acp',
      args: [],
      quotaSupport: 'full',
      quota: {
        adapterId: 'codex',
        support: 'full',
        status: 'limited',
        plan: 'ChatGPT Plus',
        source: 'codex app-server',
        groups: [
          {
            id: 'codex',
            name: 'Codex',
            buckets: [
              { id: 'c-5h', label: '5 小时窗口', window: '5h', remainingPercent: 0, usedPercent: 100 },
            ],
          },
        ],
        credits: { hasCredits: false, unlimited: false, balance: '0' },
        fetchedAt: new Date().toISOString(),
      },
    },
    {
      id: 'qoder',
      title: 'Qoder CLI',
      tier: 'native-acp',
      protocol: 'ACP v1',
      primary: true,
      found: true,
      enabled: true,
      command: 'qoderclicn',
      args: ['--acp'],
      quotaSupport: 'account-only',
      quota: {
        adapterId: 'qoder',
        support: 'account-only',
        status: 'account_only',
        plan: 'Qoder Teams',
        source: 'qoderclicn status -o json',
        note: '官方 CLI 暂未提供独立只读额度接口，可在 Qoder 会话中输入 /usage 查看积分。',
        groups: [],
        fetchedAt: new Date().toISOString(),
      },
    },
    {
      id: 'dsh',
      title: 'DeepSeek Harness',
      tier: 'native-acp',
      protocol: 'ACP v1',
      primary: true,
      found: true,
      enabled: true,
      command: 'dsh',
      args: [],
      quotaSupport: 'unsupported',
    },
  ];

  const rosterTree = renderTree(AgentRoster, {});
  assert.ok(rosterTree.some((el) => el.props.className === 'am-quota-plan' && textOf(el) === 'Google AI Pro'));
  assert.ok(rosterTree.some((el) => el.props.className === 'am-quota-plan' && textOf(el) === 'ChatGPT Plus'));
  assert.ok(rosterTree.some((el) => el.props.className === 'am-quota-plan' && textOf(el) === 'Qoder Teams'));
  assert.ok(rosterTree.some((el) => el.props.className === 'am-quota-note' && textOf(el).includes('暂不支持只读查询')));

  // Unsupported adapter card (dsh) must omit per-card refresh button; supported cards (agy/codex/qoder) keep it.
  const refreshCardBtns = rosterTree.filter(
    (el) => el.type === 'button' && textOf(el).trim() === '刷新额度',
  );
  // 3 supported cards + 1 expanded AgentProfileCard detail header (antigravity selected by default)
  assert.equal(refreshCardBtns.length, 4);

  const batchBtn = findElement(
    rosterTree,
    (el) => el.type === 'button' && textOf(el).trim() === '刷新全部额度',
  );
  assert.ok(batchBtn, 'AgentRoster toolbar must render 刷新全部额度 button');

  const profileTree = renderTree(AgentProfileCard, { adapter: store.adapters[1] });
  assert.ok(profileTree.some((el) => el.props.className === 'am-quota-detail'));
  assert.ok(profileTree.some((el) => el.props.className === 'am-quota-credits' && textOf(el).includes('无额外 Credits')));

  let stopped = false;
  const fetcher = stubFetch((url) => {
    if (url.includes('/quota/refresh')) {
      return jsonResponse({
        quota: store.adapters[0].quota,
        adapters: store.adapters,
      });
    }
    return jsonResponse({});
  });
  try {
    refreshCardBtns[0].props.onClick({
      stopPropagation() {
        stopped = true;
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(stopped, true, 'clicking per-card refresh must stopPropagation');
    assert.ok(
      fetcher.calls.some((c) => c.url === '/agent-mesh/api/adapters/antigravity/quota/refresh' && c.options.method === 'POST'),
    );

    batchBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(
      fetcher.calls.some((c) => c.url === '/agent-mesh/api/adapters/quota/refresh' && c.options.method === 'POST'),
    );
  } finally {
    fetcher.restore();
  }
});

test('TranscriptView resets sticky scroll, jump pill, and busy tracking on pair switch', () => {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
  const states = [];
  const refs = [];
  const layoutEffects = [];
  const effects = [];
  let sIdx = 0;
  let rIdx = 0;
  let lIdx = 0;
  let eIdx = 0;
  const statefulReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'Fragment',
    useState: (init) => {
      const i = sIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === 'function' ? v(states[i]) : v; }];
    },
    useRef: (init) => {
      const i = rIdx++;
      if (!(i in refs)) refs[i] = { current: init === undefined ? null : init };
      return refs[i];
    },
    useLayoutEffect: (fn, deps) => {
      const i = lIdx++;
      const prev = layoutEffects[i];
      if (!prev || !deps || deps.some((d, k) => !Object.is(d, prev.deps?.[k]))) {
        layoutEffects[i] = { fn, deps };
        fn();
      }
    },
    useEffect: (fn, deps) => {
      const i = eIdx++;
      const prev = effects[i];
      if (!prev || !deps || deps.some((d, k) => !Object.is(d, prev.deps?.[k]))) {
        effects[i] = { fn, deps };
        fn();
      }
    },
  };
  const mod = loaded.factory((name) => {
    if (name === 'react') return statefulReact;
    if (name.startsWith('@deepseek-ai/dsh-client-ui-primitives')) return null;
    assert.fail(`unexpected require(${name})`);
  });
  const { TranscriptView, turnTimers } = mod.__testables;
  turnTimers.reset();

  const scroller = { scrollTop: 100, scrollHeight: 900, clientHeight: 400 };
  const renderPair = (pair, busy, messages) => {
    sIdx = 0; rIdx = 0; lIdx = 0; eIdx = 0;
    const tree = TranscriptView({ pair, adapterId: 'qoder', busy, messages });
    // Attach scroller to bodyRef (first ref in TranscriptView).
    refs[0].current = scroller;
    return tree;
  };

  // 1. Mount busy pair A, simulate user scrolling away from bottom (sticky=false, showJump=true).
  const msgsA = [{ id: 'ua', role: 'user', text: 'busy prompt' }];
  const treeA = renderPair('chatA:qoder', true, msgsA);
  const bodyA = treeA.children[0];
  scroller.scrollTop = 10;
  bodyA.props.onScroll();
  assert.equal(states[0], true, 'scrolling up surfaces the jump-to-bottom button');

  // 2. Switch to idle pair B: sticky resets, showJump clears, scrollTop snaps to scrollHeight,
  //    and pairB must NOT inherit pairA busy->idle transition into turnTimers.
  const msgsB = [
    { id: 'ub', role: 'user', text: 'idle prompt' },
    { id: 'ab', role: 'assistant', text: 'idle reply' },
  ];
  renderPair('chatB:qoder', false, msgsB);
  // Run layout/effects again now that refs[0].current points to scroller.
  sIdx = 0; rIdx = 0; lIdx = 0; eIdx = 0;
  layoutEffects.length = 0;
  renderPair('chatB:qoder', false, msgsB);
  assert.equal(states[0], false, 'switching pair hides stale jump-to-bottom pill');
  assert.equal(refs[1].current, true, 'switching pair restores sticky auto-scroll');
  assert.equal(scroller.scrollTop, scroller.scrollHeight, 'switching pair snaps scrollTop to bottom');
  assert.equal(
    turnTimers.duration('chatB:qoder', 'ub'),
    undefined,
    'switching from busy pairA to idle pairB must not record a fake completion duration on pairB',
  );
  turnTimers.reset();
});

test('SwarmTopology scales edge width by hops, highlights latest pair, and folds >=3 silent waiting members', () => {
  const { SwarmTopology, directedEdges } = loadClientModule().__testables;
  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'antigravity', state: 'waiting', sessionId: 's-coord' },
    { name: 'w1', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'waiting', sessionId: 's-1', sessionTurnCount: 0 },
    { name: 'w2', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'waiting', sessionId: 's-2', sessionTurnCount: 0 },
    { name: 'w3', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'dsh', state: 'waiting', sessionId: 's-3', sessionTurnCount: 0 },
    { name: 'active', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'dsh', state: 'working', sessionId: 's-4', sessionTurnCount: 2 },
  ];
  const detail = {
    swarm: { id: 'swarm_1', status: 'active', boardHeadSeq: 2 },
    members,
    edges: [
      { pairKey: 'active|coordinator', totalHops: 8, paused: false },
    ],
    board: [
      { seq: 1, sender: 'coordinator', kind: 'directive', priority: 'normal', mentions: ['active'], body: 'start' },
      { seq: 2, sender: 'active', kind: 'result', priority: 'normal', mentions: ['coordinator'], body: 'done' },
    ],
  };

  const edges = directedEdges(detail);
  assert.equal(edges.length, 1);
  assert.equal(edges[0].latest, true);

  let toggled = 0;
  const foldedEls = renderTree(SwarmTopology, {
    id: 'swarm_1',
    members,
    edges,
    detail,
    idleFoldExpanded: false,
    onToggleIdleFold: () => { toggled += 1; },
  });

  const latestEdge = foldedEls.find(
    (el) => String(el.props.className || '').includes('am-topo-edge') && String(el.props.className || '').includes('latest'),
  );
  assert.ok(latestEdge, 'latest communicative edge must carry .latest class');
  assert.ok(Number(latestEdge.props.strokeWidth) > 2, 'higher hop edge must scale strokeWidth up');

  const foldCard = foldedEls.find((el) => el.props['data-role'] === 'idle-fold');
  assert.ok(foldCard, '>=3 silent waiting members must fold into one [data-role="idle-fold"] card');
  assert.equal(
    foldedEls.filter((el) => el.props.className === 'am-topo-avatar-bg').length,
    2,
    'only coordinator and active worker must render normal member cards while 3 idle members are folded',
  );
  const expandBtn = foldedEls.find((el) => el.props['data-action'] === 'expand-idle-fold');
  assert.ok(expandBtn, 'fold card must render an expand button');
  expandBtn.props.onClick({ stopPropagation() {} });
  assert.equal(toggled, 1);

  const expandedEls = renderTree(SwarmTopology, {
    id: 'swarm_1',
    members,
    edges,
    detail,
    idleFoldExpanded: true,
    onToggleIdleFold: () => { toggled += 1; },
  });
  assert.equal(
    expandedEls.filter((el) => el.props.className === 'am-topo-avatar-bg').length,
    5,
    'expanding idle fold must render all 5 member cards',
  );
  assert.ok(
    expandedEls.some((el) => el.props['data-action'] === 'collapse-idle-fold'),
    'expanded topology must expose collapse-idle-fold button',
  );
});

test('SwarmTopology folds terminated leaf tasks by default while preserving active ancestors', () => {
  const { SwarmTopology, directedEdges } = loadClientModule().__testables;
  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'claude-code', state: 'working', sessionId: 's0', sessionTurnCount: 2 },
    { name: 'active', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'working', sessionId: 's1', sessionTurnCount: 1 },
    { name: 'dead_leaf_a', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'killed', sessionId: 's2', sessionTurnCount: 1 },
    { name: 'dead_leaf_b', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'minimax', state: 'killed', sessionId: 's3', lastError: 'boom' },
    { name: 'dead_parent', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'killed', sessionId: 's4' },
    { name: 'live_child', role: 'worker', depth: 2, spawnedBy: 'dead_parent', adapterId: 'qoder', state: 'working', sessionId: 's5' },
  ];
  const detail = {
    swarm: { id: 'swarm_killed_fold', title: 'Killed fold', autonomyMode: 'autonomous' },
    members,
    edges: [
      { pairKey: 'coordinator|dead_leaf_a', totalHops: 2, paused: false },
      { pairKey: 'active|coordinator', totalHops: 2, paused: false },
    ],
    board: [
      { seq: 1, sender: 'dead_leaf_a', kind: 'result', priority: 'normal', mentions: ['coordinator'], body: 'done' },
    ],
  };
  const edges = directedEdges(detail);

  let toggled = 0;
  const foldedEls = renderTree(SwarmTopology, {
    id: 'swarm_killed_fold',
    members,
    edges,
    detail,
    killedFoldExpanded: false,
    onToggleKilledFold: () => { toggled += 1; },
  });

  const visibleNames = foldedEls
    .filter((el) => el.props.className === 'am-topo-name')
    .map((el) => textOf(el));
  assert.deepEqual(
    visibleNames,
    ['@coordinator', '@active', '@dead_parent', '@live_child'],
    'terminated leaf tasks must fold out of the canvas while terminated ancestors of active children stay visible',
  );
  assert.equal(
    foldedEls.some((el) => el.props['data-pair'] === 'coordinator|dead_leaf_a'),
    false,
    'edges attached to folded terminated tasks must be hidden',
  );

  const expandBtn = foldedEls.find((el) => el.props['data-action'] === 'expand-killed-fold');
  assert.ok(expandBtn, 'folded topology must render an expand-killed-fold button');
  assert.match(String(expandBtn.props.title || ''), /@dead_leaf_a.*@dead_leaf_b/);
  expandBtn.props.onClick();
  assert.equal(toggled, 1);

  const expandedEls = renderTree(SwarmTopology, {
    id: 'swarm_killed_fold',
    members,
    edges,
    detail,
    killedFoldExpanded: true,
    onToggleKilledFold: () => { toggled += 1; },
  });
  assert.equal(
    expandedEls.filter((el) => el.props.className === 'am-topo-avatar-bg').length,
    6,
    'expanding killed fold must render all 6 member cards',
  );
  assert.ok(
    expandedEls.some((el) => el.props['data-action'] === 'collapse-killed-fold'),
    'expanded topology must expose collapse-killed-fold button',
  );

  const readOnlyEls = renderTree(SwarmTopology, {
    id: 'swarm_killed_fold',
    members,
    edges,
    detail,
  });
  assert.equal(
    readOnlyEls.filter((el) => el.props.className === 'am-topo-avatar-bg').length,
    6,
    'without onToggleKilledFold, terminated tasks must remain visible so they are not unreachable',
  );
});

test('SwarmBoardTab renders delivery failure badges, includes them in attention filter, and drives timeline scrubber', () => {
  const { SwarmBoardTab } = loadClientModule().__testables;
  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'antigravity', state: 'waiting' },
    { name: 'w1', role: 'worker', depth: 1, adapterId: 'qoder', state: 'killed' },
    { name: 'w2', role: 'worker', depth: 1, adapterId: 'dsh', state: 'waiting' },
  ];
  const memberByName = new Map(members.map((m) => [m.name, m]));
  const allPosts = [
    {
      seq: 1,
      sender: 'coordinator',
      kind: 'directive',
      priority: 'normal',
      mentions: ['w1'],
      body: 'normal update',
      skippedWakes: [{ memberName: 'w1', reason: 'killed' }],
    },
    {
      seq: 2,
      sender: 'w2',
      kind: 'review_request',
      priority: 'normal',
      mentions: ['coordinator'],
      body: 'submit patch',
      reviewUndelivered: true,
    },
    {
      seq: 3,
      sender: 'coordinator',
      kind: 'ack',
      priority: 'normal',
      mentions: ['w2'],
      body: 'plain ack',
    },
  ];
  const detail = {
    swarm: { id: 'swarm_1', status: 'active', boardHeadSeq: 3 },
    members,
    board: allPosts,
  };

  let nextReplay = 'unset';
  const els = renderTree(SwarmBoardTab, {
    detail,
    orderedMembers: members,
    memberByName,
    boardFilter: 'attention',
    setBoardFilter: () => {},
    boardMember: '',
    setBoardMember: () => {},
    boardQuery: '',
    setBoardQuery: () => {},
    postText: '',
    setPostText: () => {},
    postTarget: 'coordinator',
    setPostTarget: () => {},
    pending: '',
    sendPost: () => {},
    replaySeq: 2,
    setReplaySeq: (v) => { nextReplay = v; },
    allBoardPosts: allPosts,
  });

  const undeliveredPosts = els.filter(
    (el) => el.props.className === 'am-post' && el.props['data-undelivered'] === 'true',
  );
  assert.equal(
    undeliveredPosts.length,
    2,
    'attention filter must surface both skipped-wake failure (#1) and reviewUndelivered (#2)',
  );
  const pillTexts = els
    .filter((el) => el.props.className === 'am-delivery-pill')
    .map((el) => textOf(el));
  assert.ok(pillTexts.some((t) => t.includes('未送达 @w1') && t.includes('已终止')));
  assert.ok(pillTexts.some((t) => t.includes('送审未生效')));

  const scrubber = els.find((el) => el.props['data-role'] === 'timeline-scrubber');
  assert.ok(scrubber, 'timeline scrubber must render when >=2 posts exist');
  const range = els.find((el) => el.type === 'input' && el.props.type === 'range');
  assert.ok(range);
  range.props.onChange({ target: { value: '1' } });
  assert.equal(nextReplay, 1);
  range.props.onChange({ target: { value: '3' } });
  assert.equal(nextReplay, null, 'sliding to maxSeq must return to live (null)');
  const exitBtn = els.find((el) => el.props['data-action'] === 'exit-replay');
  assert.ok(exitBtn);
  nextReplay = 2;
  exitBtn.props.onClick();
  assert.equal(nextReplay, null);
});

test('board posts collapse long reference bodies to a summary while attention posts stay open', () => {
  const { SwarmBoardTab, BoardPostCard, boardPostSummary } = loadClientModule().__testables;

  const summary = boardPostSummary('# 迁移任务\n\n把 parser 拆成三个模块，并保留 **旧接口**。');
  assert.equal(summary.title, '迁移任务', 'the first heading line becomes the collapsed title');
  assert.equal(summary.excerpt, '把 parser 拆成三个模块，并保留 旧接口。', 'markdown markers are stripped from the excerpt');
  const singleLine = boardPostSummary('很长的单行正文'.repeat(40));
  assert.ok(singleLine.title.endsWith('…') && singleLine.title.length <= 60, 'a single long line is truncated to a title');
  assert.equal(singleLine.excerpt, '', 'a single-line body has no separate excerpt');

  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'antigravity', state: 'waiting' },
    { name: 'w1', role: 'worker', depth: 1, adapterId: 'qoder', state: 'waiting' },
    { name: 'w2', role: 'worker', depth: 1, adapterId: 'dsh', state: 'waiting' },
  ];
  const memberByName = new Map(members.map((m) => [m.name, m]));
  const longBrief = '# 迁移任务\n\n' + '派发正文很长。'.repeat(40);
  const longQuestion = '接口签名定了吗？' + '细节'.repeat(100);
  const posts = [
    { seq: 1, sender: 'coordinator', kind: 'brief', priority: 'normal', mentions: ['w1'], body: longBrief, createdAt: '2026-12-11T00:00:00.000Z' },
    { seq: 2, sender: 'w1', kind: 'question', priority: 'normal', mentions: ['coordinator'], body: longQuestion, createdAt: '2026-12-11T00:01:00.000Z' },
    { seq: 3, sender: 'w2', kind: 'ack', priority: 'normal', mentions: ['w1'], body: '收到', createdAt: '2026-12-11T00:02:00.000Z' },
  ];
  const detail = { swarm: { id: 'swarm_1', status: 'active', boardHeadSeq: 3 }, members, board: posts };
  const els = renderTree(SwarmBoardTab, {
    detail,
    orderedMembers: members,
    memberByName,
    boardFilter: 'all',
    setBoardFilter: () => {},
    boardMember: '',
    setBoardMember: () => {},
    boardQuery: '',
    setBoardQuery: () => {},
    postText: '',
    setPostText: () => {},
    postTarget: 'coordinator',
    setPostTarget: () => {},
    pending: '',
    sendPost: () => {},
  });

  assert.deepEqual(
    els.filter((el) => el.props.className === 'am-post').map((el) => el.props['data-collapsed']),
    ['true', 'false', 'false'],
    'the long brief starts collapsed; the attention question and the short ack start open',
  );
  assert.equal(els.filter((el) => el.props.className === 'am-post-summary').length, 1);
  assert.equal(els.filter((el) => el.props.className === 'am-post-body').length, 2);
  assert.equal(
    els.find((el) => el.props.className === 'am-post-summary-title')?.children.join(''),
    '迁移任务',
  );
  const toggleLabels = els
    .filter((el) => el.props.className === 'am-post-toggle')
    .map((el) => textOf(el));
  assert.ok(toggleLabels.includes(`展开全文（${longBrief.trim().length} 字）`), 'collapsed posts offer "show full text" with the char count');
  assert.ok(toggleLabels.includes('收起'), 'expanded long posts can be folded');

  // Flipping the toggle swaps the summary for the full markdown body and back.
  const cardProps = { post: posts[0], senderMember: members[0], memberByName, setBoardMember: () => {} };
  const collapsed = renderComponent(BoardPostCard, cardProps);
  const toggle = collapsed.find((el) => el.props.className === 'am-post-toggle');
  assert.equal(toggle.props['aria-expanded'], 'false');
  assert.ok(collapsed.some((el) => el.props.className === 'am-post-summary'));
  assert.ok(!collapsed.some((el) => el.props.className === 'am-post-body'));
  toggle.props.onClick();
  const expanded = rerenderComponent(BoardPostCard, cardProps);
  assert.equal(expanded.find((el) => el.props.className === 'am-post-toggle').props['aria-expanded'], 'true');
  assert.ok(expanded.some((el) => el.props.className === 'am-post-body'));
  assert.ok(!expanded.some((el) => el.props.className === 'am-post-summary'));
  expanded.find((el) => el.props.className === 'am-post-toggle').props.onClick();
  assert.ok(rerenderComponent(BoardPostCard, cardProps).some((el) => el.props.className === 'am-post-summary'));

  // Attention posts stay open by default even when long.
  const questionCard = renderComponent(BoardPostCard, { ...cardProps, post: posts[1] });
  assert.equal(questionCard.find((el) => el.props.className === 'am-post-toggle').props['aria-expanded'], 'true');
  assert.ok(questionCard.some((el) => el.props.className === 'am-post-body'));
});

test('board post header exposes reply link, review state and time', () => {
  const { SwarmBoardTab } = loadClientModule().__testables;
  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'antigravity', state: 'waiting' },
    { name: 'w1', role: 'worker', depth: 1, adapterId: 'qoder', state: 'waiting' },
  ];
  const memberByName = new Map(members.map((m) => [m.name, m]));
  const post = {
    seq: 7,
    sender: 'w1',
    kind: 'review_request',
    priority: 'normal',
    mentions: ['coordinator'],
    replyToSeq: 5,
    review: { taskSeq: 3, owner: 'w1', reviewer: 'coordinator', action: 'pass' },
    body: '已提交',
    createdAt: '2026-12-11T08:05:00.000Z',
  };
  const els = renderTree(SwarmBoardTab, {
    detail: { swarm: { id: 'swarm_1', status: 'active', boardHeadSeq: 7 }, members, board: [post] },
    orderedMembers: members,
    memberByName,
    boardFilter: 'all',
    setBoardFilter: () => {},
    boardMember: '',
    setBoardMember: () => {},
    boardQuery: '',
    setBoardQuery: () => {},
    postText: '',
    setPostText: () => {},
    postTarget: 'coordinator',
    setPostTarget: () => {},
    pending: '',
    sendPost: () => {},
  });

  const reply = els.find((el) => el.props.className === 'am-post-reply');
  assert.ok(reply, 'a reply post links back to the post it answers');
  assert.equal(textOf(reply), '↳ #5');
  assert.equal(reply.props.title, '跳到原帖 #5');
  assert.equal(reply.type, 'button');

  const review = els.find((el) => el.props.className === 'am-post-review');
  assert.ok(review, 'a review post shows its review state');
  assert.equal(review.props['data-action'], 'pass');
  assert.equal(textOf(review), '评审通过');
  assert.equal(review.props.title, '任务 #3 · @coordinator');

  const time = els.find((el) => el.props.className === 'am-post-time');
  assert.match(textOf(time), /^\d{2}:\d{2}$/, 'the header shows local HH:mm');
  assert.equal(time.props.title, post.createdAt);
});

test('board toolbar shows counts, filters by kind, and folds the replay scrubber behind a toggle', () => {
  const { SwarmBoardTab } = loadClientModule().__testables;
  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'antigravity', state: 'waiting' },
    { name: 'w1', role: 'worker', depth: 1, adapterId: 'qoder', state: 'waiting' },
  ];
  const memberByName = new Map(members.map((m) => [m.name, m]));
  const posts = [
    { seq: 1, sender: 'coordinator', kind: 'brief', priority: 'normal', mentions: ['w1'], body: '任务一', createdAt: '2026-12-11T00:00:00.000Z' },
    { seq: 2, sender: 'w1', kind: 'question', priority: 'normal', mentions: ['coordinator'], body: '疑问', createdAt: '2026-12-11T00:01:00.000Z' },
    { seq: 3, sender: 'coordinator', kind: 'result', priority: 'normal', mentions: ['coordinator'], body: '完成', createdAt: '2026-12-11T00:02:00.000Z' },
  ];
  const props = {
    detail: { swarm: { id: 'swarm_1', status: 'active', boardHeadSeq: 3 }, members, board: posts },
    orderedMembers: members,
    memberByName,
    boardFilter: 'all',
    setBoardFilter: () => {},
    boardMember: '',
    setBoardMember: () => {},
    boardQuery: '',
    setBoardQuery: () => {},
    boardKind: '',
    setBoardKind: () => {},
    postText: '',
    setPostText: () => {},
    postTarget: 'coordinator',
    setPostTarget: () => {},
    pending: '',
    sendPost: () => {},
    replaySeq: null,
    setReplaySeq: () => {},
  };

  const els = renderTree(SwarmBoardTab, props);
  assert.deepEqual(
    els.filter((el) => el.props.className === 'am-toolbar-count').map((el) => textOf(el)),
    ['3', '1'],
    'All counts every scoped post; Needs attention counts only attention posts',
  );
  const kindSelect = els.find((el) => el.type === 'select' && el.props['data-role'] === 'kind-filter');
  assert.ok(kindSelect, 'the toolbar exposes a kind filter');
  assert.deepEqual(
    kindSelect.children.map((option) => option.props.value),
    ['', 'brief', 'question', 'result'],
    'kind options follow the canonical order and list only kinds present on the board',
  );
  let pickedKind = 'unset';
  const withSpy = renderTree(SwarmBoardTab, { ...props, setBoardKind: (v) => { pickedKind = v; } });
  withSpy.find((el) => el.type === 'select' && el.props['data-role'] === 'kind-filter')
    .props.onChange({ target: { value: 'question' } });
  assert.equal(pickedKind, 'question');

  const filtered = renderTree(SwarmBoardTab, { ...props, boardKind: 'question' });
  assert.deepEqual(
    filtered.filter((el) => el.props.className === 'am-post').map((el) => el.props['data-seq']),
    [2],
    'the kind filter narrows the rendered posts',
  );

  // The scrubber row is hidden while live; the 回放 toggle reveals it.
  assert.ok(!els.some((el) => el.props.className === 'am-timeline-bar'), 'live mode does not spend a row on the scrubber');
  const toggle = els.find((el) => el.props['data-role'] === 'replay-toggle');
  assert.ok(toggle, 'live mode offers a compact replay toggle');
  assert.equal(toggle.props['aria-expanded'], 'false');
  const live = renderComponent(SwarmBoardTab, props);
  live.find((el) => el.props['data-role'] === 'replay-toggle').props.onClick();
  const opened = rerenderComponent(SwarmBoardTab, props);
  const bar = opened.find((el) => el.props['data-role'] === 'timeline-scrubber');
  assert.ok(bar, 'clicking the toggle opens the timeline scrubber');
  assert.equal(textOf(opened.find((el) => el.props.className === 'am-timeline-label')), '实时');
  assert.ok(opened.some((el) => el.type === 'input' && el.props.type === 'range'));
  opened.find((el) => el.props['data-role'] === 'replay-toggle').props.onClick();
  assert.ok(
    !rerenderComponent(SwarmBoardTab, props).some((el) => el.props['data-role'] === 'timeline-scrubber'),
    'toggling it off hides the scrubber again',
  );
});


test('composer switches to native DSH Stop button when Swarm or session is running, even when busyPairs is empty', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation, MeshComposer } = moduleExports.__testables;
  seedStore(store);

  const swarmDetail = {
    swarm: {
      id: 'swarm_running_1',
      status: 'active',
      goal: '迁移个人网页项目',
      coordinatorSessionId: 'acp-coord',
      permissionCeiling: 'workspace_full',
      autonomyMode: 'supervised',
    },
    coordinatorSessionId: 'acp-coord',
    members: [
      {
        name: 'coordinator',
        role: 'coordinator',
        adapterId: 'dsh',
        state: 'working',
        depth: 0,
        sessionId: 'acp-coord',
      },
    ],
    board: [],
    budget: { used: 0, limit: 30 },
  };
  store.swarms = [swarmDetail];
  store.targetBySession.set('dsh-1', 'dsh');
  store.bindings = {
    'dsh-1': { dshSessionId: 'dsh-1', adapterId: 'dsh', acpSessionId: 'acp-coord', cwd: 'D:/repo', messages: [{ id: 'm1', role: 'user', text: 'start' }] },
  };
  store.boundSessionByPair.set('dsh-1:dsh', 'acp-coord');
  store.sessions = [
    { session: { id: 'acp-coord', adapterId: 'dsh', status: 'running', cwd: 'D:/repo', updatedAt: '2026-12-14T00:00:00.000Z' } },
    { session: { id: 'acp-2', adapterId: 'qoder', status: 'running', cwd: 'D:/repo', updatedAt: '2026-12-14T00:00:00.000Z' } },
  ];
  store.busyPairs.clear();

  const fetcher = stubFetch((url) => jsonResponse({ cancelled: false, ok: true }));
  try {
    // 1. Active Swarm with working coordinator (and empty busyPairs) must render Stop button with native square SVG.
    const swarmEls = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    const stopBtn = findElement(
      swarmEls,
      (el) => el.type === 'button' && el.props.className === 'am-send-circle' && el.props['data-action'] === 'stop',
    );
    assert.ok(stopBtn, 'working Swarm must replace Send with Stop button even when busyPairs is empty');
    const stopSvg = stopBtn.children.find((child) => typeof child?.type === 'function');
    const stopTree = renderTree(stopSvg.type, stopSvg.props);
    assert.ok(
      stopTree.some((el) => el.type === 'rect' && el.props.rx === 3),
      'Stop button must render the native DSH rounded-square SVG',
    );

    await stopBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/sessions/acp-coord/cancel'),
      'clicking Stop during Swarm must cancel the running coordinator session',
    );

    // 2. Single-agent running session (even with empty busyPairs) must also show Stop button.
    store.swarms = [];
    store.targetBySession.set('dsh-1', 'qoder');
    store.boundSessionByPair.set('dsh-1:qoder', 'acp-2');
    const singleRunningEls = renderTree(MeshConversation, { sessionId: 'dsh-1' });
    assert.ok(
      findElement(
        singleRunningEls,
        (el) => el.type === 'button' && el.props.className === 'am-send-circle' && el.props['data-action'] === 'stop',
      ),
      'running single-agent session must render Stop button',
    );

    // 3. Idle composer with empty draft renders disabled native Send arrow SVG.
    const idleEls = renderTree(MeshComposer, {
      sessionId: 'dsh-1',
      adapterId: 'dsh',
      pair: 'dsh-1:dsh',
      busy: false,
      cwd: 'D:/repo',
      queue: [],
      onSend() {},
      onQueue() {},
      onCancel() {},
      onSteer() {},
      onDequeue() {},
    });
    const sendBtn = findElement(
      idleEls,
      (el) => el.type === 'button' && el.props.className === 'am-send-circle' && el.props['data-action'] === 'send',
    );
    assert.ok(sendBtn, 'idle composer must render Send button');
    assert.equal(sendBtn.props.disabled, true);
    const sendSvg = sendBtn.children.find((child) => typeof child?.type === 'function');
    const sendTree = renderTree(sendSvg.type, sendSvg.props);
    assert.ok(
      sendTree.some((el) => el.type === 'path' && String(el.props.d).startsWith('M8.3125 0.980183')),
      'Send button must render the native DSH arrow SVG',
    );
  } finally {
    fetcher.restore();
  }
});


test('SwarmMemberFocusView exposes native Stop button while worker is running and keeps Send when typing', async () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, SwarmMemberFocusView } = moduleExports.__testables;
  seedStore(store);
  store.swarms = [focusedSwarmDetail()];
  const detail = store.swarms[0];
  const worker = detail.members.find((member) => member.name === 'worker-a');
  worker.state = 'working';
  worker.sessionId = 'acp-2';
  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    let view = renderComponent(SwarmMemberFocusView, {
      member: worker,
      members: detail.members,
      swarmId: 'swarm_1',
      onBack() {},
    });
    const stopBtn = view.find((el) => el.props['data-role'] === 'member-focus-stop');
    assert.ok(stopBtn, 'running focused worker with empty draft must show Stop button');
    assert.equal(
      view.some((el) => el.props['data-role'] === 'member-focus-send'),
      false,
      'empty draft while running hides disabled Send so Stop owns the circle slot',
    );
    await stopBtn.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(
      fetcher.calls.some((call) => call.url === '/agent-mesh/api/sessions/acp-2/cancel'),
      'clicking member-focus-stop must cancel the worker session',
    );

    const input = view.find((el) => el.props['data-role'] === 'member-focus-input');
    input.props.onChange({ target: { value: '补充检查' } });
    view = rerenderComponent(SwarmMemberFocusView, {
      member: worker,
      members: detail.members,
      swarmId: 'swarm_1',
      onBack() {},
    });
    assert.ok(
      view.find((el) => el.props['data-role'] === 'member-focus-send'),
      'typing a draft in running focus view keeps Send available alongside Stop',
    );
  } finally {
    fetcher.restore();
  }
});


test('native DSH button styling and reactive font-size tokens follow DSH settings', async () => {
  const clientSource = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(clientSource);
  const stylesCss = await fs.readFile(path.join(uiDir, 'styles.css'), 'utf8');

  const circle = ruleBody(css, '.am-send-circle');
  assert.match(circle, /width:32px/);
  assert.match(circle, /height:32px/);
  assert.match(circle, /var\(--dsw-alias-button-info-fill/);
  assert.match(circle, /var\(--dsw-alias-label-on-color/);

  const bodyTokens = ruleBody(css, 'body,.am-root');
  assert.match(bodyTokens, /--am-font-base:var\(--dsh-content-font-size,14px\)/);
  assert.match(bodyTokens, /--am-code-base:var\(--dsh-code-font-size,11px\)/);
  assert.match(bodyTokens, /--am-text-md:var\(--dsh-content-font-size-secondary/);
  assert.match(bodyTokens, /--am-text-lg:var\(--am-font-base\)/);

  assert.match(ruleBody(css, '.am-msg'), /font-size:var\(--am-text-lg\)/);
  assert.match(stylesCss, /--dsh-content-font-size/);
});

test('a cold or incomplete DSH catalog is never evidence to close or delete another client’s chat', async () => {
  let snapshot = { phase: 'ready', byId: {} };
  const client = loadClientModule();
  client.apply(createFakeCtx({ sessions: { list: { getSnapshot: () => snapshot } } }));
  const { store } = client.__testables;
  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    store.applySnapshot({ sessions: SESSIONS, bindings: BINDINGS });
    snapshot = { phase: 'ready', byId: { 'dsh-1': {} } };
    store.applySnapshot({ bindings: BINDINGS });
    snapshot = { phase: 'ready' };
    store.applySnapshot({ bindings: BINDINGS });
    assert.equal(fetcher.calls.length, 0);
    assert.equal(store.isExternal('dsh-1'), true);
    snapshot = { phase: 'ready', byId: {} };
    store.applySnapshot({ bindings: BINDINGS });
    await Promise.resolve();
    assert.equal(fetcher.calls.filter((call) => call.options.method === 'DELETE').length, 1);
  } finally { fetcher.restore(); }
});

test('binding snapshots use the bound project and leave a native title and running status intact', async () => {
  const statuses = [], titles = [];
  const client = loadClientModule();
  client.apply(createFakeCtx({
    sessions: {
      list: { getSnapshot: () => ({ phase: 'ready', byId: { chat: { title: '用户标题' } } }) },
      handleSessionStatus: (id, active) => statuses.push([id, active]),
      binding: () => ({ session: { rename: (title) => titles.push(title) } }),
    },
    workspaces: { list: { getSnapshot: () => ({ items: [{ path: 'D:/unrelated' }] }) } },
  }));
  const { store } = client.__testables;
  const binding = { adapterId: 'qoder', title: '旧标题', acpSessionId: 'live', hasMessages: true, cwd: 'D:/bound' };
  const snapshot = (status) => store.applySnapshot({ bindings: { chat: binding },
    sessions: [{ session: { id: 'live', adapterId: 'qoder', status } }],
  });
  snapshot('running'); snapshot('running'); snapshot('idle');
  assert.deepEqual(statuses, [['chat', true], ['chat', false]]);
  assert.deepEqual(titles, []);
  store.sseState = 'open';
  const fetcher = stubFetch(() => jsonResponse({ ok: true }));
  try {
    await store.setTarget('chat', 'qoder');
    const save = fetcher.calls.find((call) => call.url.endsWith('/bindings/chat'));
    assert.equal(JSON.parse(save.options.body).cwd, 'D:/bound');
    assert.equal(JSON.parse(save.options.body).title, '用户标题');
  } finally { fetcher.restore(); }
});


function memoryWidthStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
  };
}

function setTestGlobal(name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  };
}

function fakeWidthBody(column, endInset = 0) {
  const styles = new Map();
  return {
    offsetWidth: column,
    styles,
    style: {
      setProperty(name, value) { styles.set(name, String(value)); },
      removeProperty(name) { styles.delete(name); },
    },
    querySelector(selector) {
      return selector === '[data-conversation-scroll]' ? { paddingInlineEnd: `${endInset}px` } : null;
    },
  };
}

function fakeWidthHandle(body, mesh = null) {
  const styles = new Map();
  const attributes = new Map();
  const calls = [];
  const captured = new Set();
  return {
    styles,
    attributes,
    calls,
    style: { setProperty(name, value) { styles.set(name, String(value)); } },
    closest(selector) {
      if (selector === '[data-conversation-content]') return body;
      if (selector === '.am-mesh') return mesh;
      return null;
    },
    setPointerCapture(id) { captured.add(id); calls.push(['capture', id]); },
    releasePointerCapture(id) { captured.delete(id); calls.push(['release', id]); },
    hasPointerCapture(id) { return captured.has(id); },
    toggleAttribute(name, force) { attributes.set(name, Boolean(force)); },
    getBoundingClientRect() { return { top: 10 }; },
  };
}

test('conversation width preferences mirror native bounds, adaptive width and corrupt-value fallback', () => {
  const moduleExports = loadClientModule();
  const {
    CONVERSATION_WIDTH_KEY,
    CONVERSATION_CONTENT_MIN,
    CONVERSATION_EDGE_BUDGET,
    readWidthPreference,
    resolveContentWidth,
    writeWidthPreference,
  } = moduleExports.__testables;
  assert.equal(CONVERSATION_WIDTH_KEY, 'dsh.conversation.contentWidth');
  assert.equal(CONVERSATION_CONTENT_MIN, 640);
  assert.equal(CONVERSATION_EDGE_BUDGET, 176);
  assert.equal(resolveContentWidth(1400, null), 880, 'wide columns cap at 880px adaptively');
  assert.equal(resolveContentWidth(1200, null), 768, 'mid columns follow 64% of the column');
  assert.equal(resolveContentWidth(800, null), 680, 'narrow columns keep the native 680px floor');
  assert.equal(resolveContentWidth(1400, 900), 900);
  assert.equal(resolveContentWidth(1400, 300), 640, 'preferences clamp up to the 640px floor');
  assert.equal(resolveContentWidth(900, 1000), 724, 'preferences clamp down to column minus 176px');
  assert.equal(resolveContentWidth(1400, 2000), 1224);

  const storage = memoryWidthStorage({ [CONVERSATION_WIDTH_KEY]: '912' });
  assert.equal(readWidthPreference(storage), 912);
  for (const raw of ['0', '-10', 'abc', '', 'Infinity']) {
    storage.setItem(CONVERSATION_WIDTH_KEY, raw);
    assert.equal(readWidthPreference(storage), null, `invalid preference ${JSON.stringify(raw)}`);
  }
  storage.removeItem(CONVERSATION_WIDTH_KEY);
  assert.equal(readWidthPreference(storage), null);
  assert.equal(writeWidthPreference(1000.4, storage), true);
  assert.equal(storage.getItem(CONVERSATION_WIDTH_KEY), '1000.4');
  assert.equal(readWidthPreference(storage), 1000.4);

  const warnings = [];
  const previousWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const broken = {
      getItem() { throw new Error('storage denied'); },
      setItem() { throw new Error('storage denied'); },
    };
    assert.equal(readWidthPreference(broken), null);
    assert.equal(writeWidthPreference(900, broken), false);
    assert.equal(warnings.length, 2, 'storage failures stay observable');
  } finally {
    console.warn = previousWarn;
  }
});

test('conversation width handles mirror native strips and hide duplicate native handles during takeover', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const css = extractCssTemplate(source);
  assert.match(ruleBody(css, '.am-mesh'), /position:relative/);
  assert.match(ruleBody(css, '.am-width-handle'), /position:absolute/);
  assert.match(ruleBody(css, '.am-width-handle'), /cursor:col-resize/);
  assert.match(
    ruleBody(css, '.am-width-handle[data-side="left"]'),
    /right:calc\(50% \+ var\(--dsh-chat-content-width/,
  );
  assert.match(
    ruleBody(css, '.am-width-handle[data-side="right"]'),
    /left:calc\(50% \+ var\(--dsh-chat-content-width/,
  );
  const leftBody = ruleBody(css, '.am-width-handle[data-side="left"]');
  assert.match(leftBody, /var\(--am-column-width/);
  assert.match(leftBody, /var\(--dsh-chat-end-inset/);
  assert.match(leftBody, /- 48px/, 'the strip clamps to the native gutters and safe zones');
  assert.match(ruleBody(css, '.am-width-handle::after'), /--am-width-handle-pointer-y/);
  assert.match(ruleBody(css, '.am-width-handle[data-dragging]::after'), /opacity:1/);
  assert.match(
    ruleBody(css, '[data-conversation-content]:has(.am-mesh:not(.am-mesh-blank):not(.am-mesh-pane)) [data-width-handle]'),
    /display:none !important/,
  );
});

test('takeover width handles render beside the transcript but never in the pane or empty hero', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation } = moduleExports.__testables;
  seedStore(store);
  store.targetBySession.set('dsh-1', 'qoder');
  store.boundSessionByPair.set('dsh-1:qoder', 'acp-2');
  store.messagesByPair.set('dsh-1:qoder', [{ id: 'm1', role: 'user', text: '继续' }]);
  const sides = (props) => renderTree(MeshConversation, { sessionId: 'dsh-1', ...props })
    .filter((element) => element.props && element.props['data-am-width-handle'])
    .map((element) => element.props['data-am-width-handle']);
  assert.deepEqual(sides({}), ['left', 'right']);
  assert.deepEqual(sides({ inPane: true }), [], 'the right dock pane keeps its own width');
  store.messagesByPair.delete('dsh-1:qoder');
  assert.deepEqual(sides({}), [], 'an empty takeover has no transcript column to resize');
});

test('focused member takeover renders the same width handles when it shows a transcript', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, SwarmMemberFocusView } = moduleExports.__testables;
  seedStore(store);
  const detail = focusedSwarmDetail();
  const worker = detail.members.find((member) => member.name === 'worker-a');
  store.swarms = [detail];
  store.sessions = [{
    session: {
      id: 'acp-1',
      adapterId: 'qoder',
      status: 'idle',
      cwd: 'D:/repo',
      updatedAt: '2026-12-11T00:00:00.000Z',
    },
  }];
  store.sessionFeedBySessionId.set('acp-1', [{ id: 'f1', role: 'assistant', text: '成员回复' }]);
  const elements = renderTree(SwarmMemberFocusView, {
    member: worker,
    members: detail.members,
    swarmId: 'swarm_1',
    permissionCeiling: 'workspace_full',
    onBack() {},
  });
  const sides = elements
    .filter((element) => element.props && element.props['data-am-width-handle'])
    .map((element) => element.props['data-am-width-handle']);
  assert.deepEqual(sides, ['left', 'right']);
});

test('conversation width handles drag the host width axis, clamp, persist, cancel and scroll', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, MeshConversation, CONVERSATION_WIDTH_KEY } = moduleExports.__testables;
  seedStore(store);
  store.targetBySession.set('dsh-1', 'qoder');
  store.boundSessionByPair.set('dsh-1:qoder', 'acp-2');
  store.messagesByPair.set('dsh-1:qoder', [{ id: 'm1', role: 'user', text: '拖动宽度' }]);
  const elements = renderTree(MeshConversation, { sessionId: 'dsh-1' });
  const left = elements.find((element) => element.props?.['data-am-width-handle'] === 'left');
  const right = elements.find((element) => element.props?.['data-am-width-handle'] === 'right');
  assert.ok(left && right, 'both width handles must render');

  const storage = memoryWidthStorage({ [CONVERSATION_WIDTH_KEY]: '900' });
  const restoreStorage = setTestGlobal('localStorage', storage);
  const restoreRaf = setTestGlobal('requestAnimationFrame', undefined);
  const restoreCancelRaf = setTestGlobal('cancelAnimationFrame', undefined);
  const restoreComputed = setTestGlobal('getComputedStyle', (element) => ({
    paddingInlineEnd: element?.paddingInlineEnd ?? '0px',
    lineHeight: '20px',
  }));
  try {
    const down = (target, x, y = 30) => ({
      button: 0, pointerId: 7, clientX: x, clientY: y, preventDefault() {}, currentTarget: target,
    });
    const move = (target, x, y = 60) => ({ pointerId: 7, clientX: x, clientY: y, currentTarget: target });
    const up = (target, x, y = 60) => ({ pointerId: 7, clientX: x, clientY: y, currentTarget: target });

    // Right handle: outward travel grows the centered column by twice the pointer delta.
    const body = fakeWidthBody(1400);
    const target = fakeWidthHandle(body);
    right.props.onPointerDown(down(target, 500));
    assert.equal(target.attributes.get('data-dragging'), true);
    assert.ok(target.calls.some(([kind]) => kind === 'capture'));
    right.props.onPointerMove(move(target, 560));
    assert.equal(body.styles.get('--dsh-chat-user-width'), '1020px');
    assert.equal(target.styles.get('--am-width-handle-pointer-y'), '50px');
    right.props.onPointerUp(up(target, 560));
    assert.equal(storage.getItem(CONVERSATION_WIDTH_KEY), '1020');
    assert.equal(body.styles.get('--dsh-conversation-column-width'), '1400px');
    assert.equal(body.styles.get('--dsh-chat-user-width'), '1020px');
    assert.equal(target.attributes.get('data-dragging'), false);
    assert.ok(target.calls.some(([kind]) => kind === 'release'));

    // Left handle: moving left grows the column outward.
    left.props.onPointerDown(down(target, 500));
    left.props.onPointerMove(move(target, 450));
    assert.equal(body.styles.get('--dsh-chat-user-width'), '1120px');
    left.props.onPointerUp(up(target, 450));
    assert.equal(storage.getItem(CONVERSATION_WIDTH_KEY), '1120');

    // Clamp against the host column's native 176px edge budget.
    right.props.onPointerDown(down(target, 500));
    right.props.onPointerMove(move(target, 900));
    assert.equal(body.styles.get('--dsh-chat-user-width'), '1224px');
    right.props.onPointerUp(up(target, 900));
    assert.equal(storage.getItem(CONVERSATION_WIDTH_KEY), '1224');

    // Pointer cancel abandons the drag and restores the saved preference.
    storage.setItem(CONVERSATION_WIDTH_KEY, '850');
    left.props.onPointerDown(down(target, 500));
    left.props.onPointerMove(move(target, 400));
    assert.equal(body.styles.get('--dsh-chat-user-width'), '1050px');
    left.props.onPointerCancel({ currentTarget: target });
    assert.equal(body.styles.get('--dsh-chat-user-width'), '850px');
    assert.equal(storage.getItem(CONVERSATION_WIDTH_KEY), '850');
    assert.equal(target.attributes.get('data-dragging'), false);

    // A press-only gesture never overwrites a wider saved preference with a window-clamped display.
    storage.setItem(CONVERSATION_WIDTH_KEY, '1000');
    const narrowBody = fakeWidthBody(800);
    const narrowTarget = fakeWidthHandle(narrowBody);
    right.props.onPointerDown(down(narrowTarget, 500));
    right.props.onPointerUp(up(narrowTarget, 500));
    assert.equal(storage.getItem(CONVERSATION_WIDTH_KEY), '1000');
    assert.equal(narrowBody.styles.get('--dsh-chat-user-width'), '640px');

    // A scrollport with an inline-end reserve pins the end edge, so width follows travel 1:1.
    storage.setItem(CONVERSATION_WIDTH_KEY, '900');
    const insetBody = fakeWidthBody(1400, 12);
    const insetTarget = fakeWidthHandle(insetBody);
    right.props.onPointerDown(down(insetTarget, 500));
    right.props.onPointerMove(move(insetTarget, 560));
    assert.equal(insetBody.styles.get('--dsh-chat-user-width'), '960px');
    right.props.onPointerCancel({ currentTarget: insetTarget });
    assert.equal(insetBody.styles.get('--dsh-chat-user-width'), '900px');

    // Wheel over a strip scrolls the plugin transcript, not the hidden native scrollport.
    const scrolls = [];
    const scroller = {
      clientHeight: 200,
      scrollBy(options) { scrolls.push(options.top); },
    };
    const mesh = {
      querySelector(selector) { return selector === '.am-mesh-body' ? scroller : null; },
    };
    const wheelTarget = {
      closest(selector) { return selector === '.am-mesh' ? mesh : null; },
    };
    const wheel = (deltaY, deltaMode, ctrlKey = false) => ({
      ctrlKey, deltaY, deltaMode, currentTarget: wheelTarget,
    });
    right.props.onWheel(wheel(48, 0));
    right.props.onWheel(wheel(2, 1));
    right.props.onWheel(wheel(1.5, 2));
    right.props.onWheel(wheel(48, 0, true));
    assert.deepEqual(scrolls, [48, 40, 300]);
  } finally {
    restoreStorage();
    restoreRaf();
    restoreCancelRaf();
    restoreComputed();
  }
});

test('SwarmTopology auto-fits, wraps narrow rows, and exposes compact card actions', () => {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
  const hooks = { state: [], refs: [], layout: [] };
  let stateIndex = 0;
  let refIndex = 0;
  let layoutIndex = 0;
  let created = [];
  const react = {
    createElement: (type, props, ...children) => {
      const element = { type, props: props || {}, children };
      created.push(element);
      return element;
    },
    Fragment: 'Fragment',
    useState: (initial) => {
      const index = stateIndex++;
      if (!(index in hooks.state)) hooks.state[index] = typeof initial === 'function' ? initial() : initial;
      return [
        hooks.state[index],
        (next) => {
          hooks.state[index] = typeof next === 'function' ? next(hooks.state[index]) : next;
        },
      ];
    },
    useRef: (initial) => {
      const index = refIndex++;
      if (!(index in hooks.refs)) hooks.refs[index] = { current: initial === undefined ? null : initial };
      return hooks.refs[index];
    },
    useLayoutEffect: (effect, deps) => {
      const index = layoutIndex++;
      const previous = hooks.layout[index];
      if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps?.[i]))) {
        hooks.layout[index] = { fn: effect, deps };
        effect();
      }
    },
    useEffect: () => {},
  };
  const mod = loaded.factory((name) => {
    if (name === 'react') return react;
    if (name.startsWith('@deepseek-ai/dsh-client-ui-primitives')) return null;
    assert.fail('unexpected require(' + name + ')');
  });
  const { SwarmTopology, TOPO_OVERVIEW_SCALE, topologyFitScale, topologyUsesOverview, topologyWrapColumns } = mod.__testables;
  assert.equal(TOPO_OVERVIEW_SCALE, 0.72);
  assert.equal(topologyFitScale(0, 1140), 1, 'unmeasured viewport must fall back to 1:1');
  assert.equal(topologyFitScale(2000, 1140), 1, 'fit must never magnify a small graph');
  assert.ok(Math.abs(topologyFitScale(600, 1140) - 600 / 1140) < 1e-12);
  assert.equal(topologyUsesOverview(0.72), false, 'the compact threshold starts below 0.72');
  assert.equal(topologyUsesOverview(0.719), true);
  assert.equal(topologyWrapColumns(0), 0, 'unmeasured containers keep the original single-row layout');
  assert.equal(topologyWrapColumns(160), 1);
  assert.equal(topologyWrapColumns(600), 2);
  assert.equal(topologyWrapColumns(1005), 3);

  const css = extractCssTemplate(source);
  assert.match(ruleBody(css, '.am-topo-viewport'), /overflow:hidden/);
  assert.doesNotMatch(ruleBody(css, '.am-topo-viewport'), /overflow-x:auto/);
  assert.match(ruleBody(css, '.am-topo-canvas'), /transform-origin:top left/);
  assert.match(ruleBody(css, '.am-topo-node[data-compact="true"]'), /justify-content:center/);
  assert.match(ruleBody(css, '.am-topo-node[data-compact="true"] .am-topo-name'), /font-size:28px/);
  assert.match(ruleBody(css, '.am-topo-selection'), /display:flex/);

  const members = [
    { name: 'coordinator', role: 'coordinator', depth: 0, adapterId: 'antigravity', state: 'waiting', sessionId: 's-coord' },
    { name: 'analysis', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'working', sessionId: 's-a' },
    { name: 'catalog', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'qoder', state: 'working', sessionId: 's-b' },
    { name: 'cli', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'dsh', state: 'working', sessionId: 's-c' },
    { name: 'http', role: 'worker', depth: 1, spawnedBy: 'coordinator', adapterId: 'dsh', state: 'waiting', sessionId: 's-d' },
  ];
  const selected = [];
  const paused = [];
  const added = [];
  const props = {
    id: 'auto-fit',
    members,
    edges: [],
    onSelectMember: (name) => selected.push(name),
    onPause: (name) => paused.push(name),
    onAddChild: (name) => added.push(name),
  };
  const renderAt = (viewportWidth, overrides = {}) => {
    const renderProps = { ...props, ...overrides };
    let tree;
    for (let pass = 0; pass < 2; pass += 1) {
      stateIndex = 0;
      refIndex = 0;
      layoutIndex = 0;
      created = [];
      hooks.refs[0] = { current: { clientWidth: viewportWidth } };
      hooks.layout.length = 0;
      tree = SwarmTopology(renderProps);
    }
    const rendered = [];
    const visit = (node) => {
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
        return;
      }
      if (!node || typeof node !== 'object') return;
      rendered.push(node);
      for (const child of node.children || []) visit(child);
    };
    visit(tree);
    return rendered;
  };
  const byClass = (elements, name) => elements.filter((el) => el.props.className === name);
  const transformScale = (style) => {
    const match = /^scale\(([^)]+)\)$/.exec(style.transform || '');
    assert.ok(match, 'canvas must scale through a CSS transform');
    return Number(match[1]);
  };

  const unmeasured = renderAt(0);
  assert.equal(byClass(unmeasured, 'am-topo-viewport')[0].props['data-overview'], 'false');
  assert.ok(byClass(unmeasured, 'am-topo-card-summary').length > 0);

  const nodeByTitle = (elements, name) =>
    byClass(elements, 'am-topo-node').find((el) =>
      String(el.props.title || '').startsWith(`@${name} `),
    );
  const descendants = (root) => {
    const out = [];
    const visit = (node) => {
      if (Array.isArray(node)) {
        for (const child of node) visit(child);
        return;
      }
      if (!node || typeof node !== 'object') return;
      out.push(node);
      for (const child of node.children || []) visit(child);
    };
    visit(root.children || []);
    return out;
  };

  const wrapped = renderAt(600);
  const wrappedViewport = byClass(wrapped, 'am-topo-viewport')[0];
  const wrappedFrame = byClass(wrapped, 'am-topo-frame')[0];
  const wrappedCanvas = byClass(wrapped, 'am-topo-canvas')[0];
  assert.equal(wrappedViewport.props['data-overview'], 'false');
  assert.ok(
    Math.abs(transformScale(wrappedCanvas.props.style) - 1) < 1e-12,
    'narrow rows reflow at full readable size instead of shrinking into unreadable text',
  );
  assert.ok(Math.abs(Number.parseFloat(wrappedFrame.props.style.width) - 572) < 1e-6);
  assert.ok(Math.abs(Number.parseFloat(wrappedFrame.props.style.height) - 474) < 1e-6);
  const wrappedNodes = byClass(wrapped, 'am-topo-node');
  assert.equal(wrappedNodes.length, 5);
  assert.ok(wrappedNodes.every((el) => el.props['data-compact'] === 'false'));
  assert.equal(byClass(wrapped, 'am-topo-card-summary').length, 5);
  assert.ok(byClass(wrapped, 'am-topo-actions').length > 0);
  const wrappedCoordinator = nodeByTitle(wrapped, 'coordinator');
  const wrappedAnalysis = nodeByTitle(wrapped, 'analysis');
  const wrappedCatalog = nodeByTitle(wrapped, 'catalog');
  const wrappedCli = nodeByTitle(wrapped, 'cli');
  const wrappedHttp = nodeByTitle(wrapped, 'http');
  assert.ok(wrappedCoordinator && wrappedAnalysis && wrappedCatalog && wrappedCli && wrappedHttp);
  assert.equal(wrappedCoordinator.props.style.left, '154px');
  assert.equal(wrappedCoordinator.props.style.top, '12px');
  assert.equal(wrappedAnalysis.props.style.left, '12px');
  assert.equal(wrappedAnalysis.props.style.top, '174px');
  assert.equal(wrappedCatalog.props.style.left, '296px');
  assert.equal(wrappedCatalog.props.style.top, '174px');
  assert.equal(wrappedCli.props.style.top, '336px');
  assert.equal(wrappedHttp.props.style.top, '336px');
  assert.notEqual(
    wrappedAnalysis.props.style.top,
    wrappedCli.props.style.top,
    'four workers wrap into two visual rows at 600px',
  );
  assert.equal(
    byClass(wrapped, 'am-topo-selection').length,
    0,
    'full-size wrapped cards already expose their own action buttons',
  );

  const stacked = renderAt(400);
  assert.ok(
    Math.abs(transformScale(byClass(stacked, 'am-topo-canvas')[0].props.style) - 1) < 1e-12,
  );
  assert.equal(Number.parseFloat(byClass(stacked, 'am-topo-frame')[0].props.style.width), 288);
  assert.equal(nodeByTitle(stacked, 'coordinator').props.style.top, '12px');
  assert.equal(nodeByTitle(stacked, 'analysis').props.style.top, '174px');
  assert.equal(nodeByTitle(stacked, 'catalog').props.style.top, '336px');
  assert.equal(nodeByTitle(stacked, 'http').props.style.top, '660px');
  assert.equal(nodeByTitle(stacked, 'catalog').props.style.left, '12px');

  const compact = renderAt(180);
  const compactViewport = byClass(compact, 'am-topo-viewport')[0];
  const compactFrame = byClass(compact, 'am-topo-frame')[0];
  const compactCanvas = byClass(compact, 'am-topo-canvas')[0];
  const compactScale = transformScale(compactCanvas.props.style);
  assert.equal(compactViewport.props['data-overview'], 'true');
  assert.ok(Math.abs(compactScale - 180 / 288) < 1e-12);
  assert.ok(Math.abs(Number.parseFloat(compactFrame.props.style.width) - 180) < 1e-6);
  assert.ok(Math.abs(Number.parseFloat(compactFrame.props.style.height) - 798 * compactScale) < 1e-6);
  const compactNodes = byClass(compact, 'am-topo-node');
  assert.equal(compactNodes.length, 5);
  assert.ok(compactNodes.every((el) => el.props['data-compact'] === 'true'));
  assert.equal(byClass(compact, 'am-topo-avatar-bg').length, 5);
  assert.equal(byClass(compact, 'am-topo-name').length, 5);
  assert.equal(byClass(compact, 'am-topo-status-dot').length, 5);
  assert.equal(byClass(compact, 'am-topo-meta').length, 0);
  assert.equal(byClass(compact, 'am-topo-card-summary').length, 0);
  assert.equal(byClass(compact, 'am-topo-card-scope').length, 0);
  assert.equal(byClass(compact, 'am-topo-actions').length, 0);
  assert.equal(
    compact.filter((el) => el.type === 'button').length,
    0,
    'compact cards themselves expose no shrunken action buttons',
  );
  assert.equal(
    byClass(compact, 'am-topo-selection').length,
    0,
    'the action bar appears only after a compact card is selected',
  );
  const analysisNode = nodeByTitle(compact, 'analysis');
  assert.ok(analysisNode, 'compact node remains a selectable card');
  analysisNode.props.onClick();
  assert.deepEqual(selected, ['analysis'], 'clicking a compact node keeps the existing selection path');

  const compactSelected = renderAt(180, { selectedName: 'analysis' });
  const selection = byClass(compactSelected, 'am-topo-selection')[0];
  assert.ok(selection, 'selecting a compact node exposes the normal-size action bar');
  assert.equal(selection.props['data-role'], 'topology-selection-actions');
  const selectionParts = descendants(selection);
  assert.ok(
    selectionParts.some(
      (el) => el.props.className === 'am-topo-selection-name' && textOf(el) === '@analysis',
    ),
  );
  const selectionButtons = selectionParts.filter((el) => el.type === 'button');
  assert.deepEqual(
    selectionButtons.map((el) => el.props['data-role']),
    ['pause', 'add-child'],
    'the action bar mirrors the existing pause and add-child actions',
  );
  selectionButtons[0].props.onClick({ stopPropagation() {} });
  selectionButtons[1].props.onClick({ stopPropagation() {} });
  assert.deepEqual(paused, ['analysis']);
  assert.deepEqual(added, ['analysis']);

  const wide = renderAt(1005);
  const wideViewport = byClass(wide, 'am-topo-viewport')[0];
  const wideCanvas = byClass(wide, 'am-topo-canvas')[0];
  const wideFrame = byClass(wide, 'am-topo-frame')[0];
  const wideScale = transformScale(wideCanvas.props.style);
  assert.equal(wideViewport.props['data-overview'], 'false');
  assert.ok(Math.abs(wideScale - 1005 / 1140) < 1e-12);
  assert.ok(Math.abs(Number.parseFloat(wideFrame.props.style.width) - 1005) < 1e-6);
  const wideNodes = byClass(wide, 'am-topo-node');
  assert.equal(wideNodes.length, 5);
  assert.ok(wideNodes.every((el) => el.props['data-compact'] === 'false'));
  assert.equal(byClass(wide, 'am-topo-card-summary').length, 5);
  assert.ok(byClass(wide, 'am-topo-actions').length > 0);
  assert.ok(byClass(wide, 'am-topo-meta').length > 0);

  const peerWrapped = renderAt(400, {
    edges: [
      {
        pairKey: 'analysis|catalog',
        from: 'analysis',
        to: 'catalog',
        directed: true,
        hops: 1,
        latest: false,
        paused: false,
      },
    ],
  });
  assert.equal(
    byClass(peerWrapped, 'am-topo-edge peer').length,
    1,
    'same-depth peers stay dashed even when wrapping puts them on different visual rows',
  );
});

test('board tab count reflects boardHeadSeq and board shows truncation notice when window is sliced', () => {
  const moduleExports = loadClientModule();
  moduleExports.apply(createFakeCtx(SESSION_SERVICES));
  const { store, RightPaneSwarm } = moduleExports.__testables;
  seedStore(store);
  const detail = swarmDetail();
  detail.swarm.boardHeadSeq = 86;
  detail.board = [
    {
      seq: 85,
      sender: 'user',
      mentions: ['coordinator'],
      kind: 'directive',
      priority: 'normal',
      body: 'check progress',
      createdAt: '2026-12-17T14:37:00.000Z',
    },
    {
      seq: 86,
      sender: 'user',
      mentions: ['worker-a'],
      kind: 'directive',
      priority: 'normal',
      body: 'continue',
      createdAt: '2026-12-17T14:48:00.000Z',
    },
  ];
  store.swarms = [detail];
  store.rightSwarmId = detail.swarm.id;
  store.rightSwarmTab = 'board';

  const els = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
  const tabLabels = els
    .filter((el) => el.type === 'button' && el.props.className === 'am-tab')
    .map((el) => textOf(el));
  assert.equal(tabLabels[1], '看板 (86)', 'board tab shows total boardHeadSeq rather than loaded window length');

  const notice = els.find((el) => el.props?.['data-role'] === 'board-truncated-notice');
  assert.ok(notice, 'truncated board renders a lightweight window notice');
  assert.equal(textOf(notice), '仅显示最近 2 条，共 86 条');

  // When all posts are loaded (headSeq === board.length), no truncation notice is rendered.
  detail.swarm.boardHeadSeq = detail.board.length;
  const fullEls = renderTree(RightPaneSwarm, { sessionId: 'dsh-1' });
  const fullTabLabels = fullEls
    .filter((el) => el.type === 'button' && el.props.className === 'am-tab')
    .map((el) => textOf(el));
  assert.equal(fullTabLabels[1], '看板 (2)');
  assert.equal(
    fullEls.find((el) => el.props?.['data-role'] === 'board-truncated-notice'),
    undefined,
    'full board does not show truncation notice',
  );
});
