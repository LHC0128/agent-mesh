import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { startPrewarm } from '../dist/swarm-members.js';
import { SwarmTokenRegistry } from '../dist/swarm-tokens.js';

const execFileAsync = promisify(execFile);

function createHost(warmed, warnings) {
  return {
    tokens: new SwarmTokenRegistry(),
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

test('explicit slots prewarm only requested adapters and honor their workspace modes', async () => {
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

  startPrewarm(
    host,
    rt,
    ['dsh', 'codex', 'claude', 'minimax'],
    [
      { adapterId: 'minimax', permission: 'workspace_full', workspaceMode: 'inherit' },
      { adapterId: 'codex', permission: 'read_only', workspaceMode: 'worktree' },
    ],
    { worktreesAvailable: false },
  );
  await Promise.all([...rt.warmSlots.values()].map((slot) => slot.ready));

  assert.deepEqual([...rt.warmSlots.keys()].sort(), ['codex:inherit', 'minimax:inherit']);
  assert.deepEqual(warmed.map((entry) => entry.adapterId), ['minimax', 'codex']);
  assert.deepEqual(warnings, []);
});

test('empty slots still prewarm every allowed adapter', async () => {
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

  startPrewarm(host, rt, ['dsh', 'codex', 'minimax'], [], { worktreesAvailable: false });
  await Promise.all([...rt.warmSlots.values()].map((slot) => slot.ready));

  assert.deepEqual([...rt.warmSlots.keys()].sort(), ['codex:inherit', 'dsh:inherit', 'minimax:inherit']);
  assert.deepEqual(warmed.map((entry) => entry.adapterId), ['dsh', 'codex', 'minimax']);
  assert.deepEqual(warnings, []);
});

test('failed prewarm immediately cleans up its pre-created worktree and token', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-prewarm-cleanup-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  t.after(() => fs.rm(root, { recursive: true, force: true }).catch(() => {}));

  const git = (args) => execFileAsync('git', args, { cwd: repo, windowsHide: true, encoding: 'utf8' });
  await git(['init', '-b', 'main']);
  await git(['config', 'user.name', 'Agent Mesh Prewarm Test']);
  await git(['config', 'user.email', 'prewarm@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Repo\n', 'utf8');
  await git(['add', 'README.md']);
  await git(['commit', '-m', 'init']);

  const warnings = [];
  const cleanupErrors = [];
  let createdWorktreePath = null;
  const host = {
    tokens: new SwarmTokenRegistry(),
    ensureGateway: async () => 'http://127.0.0.1:9',
    emitWarning: (_swarmId, message) => warnings.push(message),
    service: {
      prewarmSession: async (input) => {
        createdWorktreePath = input.cwd;
        throw new Error('Warm pool already holds 6/6 live entries.');
      },
      reportCleanupFailure: (scope, error) => cleanupErrors.push({ scope, error }),
    },
  };
  const rt = {
    id: 'swarm_test',
    projectRoot: repo,
    warmSlots: new Map(),
    store: {
      readSwarmRecord: () => ({ permissionCeiling: 'workspace_full' }),
    },
  };

  startPrewarm(host, rt, ['minimax'], [
    { adapterId: 'minimax', permission: 'workspace_full', workspaceMode: 'worktree' },
  ]);
  const slot = rt.warmSlots.get('minimax:worktree');
  assert.ok(slot);
  await slot.ready;

  assert.equal(slot.failed, true);
  assert.equal(slot.token, null);
  assert.equal(slot.worktree, null);
  assert.equal(host.tokens.size, 0, 'failed slot token must be deleted immediately');
  assert.equal(cleanupErrors.length, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Prewarm for 'minimax' failed/);
  assert.ok(createdWorktreePath, 'worktree was created before prewarmSession rejected');
  await assert.rejects(
    fs.stat(createdWorktreePath),
    /ENOENT/,
    'failed prewarm worktree must be removed immediately without waiting for releaseWarmSlots',
  );
  const worktrees = (await git(['worktree', 'list', '--porcelain'])).stdout;
  assert.equal(worktrees.includes('swarm-prewarm'), false, 'no orphan prewarm worktree remains registered');
});
