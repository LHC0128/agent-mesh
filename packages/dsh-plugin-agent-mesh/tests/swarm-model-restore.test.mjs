import assert from 'node:assert/strict';
import test from 'node:test';
import { applyMemberPreferences, restorePreferences } from '../dist/swarm-members.js';

test('shutdown restores persistent and unknown model preferences, leaves session-local models alone', async () => {
  for (const adapterId of ['dsh', 'qoder', 'custom']) {
    const calls = [];
    const session = {
      status: 'idle',
      configOptions: [
        { id: 'model', currentValue: 'original' },
        { id: 'reasoning_effort', currentValue: 'high' },
      ],
    };
    const host = {
      timestamp: () => new Date().toISOString(),
      emit() {},
      service: {
        getSettings: () => ({ adapters: {} }),
        getSession: () => ({ session }),
        setModel: async (_id, value) => {
          calls.push(['model', value]);
          if (adapterId === 'dsh' && value === 'original') throw new Error('unknown model option');
        },
        setConfigOption: async (_id, key, value) => calls.push([key, value]),
      },
    };
    const rt = {
      id: 'example',
      restores: [],
      store: { getMember: () => ({ adapterId, model: 'requested', reasoningEffort: 'low' }) },
    };
    await applyMemberPreferences(host, rt, 'checker', 'session');
    assert.equal(rt.restores.some((entry) => entry.kind === 'model'), adapterId !== 'dsh');
    const result = await restorePreferences(host, rt);
    assert.deepEqual(result.failures, []);
    assert.equal(result.restored.length, adapterId === 'dsh' ? 1 : 2);
    assert.deepEqual(calls, [
      ['model', 'requested'], ['reasoning_effort', 'low'],
      ...(adapterId === 'dsh' ? [] : [['model', 'original']]),
      ['reasoning_effort', 'high'],
    ]);
  }
});

test('swarm members get the Agent profile config defaults, recorded for restore', async () => {
  const calls = [];
  const session = {
    status: 'idle',
    configOptions: [
      { id: 'context_window', type: 'select', currentValue: '200k', options: [{ value: '200k' }, { group: 'long', options: [{ value: '1m' }] }] },
      { id: 'speed', type: 'select', currentValue: 'normal', options: [{ value: 'normal' }] },
    ],
  };
  const host = {
    timestamp: () => new Date().toISOString(),
    emit() {},
    service: {
      getSettings: () => ({ adapters: { claude: { defaultConfigOptions: { context_window: '1m', speed: 'turbo', gone: 'x' } } } }),
      getSession: () => ({ session }),
      setModel: async () => assert.fail('no model requested'),
      setConfigOption: async (_id, key, value) => {
        calls.push([key, value]);
        session.configOptions = session.configOptions.map((opt) => (opt.id === key ? { ...opt, currentValue: value } : opt));
      },
    },
  };
  const rt = { id: 'example', restores: [], store: { getMember: () => ({ adapterId: 'claude' }) } };
  await applyMemberPreferences(host, rt, 'worker', 'session');
  assert.deepEqual(calls, [['context_window', '1m']], 'unoffered values and unknown options are skipped');
  assert.deepEqual(rt.restores.map((r) => [r.kind, r.configId, r.previousValue]), [['config_option', 'context_window', '200k']]);
  const result = await restorePreferences(host, rt);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(calls.at(-1), ['context_window', '200k']);
});
