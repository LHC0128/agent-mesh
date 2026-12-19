import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  AgentMeshService,
  SwarmService,
  assertSubmittedRevision,
  normalizeSettings,
  parseVerifyCommand,
  resolveVerifySpawnPlan,
  runWorktreeGate,
  verifyCommandsFor,
} from '../dist/index.js';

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

async function createTempRepo(prefix = 'agent-mesh-gate-') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const repo = path.join(root, 'repo 空间');
  await fs.mkdir(repo, { recursive: true });
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Gate Test']);
  await git(repo, ['config', 'user.email', 'gate@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'app.txt'), 'hello\n', 'utf8');
  await git(repo, ['add', 'app.txt']);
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
        // Ignore partial lines.
      }
    }
  }
  records.sort((a, b) => a.at - b.at);
  return records;
}

async function createSwarmHarness(verifyCommands) {
  const { root, repo } = await createTempRepo('agent-mesh-gate-swarm-');
  const logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-gate-log-'));
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-gate-state-'));
  process.env.FAKE_SWARM_LOG_DIR = logDir;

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

  await service.updateSettings({ verifyCommands: { [repo]: verifyCommands } });
  const coordinator = await service.spawnSession({
    adapterId: 'coord',
    cwd: repo,
    permissionPolicy: 'auto_allow',
  });
  const started = await swarm.start({
    coordinatorSessionId: coordinator.session.id,
    goal: 'gate test goal',
    allowedAdapters: ['coord', 'worker'],
  });
  await swarm.idle(started.swarm.id);

  return {
    root,
    repo,
    service,
    swarm,
    swarmId: started.swarm.id,
    coordinator,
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

test('runWorktreeGate passes commands, collects diffStat, fails fast with bounded tail, and enforces timeout', async () => {
  const { root, repo } = await createTempRepo();
  try {
    await fs.writeFile(path.join(repo, 'app.txt'), 'hello\nworld\n', 'utf8');
    const ok = await runWorktreeGate({
      cwd: repo,
      commands: [
        `"${process.execPath}" -e "console.log('step1 ok')"`,
        `"${process.execPath}" -e "console.log('step2 ok')"`,
      ],
    });
    assert.equal(ok.passed, true);
    assert.equal(ok.failedCommand, null);
    assert.equal(ok.commands.length, 2);
    assert.ok(ok.changedFiles.includes('app.txt'));
    assert.match(ok.diffStat, /app\.txt/);

    const fail = await runWorktreeGate({
      cwd: repo,
      commands: [
        `"${process.execPath}" -e "console.error('A'.repeat(6000) + 'TAIL_MARKER'); process.exit(2)"`,
        `"${process.execPath}" -e "console.log('must not run')"`,
      ],
      maxOutputTailBytes: 512,
    });
    assert.equal(fail.passed, false);
    assert.equal(fail.commands.length, 1, 'fails fast without running later commands');
    assert.equal(fail.commands[0].exitCode, 2);
    assert.ok(Buffer.byteLength(fail.commands[0].outputTail, 'utf8') <= 512);
    assert.match(fail.commands[0].outputTail, /TAIL_MARKER/);

    const timedOut = await runWorktreeGate({
      cwd: repo,
      commands: [`"${process.execPath}" -e "setTimeout(() => {}, 10000)"`],
      timeoutMs: 250,
    });
    assert.equal(timedOut.passed, false);
    assert.equal(timedOut.commands[0].timedOut, true);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('host gate short-circuits failed review_request (0 reviewer prompts) and attaches evidence when passing', async () => {
  const checkCmd = `"${process.execPath}" -e "const fs = require('node:fs'); if (!fs.existsSync('READY.txt')) { console.error('MISSING_READY_FILE'); process.exit(1); }"`;
  const harness = await createSwarmHarness([checkCmd]);
  try {
    const logs0 = await harness.logs();
    const coordRec = logs0.find(
      (r) => r.type === 'session_new' && r.sessionId === harness.coordinator.session.acpSessionId,
    );
    const coordEntry = swarmEntry(coordRec);

    const wSpawn = await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-w1',
      name: 'w1',
      brief: 'edit worktree',
      adapter_id: 'worker',
      permission: 'workspace_full',
      workspace_mode: 'worktree',
    });
    assert.equal(wSpawn.isError, false, wSpawn.text);

    const rSpawn = await mcpTool(coordEntry, 'swarm_spawn', {
      idempotency_key: 'spawn-rev',
      name: 'rev',
      brief: 'standby reviewer',
      adapter_id: 'worker',
      permission: 'read_only',
      workspace_mode: 'inherit',
    });
    assert.equal(rSpawn.isError, false, rSpawn.text);
    await harness.swarm.idle(harness.swarmId);

    const detail1 = harness.swarm.detail(harness.swarmId);
    const w1 = detail1.members.find((m) => m.name === 'w1');
    const rev = detail1.members.find((m) => m.name === 'rev');
    const logs1 = await harness.logs();
    const w1AcpId = harness.service.getSession(w1.sessionId).session.acpSessionId;
    const revAcpId = harness.service.getSession(rev.sessionId).session.acpSessionId;
    const w1Entry = swarmEntry(logs1.find((r) => r.type === 'session_new' && r.sessionId === w1AcpId));

    const revPromptsBefore = logs1.filter((r) => r.type === 'prompt' && r.sessionId === revAcpId).length;

    // 1) Gate fails because READY.txt does not exist in w1's worktree.
    const failedPost = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rev-1',
      kind: 'review_request',
      body: 'please review my changes',
      mentions: ['rev'],
    });
    assert.equal(failedPost.isError, false, failedPost.text);
    assert.equal(failedPost.json.gate.passed, false);
    assert.equal(failedPost.json.plannedWakes.length, 0, 'downstream reviewer wake must be suppressed');
    assert.match(failedPost.json.gate.outputTail, /MISSING_READY_FILE/);
    assert.ok(typeof failedPost.json.gate.blockerSeq === 'number');

    // Idempotent replay must succeed without duplicating or throwing CONFLICT.
    const replayFailed = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rev-1',
      kind: 'review_request',
      body: 'please review my changes',
      mentions: ['rev'],
    });
    assert.equal(replayFailed.isError, false, replayFailed.text);
    assert.equal(replayFailed.json.seq, failedPost.json.seq);
    assert.equal(replayFailed.json.gate.passed, false);

    await harness.swarm.idle(harness.swarmId);

    const logs2 = await harness.logs();
    const revPromptsAfterFail = logs2.filter((r) => r.type === 'prompt' && r.sessionId === revAcpId).length;
    assert.equal(revPromptsAfterFail, revPromptsBefore, 'reviewer must receive 0 prompts on gate failure');
    const w1PromptsAfterFail = logs2.filter((r) => r.type === 'prompt' && r.sessionId === w1AcpId);
    assert.ok(
      w1PromptsAfterFail.at(-1).text.includes('MISSING_READY_FILE'),
      'worker receives the host blocker with failure tail',
    );

    // 2) Create READY.txt in w1 worktree -> gate passes, attaches evidence, and wakes reviewer.
    await fs.writeFile(path.join(w1.worktreePath, 'READY.txt'), 'ok\n', 'utf8');
    const passedPost = await mcpTool(w1Entry, 'swarm_post', {
      idempotency_key: 'rev-2',
      kind: 'review_request',
      body: 'fixed, please review now',
      mentions: ['rev'],
    });
    assert.equal(passedPost.isError, false, passedPost.text);
    assert.equal(passedPost.json.gate.passed, true);
    assert.equal(passedPost.json.plannedWakes.length, 1);
    assert.equal(passedPost.json.plannedWakes[0].memberName, 'rev');

    await harness.swarm.idle(harness.swarmId);

    const logs3 = await harness.logs();
    const revPromptsAfterPass = logs3.filter((r) => r.type === 'prompt' && r.sessionId === revAcpId);
    assert.equal(revPromptsAfterPass.length, revPromptsBefore + 1);
    assert.ok(revPromptsAfterPass.at(-1).text.includes('<host_gate_evidence status="passed"'));
    assert.ok(revPromptsAfterPass.at(-1).text.includes('READY.txt'));

    const gateEvents = harness.events.filter((e) => e.type === 'swarm_gate');
    assert.equal(gateEvents.length, 2);
    assert.equal(gateEvents[0].passed, false);
    assert.equal(gateEvents[1].passed, true);
  } finally {
    await harness.dispose();
  }
});
test('runWorktreeGate rejects shell syntax and empty commands without executing anything', async () => {
  const { root, repo } = await createTempRepo();
  try {
    const exe = process.execPath;
    const pwned = path.join(repo, 'PWNED.txt');
    const injected = `"${exe}" -e "require('node:fs').writeFileSync('PWNED.txt','x')"; echo pwned`;
    const report = await runWorktreeGate({ cwd: repo, commands: [injected] });
    assert.equal(report.passed, false);
    assert.equal(report.commands.length, 0, 'no command may execute when the list is rejected');
    assert.equal(report.failedCommand, injected);
    assert.match(report.error, /把命令拆成 commands 数组的多条/);
    assert.match(report.error, /不要用 shell 语法/);
    await assert.rejects(() => fs.stat(pwned), /ENOENT/, 'the injected command must not run');

    const shell = await runWorktreeGate({
      cwd: repo,
      commands: [`"${exe}" -e "console.log('first')"`, 'echo hi; rm -rf /'],
    });
    assert.equal(shell.passed, false);
    assert.equal(
      shell.commands.length,
      0,
      'an invalid later command must prevent the earlier valid command from running',
    );
    assert.match(shell.error, /未加引号的 shell 元字符/);

    for (const empty of ['', '   ']) {
      const emptyReport = await runWorktreeGate({ cwd: repo, commands: [empty] });
      assert.equal(emptyReport.passed, false);
      assert.equal(emptyReport.commands.length, 0);
      assert.match(emptyReport.error, /空命令/);
      assert.match(emptyReport.error, /把命令拆成 commands 数组的多条/);
    }

    const unbalanced = await runWorktreeGate({
      cwd: repo,
      commands: ['"C:\\Program Files\\node.exe -e foo'],
    });
    assert.equal(unbalanced.passed, false);
    assert.match(unbalanced.error, /引号不配对/);

    const substitution = await runWorktreeGate({ cwd: repo, commands: ['echo $(whoami)'] });
    assert.equal(substitution.passed, false);
    assert.match(substitution.error, /未加引号的 shell 元字符/);

    // Literal quotes/percent signs would be re-parsed or expanded by cmd.exe once a batch shim
    // is involved, so even "escaped"/quoted forms must be rejected instead of passed through.
    const quoteBreak = await runWorktreeGate({
      cwd: repo,
      commands: ['tool "a\\" & calc"'],
    });
    assert.equal(quoteBreak.passed, false);
    assert.equal(quoteBreak.commands.length, 0);
    assert.match(quoteBreak.error, /字面双引号/);

    const percentLiteral = await runWorktreeGate({
      cwd: repo,
      commands: ["tool '%PATH%'"],
    });
    assert.equal(percentLiteral.passed, false);
    assert.equal(percentLiteral.commands.length, 0);
    assert.match(percentLiteral.error, /不能包含 '%'/);

    // CR/LF inside a quoted argument would be a command separator for cmd.exe.
    const lineBreak = await runWorktreeGate({ cwd: repo, commands: ['tool "a\nb"'] });
    assert.equal(lineBreak.passed, false);
    assert.equal(lineBreak.commands.length, 0);
    assert.match(lineBreak.error, /控制字符|换行/);

    // cmd.exe would expand %VAR% and treat ^ as an escape once a .cmd shim is involved.
    for (const cmdExpansion of ['echo %PATH%', 'echo hi ^& echo bye']) {
      const expansion = await runWorktreeGate({ cwd: repo, commands: [cmdExpansion] });
      assert.equal(expansion.passed, false);
      assert.equal(expansion.commands.length, 0, 'cmd expansion syntax must not reach any process');
      assert.match(expansion.error, /未加引号的 shell 元字符/);
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('runWorktreeGate parses quotes and backslash escapes into argv without a shell', async () => {
  const exe = process.execPath;
  assert.deepEqual(parseVerifyCommand(`"${exe}" -e "console.log(1)"`), [
    exe,
    '-e',
    'console.log(1)',
  ]);
  // Double quotes inside single quotes would be literal quotes; they are rejected because the
  // Windows batch-shim wrapper would let cmd.exe re-parse them. Use the inverse nesting instead.
  assert.deepEqual(parseVerifyCommand(`"${exe}" -e "console.log('single')"`), [
    exe,
    '-e',
    "console.log('single')",
  ]);
  assert.throws(() => parseVerifyCommand(`"${exe}" -e 'console.log("single")'`), /字面双引号/);
  assert.deepEqual(parseVerifyCommand('tool hello\\ world'), ['tool', 'hello world']);
  assert.deepEqual(parseVerifyCommand('"C:\\some dir\\node.exe" --flag'), [
    'C:\\some dir\\node.exe',
    '--flag',
  ]);
  // A literal double quote cannot be passed safely through the Windows batch-shim wrapper,
  // so it is rejected instead of being silently mangled or re-parsed by cmd.exe.
  assert.throws(() => parseVerifyCommand('"a \\"b\\" c"'), /字面双引号/);

  const { root, repo } = await createTempRepo();
  try {
    const spaced = await runWorktreeGate({
      cwd: repo,
      commands: [`"${exe}" -e "console.log(process.argv[1])" "spaced arg"`],
    });
    assert.equal(spaced.passed, true);
    assert.equal(spaced.commands[0].outputTail.trim(), 'spaced arg');

    const single = await runWorktreeGate({
      cwd: repo,
      commands: [`"${exe}" -e 'console.log(process.argv[1])' 'single quoted'`],
    });
    assert.equal(single.passed, true);
    assert.equal(single.commands[0].outputTail.trim(), 'single quoted');

    const escaped = await runWorktreeGate({
      cwd: repo,
      commands: [`"${exe}" -e "console.log(process.argv[1])" hello\\ world`],
    });
    assert.equal(escaped.passed, true);
    assert.equal(escaped.commands[0].outputTail.trim(), 'hello world');

    // Metacharacters inside quotes are data, not shell syntax: they must stay executable.
    const quotedMeta = await runWorktreeGate({
      cwd: repo,
      commands: [`"${exe}" -e "console.log('quoted ok; not shell')"`],
    });
    assert.equal(quotedMeta.passed, true);
    assert.match(quotedMeta.commands[0].outputTail, /quoted ok; not shell/);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('verify commands can run .cmd batch shims without opening a shell to arbitrary syntax', async () => {
  if (process.platform !== 'win32') {
    // .cmd/.bat shims only exist on Windows; the non-Windows plan is a plain argv spawn.
    assert.deepEqual(resolveVerifySpawnPlan(['node', '--version']), {
      command: 'node',
      args: ['--version'],
    });
    return;
  }

  const { root, repo } = await createTempRepo();
  try {
    const shim = path.join(repo, 'verify-shim.cmd');
    await fs.writeFile(shim, '@echo off\r\nexit /b 0\r\n', 'utf8');

    const plan = resolveVerifySpawnPlan([shim]);
    assert.equal(plan.command, process.env.ComSpec ?? 'cmd.exe', 'batch shims run through cmd.exe');
    assert.deepEqual(plan.args.slice(0, 3), ['/d', '/s', '/c']);
    assert.match(plan.args[3], /verify-shim\.cmd/, 'the resolved shim path is part of the command line');
    assert.equal(plan.windowsVerbatimArguments, true, 'the command line is passed verbatim, not re-quoted');
    assert.deepEqual(resolveVerifySpawnPlan([process.execPath, '-v']), {
      command: process.execPath,
      args: ['-v'],
    });

    const report = await runWorktreeGate({ cwd: repo, commands: [`"${shim}"`] });
    assert.equal(report.passed, true, 'a real .cmd shim must execute and exit 0');
    assert.equal(report.commands[0].exitCode, 0);
    assert.equal(report.commands[0].timedOut, false);

    // A relative shim name must be resolved against the gate cwd, not the host process cwd.
    const relativePlan = resolveVerifySpawnPlan(['verify-shim.cmd'], repo);
    assert.equal(relativePlan.command, process.env.ComSpec ?? 'cmd.exe');
    assert.match(relativePlan.args[3], /verify-shim\.cmd/);
    const relativeReport = await runWorktreeGate({ cwd: repo, commands: ['verify-shim.cmd'] });
    assert.equal(relativeReport.passed, true, 'a relative .cmd name runs from the worktree cwd');
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('verifyCommands are validated on save and looked up by project, including from a linked worktree', async () => {
  const { root, repo } = await createTempRepo();
  const service = new AgentMeshService({ configFile: null });
  try {
    for (const bad of [{ [repo]: ['echo hi; rm -rf /'] }, { [repo]: [''] }, { relative: ['node -v'] }, { [repo]: 'node -v' }]) {
      await assert.rejects(() => service.updateSettings({ verifyCommands: bad }), /verifyCommands|把命令拆成/);
    }
    await service.updateSettings({ verifyCommands: { [repo]: ['node -v'] } });
    await service.updateSettings({ maxActiveWorkers: 3 });
    const setting = service.getSettings().verifyCommands;
    assert.deepEqual(setting, { [repo]: ['node -v'] }, 'an unrelated save keeps the commands');

    const linked = path.join(root, 'linked');
    await git(repo, ['worktree', 'add', '-b', 'side', linked]);
    const sub = path.join(repo, 'sub');
    await fs.mkdir(sub);
    for (const dir of [repo, linked, sub]) assert.deepEqual(await verifyCommandsFor(setting, dir), ['node -v'], dir);
    assert.deepEqual(await verifyCommandsFor({ [root]: ['node -v'] }, repo), [], 'another project stays ungated');

    await service.updateSettings({ verifyCommands: { [repo]: [] } });
    assert.deepEqual(service.getSettings().verifyCommands, {}, 'an empty list turns the gate off');
    assert.deepEqual(normalizeSettings({ verifyCommands: { [repo]: 'pnpm check' } }).verifyCommands, { [repo]: ['pnpm check'] });
  } finally {
    await service.dispose().catch(() => {});
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});

test('a submitted revision must exist, and under the gate must be the clean HEAD that gets verified', async () => {
  const { root, repo } = await createTempRepo();
  try {
    const first = await git(repo, ['rev-parse', 'HEAD']);
    await fs.writeFile(path.join(repo, 'app.txt'), 'second\n', 'utf8');
    await git(repo, ['commit', '-am', 'second']);
    const head = await git(repo, ['rev-parse', 'HEAD']);

    await assertSubmittedRevision(repo, 'v1', false);
    await assertSubmittedRevision(repo, first, false);
    await assertSubmittedRevision(root, head, false); // outside Git there is nothing to check against
    await assert.rejects(() => assertSubmittedRevision(repo, 'deadbeef', false), /is not a commit/);

    await assertSubmittedRevision(repo, head.slice(0, 10), true);
    await assert.rejects(() => assertSubmittedRevision(repo, 'v1', true), /is not a commit/);
    await assert.rejects(() => assertSubmittedRevision(repo, first, true), /is not the HEAD/);
    await fs.writeFile(path.join(repo, 'app.txt'), 'uncommitted\n', 'utf8');
    await assert.rejects(() => assertSubmittedRevision(repo, head, true), /uncommitted changes/);
  } finally {
    await fs.rm(root, { recursive: true, force: true }).catch(() => {});
  }
});
