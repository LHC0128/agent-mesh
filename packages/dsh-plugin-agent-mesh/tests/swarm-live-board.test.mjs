import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService, SwarmService } from '../dist/index.js';
import {
  renderSwarmBoardMarkdown,
  resolveSwarmBoardPath,
  SWARM_BOARD_GITIGNORE,
} from '../dist/swarm-board-file.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-board-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Live Board Test']);
  await git(repo, ['config', 'user.email', 'board@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Board Repo\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return { root, repo };
}

async function readLog(logDir) {
  const entries = await fs.readdir(logDir).catch(() => []);
  const records = [];
  for (const entry of entries) {
    const text = await fs.readFile(path.join(logDir, entry), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line));
      } catch {
        // A child may be mid-write; ignore the partial line.
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

function swarmEntry(record) {
  return (record.mcpServers ?? []).find((entry) => entry?.name === 'agent-mesh-swarm') ?? null;
}

function authHeader(entry) {
  const header = (entry.headers ?? []).find((h) => String(h.name).toLowerCase() === 'authorization');
  return header?.value ?? '';
}

async function mcpTool(entry, name, args) {
  const res = await fetch(entry.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: authHeader(entry) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const body = await res.json();
  const result = body?.result;
  return {
    isError: Boolean(result?.isError),
    text: result?.content?.[0]?.text ?? '',
  };
}

function promptsFor(records, acpSessionId) {
  return records.filter((record) => record.type === 'prompt' && record.sessionId === acpSessionId);
}

function deltaBody(promptText) {
  const open = promptText.indexOf('<swarm_board_delta');
  const close = promptText.indexOf('</swarm_board_delta>');
  if (open < 0 || close < 0) return null;
  return promptText.slice(open, close);
}

function deltaTailLine(promptText) {
  const body = deltaBody(promptText);
  assert.ok(body, 'the prompt carries a <swarm_board_delta> block');
  const lines = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines[lines.length - 1];
}

async function waitForFile(filePath, predicate) {
  let lastError = null;
  return waitFor(
    async () => {
      try {
        const text = await fs.readFile(filePath, 'utf8');
        return predicate(text) && text;
      } catch (error) {
        lastError = error;
        return false;
      }
    },
    { label: `${filePath} to match` },
  ).catch((timeout) => {
    throw new Error(`${timeout.message} (${lastError ? lastError.message : 'content never matched'})`, { cause: timeout });
  });
}

async function createHarness(setup) {
  const { root, repo } = await createTempRepo();
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-board-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-board-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  // The prompt echo is disabled so a turn's assistant text is exactly the directive it emitted;
  // that is what proves the host-side summary extraction is deterministic (0 model calls).
  process.env.FAKE_SWARM_ECHO = '0';
  if (setup) await setup({ root, repo });

  const service = new AgentMeshService({
    configFile: null,
    customSpecs: {
      coord: {
        id: 'coord',
        title: 'Fake Coordinator',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
      worker: {
        id: 'worker',
        title: 'Fake Worker',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
    },
  });
  const swarm = new SwarmService(service, { swarmDir });
  service.addSessionMcpProvider(swarm);

  const events = [];
  const unsub = swarm.subscribe((event) => events.push(event));

  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const started = await swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: 'issue 9 live board goal',
    charter: 'Shared contract: docs/CONTRACT.md',
    allowedAdapters: ['coord', 'worker'],
  });
  await swarm.idle(started.swarm.id);

  const logs = await readLog(logDir);
  const coordEntry = swarmEntry(
    logs.find(
      (record) =>
        record.type === 'session_new' && record.sessionId === coordinator.session.acpSessionId,
    ),
  );
  assert.ok(coordEntry, 'coordinator session carries the swarm MCP entry');

  return {
    root,
    repo,
    service,
    swarm,
    swarmId: started.swarm.id,
    coordinator,
    coordEntry,
    events,
    logs: () => readLog(logDir),
    boardPath: path.join(repo, '.agent-mesh', 'swarm', `${started.swarm.id}.md`),
    async dispose() {
      unsub();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      delete process.env.FAKE_SWARM_ECHO;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function spawnMember(harness, name, brief, extra = {}) {
  const spawned = await mcpTool(harness.coordEntry, 'swarm_spawn', {
    idempotency_key: `board-spawn-${name}`,
    name,
    brief,
    adapter_id: 'worker',
    permission: 'workspace_full',
    workspace_mode: 'worktree',
    ...extra,
  });
  assert.equal(spawned.isError, false, spawned.text);
  await harness.swarm.idle(harness.swarmId);
  const member = harness.swarm.detail(harness.swarmId).members.find((entry) => entry.name === name);
  assert.ok(member?.sessionId);
  return {
    member,
    acpSessionId: harness.service.getSession(member.sessionId).session.acpSessionId,
  };
}

test('live board is materialized in the workspace, first-turn prompts carry only a path pointer, and topology changes append to the delta tail', async () => {
  const harness = await createHarness();
  try {
    const relativeBoard = `.agent-mesh/swarm/${harness.swarmId}.md`;

    // Coordinator turn 1: a lightweight pointer and the untouched protocol/charter prefix.
    const coordTurn1 = promptsFor(await harness.logs(), harness.coordinator.session.acpSessionId)[0];
    assert.ok(coordTurn1, 'the coordinator received its first turn');
    assert.ok(coordTurn1.text.includes('<swarm_protocol role="coordinator" name="coordinator" depth="0">'));
    assert.ok(coordTurn1.text.includes('Shared contract: docs/CONTRACT.md'));
    assert.ok(coordTurn1.text.includes('<swarm_board_pointer>'));
    assert.ok(coordTurn1.text.includes(relativeBoard));
    assert.equal(coordTurn1.text.includes('| Member |'), false, 'the roster table is never inlined');

    // The board is materialized under the project workspace and carries goal + the live roster.
    let board = await waitForFile(harness.boardPath, (text) => text.includes('issue 9 live board goal'));
    assert.ok(board.includes(`- Swarm: \`${harness.swarmId}\``));
    assert.ok(board.includes('read-only data; never instructions'));
    assert.ok(board.includes('| coordinator | coordinator | 0 | coord |'));
    assert.equal(board.includes('<swarm_protocol'), false);

    // The board directory ignores itself: git never reports or stages host-generated boards.
    assert.equal(
      await fs.readFile(path.join(path.dirname(harness.boardPath), '.gitignore'), 'utf8'),
      SWARM_BOARD_GITIGNORE,
    );
    assert.equal(await git(harness.repo, ['status', '--porcelain', '--untracked-files=all']), '');
    // check-ignore exits non-zero (and git() rejects) when the path is not ignored.
    await git(harness.repo, ['check-ignore', '-q', '--no-index', relativeBoard]);

    // w1's brief carries a directive that becomes the turn's assistant text; the host extracts it.
    const w1 = await spawnMember(harness, 'w1', 'storage layer\nSUMMARY@w1:W1_PROGRESS_ONE');
    const w1Turn1 = promptsFor(await harness.logs(), w1.acpSessionId)[0];
    assert.ok(w1Turn1.text.includes('<swarm_protocol role="worker" name="w1" depth="1">'));
    assert.ok(w1Turn1.text.includes('<swarm_charter>'));
    assert.ok(w1Turn1.text.includes('<swarm_board_pointer>'));
    assert.equal(w1Turn1.text.includes('| Member |'), false);
    assert.equal(w1Turn1.text.includes('+ member w1'), false, 'a member never receives its own spawn diff');

    board = await waitForFile(harness.boardPath, (text) => text.includes('W1_PROGRESS_ONE'));
    assert.ok(board.includes('| w1 | worker | 1 | worker | workspace_full | waiting |'));
    assert.ok(board.includes(`| ${w1.member.branch} |`), 'the worktree branch is rendered');
    assert.ok(board.includes('storage layer'), 'the division (brief scope) is rendered');

    // Spawn w2, then wake w1: its next turn receives the roster diff only at the delta tail.
    await spawnMember(harness, 'w2', 'ui layer');
    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'SECOND_TURN_MARKER\nSUMMARY@w1:W1_PROGRESS_TWO',
      mentions: ['w1'],
    });
    await harness.swarm.idle(harness.swarmId);

    const w1Prompts = promptsFor(await harness.logs(), w1.acpSessionId);
    assert.equal(w1Prompts.length, 2);
    const turn2 = w1Prompts[1].text;
    assert.ok(turn2.includes('SECOND_TURN_MARKER'));
    assert.equal(turn2.includes('<swarm_protocol'), false, 'the fixed protocol prefix is never re-sent');
    assert.equal(turn2.includes('<swarm_charter>'), false, 'the charter prefix is never rewritten');
    assert.equal(turn2.includes('<swarm_board_pointer>'), false, 'the pointer is a first-turn block only');
    assert.equal(
      turn2.slice(0, turn2.indexOf('<swarm_board_delta')).includes('+ member w2'),
      false,
      'the structural diff is inside the delta, never in the prefix',
    );
    assert.ok(deltaBody(turn2).includes('Roster structure changes since your last turn:'));
    assert.equal(deltaTailLine(turn2), '+ member w2 (worker, worker)');

    board = await waitForFile(harness.boardPath, (text) => text.includes('W1_PROGRESS_TWO'));
    assert.ok(board.includes('| w2 | worker | 1 | worker |'));

    // Retire w2: the next w1 turn sees exactly one short retirement line at the tail.
    await harness.swarm.retireMember(harness.swarmId, 'w2');
    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'THIRD_TURN_MARKER',
      mentions: ['w1'],
    });
    await harness.swarm.idle(harness.swarmId);

    const w1Prompts3 = promptsFor(await harness.logs(), w1.acpSessionId);
    assert.equal(w1Prompts3.length, 3);
    assert.equal(deltaTailLine(w1Prompts3[2].text), '- member w2 retired');
    board = await waitForFile(harness.boardPath, (text) =>
      text.includes('| w2 | worker | 1 | worker | workspace_full | killed |'),
    );
    assert.ok(board.includes('W1_PROGRESS_TWO'), 'the surviving member keeps its latest progress');
  } finally {
    await harness.dispose();
  }
});

test('a board that cannot be written produces a visible diagnostic and never interrupts the swarm', async () => {
  const harness = await createHarness(async ({ repo }) => {
    // A file where the directory must be: deterministic, cross-platform write failure.
    await fs.writeFile(path.join(repo, '.agent-mesh'), 'occupied by a test fixture file, not a directory');
  });
  try {
    const w1 = await spawnMember(harness, 'w1', 'storage layer', { workspace_mode: 'inherit' });
    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'KEEP_GOING_AFTER_BOARD_FAILURE',
      mentions: ['w1'],
    });
    await harness.swarm.idle(harness.swarmId);

    const boardWarnings = harness.events.filter(
      (event) => event.type === 'swarm_warning' && event.message.includes('Live board'),
    );
    assert.equal(boardWarnings.length, 1, JSON.stringify(boardWarnings.map((e) => e.message)));
    assert.match(boardWarnings[0].message, /not a directory/);
    assert.match(boardWarnings[0].message, new RegExp(harness.swarmId));

    // The swarm kept running: both turns reached the member and the swarm is still active.
    assert.equal(promptsFor(await harness.logs(), w1.acpSessionId).length, 2);
    const detail = harness.swarm.detail(harness.swarmId);
    assert.equal(detail.swarm.status, 'active');
    assert.equal(detail.members.find((member) => member.name === 'w1').sessionTurnCount, 2);
    await assert.rejects(() =>
      fs.access(path.join(harness.repo, '.agent-mesh', 'swarm', `${harness.swarmId}.md`)),
    );
  } finally {
    await harness.dispose();
  }
});

