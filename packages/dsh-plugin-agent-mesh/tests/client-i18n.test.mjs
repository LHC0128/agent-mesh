import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Panel copy follows the host language: zh/en dictionaries with identical keys and placeholders,
 * language read from the host locale service on every render, and English screens free of CJK.
 * Rendered through the built client.js with a recording fake React (same harness as client-notices).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.resolve(here, '..', 'ui');
const CJK = /[　-〿぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/;

let created = [];

function loadClientModule() {
  const source = readFileSync(path.join(uiDir, 'client.js'), 'utf8');
  let loaded;
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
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
  });
}

/** A host context whose locale service mirrors DSH LocaleRuntime (getLocale/subscribe/bind). */
function hostCtx(locale) {
  return {
    locale,
    effect: (fn) => {
      const cleanup = fn();
      return () => (typeof cleanup === 'function' ? cleanup() : undefined);
    },
    slots: { inject: (_name, fn) => (fn(), () => {}), register: () => () => {} },
    inject: () => () => {},
    get: () => undefined,
  };
}

function runtimeLocale(initial) {
  const listeners = new Set();
  const registered = [];
  const state = { active: initial };
  return {
    state,
    listeners,
    registered,
    getLocale: () => ({ active: state.active, locales: [], revision: 0 }),
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    bind: () => (key) => key,
    register: (ns, dicts) => registered.push({ ns, dicts }),
  };
}

/** Loads a fresh client and applies it to a host whose active language is `lang`. */
function clientIn(lang) {
  const moduleExports = loadClientModule();
  const locale = runtimeLocale(lang);
  moduleExports.apply(hostCtx(locale));
  return { ...moduleExports.__testables, locale };
}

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

/** Every user-visible string of a rendered tree: text children plus title/aria-label/placeholder. */
function visibleStrings(tree) {
  const out = [];
  for (const element of tree) {
    for (const child of element.children) if (typeof child === 'string') out.push(child);
    for (const prop of ['title', 'aria-label', 'placeholder', 'label']) {
      if (typeof element.props[prop] === 'string') out.push(element.props[prop]);
    }
  }
  return out;
}

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('zh and en dictionaries carry the same domains, keys and named placeholders', () => {
  const { i18n } = loadClientModule().__testables;
  const { zh, en } = i18n.dictionaries;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), 'every domain exists in both languages');
  let keys = 0;
  for (const domain of Object.keys(zh)) {
    assert.deepEqual(Object.keys(en[domain]).sort(), Object.keys(zh[domain]).sort(), `${domain}: key sets differ`);
    for (const [key, zhText] of Object.entries(zh[domain])) {
      keys += 1;
      const enText = en[domain][key];
      assert.ok(zhText.length > 0 && enText.length > 0, `${domain}.${key} must not be empty`);
      assert.deepEqual(placeholders(enText), placeholders(zhText), `${domain}.${key}: placeholders differ`);
      assert.doesNotMatch(enText, CJK, `${domain}.${key}: the English text still contains CJK`);
    }
  }
  assert.ok(keys > 900, `the panel copy lives in the dictionaries (found ${keys} keys)`);
});

test('tr fills named placeholders, leaves unknown ones intact and defaults to zh without a host', () => {
  const { i18n, formatQuotaResetCountdown } = loadClientModule().__testables;
  assert.equal(i18n.currentLang(), 'zh', 'no host and no document: the panel stays in Chinese');
  assert.equal(i18n.tr('common.send'), '发送');
  assert.equal(i18n.tr('quota.resetInDaysHours', { days: 2, hours: 4 }), '2 天 4 小时后重置');
  assert.equal(i18n.tr('swarm.boardResultLabel', { sender: 'coder', seq: 7 }), '@coder · 看板结果 #7');
  assert.equal(i18n.tr('quota.resetInDays', {}), '{days} 天后重置', 'a missing parameter stays visible, not "undefined"');
  assert.equal(i18n.tr('no.such'), 'no.such', 'an unknown key shows itself');

  const base = Date.parse('2026-12-14T00:00:00.000Z');
  const { i18n: enI18n, formatQuotaResetCountdown: enCountdown } = clientIn('en');
  assert.equal(enI18n.tr('quota.resetInDaysHours', { days: 2, hours: 4 }), 'Resets in 2d 4h');
  assert.equal(enCountdown('2026-12-16T04:00:00.000Z', base), 'Resets in 2d 4h');
  assert.equal(formatQuotaResetCountdown('2026-12-16T04:00:00.000Z', base), '2 天 4 小时后重置');
});

