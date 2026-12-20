import assert from 'node:assert/strict';
import test from 'node:test';

import { SWARM_MAX_BODY_CHARS } from '@agent-mesh/swarm';

import {
  appendSlotBlock,
  matchSlotPreference,
  resolveMemberDefaults,
  resolveSlotDefaults,
  toTrackedSlotPreference,
} from '../dist/swarm-slots.js';

/**
 * "跟随全局" must resolve to the adapter override first, then the global default.
 * These helpers are the single place that decides it, so UI, prompt block, prewarm and the
 * member runtime cannot disagree again.
 */

const settings = {
  defaultPermissionPolicy: 'ask_user',
  defaultWorkspaceMode: 'inherit',
  defaultCwd: '',
  adapters: {
    dsh: {
      defaultModelId: 'model-global',
      defaultReasoningEffort: 'max',
      workspaceMode: 'worktree',
      permissionPolicy: 'auto_allow',
    },
    readOnlyish: { permissionPolicy: 'deny_all' },
  },
};

test('resolveMemberDefaults prefers the per-adapter override over the workspace setting', () => {
  const resolved = resolveMemberDefaults(settings, 'dsh', true);
  assert.equal(resolved.modelId, 'model-global');
  assert.equal(resolved.reasoningEffort, 'max');
  assert.equal(resolved.permission, 'workspace_full');
  assert.equal(resolved.workspaceMode, 'worktree');
});

test('resolveMemberDefaults falls back to the workspace settings when the adapter has no override', () => {
  const resolved = resolveMemberDefaults(settings, 'unknown-cli', true);
  assert.equal(resolved.modelId, undefined);
  assert.equal(resolved.reasoningEffort, undefined);
  assert.equal(
    resolved.permission,
    'workspace_full',
    'ask_user is writable (approvals are a separate gate), so it maps to workspace_full',
  );
  assert.equal(resolved.workspaceMode, 'worktree', 'the conversation default never decides where workers run');
});

test('a default never picks a worktree that cannot exist; an explicit choice is kept to fail loudly', () => {
  assert.equal(resolveMemberDefaults(settings, 'dsh', false).workspaceMode, 'inherit');
  assert.equal(resolveSlotDefaults(settings, { adapterId: 'dsh' }, false).workspaceMode, 'inherit');
  assert.equal(resolveSlotDefaults(settings, { adapterId: 'dsh', workspaceMode: 'worktree' }, false).workspaceMode, 'worktree');
  const shared = { ...settings, defaultWorkspaceMode: 'worktree', adapters: { dsh: { workspaceMode: 'inherit' } } };
  assert.equal(resolveMemberDefaults(shared, 'dsh', true).workspaceMode, 'inherit', 'the per-adapter choice wins');
});

test('resolveMemberDefaults keeps restrictive policies restrictive (fail-closed)', () => {
  assert.equal(resolveMemberDefaults(settings, 'readOnlyish', true).permission, 'read_only');
  assert.equal(resolveMemberDefaults(undefined, 'anything', true).permission, 'workspace_full');
});

test('resolveSlotDefaults fills permission/workspace but leaves model and effort at "follow global"', () => {
  const slot = resolveSlotDefaults(settings, { adapterId: 'dsh' }, true);
  assert.equal(slot.permission, 'workspace_full');
  assert.equal(slot.workspaceMode, 'worktree');
  assert.equal(
    slot.model,
    undefined,
    'an empty model must stay empty so the runtime can resolve it at spawn time',
  );
  assert.equal(slot.reasoningEffort, undefined);
});

test('resolveSlotDefaults keeps explicit slot choices and never gives a read-only member a worktree', () => {
  const explicit = resolveSlotDefaults(settings, {
    adapterId: 'dsh',
    model: 'model-explicit',
    reasoningEffort: 'low',
    permission: 'workspace_full',
    workspaceMode: 'inherit',
  }, true);
  assert.equal(explicit.model, 'model-explicit');
  assert.equal(explicit.reasoningEffort, 'low');
  assert.equal(explicit.workspaceMode, 'inherit');

  const readOnly = resolveSlotDefaults(settings, {
    adapterId: 'dsh',
    permission: 'read_only',
    workspaceMode: 'worktree',
  }, true);
  assert.equal(readOnly.permission, 'read_only');
  assert.equal(readOnly.workspaceMode, 'inherit');
});

test('a single @Agent capsule renders a fan-out rule, never a one-worker cap', () => {
  const block = appendSlotBlock('do the work', [
    resolveSlotDefaults(settings, { adapterId: 'dsh', model: 'model-x', reasoningEffort: 'low' }, true),
  ]);
  assert.match(block, /^do the work\n\n<user_assigned_agents>\n/);
  assert.match(block, /<\/user_assigned_agents>$/);
  assert.match(block, /adapter_id="dsh"/);
  assert.match(block, /model="model-x"/);
  assert.match(block, /reasoning_effort="low"/);
  assert.match(block, /NOT a headcount cap/);
  assert.match(block, /delegate the task via swarm_spawn to at least one worker/);
  assert.match(block, /instead of performing the work directly as coordinator/);
  assert.match(block, /repeatedly with the same adapter_id/);
  assert.match(block, /distinct lowercase member names/);
  assert.match(block, /same-turn spawns batch by default/);
  assert.match(block, /parallel tool calls/);
  assert.match(block, /cold-starts independently/);
  assert.match(
    block,
    /inherits the capsule's model, reasoning_effort, permission and workspace_mode/,
  );
  assert.doesNotMatch(block, /one worker per entry/);
  assert.doesNotMatch(block, /for each entry above/);
});

