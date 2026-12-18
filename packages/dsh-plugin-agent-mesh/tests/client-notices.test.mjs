import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Notice queue, realtime-link indicator and the "no agent found" empty state, rendered through the
 * built client.js with a recording fake React (the same harness shape as client-invariants).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');

let created = [];

function loadClientModule(windowExtras = {}) {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  new Function('window', source)({
    __ModuleLoader__: { load: (mod) => (loaded = mod) },
    ...windowExtras,
  });
  assert.ok(loaded?.factory, 'client.js must register a module factory');
  const fakeReact = {
    createElement: (type, props, ...children) => {
      const element = { type, props: props || {}, children };
      created.push(element);
      return element;
    },
    Fragment: 'Fragment',
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (initial = null) => ({ current: initial }),
  };
  return loaded.factory((name) => {
    if (name === 'react') return fakeReact;
    if (name.startsWith('@deepseek-ai/dsh-client-ui-primitives')) return null;
    assert.fail(`unexpected require(${name}) from client.js`);
  }).__testables;
}

/** Renders a component and every function component below it. */
function renderTree(component, props) {
  const out = [];
  const visit = (type, nextProps) => {
    created = [];
    type(nextProps);
    const elements = created.slice();
    for (const element of elements) {
      out.push(element);
      if (typeof element.type === 'function') visit(element.type, element.props);
    }
  };
  visit(component, props);
  return out;
}

const textOf = (element) =>
  element.children.filter((child) => typeof child === 'string').join('');

function stubFetch(handler) {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return handler(url, options);
  };
  return { calls, restore: () => (globalThis.fetch = previous) };
}

const jsonResponse = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });


test('repeats fold into one counted entry, sources stay apart, and the queue keeps the newest five', () => {
  const { store, MAX_TOASTS } = loadClientModule();
  assert.equal(MAX_TOASTS, 5);

  store.reportError('切换模型', new Error('HTTP 502'));
  store.reportError('切换模型', new Error('HTTP 502'));
  store.reportError('探测 Qoder', new Error('HTTP 502'));
  assert.equal(store.toasts.length, 2, 'a repeat must not add a second entry');
  const [model, probe] = store.toasts;
  assert.equal(model.source, '切换模型');
  assert.equal(model.message, '切换模型失败（HTTP 502）');
  assert.equal(model.count, 2);
  assert.equal(model.level, 'error');
  assert.equal(typeof model.at, 'number');
  assert.equal(probe.source, '探测 Qoder', 'the same text from another operation keeps its own label');

  // A repeat moves to the newest position instead of keeping its old slot.
  store.reportError('切换模型', new Error('HTTP 502'));
  assert.deepEqual(store.toasts.map((t) => t.source), ['探测 Qoder', '切换模型']);
  assert.equal(store.toasts[1].count, 3);
  assert.equal(store.toasts[1].id, model.id, 'folding keeps the id, so a rendered row is updated in place');

  for (let i = 0; i < 6; i += 1) store.showError(`操作 ${i}`, `第 ${i} 次失败`);
  assert.equal(store.toasts.length, 5);
  assert.deepEqual(
    store.toasts.map((t) => t.source),
    ['操作 1', '操作 2', '操作 3', '操作 4', '操作 5'],
    'the oldest entries are dropped first',
  );

  store.dismissToast(store.toasts[0].id);
  assert.equal(store.toasts.length, 4);
  store.showError('操作 2', '');
  assert.ok(!store.toasts.some((t) => t.source === '操作 2'), 'an empty text clears that source');
  store.clearErrors('操作 3');
  assert.deepEqual(store.toasts.map((t) => t.source), ['操作 4', '操作 5']);
});


test('a server-worded failure keeps its text and a guard warning carries its level', () => {
  const { store } = loadClientModule();
  store.reportServerError('发起协同', new Error('协调者会话已关闭'));
  store.showError('回退对话', '当前回合仍在运行，请先停止后再回退对话。', { level: 'warning' });
  assert.equal(store.toasts[0].message, '发起协同失败：协调者会话已关闭');
  assert.equal(store.toasts[1].level, 'warning');
});


