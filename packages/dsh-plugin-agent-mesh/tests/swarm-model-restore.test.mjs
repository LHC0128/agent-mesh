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
