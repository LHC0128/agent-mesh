import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CLAUDE_MIN_AUTO_COMPACT_WINDOW,
  injectContextLimit,
  isValidContextLimit,
} from '../dist/context-limit.js';
import { normalizeSettings } from '../dist/config-store.js';
import { resolveLaunchSpec } from '../dist/adapter-catalog.js';
import { applySessionPreferences } from '../dist/session-preferences.js';
import { applyMemberPreferences, restorePreferences } from '../dist/swarm-members.js';

const baseSpec = (id) => ({
  id,
  title: id,
  tier: id === 'codex' || id === 'claude' ? 'official-acp-adapter' : 'native-acp',
  command: `fake-${id}`,
  args: id === 'minimax' ? ['acp'] : id === 'qoder' ? ['--acp'] : [],
  notes: '',
});

const option = (value, name = value) => ({ value, name });

test('context limit normalization accepts only the four supported agents and valid token counts', () => {
  const valid = [
    ['minimax', 400000, 400000],
    ['qoder', 400000, 400000],
    ['claude', CLAUDE_MIN_AUTO_COMPACT_WINDOW, 100000],
    ['codex', 872000, 872000],
  ];
  for (const [id, value, expected] of valid) {
    const settings = normalizeSettings({ adapters: { [id]: { title: 'keep', defaultContextLimit: value } } });
    assert.equal(settings.adapters[id]?.defaultContextLimit, expected, `${id} value must survive`);
    assert.equal(settings.adapters[id]?.title, 'keep');
  }
  const invalid = [
    ['claude', CLAUDE_MIN_AUTO_COMPACT_WINDOW - 1],
    ['minimax', '400000'],
    ['qoder', 0],
    ['codex', -1],
    ['codex', 400000.5],
    ['antigravity', 400000],
    ['dsh', 400000],
  ];
  for (const [id, value] of invalid) {
    const settings = normalizeSettings({ adapters: { [id]: { title: 'keep', defaultContextLimit: value } } });
    assert.equal(settings.adapters[id]?.defaultContextLimit, undefined, `${id}=${String(value)} must be dropped`);
    assert.equal(settings.adapters[id]?.title, 'keep', 'dropping the limit keeps unrelated overrides');
  }
  assert.equal(isValidContextLimit('claude', 100000), true);
  assert.equal(isValidContextLimit('claude', 99999), false);
});