test('the language comes from the host locale service and follows a switch on the next render', () => {
  const { i18n, store, locale } = clientIn('en');
  assert.equal(i18n.currentLang(), 'en');
  assert.equal(i18n.tr('common.statusRunning'), 'Running');
  assert.ok(
    locale.registered.some((entry) => entry.ns === 'agentMesh' && entry.dicts.en.panel === 'Agent Mesh' && entry.dicts.zh.panel === 'Agent 协同'),
    'the host still gets the nav/settings labels it renders itself',
  );

  assert.equal(locale.listeners.size, 1, 'the panel subscribes to host language switches');
  let notified = 0;
  store.scheduleNotify = () => {
    notified += 1;
  };
  locale.state.active = 'zh';
  for (const listener of locale.listeners) listener();
  assert.equal(notified, 1, 'a switch schedules a re-render');
  assert.equal(i18n.tr('common.statusRunning'), '运行中', 'the next render reads the new language');

  locale.state.active = 'ja';
  assert.equal(i18n.currentLang(), 'en', 'languages without panel copy fall back to English like the host does');
});

test('hosts without getLocale are probed through bind(), then the document language is used', () => {
  const probed = loadClientModule();
  const dictsSeen = [];
  probed.apply(
    hostCtx({
      bind: () => (key) => {
        const dict = dictsSeen[0]?.en || {};
        return key in dict ? dict[key] : key;
      },
      register: (_ns, dicts) => dictsSeen.push(dicts),
    }),
  );
  assert.equal(probed.__testables.i18n.currentLang(), 'en', 'the probe key resolves to the host-selected dictionary');

  const unknown = loadClientModule();
  unknown.apply(hostCtx({ bind: () => (key) => key, register: () => {} }));
  const previous = globalThis.document;
  try {
    assert.equal(unknown.__testables.i18n.currentLang(), 'zh', 'an echoing host and no document: zh');
    globalThis.document = { documentElement: { lang: 'en-US' } };
    assert.equal(unknown.__testables.i18n.currentLang(), 'en', '<html lang> is the next source');
    globalThis.document = { documentElement: { lang: 'zh-CN' } };
    assert.equal(unknown.__testables.i18n.currentLang(), 'zh');
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
  assert.equal(unknown.__testables.i18n.normalizeLang('zh-Hant-TW'), 'zh');
  assert.equal(unknown.__testables.i18n.normalizeLang(''), null);
});

test('English hosts see English status labels, notices and empty states with no CJK left', () => {
  const { STATUS_LABELS, store, ToastStack, AgentDiscoveryGuide, AttentionInbox } = clientIn('en');
  assert.equal(STATUS_LABELS.running, 'Running');
  assert.equal(STATUS_LABELS.needs_attention, 'Needs attention');
  for (const [status, label] of Object.entries(STATUS_LABELS)) {
    assert.doesNotMatch(label, CJK, `status label ${status} must be English`);
  }

  // Notice queue: the source label is the caller's (already translated) step, the rest is panel copy.
  store.sseState = 'error';
  store.reportError('Load Swarm', new Error('Failed to fetch'), { retry: () => undefined });
  store.reportError('Probe Qoder', new Error('HTTP 502'));
  assert.equal(store.toasts[0].message, 'Load Swarm failed: Cannot reach the local service');
  assert.equal(store.toasts[1].message, 'Probe Qoder failed (HTTP 502)');
  const notices = renderTree(ToastStack, {});
  const noticeText = visibleStrings(notices);
  assert.ok(noticeText.includes('Retry'), 'the retry button is labelled in English');
  assert.ok(noticeText.includes('Close notice: Load Swarm'));
  assert.ok(noticeText.some((text) => /reconnecting/.test(text)), 'the realtime indicator is English');
  for (const text of noticeText) assert.doesNotMatch(text, CJK, `notice stack text "${text}" must be English`);

  const discovery = visibleStrings(renderTree(AgentDiscoveryGuide, { adapters: [] }));
  assert.ok(discovery.includes('No local Agent CLI has been found yet.'));
  for (const text of discovery) assert.doesNotMatch(text, CJK, `discovery text "${text}" must be English`);

  const inbox = visibleStrings(
    renderTree(AttentionInbox, {
      inbox: { items: [], counts: { permission: 0, blocker: 0, proposal: 0, deliverable: 0, total: 0 }, generatedAt: '' },
      pending: '',
      onAction() {},
    }),
  );
  assert.ok(inbox.some((text) => text.startsWith('Nothing needs your decision')), 'the empty inbox explains itself in English');
  for (const text of inbox) assert.doesNotMatch(text, CJK, `inbox text "${text}" must be English`);
});

test('the same screens stay Chinese on a Chinese host', () => {
  const { STATUS_LABELS, AgentDiscoveryGuide } = clientIn('zh');
  assert.equal(STATUS_LABELS.running, '运行中');
  const discovery = visibleStrings(renderTree(AgentDiscoveryGuide, { adapters: [] }));
  assert.ok(discovery.includes('尚未发现任何本机 Agent CLI。'));
});