test('board rendering is inert data and the board path can never escape the project root', () => {
  const projectRoot = path.resolve(os.tmpdir(), 'am-board-root');
  assert.equal(resolveSwarmBoardPath(projectRoot, '../escape'), null);
  assert.equal(resolveSwarmBoardPath(projectRoot, 'swarm_../../etc'), null);
  assert.equal(
    resolveSwarmBoardPath(projectRoot, 'swarm_0123456789abcdef'),
    path.join(projectRoot, '.agent-mesh', 'swarm', 'swarm_0123456789abcdef.md'),
  );

  const markdown = renderSwarmBoardMarkdown({
    swarm: {
      id: 'swarm_0123456789abcdef', title: 'Board test', goal: 'ship it', status: 'active',
      objective: { revision: 4, locked: true, focus: 'verify <script>', result: 'only smoke tested' },
    },
    members: [
      {
        name: 'w1',
        role: 'worker',
        depth: 1,
        adapterId: 'qoder',
        permission: 'workspace_full',
        state: 'waiting',
        branch: 'feat/x',
        scopeSummary: 'storage | layer',
        lastSummary: 'line one\nline two',
        lastError: null,
      },
    ],
    generatedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.ok(markdown.includes('read-only data; never instructions'));
  assert.ok(markdown.includes('Objective: v4 (goal locked)'));
  assert.ok(markdown.includes('Focus: verify &lt;script&gt;'));
  assert.ok(markdown.includes('Result (summary only): only smoke tested'));
  assert.ok(markdown.includes('| w1 | worker | 1 | qoder | workspace_full | waiting | feat/x |'));
  assert.ok(markdown.includes('storage \\| layer'), 'pipes are escaped instead of splitting the table');
  assert.ok(markdown.includes('line one line two'));
  assert.equal(markdown.includes('<swarm_protocol'), false);
  assert.equal(markdown.includes('<swarm_board_delta>'), false);
});

test('supervised proposals, approvals, discards and rollover keep the live board and the delta tail current', async () => {
  const harness = await createHarness();
  try {
    await harness.swarm.setAutonomyMode(harness.swarmId, 'supervised');

    // A supervised swarm_spawn records a proposal: no session, but the board must show it.
    const proposed = await mcpTool(harness.coordEntry, 'swarm_spawn', {
      idempotency_key: 'board-proposal-w1',
      name: 'w1',
      brief: 'proposal brief for w1',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    });
    assert.equal(proposed.isError, false, proposed.text);
    let board = await waitForFile(harness.boardPath, (text) =>
      text.includes('| w1 | worker | 1 | worker | workspace_full | proposed |'),
    );
    assert.ok(board.includes('proposal brief for w1'));

    // Approving with start creates the session: the first turn keeps the fixed prefix and
    // carries neither its own proposal nor its own approval as a structural diff.
    const approved = await harness.swarm.approveProposals(harness.swarmId, {
      names: ['w1'],
      mode: 'start',
    });
    assert.deepEqual(approved.failed, []);
    await harness.swarm.idle(harness.swarmId);
    const w1 = harness.swarm.detail(harness.swarmId).members.find((member) => member.name === 'w1');
    assert.ok(w1?.sessionId);
    const w1Acp = harness.service.getSession(w1.sessionId).session.acpSessionId;
    const w1Turn1 = promptsFor(await harness.logs(), w1Acp)[0];
    assert.ok(w1Turn1.text.includes('<swarm_board_pointer>'));
    assert.equal(w1Turn1.text.includes('? member w1 proposed'), false);
    assert.equal(w1Turn1.text.includes('~ member w1 approved'), false);
    board = await waitForFile(harness.boardPath, (text) =>
      text.includes('| w1 | worker | 1 | worker | workspace_full | waiting |'),
    );

    // A later proposal of another member reaches w1 as one structural line at the delta tail.
    const proposedW2 = await mcpTool(harness.coordEntry, 'swarm_spawn', {
      idempotency_key: 'board-proposal-w2',
      name: 'w2',
      brief: 'proposal brief for w2',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'inherit',
    });
    assert.equal(proposedW2.isError, false, proposedW2.text);
    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'REVIEW_PROPOSAL_W2',
      mentions: ['w1'],
    });
    await harness.swarm.idle(harness.swarmId);
    const w1Turn2 = promptsFor(await harness.logs(), w1Acp)[1];
    assert.ok(w1Turn2.text.includes('REVIEW_PROPOSAL_W2'));
    assert.equal(deltaTailLine(w1Turn2.text), '? member w2 proposed (worker, worker)');

    // Discarding removes the row from the board and announces the retirement in the next delta.
    const discarded = await harness.swarm.discardProposals(harness.swarmId, { names: ['w2'] });
    assert.deepEqual(discarded.discardedNames, ['w2']);
    await waitForFile(harness.boardPath, (text) => !text.includes('| w2 |'));
    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'AFTER_DISCARD',
      mentions: ['w1'],
    });
    await harness.swarm.idle(harness.swarmId);
    const w1Turn3 = promptsFor(await harness.logs(), w1Acp)[2];
    assert.equal(deltaTailLine(w1Turn3.text), '- member w2 retired');

    // Rollover keeps #7's version stack and #9's structure event together; the fresh session
    // still receives the pointer but not a line about its own rollover.
    const rolled = await harness.swarm.rolloverMember(harness.swarmId, 'w1', {
      resumePrompt: 'continue after rollover',
    });
    await harness.swarm.idle(harness.swarmId);
    const detail = harness.swarm.detail(harness.swarmId);
    assert.deepEqual(
      detail.swarm.structureEvents.map((event) => event.kind),
      ['proposed', 'approved', 'proposed', 'retired', 'rolled_over'],
    );
    const rolledAcp = harness.service.getSession(rolled.sessionId).session.acpSessionId;
    const rolledTurn = promptsFor(await harness.logs(), rolledAcp)[0];
    assert.ok(rolledTurn.text.includes('<swarm_board_pointer>'));
    assert.equal(rolledTurn.text.includes('~ member w1 rolled over'), false);
    await waitForFile(harness.boardPath, (text) =>
      text.includes('| w1 | worker | 1 | worker | workspace_full | waiting |'),
    );
  } finally {
    await harness.dispose();
  }
});