test('a single explicitly named capsule is still a fan-out preference', () => {
  const block = appendSlotBlock('dispatch', [
    resolveSlotDefaults(settings, { adapterId: 'dsh', name: 'reviewer' }, true),
  ]);
  assert.match(block, /suggested_name="reviewer"/);
  assert.match(block, /NOT a headcount cap/);
});

test('multiple explicitly named/differently configured slots render the one-to-one rule', () => {
  const block = appendSlotBlock('dispatch', [
    resolveSlotDefaults(settings, {
      adapterId: 'dsh',
      name: 'reviewer',
      model: 'model-a',
      permission: 'read_only',
    }, true),
    resolveSlotDefaults(settings, {
      adapterId: 'dsh',
      name: 'coder',
      model: 'model-b',
      permission: 'workspace_full',
      workspaceMode: 'worktree',
    }, true),
  ]);
  assert.match(block, /suggested_name="reviewer"/);
  assert.match(block, /suggested_name="coder"/);
  assert.match(block, /one worker per entry/);
  assert.match(block, /each entry above maps to exactly one worker/);
  assert.doesNotMatch(block, /NOT a headcount cap/);
});

test('same-vendor slots with different parameters map one-to-one even without names', () => {
  const block = appendSlotBlock('dispatch', [
    resolveSlotDefaults(settings, { adapterId: 'dsh', model: 'model-a' }, true),
    resolveSlotDefaults(settings, { adapterId: 'dsh', model: 'model-b' }, true),
  ]);
  assert.match(block, /one worker per entry/);
});

test('identical unnamed same-vendor entries remain a fan-out preference', () => {
  const repeated = resolveSlotDefaults(settings, { adapterId: 'dsh' }, true);
  const block = appendSlotBlock('dispatch', [repeated, { ...repeated }]);
  assert.match(block, /NOT a headcount cap/);
  assert.match(block, /spawn as many homogeneous workers as the task needs/);
});

test('extra same-vendor workers inherit the claimed capsule through matchSlotPreference', () => {
  const slot = resolveSlotDefaults(settings, {
    adapterId: 'dsh',
    model: 'model-x',
    reasoningEffort: 'low',
  }, true);
  const tracked = [toTrackedSlotPreference(slot)];
  const first = matchSlotPreference(tracked, 'dsh', 'worker-1');
  assert.equal(first, tracked[0], 'the first same-adapter worker claims the capsule');
  first.claimed = true;
  const second = matchSlotPreference(tracked, 'dsh', 'worker-2');
  assert.equal(second, tracked[0], 'a later worker still resolves the same capsule');
  assert.equal(second.model, 'model-x', 'the inherited model is kept');
  assert.equal(second.reasoningEffort, 'low', 'the inherited effort is kept');
  assert.equal(second.permission, slot.permission, 'the inherited permission is kept');
  assert.equal(second.workspaceMode, slot.workspaceMode, 'the inherited workspace mode is kept');
});

test('explicit named slots still win by name before the adapter fallback', () => {
  const tracked = [
    toTrackedSlotPreference({ adapterId: 'dsh', name: 'reviewer', model: 'model-a' }),
    toTrackedSlotPreference({ adapterId: 'dsh', name: 'coder', model: 'model-b' }),
  ];
  assert.equal(matchSlotPreference(tracked, 'dsh', 'reviewer').model, 'model-a');
  assert.equal(matchSlotPreference(tracked, 'dsh', 'coder').model, 'model-b');
});

test('appendSlotBlock keeps the XML block and honours the body length cap', () => {
  const slot = resolveSlotDefaults(settings, { adapterId: 'dsh' }, true);
  const tooLong = 'x'.repeat(SWARM_MAX_BODY_CHARS);
  assert.equal(appendSlotBlock(tooLong, [slot]), tooLong, 'the cap wins over appending');
  const combined = appendSlotBlock('goal', [slot]);
  assert.ok(combined.length <= SWARM_MAX_BODY_CHARS);
  assert.ok(combined.startsWith('goal\n\n<user_assigned_agents>'));
  assert.equal(appendSlotBlock('goal', []), 'goal');
  assert.equal(appendSlotBlock('goal', undefined), 'goal');
});

test('resolveSlotDefaults treats empty or whitespace model/effort as "follow global"', () => {
  const empty = resolveSlotDefaults(settings, {
    adapterId: 'dsh',
    model: '',
    reasoningEffort: '   ',
  }, true);
  assert.equal(empty.model, undefined);
  assert.equal(empty.reasoningEffort, undefined);
  assert.equal(empty.permission, 'workspace_full');
  assert.equal(empty.workspaceMode, 'worktree');

  const padded = resolveSlotDefaults(settings, { adapterId: 'dsh', model: '  model-explicit  ' }, true);
  assert.equal(padded.model, 'model-explicit');
});
