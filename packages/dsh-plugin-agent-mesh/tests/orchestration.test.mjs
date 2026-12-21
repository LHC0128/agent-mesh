import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { apply } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeWorker = path.join(here, 'fixtures', 'fake-worktree-worker.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  // The repo gets a parent of its own: worktrees land in `<dirname(repo)>/.agent-mesh-worktrees`,
  // which would otherwise be the os.tmpdir() folder every parallel test file shares.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-e2e-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Test']);
  await git(repo, ['config', 'user.email', 'test@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Test Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { root, repo };
}

test('full DSH plugin orchestration: subagents, parallel worktrees, diff, merge, cleanup', async () => {
  const { root, repo } = await createTempRepo();

  const disposers = [];
  const registeredProviders = new Map();
  const registeredTools = new Map();

  const fakeCtx = {
    workingDirectory: { cwd: repo },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    subagents: {
      registerProvider(provider) {
        registeredProviders.set(provider.name, provider);
        return () => registeredProviders.delete(provider.name);
      },
    },
    tools: {
      register(def) {
        registeredTools.set(def.name, def);
        return () => registeredTools.delete(def.name);
      },
    },
  };

  const service = apply(fakeCtx, {
    configFile: null,
    customSpecs: {
      'worker-a': {
        id: 'worker-a',
        title: 'Fake Worker A',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeWorker],
      },
      'worker-b': {
        id: 'worker-b',
        title: 'Fake Worker B',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeWorker],
      },
      reviewer: {
        id: 'reviewer',
        title: 'Fake Reviewer',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeWorker],
      },
    },
  });

  try {
    // 1. Verify DSH subagent providers and orchestration tools registered
    assert.ok(registeredProviders.has('acp:worker-a'));
    assert.ok(registeredTools.has('agent_list'));
    assert.ok(registeredTools.has('agent_spawn'));
    assert.ok(registeredTools.has('agent_send'));
    assert.ok(registeredTools.has('agent_diff'));
    assert.ok(registeredTools.has('agent_merge'));
    assert.ok(registeredTools.has('agent_close'));

    // 1b. DSH rejects tool output that is not lossless JSON; agent_list must survive a round trip.
    const listTool = registeredTools.get('agent_list');
    const listOutput = await listTool.execute({}, { signal: new AbortController().signal });
    assert.deepEqual(JSON.parse(JSON.stringify(listOutput)), listOutput);

    // 2. Verify one-shot DSH subagent provider path
    const acpProvider = registeredProviders.get('acp:worker-a');
    const oneShot = await acpProvider.start({
      label: 'oneshot-check',
      prompt: [{ type: 'text', text: 'PING_ONESHOT' }],
      parent: { cwd: repo },
      signal: new AbortController().signal,
      descriptor: { label: 'oneshot-check' },
    });
    const oneShotRes = await oneShot.result;
    assert.equal(oneShotRes.stopReason, 'completed');
    assert.ok(oneShotRes.output[0].text.includes('PING_ONESHOT'));

    // 3. Spawn two parallel workers in isolated Git worktrees
    const spawnTool = registeredTools.get('agent_spawn');
    const sendTool = registeredTools.get('agent_send');
    const diffTool = registeredTools.get('agent_diff');
    const mergeTool = registeredTools.get('agent_merge');
    const closeTool = registeredTools.get('agent_close');
    const execCtx = { signal: new AbortController().signal };

    const viewA = await spawnTool.execute(
      {
        adapter_id: 'worker-a',
        cwd: repo,
        workspace_mode: 'worktree',
        label: 'feat-a',
      },
      execCtx,
    );
    const viewB = await spawnTool.execute(
      {
        adapter_id: 'worker-b',
        cwd: repo,
        workspace_mode: 'worktree',
        label: 'feat-b',
      },
      execCtx,
    );

    assert.notEqual(viewA.worktree.worktreePath, viewB.worktree.worktreePath);

    // 4. Run both workers in parallel: native file writes in their own worktrees
    await Promise.all([
      sendTool.execute(
        {
          session_id: viewA.session.id,
          prompt: 'WRITE_FILE:feature-a.txt=hello-from-a',
        },
        execCtx,
      ),
      sendTool.execute(
        {
          session_id: viewB.session.id,
          prompt: 'WRITE_FILE:feature-b.txt=hello-from-b',
        },
        execCtx,
      ),
    ]);

    // 5. Inspect diffs via agent_diff and pass summary to a read-only reviewer session
    const diffA = await diffTool.execute({ session_id: viewA.session.id }, execCtx);
    const diffB = await diffTool.execute({ session_id: viewB.session.id }, execCtx);
    assert.ok(diffA.untrackedFiles.includes('feature-a.txt'));
    assert.ok(diffB.untrackedFiles.includes('feature-b.txt'));

    const reviewView = await spawnTool.execute(
      {
        adapter_id: 'reviewer',
        cwd: repo,
        workspace_mode: 'inherit',
        permission_policy: 'read_only',
      },
      execCtx,
    );
    const reviewTurn = await sendTool.execute(
      {
        session_id: reviewView.session.id,
        prompt: `REVIEW_APPROVED:${diffA.untrackedFiles.join(',')}+${diffB.untrackedFiles.join(',')}`,
      },
      execCtx,
    );
    assert.ok(reviewTurn.text.includes('REVIEW_APPROVED'));

    // 1d. The original agent_list failure needed a session that owns no worktree: assert the whole
    // call stays lossless once an inherit-mode session exists, not just when the list is empty.
    const listWithSessions = await listTool.execute({}, execCtx);
    assert.deepEqual(JSON.parse(JSON.stringify(listWithSessions)), listWithSessions);
    const inheritViews = listWithSessions.sessions.filter(
      (view) => view.session.id === reviewView.session.id,
    );
    assert.equal(inheritViews.length, 1, 'inherit-mode session must be listed by agent_list');
    assert.equal(Object.prototype.hasOwnProperty.call(inheritViews[0], 'worktree'), false);
    assert.equal(inheritViews[0].workspaceMode, 'inherit');

    // 6. Omitting dry_run is preflight-only: destructive merge must be opted into explicitly.
    const implicitDryA = await mergeTool.execute({ session_id: viewA.session.id }, execCtx);
    assert.equal(implicitDryA.merged, false);
    assert.equal(implicitDryA.dryRun, true);

    const dryA = await mergeTool.execute(
      { session_id: viewA.session.id, dry_run: true },
      execCtx,
    );
    assert.equal(dryA.ok, true);

    const mergeA = await mergeTool.execute(
      {
        session_id: viewA.session.id,
        dry_run: false,
        auto_commit_dirty: true,
        commit_message: 'Merge feat A',
      },
      execCtx,
    );
    assert.equal(mergeA.ok, true);
    assert.equal(mergeA.merged, true);

    const mergeB = await mergeTool.execute(
      {
        session_id: viewB.session.id,
        dry_run: false,
        auto_commit_dirty: true,
        commit_message: 'Merge feat B',
      },
      execCtx,
    );
    assert.equal(mergeB.ok, true);
    assert.equal(mergeB.merged, true);

    const mainA = await fs.readFile(path.join(repo, 'feature-a.txt'), 'utf8');
    const mainB = await fs.readFile(path.join(repo, 'feature-b.txt'), 'utf8');
    assert.equal(mainA.trim(), 'hello-from-a');
    assert.equal(mainB.trim(), 'hello-from-b');

    // 7. Close sessions and remove worktrees cleanly
    await closeTool.execute(
      { session_id: viewA.session.id, remove_worktree: true, delete_branch: true },
      execCtx,
    );
    await closeTool.execute(
      { session_id: viewB.session.id, remove_worktree: true, delete_branch: true },
      execCtx,
    );
    await closeTool.execute({ session_id: reviewView.session.id }, execCtx);
  } finally {
    for (const fn of disposers) await fn();
    assert.equal(registeredProviders.size, 0);
    assert.equal(registeredTools.size, 0);
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});
