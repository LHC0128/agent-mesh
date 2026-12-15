import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentMeshService, SwarmService } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');
const overlayFixtures = path.join(here, 'fixtures', 'prompt-overlay');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

async function createTempRepo() {
  // A unique parent keeps worktrees (created next to the repo) isolated per test.
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-overlay-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Overlay Test']);
  await git(repo, ['config', 'user.email', 'overlay@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Overlay\n', 'utf8');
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
    json: result && !result.isError ? JSON.parse(result.content[0].text) : null,
  };
}

async function copyFixture(name, destination) {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.cp(path.join(overlayFixtures, name), destination, { recursive: true });
}

async function writePromptFile(directory, name, content) {
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, name), content, 'utf8');
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

function overlayWarnings(harness) {
  return harness.events.filter(
    (event) => event.type === 'swarm_warning' && event.message.includes('Prompt overlay'),
  );
}

async function createHarness(setup) {
  const { root, repo } = await createTempRepo();
  const configDir = path.join(root, 'config');
  await fs.mkdir(configDir, { recursive: true });
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-overlay-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-overlay-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;
  if (setup) await setup({ root, repo, configDir });

  const service = new AgentMeshService({
    configFile: path.join(configDir, 'config.json'),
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
    goal: 'prompt overlay goal',
    allowedAdapters: ['coord', 'worker'],
    loopPolicy: { maxReviewRoundsPerPair: 5 },
  });
  await swarm.idle(started.swarm.id);

  const logs = await readLog(logDir);
  const coordEntry = swarmEntry(
    logs.find((record) => record.type === 'session_new' && record.sessionId === coordinator.session.acpSessionId),
  );
  assert.ok(coordEntry, 'coordinator session carries the swarm MCP entry');

  return {
    root,
    repo,
    configDir,
    service,
    swarm,
    swarmId: started.swarm.id,
    coordinator,
    coordEntry,
    events,
    logs: () => readLog(logDir),
    async dispose() {
      unsub();
      await swarm.dispose().catch(() => {});
      await service.dispose().catch(() => {});
      delete process.env.FAKE_SWARM_LOG_DIR;
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
      await fs.rm(logDir, { recursive: true, force: true }).catch(() => {});
      await fs.rm(swarmDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function spawnMembers(harness) {
  const w1 = await mcpTool(harness.coordEntry, 'swarm_spawn', {
    idempotency_key: 'overlay-spawn-w1',
    name: 'w1',
    brief: 'implement the overlay',
    adapter_id: 'worker',
    permission: 'workspace_full',
    workspace_mode: 'worktree',
  });
  assert.equal(w1.isError, false, w1.text);
  const rev = await mcpTool(harness.coordEntry, 'swarm_spawn', {
    idempotency_key: 'overlay-spawn-rev',
    name: 'rev',
    brief: 'standby reviewer',
    adapter_id: 'worker',
    permission: 'read_only',
    workspace_mode: 'inherit',
  });
  assert.equal(rev.isError, false, rev.text);
  await harness.swarm.idle(harness.swarmId);

  const detail = harness.swarm.detail(harness.swarmId);
  const w1Member = detail.members.find((member) => member.name === 'w1');
  const revMember = detail.members.find((member) => member.name === 'rev');
  assert.ok(w1Member?.sessionId);
  assert.ok(revMember?.sessionId);
  const w1AcpId = harness.service.getSession(w1Member.sessionId).session.acpSessionId;
  const revAcpId = harness.service.getSession(revMember.sessionId).session.acpSessionId;
  const w1Record = (await harness.logs()).find(
    (record) => record.type === 'session_new' && record.sessionId === w1AcpId,
  );
  const w1Entry = swarmEntry(w1Record);
  assert.ok(w1Entry, 'w1 session carries the swarm MCP entry');
  return { w1Member, revMember, w1AcpId, revAcpId, w1Entry };
}

async function requestReview(harness, w1Entry, round = 1) {
  const posted = await mcpTool(w1Entry, 'swarm_post', {
    idempotency_key: `overlay-review-${round}`,
    kind: 'review_request',
    body: `review overlay round ${round}`,
    mentions: ['rev'],
  });
  assert.equal(posted.isError, false, posted.text);
  await harness.swarm.idle(harness.swarmId);
}

function promptsFor(records, acpSessionId) {
  return records.filter((record) => record.type === 'prompt' && record.sessionId === acpSessionId);
}

test('three-layer overlay overrides user-global and built-in blocks and only prefixes the first turn', async () => {
  const harness = await createHarness(async ({ repo, configDir }) => {
    await copyFixture('user', path.join(configDir, 'prompts'));
    await copyFixture('project', path.join(repo, '.agent-mesh', 'prompts'));
  });
  try {
    const coordinatorPrompt = promptsFor(await harness.logs(), harness.coordinator.session.acpSessionId)[0];
    assert.ok(coordinatorPrompt);
    assert.ok(coordinatorPrompt.text.includes('<protocol_supplement>'));
    assert.ok(coordinatorPrompt.text.includes('PROJECT_PROTOCOL_SUPPLEMENT_MARKER'));
    assert.ok(coordinatorPrompt.text.includes('<role_instructions>'));
    assert.ok(coordinatorPrompt.text.includes('PROJECT_ROLE_INSTRUCTIONS_MARKER'));

    const { revAcpId, w1Entry } = await spawnMembers(harness);
    const revPrompts = promptsFor(await harness.logs(), revAcpId);
    assert.ok(revPrompts[0].text.includes('PROJECT_ROLE_INSTRUCTIONS_MARKER'));

    await requestReview(harness, w1Entry);
    const reviewTurn = promptsFor(await harness.logs(), revAcpId).at(-1);
    assert.ok(reviewTurn.text.includes('<review_contract>'));
    assert.ok(reviewTurn.text.includes('PROJECT_LAYER_CONTRACT_MARKER'));
    assert.equal(reviewTurn.text.includes('USER_GLOBAL_CONTRACT_MARKER'), false);
    assert.equal(reviewTurn.text.includes('Burden of proof'), false);

    await harness.swarm.send(harness.swarmId, {
      kind: 'directive',
      body: 'FOLLOW_UP_DIRECTIVE_MARKER',
      mentions: ['rev'],
    });
    await harness.swarm.idle(harness.swarmId);
    const followUp = promptsFor(await harness.logs(), revAcpId).at(-1);
    assert.ok(followUp.text.includes('FOLLOW_UP_DIRECTIVE_MARKER'));
    assert.equal(followUp.text.includes('<swarm_protocol'), false);
    assert.equal(followUp.text.includes('<protocol_supplement>'), false);
    assert.equal(followUp.text.includes('<role_instructions>'), false);
  } finally {
    await harness.dispose();
  }
});

test('project prompt edits take effect on the next reviewer turn without restarting the swarm', async () => {
  const harness = await createHarness(async ({ repo }) => {
    await writePromptFile(
      path.join(repo, '.agent-mesh', 'prompts'),
      'review_contract.md',
      'PROJECT_CONTRACT_V1_MARKER\nversion one',
    );
  });
  try {
    const { revAcpId, w1Entry } = await spawnMembers(harness);
    await requestReview(harness, w1Entry, 1);
    let revPrompts = promptsFor(await harness.logs(), revAcpId);
    assert.ok(revPrompts.at(-1).text.includes('PROJECT_CONTRACT_V1_MARKER'));
    assert.equal(revPrompts.at(-1).text.includes('PROJECT_CONTRACT_V2_MARKER'), false);

    await writePromptFile(
      path.join(harness.repo, '.agent-mesh', 'prompts'),
      'review_contract.md',
      'PROJECT_CONTRACT_V2_MARKER\nversion two',
    );
    await requestReview(harness, w1Entry, 2);
    revPrompts = promptsFor(await harness.logs(), revAcpId);
    assert.ok(revPrompts.at(-1).text.includes('PROJECT_CONTRACT_V2_MARKER'));
    assert.equal(revPrompts.at(-1).text.includes('PROJECT_CONTRACT_V1_MARKER'), false);
    assert.ok(revPrompts.at(-1).text.includes('review overlay round 2'));

    // Hot reload must not disturb the fixed first-turn prefix semantics of the ACP session.
    assert.ok(revPrompts[0].text.includes('<swarm_protocol role="worker" name="rev" depth="1">'));
    assert.equal(revPrompts.at(-1).text.includes('<swarm_protocol'), false);
    assert.deepEqual(overlayWarnings(harness), []);
  } finally {
    await harness.dispose();
  }
});

test('user-global layer overrides the built-in review contract when the project is silent', async () => {
  const harness = await createHarness(async ({ configDir }) => {
    await copyFixture('user', path.join(configDir, 'prompts'));
  });
  try {
    const { revAcpId, w1Entry } = await spawnMembers(harness);
    await requestReview(harness, w1Entry);
    const reviewTurn = promptsFor(await harness.logs(), revAcpId).at(-1);
    assert.ok(reviewTurn.text.includes('<review_contract>'));
    assert.ok(reviewTurn.text.includes('USER_GLOBAL_CONTRACT_MARKER'));
    assert.equal(reviewTurn.text.includes('Burden of proof'), false);
    assert.equal(reviewTurn.text.includes('PROJECT_LAYER_CONTRACT_MARKER'), false);
    assert.deepEqual(overlayWarnings(harness), []);
  } finally {
    await harness.dispose();
  }
});

test('project-level disabled marker whitens the user-global and built-in review contract', async () => {
  const harness = await createHarness(async ({ repo, configDir }) => {
    await copyFixture('user', path.join(configDir, 'prompts'));
    await copyFixture('disabled', path.join(repo, '.agent-mesh', 'prompts'));
  });
  try {
    const { revAcpId, w1Entry } = await spawnMembers(harness);
    await requestReview(harness, w1Entry);
    const reviewTurn = promptsFor(await harness.logs(), revAcpId).at(-1);
    assert.ok(reviewTurn.text.includes('review overlay round 1'));
    assert.equal(reviewTurn.text.includes('<review_contract>'), false);
    assert.equal(reviewTurn.text.includes('USER_GLOBAL_CONTRACT_MARKER'), false);
    assert.equal(reviewTurn.text.includes('Review discipline'), false);
    assert.deepEqual(overlayWarnings(harness), [], 'an explicit disabled marker is valid configuration');
  } finally {
    await harness.dispose();
  }
});

test('corrupt and oversized project blocks fail closed to safe content with visible diagnostics', async () => {
  const oversizedRole = 'OVERSIZED_PROJECT_ROLE_MARKER\n' + 'X'.repeat(40 * 1024);
  const harness = await createHarness(async ({ repo }) => {
    const promptsDir = path.join(repo, '.agent-mesh', 'prompts');
    await fs.mkdir(promptsDir, { recursive: true });
    await fs.copyFile(
      path.join(overlayFixtures, 'corrupt', 'review_contract.md'),
      path.join(promptsDir, 'review_contract.md'),
    );
    await writePromptFile(promptsDir, 'role_instructions.md', oversizedRole);
    await writePromptFile(
      promptsDir,
      'protocol_supplement.md',
      'PROJECT_PROTOCOL_SUPPLEMENT_MARKER\nvalid block next to invalid ones',
    );
  });
  try {
    const warnings = overlayWarnings(harness);
    assert.ok(warnings.length >= 2, JSON.stringify(warnings));
    assert.ok(
      warnings.some(
        (event) => event.message.includes('review_contract.md') && event.message.includes('disabled'),
      ),
    );
    assert.ok(
      warnings.some(
        (event) => event.message.includes('role_instructions.md') && event.message.includes('per-block limit'),
      ),
    );

    const coordinatorPrompt = promptsFor(await harness.logs(), harness.coordinator.session.acpSessionId)[0];
    assert.ok(coordinatorPrompt.text.includes('PROJECT_PROTOCOL_SUPPLEMENT_MARKER'));
    assert.ok(coordinatorPrompt.text.includes('Own the slice in your brief end-to-end.'));
    assert.equal(coordinatorPrompt.text.includes('OVERSIZED_PROJECT_ROLE_MARKER'), false);

    const { revAcpId, w1Entry } = await spawnMembers(harness);
    await requestReview(harness, w1Entry);
    const reviewTurn = promptsFor(await harness.logs(), revAcpId).at(-1);
    assert.ok(reviewTurn.text.includes('Burden of proof'), 'the built-in contract stays in effect');
    assert.equal(reviewTurn.text.includes('PROJECT_BAD_CONTRACT_MARKER'), false);
  } finally {
    await harness.dispose();
  }
});

test('unchanged overlay diagnostics are not repeated on every turn', async () => {
  const harness = await createHarness(async ({ repo }) => {
    await writePromptFile(
      path.join(repo, '.agent-mesh', 'prompts'),
      'review_contract.md',
      '---\ndisabled: maybe\n---\nBROKEN_V1',
    );
  });
  try {
    assert.equal(overlayWarnings(harness).length, 1);
    const { revAcpId, w1Entry } = await spawnMembers(harness);
    await requestReview(harness, w1Entry, 1);
    assert.equal(
      overlayWarnings(harness).length,
      1,
      'spawn and review turns must not repeat the unchanged diagnostic',
    );
    assert.ok(promptsFor(await harness.logs(), revAcpId).at(-1).text.includes('Burden of proof'));

    await writePromptFile(
      path.join(harness.repo, '.agent-mesh', 'prompts'),
      'review_contract.md',
      '---\ndisabled: nope\n---\nBROKEN_V2',
    );
    await requestReview(harness, w1Entry, 2);
    const warnings = overlayWarnings(harness);
    assert.equal(warnings.length, 2);
    assert.ok(warnings[1].message.includes('nope'));
  } finally {
    await harness.dispose();
  }
});

test('a symlinked project prompt layer is rejected instead of escaping the repository', async () => {
  const harness = await createHarness(async ({ root, repo }) => {
    const outsideDir = path.join(root, 'outside-prompts');
    await writePromptFile(
      outsideDir,
      'review_contract.md',
      'SYMLINK_ESCAPE_CONTRACT_MARKER\nmust never reach an agent',
    );
    await fs.mkdir(path.join(repo, '.agent-mesh'), { recursive: true });
    await fs.symlink(outsideDir, path.join(repo, '.agent-mesh', 'prompts'), 'junction');
  });
  try {
    const warnings = overlayWarnings(harness);
    assert.ok(
      warnings.some(
        (event) => event.message.includes('symbolic link') && event.message.includes('.agent-mesh'),
      ),
      JSON.stringify(warnings),
    );
    const coordinatorPrompt = promptsFor(await harness.logs(), harness.coordinator.session.acpSessionId)[0];
    assert.equal(coordinatorPrompt.text.includes('SYMLINK_ESCAPE_CONTRACT_MARKER'), false);

    const { revAcpId, w1Entry } = await spawnMembers(harness);
    await requestReview(harness, w1Entry);
    const reviewTurn = promptsFor(await harness.logs(), revAcpId).at(-1);
    assert.ok(reviewTurn.text.includes('Burden of proof'), 'the built-in contract stays in effect');
    assert.equal(reviewTurn.text.includes('SYMLINK_ESCAPE_CONTRACT_MARKER'), false);
  } finally {
    await harness.dispose();
  }
});

test('initialization never copies built-in templates into user or project directories', async () => {
  const harness = await createHarness();
  try {
    assert.equal(await pathExists(path.join(harness.configDir, 'prompts')), false);
    // Only the template layer is asserted: `.agent-mesh/swarm/<id>.md` is the live board, written
    // by design 50ms after start, so asserting the whole directory raced under a loaded machine.
    assert.equal(await pathExists(path.join(harness.repo, '.agent-mesh', 'prompts')), false);
  } finally {
    await harness.dispose();
  }
});