test('retry replays the operation: a success leaves nothing, a failure comes back as a fresh entry', async () => {
  const { store } = loadClientModule();
  let healthy = false;
  const fetcher = stubFetch((url) =>
    healthy ? jsonResponse({ adapters: [], sessions: [], bindings: {} }) : jsonResponse({}, false),
  );
  try {
    await store.refreshState();
    assert.equal(store.toasts.length, 1);
    const failed = store.toasts[0];
    assert.equal(failed.source, '读取状态');
    assert.equal(typeof failed.retry, 'function', 'a read can be replayed from its notice');

    await store.retryToast(failed.id);
    assert.equal(fetcher.calls.length, 2, 'retry must issue the same request again');
    assert.equal(store.toasts.length, 1, 'a second failure is reported again');
    assert.equal(store.toasts[0].count, 1, 'the replayed failure is a fresh entry, not a fold of the dismissed one');

    healthy = true;
    await store.retryToast(store.toasts[0].id);
    assert.deepEqual(store.toasts, [], 'a successful retry leaves no stale notice');

    // A later success of the same operation also clears an entry the user never retried.
    healthy = false;
    await store.refreshState();
    assert.equal(store.toasts.length, 1);
    healthy = true;
    await store.refreshState();
    assert.deepEqual(store.toasts, []);
    assert.ok(fetcher.calls.every((call) => call.url === '/agent-mesh/api/state?lite=1'));
  } finally {
    fetcher.restore();
  }
});


test('the notice stack labels each entry, announces errors and offers retry only where it is safe', () => {
  const { store, ToastStack } = loadClientModule();
  store.sseState = 'open';
  assert.deepEqual(renderTree(ToastStack, {}).filter((el) => el.props.className === 'am-toasts'), []);

  store.showError('读取协同', '读取协同失败', { retry: () => undefined });
  store.showError('读取协同', '读取协同失败', { retry: () => undefined });
  store.showError('回退对话', '当前没有活跃的外部会话，无法回退。', { level: 'warning' });
  const tree = renderTree(ToastStack, {});
  const rows = tree.filter((el) => el.props.className === 'am-toast am-error-inline');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].props.role, 'alert', 'errors are announced immediately');
  assert.equal(rows[1].props.role, 'status', 'warnings are announced politely');
  assert.ok(tree.some((el) => el.props.className === 'am-toast-source' && textOf(el) === '读取协同'));
  assert.ok(tree.some((el) => el.props.className === 'am-toast-count' && textOf(el) === '×2'));

  const retryButtons = tree.filter((el) => el.type === 'button' && textOf(el) === '重试');
  assert.equal(retryButtons.length, 1, 'an entry without a replay must not show a retry button');
  assert.equal(retryButtons[0].props['aria-label'], '重试：读取协同');
  assert.ok(retryButtons[0].props.title);

  const closeButtons = tree.filter((el) => el.type === 'button' && el.props.className === 'am-chip-x');
  assert.equal(closeButtons.length, 2, 'every entry can be dismissed on its own');
  assert.deepEqual(closeButtons.map((el) => el.props['aria-label']), ['关闭提示：读取协同', '关闭提示：回退对话']);
  closeButtons[1].props.onClick();
  assert.deepEqual(store.toasts.map((t) => t.source), ['读取协同']);
});


test('a dropped realtime link shows a small indicator that is not a dismissible notice', () => {
  const { store, ToastStack } = loadClientModule();
  store.sseState = 'error';
  const down = renderTree(ToastStack, {});
  const indicator = down.find((el) => el.props.className === 'am-conn');
  assert.ok(indicator, 'the link state must be visible while the stream is down');
  assert.equal(indicator.props.role, 'status');
  assert.ok(down.some((el) => el.props.className === 'am-pill warn' && /重连/.test(el.props.title)));
  assert.ok(down.some((el) => /重连/.test(textOf(el))), 'the indicator must say it is reconnecting');
  assert.equal(store.toasts.length, 0, 'the disconnect must not occupy the notice queue');
  assert.ok(!down.some((el) => el.type === 'button'), 'link state cannot be dismissed');

  store.sseState = 'connecting';
  assert.ok(!renderTree(ToastStack, {}).some((el) => el.props.className === 'am-conn'), 'startup must not flash the indicator');
  store.sseState = 'open';
  assert.ok(!renderTree(ToastStack, {}).some((el) => el.props.className === 'am-conn'));
});


