import assert from 'node:assert/strict';
import test from 'node:test';
import { startPrewarm } from '../dist/swarm-members.js';

function createHost(warmed, warnings) {
  return {
    tokens: new Map(),
    ensureGateway: async () => 'http://127.0.0.1:9',
    emitWarning: (_swarmId, message) => warnings.push(message),
    service: {
      prewarmSession: async (input) => {
        warmed.push(input);
        return { entryId: `entry-${warmed.length}` };
      },
    },
  };
}

/**
 * A worktree cannot exist outside a Git working tree. Prewarm must skip the speculative
 * worktree slots there instead of failing createWorktree once per unassigned adapter; only
 * an explicit inherit preference (or a read_only ceiling) is worth warming.
 */
test('outside Git, prewarm skips speculative worktrees and keeps explicit inherit slots', async () => {
  const warnings = [];
  const warmed = [];
  const host = createHost(warmed, warnings);
  const rt = {
    id: 'swarm_test',
    projectRoot: 'C:/not-a-git-repo',
    warmSlots: new Map(),
    store: {
      readSwarmRecord: () => ({ permissionCeiling: 'workspace_full' }),
    },
  };

  startPrewarm(host, rt, ['dsh', 'codex', 'claude'], [
    { adapterId: 'dsh', permission: 'workspace_full', workspaceMode: 'inherit' },
  ], { worktreesAvailable: false });
  await Promise.all([...rt.warmSlots.values()].map((slot) => slot.ready));

  assert.deepEqual([...rt.warmSlots.keys()], ['dsh:inherit']);
  assert.deepEqual(warnings, [], 'skipping an impossible worktree must stay silent');
  assert.deepEqual(warmed.map((entry) => entry.adapterId), ['dsh']);
  assert.deepEqual(warmed.map((entry) => entry.cwd), ['C:/not-a-git-repo']);
});

test('a read_only ceiling still prewarms inherit outside Git', async () => {
  const warnings = [];
  const warmed = [];
  const host = createHost(warmed, warnings);
  const rt = {
    id: 'swarm_test',
    projectRoot: 'C:/not-a-git-repo',
    warmSlots: new Map(),
    store: {
      readSwarmRecord: () => ({ permissionCeiling: 'read_only' }),
    },
  };

  startPrewarm(host, rt, ['dsh', 'codex'], [], { worktreesAvailable: false });
  await Promise.all([...rt.warmSlots.values()].map((slot) => slot.ready));

  assert.deepEqual([...rt.warmSlots.keys()].sort(), ['codex:inherit', 'dsh:inherit']);
  assert.deepEqual(warnings, []);
});
