import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

function extractCssTemplate(source) {
  const marker = 'const CSS = `';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'client.js must keep its styles in a `const CSS = \\`...\\`` template');
  const from = start + marker.length;
  const end = source.indexOf('`;', from);
  assert.notEqual(end, -1, 'unterminated CSS template in client.js');
  return source.slice(from, end);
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

function loadClientModule() {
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
    useEffect: () => {},
    useRef: () => ({ current: null }),
  };
  return loaded.factory((name) => {
    assert.equal(name, 'react', `unexpected require(${name}) from client.js`);
    return fakeReact;
  });
}

/** Renders a component with the fake React above; hooks restart for every render. */
function renderComponent(component, props) {
  createdElements.length = 0;
  hookIndex = 0;
  hookState.length = 0;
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
  return {
    slotRegistrations,
    injected,
    locale: { bind: () => (key) => key, register: () => {} },
    effect: (fn) => {
      const cleanup = fn();
      return () => cleanup?.();
    },
    slots: {
      inject: (_name, fn) => {
        fn();
        return () => {};
      },
      register: (meta, component) => {
        slotRegistrations.push({ meta, component });
        return () => {};
      },
    },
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

function swarmDetail() {
  return {
    swarm: {
      id: 'swarm_1',
      title: null,
      goal: '并行实现 parser',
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
  const code = source.split(extractCssTemplate(source)).join('');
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
    store.reportError(new Error("Missing required string field 'prompt'."), '发送失败');
    assert.equal(store.lastError, '发送失败：请求缺少必填内容');
    assert.ok(!store.lastError.includes('prompt'), 'the UI must not leak protocol field names');
  } finally {
    failing.restore();
  }
});

test('merge keeps the strategy and commitMessage the console already sends', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  assert.equal(
    (source.match(/'\/merge'/g) || []).length,
    1,
    'Diff/Merge/Close must have one implementation; a second /merge call is a copy that can drop parameters again',
  );

  const { mergeSession, WorktreeActions } = loadClientModule().__testables;
  const fetcher = stubFetch(() => jsonResponse({ ok: true, merged: true, targetBranch: 'main' }));
  try {
    await mergeSession('s1', { dryRun: true, strategy: 'squash', commitMessage: 'chore: merge' });
    assert.deepEqual(JSON.parse(fetcher.calls[0].options.body), {
      strategy: 'squash',
      dryRun: true,
      commitMessage: 'chore: merge',
    });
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
    store.sessions = [{ session: { id: 's1', status: 'idle' } }];
    store.connectSse();
    const es = instances[0];
    assert.equal(typeof es.onerror, 'function', 'a disconnect without onerror is invisible to the user');

    es.onerror();
    assert.equal(store.sseState, 'error');
    assert.match(store.lastError, /重连/);

    es.onopen();
    assert.equal(store.sseState, 'open');
    assert.equal(store.lastError, '', 'reconnecting must clear the disconnect notice');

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

test('every status badge is rendered by the single StatusPill', async () => {
  const source = await fs.readFile(path.join(uiDir, 'client.js'), 'utf8');
  const code = source.split(extractCssTemplate(source)).join('');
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

test('starting a swarm defaults to the current session, discovered adapters and the last prompt', async () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, SwarmStartForm } = moduleExports.__testables;
  seedStore(store);

  const elements = renderComponent(SwarmStartForm, {});

  const selects = elements.filter((element) => element.type === 'select');
  assert.equal(
    selects.length,
    1,
    'the coordinator is the only choice left; a permission ceiling control is a step the default removes',
  );
  assert.equal(
    selects[0].props.value,
    'acp-1',
    'the coordinator must default to the mesh session bound to the current DSH session',
  );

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
      },
      'one click sends the defaults; a permission ceiling or title in the body is a step the user never took',
    );
  } finally {
    fetcher.restore();
  }
});

test('the swarm card shows signal direction, urgency and what every member is blocked on', () => {
  const moduleExports = loadClientModule();
  const ctx = createFakeCtx(SESSION_SERVICES);
  moduleExports.apply(ctx);
  const { store, SwarmCard, directedEdges, memberSignals } = moduleExports.__testables;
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

  const elements = renderTree(SwarmCard, { detail });

  const svg = findElement(elements, (element) => element.type === 'svg');
  assert.ok(svg, 'the topology must be drawn, not described');
  const nodes = elements.filter((element) => element.props.className === 'am-topo-node');
  assert.equal(nodes.length, 3);
  const lines = elements.filter((element) => element.type === 'line');
  assert.equal(lines.length, 2);
  assert.ok(
    lines.every((line) => String(line.props['marker-end'] || '').startsWith('url(#am-arrow-')),
    'a directed edge must carry an arrow head, otherwise the picture does not say who sends to whom',
  );
  assert.ok(
    lines.some((line) => String(line.props.className).includes('paused')),
    'a paused pair must be visible in the topology',
  );

  const urgent = elements.filter(
    (element) => element.props.className === 'am-post' && element.props['data-urgent'] === 'true',
  );
  assert.equal(urgent.length, 1);
  const urgentPill = elements.find(
    (element) =>
      String(element.props.className || '').startsWith('am-pill') && textOf(element) === '紧急',
  );
  assert.ok(urgentPill, 'an urgent post must be marked with the shared status badge');

  const arrows = elements.filter((element) => textOf(element) === '→');
  assert.equal(arrows.length, 4, 'every visible post shows sender → mentions');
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