test('SSE probes distinguish access failures, closed streams and transient outages', async () => {
  const previous = globalThis.EventSource;
  globalThis.EventSource = class { close() { this.closed = true; } };
  try {
    for (const [readyState, status, error, expected] of [
      [0, 403, 'Untrusted Host header.', 'sseHost'],
      [2, 403, 'Cross-origin request rejected', 'sseOrigin'],
      [0, 403, '', 'sseDenied'],
      [0, 401, '', 'sseLogin'],
      [2, 0, '', 'sseLogin'],
      [2, 503, '', 'sseService'],
      [2, 200, '', 'sseStream'],
      [0, 503, '', null],
    ]) {
      const { store } = loadClientModule();
      const fetcher = stubFetch(() => ({
        type: status ? 'basic' : 'opaqueredirect', status, ok: status === 200,
        json: async () => ({ error, adapters: [] }),
      }));
      try {
        store.connectSse();
        const es = store.es;
        es.readyState = readyState;
        await Promise.all([es.onerror(), es.onerror()]);
        assert.equal(fetcher.calls.length, 1);
        assert.equal(fetcher.calls[0].options.redirect, 'manual');
        assert.equal(store.sseIssue, expected);
        assert.equal(Boolean(es.closed), Boolean(expected));
      } finally { fetcher.restore(); }
    }
  } finally { globalThis.EventSource = previous; }
});

test('with no usable agent the roster lists the supported CLIs, re-detects and explains the probe without repo-only commands', async () => {
  const { store, AgentRoster, AgentDiscoveryGuide } = loadClientModule();
  const missing = [
    { id: 'codex', title: 'Codex (codex-acp)', found: false, enabled: true, command: 'codex-acp', notes: '需要安装官方 ACP 适配器 @agentclientprotocol/codex-acp（提供 codex-acp）。' },
    { id: 'qoder', title: 'Qoder CLI', found: false, enabled: true, command: 'qodercli' },
  ];
  store.adapters = missing;
  const roster = renderTree(AgentRoster, {});
  const guide = roster.find((el) => el.props['data-role'] === 'agent-discovery');
  assert.ok(guide, 'the roster must show next steps when nothing was found');
  const codes = roster.filter((el) => el.type === 'code').map(textOf);
  assert.ok(codes.includes('codex-acp') && codes.includes('qodercli'), 'each supported agent shows the command discovery looks for');
  // A plugin installed from npm has no repository, so the hint names the in-panel probe instead.
  assert.ok(!codes.includes('pnpm probe'));
  assert.ok(roster.some((el) => el.props.className === 'am-notice' && /重新探测/.test(textOf(el))));
  assert.ok(
    roster.some((el) => el.props.className === 'am-discovery-note' && textOf(el) === missing[0].notes),
    'the install hint is the server-reported note, verbatim',
  );
  assert.equal(
    roster.filter((el) => el.props.className === 'am-discovery-note').length,
    1,
    'an adapter without a note gets no invented install command',
  );

  const rediscover = roster.find((el) => el.props['data-role'] === 'rediscover-agents');
  assert.ok(rediscover, 'the empty state must offer a re-detect action');
  const fetcher = stubFetch(() => jsonResponse({ adapters: [{ ...missing[0], found: true }] }));
  try {
    await rediscover.props.onClick();
    // The server drops its discovery cache first, then the one state read picks up the new scan.
    assert.deepEqual(fetcher.calls.map((c) => c.url), [
      '/agent-mesh/api/adapters/rediscover',
      '/agent-mesh/api/state?lite=1',
    ]);
    assert.equal(fetcher.calls[0].options.method, 'POST');
    assert.equal(store.adapters[0].found, true);
  } finally {
    fetcher.restore();
  }

  // Before the server answered there is no supported list to show, only the re-detect action.
  const empty = renderTree(AgentDiscoveryGuide, { adapters: [] });
  assert.ok(empty.some((el) => el.type === 'strong' && textOf(el) === '尚未收到 Agent 列表。'));
  assert.ok(!empty.some((el) => el.props.className === 'am-notice' && /重新探测/.test(textOf(el))));
  assert.ok(!empty.some((el) => el.type === 'ul'));
  assert.ok(empty.some((el) => el.props['data-role'] === 'rediscover-agents'));
});

