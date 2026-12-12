import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveMemberDefaults, resolveSlotDefaults } from '../dist/swarm-slots.js';

/**
 * "跟随全局" must resolve to the adapter override first, then the workspace-wide setting.
 * These helpers are the single place that decides it, so UI, prompt block, prewarm and the
 * member runtime cannot disagree again.
 */

const settings = {
  defaultPermissionPolicy: 'ask_user',
  defaultWorkspaceMode: 'inherit',
  defaultCwd: '',
  defaultEnableCollabBoard: false,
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
  const resolved = resolveMemberDefaults(settings, 'dsh');
  assert.equal(resolved.modelId, 'model-global');
  assert.equal(resolved.reasoningEffort, 'max');
  assert.equal(resolved.permission, 'workspace_full');
  assert.equal(resolved.workspaceMode, 'worktree');
});

test('resolveMemberDefaults falls back to the workspace settings when the adapter has no override', () => {
  const resolved = resolveMemberDefaults(settings, 'unknown-cli');
  assert.equal(resolved.modelId, undefined);
  assert.equal(resolved.reasoningEffort, undefined);
  assert.equal(
    resolved.permission,
    'workspace_full',
    'ask_user is writable (approvals are a separate gate), so it maps to workspace_full',
  );
  assert.equal(resolved.workspaceMode, 'inherit');
});

test('resolveMemberDefaults keeps restrictive policies restrictive (fail-closed)', () => {
  assert.equal(resolveMemberDefaults(settings, 'readOnlyish').permission, 'read_only');
  assert.equal(resolveMemberDefaults(undefined, 'anything').workspaceMode, 'inherit');
});

test('resolveSlotDefaults fills permission/workspace but leaves model and effort at "follow global"', () => {
  const slot = resolveSlotDefaults(settings, { adapterId: 'dsh' });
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
  });
  assert.equal(explicit.model, 'model-explicit');
  assert.equal(explicit.reasoningEffort, 'low');
  assert.equal(explicit.workspaceMode, 'inherit');

  const readOnly = resolveSlotDefaults(settings, {
    adapterId: 'dsh',
    permission: 'read_only',
    workspaceMode: 'worktree',
  });
  assert.equal(readOnly.permission, 'read_only');
  assert.equal(readOnly.workspaceMode, 'inherit');
});
