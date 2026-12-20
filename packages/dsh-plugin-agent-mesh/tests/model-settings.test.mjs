import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadSettingsSync } from '../dist/index.js';
import { applySessionPreferences } from '../dist/session-preferences.js';

// Model menu settings: effort order, the per-agent visible-model subset, model_config defaults
// (context window) and the warning when an agent mode bypasses the mesh permission policy.

function loadClient() {
  let loaded;
  const source = readFileSync(new URL('../ui/client.js', import.meta.url), 'utf8');
  new Function('window', source)({ __ModuleLoader__: { load: (mod) => (loaded = mod) } });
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
    useState: (value) => [value, () => {}],
  };
  const api = loaded.factory((name) => (name === 'react' ? react : null)).__testables;
  const render = (fn, props) => {
    nodes.length = 0;
    fn(props);
    return nodes.slice();
  };
  return { api, render };
}

const option = (value, name = value) => ({ value, name });
const textOf = (node) => (node?.children ?? [])
  .map((child) => (typeof child === 'string' ? child : child && typeof child === 'object' ? textOf(child) : ''))
  .join(' ');

test('effort levels are shown weakest to strongest whatever order the agent reports', () => {
  const { api } = loadClient();
  const caps = api.extractCaps({ capabilities: { configOptions: [{
    id: 'reasoning_effort', category: 'thought_level', type: 'select', currentValue: 'high',
    options: ['xhigh', 'high', 'low', 'max', 'medium'].map((v) => option(v)),
  }] } }, null);
  assert.deepEqual(caps.efforts.options.map((o) => o.id), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(
    api.sortEfforts([{ id: 'max' }, { id: 'turbo' }, { id: 'default' }, { id: 'off' }, { id: 'ultra' }]).map((o) => o.id),
    ['default', 'off', 'max', 'ultra', 'turbo'],
    'default first, unknown levels keep their place at the end',
  );
});

test('model_config options become extras and the _permission option is the agent approval setting', () => {
  const { api } = loadClient();
  const caps = api.extractCaps({ capabilities: { configOptions: [
    { id: 'permissionMode', name: 'Permission mode', category: '_permission', type: 'select', currentValue: 'bypassPermissions',
      options: [option('default', 'Ask'), option('bypassPermissions', 'Full access')] },
    { id: 'contextWindow', name: 'Context window', category: 'model_config', type: 'select', currentValue: '400000',
      options: [option('400000', '400K'), option('1000000', '1M')] },
    { id: 'thinkingEffort', category: 'thought_level', type: 'select', options: [option('low')] },
  ] } }, null);
  assert.equal(caps.approval.configId, 'permissionMode');
  assert.deepEqual(caps.extras.map((e) => [e.id, e.category, e.currentId]), [['contextWindow', 'model_config', '400000']]);
  assert.equal(api.agentApproval(caps, undefined).cls, 'full');
});

test('the visible-model subset filters pickers but never hides the model in use', () => {
  const { api } = loadClient();
  const caps = { models: { currentId: 'a', options: ['a', 'b', 'c'].map((id) => ({ id, label: id })) } };
  assert.deepEqual(api.pickableCaps(caps, ['b'], ['a']).models.options.map((o) => o.id), ['a', 'b']);
  assert.equal(api.pickableCaps(caps, [], ['a']), caps, 'empty = every model');
  assert.equal(api.pickableCaps(caps, ['gone'], ['a']), caps, 'a stale subset shows every model');
});

test('the agent profile default-model select follows the visible-model subset and keeps the default', () => {
  const { api, render } = loadClient();
  const adapter = {
    id: 'qoder', title: 'Qoder', tier: 'native-acp', protocol: 'acp', primary: true,
    found: true, enabled: true, command: 'qoder', args: [], quotaSupport: 'unsupported',
    capabilities: {
      models: null,
      configOptions: [{
        id: 'model', category: 'model', type: 'select', currentValue: 'a',
        options: ['a', 'b', 'c', 'd'].map((id) => option(id, id.toUpperCase())),
      }],
    },
  };
  const optionValues = (nodes) => {
    const select = nodes.find((n) => n.type === 'select');
    return select.children.filter((c) => c && c.type === 'option').map((c) => c.props.value);
  };
  api.store.adapters = [adapter];
  api.store.settings = {
    defaultPermissionPolicy: 'ask_user',
    defaultWorkspaceMode: 'inherit',
    defaultCwd: '',
    adapters: { qoder: { visibleModelIds: ['b', 'c'], defaultModelId: 'c' } },
  };
  const withDefault = render(api.AgentProfileCard, { adapter });
  assert.deepEqual(optionValues(withDefault), ['', 'a', 'b', 'c'],
    'hidden models drop out; the default and current models stay selectable');

  api.store.settings = { ...api.store.settings, adapters: { qoder: { visibleModelIds: ['b', 'c'] } } };
  const withoutDefault = render(api.AgentProfileCard, { adapter });
  assert.deepEqual(optionValues(withoutDefault), ['', 'a', 'b', 'c'],
    'the CLI current model stays even with no stored default');

  const noCurrent = { ...adapter, capabilities: { ...adapter.capabilities, configOptions: [{
    id: 'model', category: 'model', type: 'select', currentValue: '',
    options: ['a', 'b', 'c', 'd'].map((id) => option(id, id.toUpperCase())),
  }] } };
  api.store.adapters = [noCurrent];
  const hiddenCurrent = render(api.AgentProfileCard, { adapter: noCurrent });
  assert.deepEqual(optionValues(hiddenCurrent), ['', 'b', 'c'], 'only visible models when nothing is in use');
});

test('modes that approve tools themselves are flagged against a restrictive policy', () => {
  const { api, render } = loadClient();
  assert.deepEqual(
    ['default', 'acceptEdits', 'accept-edits', 'auto', 'yolo', 'bypassPermissions', 'agent-full-access', 'dontAsk', 'plan', 'read-only']
      .map((id) => api.approvalClass(id)),
    ['asks', 'partial', 'partial', 'partial', 'full', 'full', 'full', 'refuses', 'asks', 'asks'],
  );
  const caps = { modes: { currentId: 'yolo', options: [{ id: 'default', label: 'Default' }, { id: 'yolo', label: 'YOLO' }] } };
  const full = api.agentApproval(caps, 'yolo');
  assert.ok(api.approvalConflict('read_only', full));
  assert.equal(api.approvalConflict('auto_allow', full), null, 'allow-all agrees with a mode that allows all');
  assert.equal(api.approvalConflict('read_only', api.agentApproval(caps, 'default')), null);

  const MenuFallback = render(api.PermissionSwitch, { value: 'read_only', agentApproval: full, onChange() {} });
  const trigger = MenuFallback.find((n) => n.type === 'button' && n.props['data-permission'] === 'read_only');
  assert.equal(trigger.props['data-conflict'], 'true');
  assert.match(trigger.props.title, /YOLO|完全访问/);
});

test('profile card settings save the visible models and context window defaults', () => {
  const { api, render } = loadClient();
  const patches = [];
  const caps = {
    models: { currentId: 'a', options: ['a', 'b', 'c'].map((id) => ({ id, label: id })) },
    extras: [{ id: 'contextWindow', label: 'Context window', category: 'model_config', currentId: '400000',
      options: [{ id: '400000', label: '400K' }, { id: '1000000', label: '1M' }] },
    { id: 'fast', label: 'Fast', category: 'speed', currentId: 'off', options: [{ id: 'off', label: 'Off' }, { id: 'on', label: 'On' }] }],
  };
  const visible = render(api.VisibleModelsField, { caps, current: {}, open: true, onToggleOpen() {}, persist: (p) => patches.push(p) });
  const checks = visible.filter((n) => n.type === 'input' && n.props.type === 'checkbox');
  assert.deepEqual(checks.map((n) => n.props.checked), [true, true, true], 'nothing stored = every model checked');
  checks[2].props.onChange({ target: { checked: false } });
  assert.deepEqual(patches.pop(), { visibleModelIds: ['a', 'b'] });
  const subset = render(api.VisibleModelsField, { caps, current: { visibleModelIds: ['a', 'b'] }, open: true, onToggleOpen() {}, persist: (p) => patches.push(p) });
  subset.filter((n) => n.type === 'input')[2].props.onChange({ target: { checked: true } });
  assert.deepEqual(patches.pop(), { visibleModelIds: [] }, 'all checked again saves as empty');

  const defaults = render(api.ModelConfigDefaults, { caps, current: { defaultConfigOptions: { other: 'x' } }, persist: (p) => patches.push(p) });
  assert.equal(defaults.filter((n) => n.props['data-config-id']).length, 1, 'only model_config options, not speed');
  defaults.find((n) => n.type === 'button' && n.children.includes('1M')).props.onClick();
  assert.deepEqual(patches.pop(), { defaultConfigOptions: { other: 'x', contextWindow: '1000000' } });
});

test('settings keep visible models and config defaults, dropping blanks', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-model-settings-'));
  try {
    const file = path.join(dir, 'config.json');
    await fs.writeFile(file, JSON.stringify({ adapters: {
      minimax: { visibleModelIds: [' m1 ', 'm1', '', 3], defaultConfigOptions: { contextWindow: '1000000', blank: ' ' } },
      claude: { visibleModelIds: [], defaultConfigOptions: {} },
    } }), 'utf8');
    const settings = loadSettingsSync(file);
    assert.deepEqual(settings.adapters.minimax, { visibleModelIds: ['m1'], defaultConfigOptions: { contextWindow: '1000000' } });
    assert.equal(settings.adapters.claude, undefined);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('config defaults are applied after the model and only with a value the agent offers', async () => {
  const session = {
    models: { currentModelId: 'm1' },
    configOptions: [
      { id: 'model', category: 'model', type: 'select', currentValue: 'm1', options: [option('m1'), option('m2')] },
      { id: 'contextWindow', category: 'model_config', type: 'select', currentValue: '400000', options: [option('400000'), option('1000000')] },
    ],
  };
  const calls = [];
  await applySessionPreferences({ get: () => session }, {
    setMode: async () => calls.push('mode'),
    setModel: async (_id, model) => calls.push(`model=${model}`),
    setConfigOption: async (_id, key, value) => calls.push(`${key}=${value}`),
  }, 's1', { modelId: 'm2', configOptions: { contextWindow: '1000000', missing: 'x' } });
  assert.deepEqual(calls, ['model=m2', 'contextWindow=1000000']);
  calls.length = 0;
  await applySessionPreferences({ get: () => session }, {
    setMode: async () => {}, setModel: async () => {}, setConfigOption: async (_id, key, value) => calls.push(`${key}=${value}`),
  }, 's1', { configOptions: { contextWindow: '2000000' } });
  assert.deepEqual(calls, [], 'a value the agent no longer offers is skipped');
});

test('one unified context limit field is shown only for the four supported agents', () => {
  const { api, render } = loadClient();
  const caps = { models: null, efforts: null, modes: null, extras: [] };
  for (const adapterId of ['minimax', 'qoder', 'claude', 'codex']) {
    const nodes = render(api.ContextLimitField, { adapterId, caps, current: {}, persist() {} });
    const field = nodes.find((node) => node.props['data-role'] === 'context-limit');
    assert.ok(field, `${adapterId} must expose the unified context limit field`);
    assert.ok(textOf(field).startsWith('上下文上限'), 'the field must use the unified 上下文上限 label');
  }
  for (const adapterId of ['antigravity', 'dsh', 'custom']) {
    assert.deepEqual(
      render(api.ContextLimitField, { adapterId, caps, current: {}, persist() {} }),
      [],
      `${adapterId} has no native supported setting and must not show the field`,
    );
  }
  assert.equal(api.supportsContextLimit('minimax'), true);
  assert.equal(api.supportsContextLimit('antigravity'), false);
});

test('the context limit parser accepts tokens and K/M shorthand with Claude minimum', () => {
  const { api } = loadClient();
  assert.equal(api.parseContextLimitTokens('qoder', '400000'), 400000);
  assert.equal(api.parseContextLimitTokens('qoder', '400K'), 400000);
  assert.equal(api.parseContextLimitTokens('codex', '1M'), 1000000);
  assert.equal(api.parseContextLimitTokens('codex', '1,000,000'), 1000000);
  assert.equal(api.parseContextLimitTokens('claude', '100k'), 100000);
  assert.equal(api.parseContextLimitTokens('claude', '99,999'), undefined);
  assert.equal(api.parseContextLimitTokens('codex', '0'), undefined);
  assert.equal(api.parseContextLimitTokens('codex', '-1'), undefined);
  assert.equal(api.parseContextLimitTokens('codex', '1.5M'), undefined);
  assert.equal(api.parseContextLimitTokens('antigravity', '400000'), undefined);
});

test('MiniMax context limit uses the offered ACP tiers and replaces the legacy config default', () => {
  const { api, render } = loadClient();
  const patches = [];
  const caps = {
    models: null, efforts: null, modes: null,
    extras: [
      { id: 'contextWindow', label: 'Context window', category: 'model_config', currentId: '400000',
        options: [{ id: '400000', label: '400K' }, { id: '1000000', label: '1M' }] },
      { id: 'other', label: 'Other', category: 'model_config', currentId: 'a',
        options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
    ],
  };
  const nodes = render(api.ContextLimitField, {
    adapterId: 'minimax', caps,
    current: { defaultConfigOptions: { contextWindow: '400000', other: 'a' } },
    persist: (patch) => patches.push(patch),
  });
  const field = nodes.find((node) => node.props['data-role'] === 'context-limit');
  assert.equal(field.props['data-context-limit-kind'], 'window');
  const select = nodes.find((node) => node.type === 'select');
  assert.equal(select.props.value, '400000', 'legacy contextWindow default is still shown');
  assert.deepEqual(
    nodes.filter((node) => node.type === 'option').map((node) => node.children[0]),
    ['跟随模型默认', '400K', '1M'],
  );
  select.props.onChange({ target: { value: '1000000' } });
  assert.deepEqual(patches.pop(), {
    defaultContextLimit: 1000000,
    defaultConfigOptions: { other: 'a' },
  });
  const clearNodes = render(api.ContextLimitField, {
    adapterId: 'minimax', caps,
    current: { defaultContextLimit: 1000000, defaultConfigOptions: { other: 'a' } },
    persist: (patch) => patches.push(patch),
  });
  clearNodes.find((node) => node.type === 'select').props.onChange({ target: { value: '' } });
  assert.deepEqual(patches.pop(), { defaultContextLimit: '' });
  const legacyClear = render(api.ContextLimitField, {
    adapterId: 'minimax', caps,
    current: { defaultConfigOptions: { contextWindow: '400000', other: 'a' } },
    persist: (patch) => patches.push(patch),
  });
  legacyClear.find((node) => node.type === 'select').props.onChange({ target: { value: '' } });
  assert.deepEqual(patches.pop(), { defaultContextLimit: '', defaultConfigOptions: { other: 'a' } });
});

test('numeric context limit commits parsed tokens on blur and rejects invalid Claude values', () => {
  const { api, render } = loadClient();
  const patches = [];
  const caps = { models: null, efforts: null, modes: null, extras: [] };
  let nodes = render(api.ContextLimitField, {
    adapterId: 'claude', caps,
    current: { defaultConfigOptions: { context_window: '200k' } },
    persist: (patch) => patches.push(patch),
  });
  const field = nodes.find((node) => node.props['data-role'] === 'context-limit');
  assert.equal(field.props['data-context-limit-kind'], 'threshold');
  let input = nodes.find((node) => node.type === 'input');
  assert.equal(input.props.value, '200000', 'legacy context_window default is still displayed');
  input.props.onBlur({ target: { value: '500K' } });
  assert.deepEqual(patches.pop(), { defaultContextLimit: 500000, defaultConfigOptions: {} });
  input.props.onBlur({ target: { value: '99999' } });
  assert.equal(patches.length, 0, 'Claude Code values below 100000 are rejected');
  nodes = render(api.ContextLimitField, {
    adapterId: 'codex', caps,
    current: { defaultContextLimit: 500000 },
    persist: (patch) => patches.push(patch),
  });
  input = nodes.find((node) => node.type === 'input');
  input.props.onBlur({ target: { value: '1M' } });
  assert.deepEqual(patches.pop(), { defaultContextLimit: 1000000 });
  input.props.onBlur({ target: { value: '500000' } });
  assert.equal(patches.length, 0, 'an unchanged value is not persisted again');
  input.props.onBlur({ target: { value: '' } });
  assert.deepEqual(patches.pop(), { defaultContextLimit: '' });
});

test('generic model_config defaults hide the unified window option once an adapter id is known', () => {
  const { api, render } = loadClient();
  const caps = {
    models: null, efforts: null, modes: null,
    extras: [
      { id: 'contextWindow', label: 'Context window', category: 'model_config', currentId: '400000',
        options: [{ id: '400000', label: '400K' }, { id: '1000000', label: '1M' }] },
      { id: 'ultracode', label: 'Ultracode', category: 'model_config', currentId: 'off',
        options: [{ id: 'on', label: 'On' }, { id: 'off', label: 'Off' }] },
    ],
  };
  const unified = render(api.ModelConfigDefaults, {
    adapterId: 'minimax', caps, current: {}, persist() {},
  });
  assert.deepEqual(
    unified.filter((node) => node.props['data-config-id']).map((node) => node.props['data-config-id']),
    ['ultracode'],
  );
  const generic = render(api.ModelConfigDefaults, { caps, current: {}, persist() {} });
  assert.deepEqual(
    generic.filter((node) => node.props['data-config-id']).map((node) => node.props['data-config-id']),
    ['contextWindow', 'ultracode'],
  );
});

test('project settings never offer a member worktree and label every field', () => {
  const { api, render } = loadClient();
  const inWorktree = 'C:\\w\\.agent-mesh-worktrees\\shop\\swarm-fixer-1a2b3c';
  Object.assign(api.store, {
    sessions: [{ session: { cwd: inWorktree } }, { session: { cwd: 'C:\\w\\shop' } }],
    swarms: [],
    settings: { defaultCwd: '', worktreeSetup: { 'C:\\w\\shop': { files: ['.env'], commands: ['pnpm install'] } }, adapters: {} },
  });
  const nodes = render(api.ProjectSettingsSection, {});
  assert.deepEqual(nodes.filter((n) => n.type === 'option').map((n) => n.props.value), ['C:\\w\\shop']);
  const fields = nodes.filter((n) => n.type === 'label').map((n) => [textOf(n).trim(), n.children[1].props.value]);
  assert.deepEqual(fields.filter(([label]) => !label.startsWith('没填')), [['复制的文件或目录', '.env'], ['准备命令', 'pnpm install'], ['验证命令', '']]);
  const autoInstall = () => render(api.ProjectSettingsSection, {}).find((n) => n.props.type === 'checkbox').props.checked;
  assert.equal(autoInstall(), true, 'on unless the project turned it off');
  api.store.settings.worktreeSetup['C:\\w\\shop'] = { files: [], commands: [], autoInstall: false };
  assert.equal(autoInstall(), false);
});