test('context limit injection maps each native launch mechanism without mutating the base spec', () => {
  const qoder = baseSpec('qoder');
  const qoderOut = injectContextLimit(qoder, 400000);
  assert.deepEqual(qoder.args, ['--acp'], 'base spec stays untouched');
  assert.deepEqual(qoderOut.args, ['--acp', '--context-window', '400000']);
  const replaced = injectContextLimit({
    ...qoder, args: ['--acp', '--context-window', '200000', '--context-window=1000000', '--foo'],
  }, 400000);
  assert.deepEqual(
    replaced.args,
    ['--acp', '--foo', '--context-window', '400000'],
    'the unified default replaces any previous context-window flag exactly once',
  );

  const claude = injectContextLimit({
    ...baseSpec('claude'),
    env: { KEEP: '1', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' },
  }, 500000);
  assert.deepEqual(claude.env, {
    KEEP: '1',
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '500000',
  });

  const codexBase = { ...baseSpec('codex'), env: { KEEP: '1', CODEX_CONFIG: JSON.stringify({ keep: true, model_context_window: 200000 }) } };
  const codex = injectContextLimit(codexBase, 500000);
  assert.equal(codex.env?.KEEP, '1');
  assert.deepEqual(JSON.parse(codex.env?.CODEX_CONFIG), { keep: true, model_context_window: 500000 });

  const oldEnv = process.env.CODEX_CONFIG;
  try {
    process.env.CODEX_CONFIG = JSON.stringify({ fromHost: 1 });
    const fromHost = injectContextLimit(baseSpec('codex'), 400000);
    assert.deepEqual(JSON.parse(fromHost.env?.CODEX_CONFIG), { fromHost: 1, model_context_window: 400000 });
  } finally {
    if (oldEnv === undefined) delete process.env.CODEX_CONFIG;
    else process.env.CODEX_CONFIG = oldEnv;
  }
  assert.throws(
    () => injectContextLimit({ ...baseSpec('codex'), env: { CODEX_CONFIG: '{bad json' } }, 400000),
    /CODEX_CONFIG is not valid JSON/,
  );
  assert.throws(
    () => injectContextLimit({ ...baseSpec('codex'), env: { CODEX_CONFIG: '[]' } }, 400000),
    /CODEX_CONFIG must be a JSON object/,
  );

  const minimax = baseSpec('minimax');
  assert.equal(injectContextLimit(minimax, 1000000), minimax, 'MiniMax uses the per-session ACP option');
  assert.equal(injectContextLimit(baseSpec('antigravity'), 400000).env, undefined);
  assert.throws(() => injectContextLimit(baseSpec('claude'), 99999), /not valid for adapter 'claude'/);
});

test('resolveLaunchSpec applies the saved unified default to the effective custom launch spec', () => {
  const specs = new Map(['qoder', 'claude', 'codex', 'minimax'].map((id) => [id, baseSpec(id)]));
  const settings = normalizeSettings({
    adapters: {
      qoder: { defaultContextLimit: 400000, args: ['--acp', '--custom-flag'], env: { QODER_KEEP: '1' } },
      claude: { defaultContextLimit: 500000, env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000', KEEP: '1' } },
      codex: { defaultContextLimit: 500000, env: { CODEX_CONFIG: JSON.stringify({ keep: true }) } },
      minimax: { defaultContextLimit: 1000000 },
    },
  });
  const qoder = resolveLaunchSpec('qoder', settings, specs);
  assert.deepEqual(qoder?.args, ['--acp', '--custom-flag', '--context-window', '400000']);
  assert.equal(qoder?.env?.QODER_KEEP, '1');
  const claude = resolveLaunchSpec('claude', settings, specs);
  assert.equal(claude?.env?.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '500000');
  assert.equal(claude?.env?.KEEP, '1');
  const codex = resolveLaunchSpec('codex', settings, specs);
  assert.deepEqual(JSON.parse(codex?.env?.CODEX_CONFIG), { keep: true, model_context_window: 500000 });
  const minimax = resolveLaunchSpec('minimax', settings, specs);
  assert.deepEqual(minimax?.args, ['acp']);
  assert.equal(minimax?.env, undefined);
  assert.deepEqual(specs.get('qoder')?.args, ['--acp'], 'custom specs are never mutated in place');
});

test('MiniMax context limit is applied through the ACP contextWindow option and wins over legacy defaults', async () => {
  const makeSession = (adapterId, current = '400000') => ({
    adapterId,
    configOptions: [
      {
        id: 'contextWindow',
        category: 'model_config',
        type: 'select',
        currentValue: current,
        options: [option('400000'), option('1000000')],
      },
    ],
  });
  const run = async (session, prefs) => {
    const calls = [];
    await applySessionPreferences({ get: () => session }, {
      setMode: async () => {},
      setModel: async () => {},
      setConfigOption: async (_id, configId, value) => calls.push([configId, value]),
    }, 's1', prefs);
    return calls;
  };
  assert.deepEqual(
    await run(makeSession('minimax'), {
      contextLimit: 1000000,
      configOptions: { contextWindow: '400000', unoffered: 'x' },
    }),
    [['contextWindow', '1000000']],
    'the unified default applies once and the legacy contextWindow default is skipped',
  );
  assert.deepEqual(
    await run(makeSession('minimax'), {
      contextLimit: 500000,
      configOptions: { contextWindow: '1000000' },
    }),
    [],
    'an unoffered unified value is skipped instead of falling back to the legacy default',
  );
  for (const adapterId of ['qoder', 'claude', 'codex']) {
    assert.deepEqual(
      await run(makeSession(adapterId), {
        contextLimit: 400000,
        configOptions: { contextWindow: '1000000', context_window: '400000' },
      }),
      [],
      `${adapterId} is configured through its launch spec, not an ACP option`,
    );
  }
  assert.deepEqual(
    await run(makeSession('minimax'), { configOptions: { contextWindow: '1000000' } }),
    [['contextWindow', '1000000']],
    'legacy generic defaults still work when no unified value is saved',
  );
});

test('swarm members get the MiniMax unified limit and restore the previous value', async () => {
  const calls = [];
  const session = {
    adapterId: 'minimax',
    status: 'idle',
    configOptions: [
      {
        id: 'contextWindow',
        category: 'model_config',
        type: 'select',
        currentValue: '400000',
        options: [option('400000'), option('1000000')],
      },
    ],
  };
  const host = {
    timestamp: () => new Date().toISOString(),
    emit() {},
    service: {
      getSettings: () => ({
        adapters: {
          minimax: {
            defaultContextLimit: 1000000,
            defaultConfigOptions: { contextWindow: '400000', other: 'x' },
          },
        },
      }),
      getSession: () => ({ session }),
      setModel: async () => {},
      setConfigOption: async (_id, key, value) => {
        calls.push([key, value]);
        if (key !== 'contextWindow') return;
        session.configOptions = session.configOptions.map((opt) =>
          opt.id === key ? { ...opt, currentValue: value } : opt,
        );
      },
    },
  };
  const rt = { id: 'example', restores: [], store: { getMember: () => ({ adapterId: 'minimax' }) } };
  await applyMemberPreferences(host, rt, 'worker', 'session');
  assert.deepEqual(calls, [['contextWindow', '1000000']]);
  assert.deepEqual(
    rt.restores.map((entry) => [entry.kind, entry.configId, entry.previousValue, entry.appliedValue]),
    [['config_option', 'contextWindow', '400000', '1000000']],
  );
  const restored = await restorePreferences(host, rt);
  assert.deepEqual(restored.failures, []);
  assert.deepEqual(calls.at(-1), ['contextWindow', '400000']);
});

test('Claude and Codex swarm defaults use their native launch settings rather than ACP config', async () => {
  for (const adapterId of ['claude', 'codex', 'qoder']) {
    const calls = [];
    const session = {
      adapterId,
      status: 'idle',
      configOptions: [{
        id: 'contextWindow',
        category: 'model_config',
        type: 'select',
        currentValue: '400000',
        options: [option('400000'), option('1000000')],
      }],
    };
    const host = {
      timestamp: () => new Date().toISOString(),
      emit() {},
      service: {
        getSettings: () => ({
          adapters: {
            [adapterId]: {
              defaultContextLimit: 1000000,
              defaultConfigOptions: { contextWindow: '400000', context_window: '400000' },
            },
          },
        }),
        getSession: () => ({ session }),
        setModel: async () => {},
        setConfigOption: async (_id, key, value) => calls.push([key, value]),
      },
    };
    const rt = { id: 'example', restores: [], store: { getMember: () => ({ adapterId }) } };
    await applyMemberPreferences(host, rt, 'worker', 'session');
    assert.deepEqual(calls, [], `${adapterId} unified value must not be sent as an ACP option`);
    assert.deepEqual(rt.restores, []);
  }
});