test('apiJson aborts stalled requests when timeoutMs elapses and swarmAction /send uses a timeout signal', async () => {
  const { apiJson, store } = loadClientModule();
  let aborted = false;
  const hanging = stubFetch((_url, options) => new Promise((_resolve, reject) => {
    options.signal?.addEventListener('abort', () => {
      aborted = true;
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  }));
  try {
    await assert.rejects(
      () => apiJson('/agent-mesh/api/swarms/s1/send', { method: 'POST', body: '{}', timeoutMs: 25 }),
      (error) => error?.status === 408 && error?.message === 'HTTP 408',
    );
    assert.equal(aborted, true, 'timeoutMs must abort the underlying fetch signal');
    assert.equal('timeoutMs' in hanging.calls[0].options, false, 'timeoutMs must not leak into fetch init');
  } finally {
    hanging.restore();
  }

  const okFetch = stubFetch(() => jsonResponse({ seq: 1, plannedWakes: [] }));
  try {
    await store.swarmAction('s1', '/send', { body: 'ping', mentions: ['flaky'] });
    assert.ok(okFetch.calls[0].options.signal instanceof AbortSignal, '/send must attach a timeout AbortSignal');
  } finally {
    okFetch.restore();
  }
});

test('SSE closes when the tab hides or unloads and reconnects when visible again', () => {
  const prevES = globalThis.EventSource;
  const prevDoc = globalThis.document;
  const instances = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const { store } = loadClientModule({
    addEventListener(name, fn) { winListeners.set(name, fn); },
  });
  globalThis.EventSource = class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.readyState = 1;
      instances.push(this);
    }
    close() {
      this.closed = true;
      this.readyState = 2;
    }
  };
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener(name, fn) { docListeners.set(name, fn); },
  };
  try {
    store.retain();
    assert.equal(instances.length, 1);
    assert.equal(instances[0].closed, false);

    globalThis.document.visibilityState = 'hidden';
    docListeners.get('visibilitychange')?.();
    assert.equal(instances[0].closed, true, 'hiding the tab frees the HTTP/1.1 SSE slot');
    assert.equal(store.es, null);

    globalThis.document.visibilityState = 'visible';
    docListeners.get('visibilitychange')?.();
    assert.equal(instances.length, 2, 'returning to the tab reconnects SSE');
    assert.equal(instances[1].closed, false);

    winListeners.get('pagehide')?.();
    assert.equal(instances[1].closed, true, 'pagehide closes the SSE stream');
    winListeners.get('pageshow')?.();
    assert.equal(instances.length, 3, 'pageshow restores SSE while subscribed');
    store.release();
  } finally {
    globalThis.EventSource = prevES;
    globalThis.document = prevDoc;
  }
});

test('a missing agent shows its official install commands, docs, sign-in step and a confirm-first one-click install', () => {
  const { AgentDiscoveryGuide } = loadClientModule();
  const codex = {
    id: 'codex', title: 'Codex (codex-acp)', found: false, enabled: true, command: 'codex-acp',
    install: {
      docsUrl: 'https://www.npmjs.com/package/@agentclientprotocol/codex-acp',
      commands: ['npm install -g @agentclientprotocol/codex-acp'],
      oneClickCommand: 'npm install --global --no-fund --no-audit @agentclientprotocol/codex-acp',
      loginCommand: 'npx @openai/codex login',
    },
  };
  const agy = {
    id: 'antigravity', title: 'Antigravity CLI (agy)', found: false, enabled: true, command: 'agy',
    install: { docsUrl: 'https://antigravity.google/docs/getting-started/', commands: ['irm https://antigravity.google/cli/install.ps1 | iex'], loginCommand: 'agy login' },
  };
  const bare = { id: 'custom', title: 'Custom', found: false, enabled: true, command: 'custom-acp' };
  const tree = renderTree(AgentDiscoveryGuide, { adapters: [codex, agy, bare] });
  const codes = tree.filter((el) => el.type === 'code').map(textOf);
  for (const command of [...codex.install.commands, ...agy.install.commands, codex.install.loginCommand, agy.install.loginCommand]) {
    assert.ok(codes.includes(command), 'shown verbatim: ' + command);
  }
  const guides = tree.filter((el) => el.props['data-role'] === 'agent-install');
  assert.equal(guides.length, 2, 'an adapter without an install route gets no invented one');
  const links = tree.filter((el) => el.type === 'a').map((el) => el.props);
  assert.deepEqual(links.map((props) => props.href), [codex.install.docsUrl, agy.install.docsUrl]);
  assert.ok(links.every((props) => props.rel === 'noopener noreferrer' && props.target === '_blank'));
  const oneClick = tree.filter((el) => el.props['data-role'] === 'agent-install-one-click');
  assert.equal(oneClick.length, 1, 'only the npm-distributed agent offers one-click install');
  // Clicking only asks for confirmation; nothing is requested before the user confirms.
  assert.ok(!tree.some((el) => el.props['data-role'] === 'agent-install-confirm'));
  const fetcher = stubFetch(() => assert.fail('no request before confirmation'));
  try {
    oneClick[0].props.onClick();
    assert.equal(fetcher.calls.length, 0);
  } finally {
    fetcher.restore();
  }
});
