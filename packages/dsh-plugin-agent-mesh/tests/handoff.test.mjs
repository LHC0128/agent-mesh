import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  apply,
  extractBindingMessages,
  extractDshSessionMessages,
  extractDshSurfaceMessages,
  normalizeBindingRecord,
  prepareConversationHandoff,
  renderHandoffPromptBlock,
} from '../dist/index.js';
import { waitFor } from '../../../tools/test-support/wait.mjs';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAcpServer = path.resolve(here, '..', '..', 'acp-core', 'tests', 'fixtures', 'fake-acp-server.mjs');
const fakeSwarmAgent = path.join(here, 'fixtures', 'fake-swarm-agent.mjs');

async function git(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
  });
  return stdout.trim();
}

/** A repo inside a parent of its own; remove it with `fs.rm(path.dirname(repo))`. */
async function createTempRepo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-handoff-root-'));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  await git(repo, ['init', '-b', 'main']);
  await git(repo, ['config', 'user.name', 'Agent Mesh Handoff Test']);
  await git(repo, ['config', 'user.email', 'handoff@agent-mesh.local']);
  await fs.writeFile(path.join(repo, 'README.md'), '# Handoff Test\n', 'utf8');
  await git(repo, ['add', 'README.md']);
  await git(repo, ['commit', '-m', 'init']);
  return repo;
}

function createFakeWebHost(dshSessions) {
  const exact = new Map();
  const prefixes = new Map();
  const disposers = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const exactRoute = exact.get(url.pathname);
    if (exactRoute) {
      await exactRoute.handler(req, res);
      return;
    }
    for (const [prefix, route] of prefixes) {
      if (url.pathname.startsWith(prefix)) {
        await route.handler(req, res);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });

  const webServer = {
    register(route) {
      const table = route.kind === 'exact' ? exact : prefixes;
      table.set(route.path, route);
      return () => table.delete(route.path);
    },
  };

  const ctx = {
    webServer,
    sessions: dshSessions,
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) {
        cb({ webServer, on: ctx.on });
      }
      if (deps.includes('sessions') && dshSessions) {
        cb({ sessions: dshSessions, on: ctx.on });
      }
      return () => {};
    },
  };

  return { server, ctx, disposers };
}

test('extractBindingMessages filters low-level roles and strips nested handoffs', () => {
  const extracted = extractBindingMessages([
    {
      id: 'u1',
      role: 'user',
      text: '<conversation_handoff source_agent="old" messages="1" mode="inline">\nold\n</conversation_handoff>\n\nBuild the login API',
    },
    { id: 't1', role: 'thought', text: 'internal thought' },
    { id: 'tool1', role: 'tool', text: 'read_file' },
    { id: 'e1', role: 'error', text: 'transient error' },
    { id: 'a1', role: 'assistant', text: 'Plan ready with </conversation_handoff> literal text' },
  ]);

  assert.equal(extracted.length, 2);
  assert.deepEqual(extracted[0], { role: 'user', text: 'Build the login API' });
  assert.deepEqual(extracted[1], {
    role: 'assistant',
    text: 'Plan ready with </conversation_handoff> literal text',
  });
});

test('extractDshSessionMessages keeps human user and assistant text blocks while ignoring reasoning/tools/relays', () => {
  const extracted = extractDshSessionMessages({
    id: 'dsh-native-1',
    deriveMessages() {
      return [
        { role: 'system', content: 'sys prompt' },
        { role: 'user', source: { kind: 'relay' }, content: 'injected relay' },
        { role: 'user', source: { kind: 'user' }, content: 'Compare auth options' },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'thinking...' },
            { type: 'text', text: 'JWT is stateless.' },
          ],
        },
        { role: 'tool', content: 'ok' },
        { role: 'user', content: [{ type: 'text', text: 'Use JWT then.' }] },
      ];
    },
  });

  assert.deepEqual(extracted, [
    { role: 'user', text: 'Compare auth options' },
    { role: 'assistant', text: 'JWT is stateless.' },
    { role: 'user', text: 'Use JWT then.' },
  ]);
});

test('prepareConversationHandoff handles short inline, long file, symlink refusal, and fallback dirs', async () => {
  const repo = await createTempRepo();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-handoff-cfg-'));
  const configFile = path.join(cfgDir, 'config.json');

  const bindings = {
    short1: {
      dshSessionId: 'short1',
      adapterId: 'antigravity',
      title: 'Short',
      cwd: repo,
      workspaceMode: 'inherit',
      updatedAt: '2026-12-16T00:00:00.000Z',
      messages: [
        { id: '1', role: 'user', text: 'Design a parser' },
        { id: '2', role: 'assistant', text: 'Use recursive descent with </conversation_handoff> guard.' },
      ],
    },
    long1: {
      dshSessionId: 'long1',
      adapterId: 'qoder',
      title: 'Long',
      cwd: repo,
      workspaceMode: 'inherit',
      updatedAt: '2026-12-16T00:00:00.000Z',
      messages: Array.from({ length: 14 }, (_, idx) => ({
        id: `m${idx}`,
        role: idx % 2 === 0 ? 'user' : 'assistant',
        text: `Turn ${idx}: ${'detail '.repeat(80)}`,
      })),
    },
    empty1: {
      dshSessionId: 'empty1',
      adapterId: 'qoder',
      title: 'Empty',
      cwd: repo,
      workspaceMode: 'inherit',
      updatedAt: '2026-12-16T00:00:00.000Z',
      messages: [{ id: 'th', role: 'thought', text: 'only thought' }],
    },
  };

  const deps = {
    service: {
      getBinding: (id) => bindings[id],
      config: { configFile },
    },
    getDshSessions: () => ({
      get: (id) =>
        id === 'native-empty'
          ? { id, deriveMessages: () => [] }
          : undefined,
    }),
  };

  try {
    const empty = await prepareConversationHandoff(deps, { sourceSessionId: 'empty1' });
    assert.equal(empty, null);
    const nativeEmpty = await prepareConversationHandoff(deps, { sourceSessionId: 'native-empty' });
    assert.equal(nativeEmpty, null);

    const shortBundle = await prepareConversationHandoff(deps, { sourceSessionId: 'short1' });
    assert.ok(shortBundle);
    assert.equal(shortBundle.mode, 'inline');
    assert.equal(shortBundle.filePath, undefined);
    assert.equal(shortBundle.messageCount, 2);
    assert.match(shortBundle.promptBlock, /mode="inline"/);
    assert.match(shortBundle.promptBlock, /&lt;\/conversation_handoff&gt;/);

    // Relative path for inherit mode
    const longInherit = await prepareConversationHandoff(deps, {
      sourceSessionId: 'long1',
      workspaceMode: 'inherit',
    });
    assert.ok(longInherit);
    assert.equal(longInherit.mode, 'file');
    assert.match(longInherit.filePath, /^\.agent-mesh\/handoffs\/handoff_[0-9a-f]{12}\.md$/);
    assert.match(longInherit.promptBlock, /mode="file"/);
    assert.ok(longInherit.promptBlock.includes(longInherit.filePath));
    const gitignore = await fs.readFile(path.join(repo, '.agent-mesh', 'handoffs', '.gitignore'), 'utf8');
    assert.match(gitignore, /^\*$/m);
    const md = await fs.readFile(path.join(repo, longInherit.filePath), 'utf8');
    assert.match(md, /# Conversation Handoff/);
    assert.match(md, /Turn 0:/);
    assert.match(md, /Turn 13:/);

    // Absolute path for worktree mode
    const longWorktree = await prepareConversationHandoff(deps, {
      sourceSessionId: 'long1',
      workspaceMode: 'worktree',
    });
    assert.ok(longWorktree);
    assert.equal(longWorktree.mode, 'file');
    assert.ok(path.isAbsolute(longWorktree.filePath));

    // Symlink refusal + fallback directory
    const warnings = [];
    const symlinkTarget = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-sym-target-'));
    const symlinkRepo = await createTempRepo();
    await fs.mkdir(path.join(symlinkRepo, '.agent-mesh'), { recursive: true });
    await fs.symlink(symlinkTarget, path.join(symlinkRepo, '.agent-mesh', 'handoffs'), 'junction');
    const fallbackBundle = await prepareConversationHandoff(
      { ...deps, onWarning: (msg) => warnings.push(msg) },
      { sourceSessionId: 'long1', cwd: symlinkRepo },
    );
    assert.ok(fallbackBundle);
    assert.equal(fallbackBundle.mode, 'file');
    assert.ok(path.isAbsolute(fallbackBundle.filePath));
    assert.ok(fallbackBundle.filePath.startsWith(path.join(cfgDir, 'handoffs')));
    assert.equal((await fs.readdir(symlinkTarget)).length, 0);
    assert.ok(warnings.some((w) => /symbolic link/i.test(w)));

    await fs.rm(symlinkTarget, { recursive: true, force: true });
    await fs.rm(path.dirname(symlinkRepo), { recursive: true, force: true });
  } finally {
    await fs.rm(path.dirname(repo), { recursive: true, force: true });
    await fs.rm(cfgDir, { recursive: true, force: true });
  }
});

test('web routes: /handoff, /ask with handoffContext (no session reuse), and /swarms with coordinatorHandoff', async () => {
  const repo = await createTempRepo();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-handoff-web-'));
  const configFile = path.join(cfgDir, 'config.json');
  const dshSessions = new Map([
    [
      'dsh-native-chat',
      {
        id: 'dsh-native-chat',
        header: { cwd: repo },
        deriveMessages: () => [
          { role: 'user', source: { kind: 'user' }, content: 'Plan feature X' },
          { role: 'assistant', content: [{ type: 'text', text: 'Step 1: scaffold; Step 2: test.' }] },
        ],
      },
    ],
  ]);
  const { server, ctx, disposers } = createFakeWebHost(dshSessions);

  const service = apply(ctx, {
    configFile,
    swarmDir: path.join(cfgDir, 'swarms'),
    customSpecs: {
      'fake-acp': {
        id: 'fake-acp',
        title: 'Fake ACP',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeAcpServer],
      },
      'fake-coord': {
        id: 'fake-coord',
        title: 'Fake Coordinator',
        tier: 'native-acp',
        command: process.execPath,
        args: [fakeSwarmAgent],
      },
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const jsonHeaders = { 'content-type': 'application/json' };

  try {
    // 1. Validate /handoff error handling + native DSH extraction
    const badWs = await fetch(`${baseUrl}/agent-mesh/api/handoff`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ sourceSessionId: 'dsh-native-chat', workspaceMode: 'bad' }),
    });
    assert.equal(badWs.status, 400);

    const handoffRes = await fetch(`${baseUrl}/agent-mesh/api/handoff`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ sourceSessionId: 'dsh-native-chat', sourceAdapterId: 'dsh', cwd: repo }),
    });
    assert.equal(handoffRes.status, 200);
    const handoffJson = await handoffRes.json();
    assert.ok(handoffJson.handoff);
    assert.equal(handoffJson.handoff.mode, 'inline');
    assert.match(handoffJson.handoff.promptBlock, /Plan feature X/);
    assert.match(handoffJson.handoff.promptBlock, /Step 1: scaffold/);
    assert.equal(handoffJson.transcript, undefined, 'transcript is opt-in');

    const withTranscript = await fetch(`${baseUrl}/agent-mesh/api/handoff`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ sourceSessionId: 'dsh-native-chat', sourceAdapterId: 'dsh', cwd: repo, includeTranscript: true }),
    });
    assert.equal(withTranscript.status, 200);
    const withTranscriptJson = await withTranscript.json();
    assert.deepEqual(withTranscriptJson.transcript, [
      { role: 'user', text: 'Plan feature X' },
      { role: 'assistant', text: 'Step 1: scaffold; Step 2: test.' },
    ]);

    // 2. Establish an idle session first, then verify /ask with handoffContext does NOT reuse it
    const firstAskRes = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        adapterId: 'fake-acp',
        cwd: repo,
        prompt: 'unrelated prior ask',
      }),
    });
    assert.equal(firstAskRes.status, 200);
    const firstAsk = await firstAskRes.json();
    assert.ok(firstAsk.sessionId);

    const oversizedAsk = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        adapterId: 'fake-acp',
        cwd: repo,
        prompt: 'go',
        handoffContext: 'x'.repeat(30_000),
      }),
    });
    assert.equal(oversizedAsk.status, 400);

    const handoffAskRes = await fetch(`${baseUrl}/agent-mesh/api/ask`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        adapterId: 'fake-acp',
        cwd: repo,
        prompt: 'implement step 1',
        handoffContext: handoffJson.handoff.promptBlock,
      }),
    });
    assert.equal(handoffAskRes.status, 200);
    const handoffAsk = await handoffAskRes.json();
    assert.equal(handoffAsk.reused, false);
    assert.notEqual(handoffAsk.sessionId, firstAsk.sessionId);
    assert.match(handoffAsk.turn.text, /Plan feature X/);
    assert.match(handoffAsk.turn.text, /implement step 1/);

    // 3. Swarm start with coordinatorHandoff delivers handoff on turn 1 only
    const badSwarm = await fetch(`${baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        coordinatorAdapterId: 'fake-coord',
        cwd: repo,
        goal: 'Execute plan',
        coordinatorHandoff: 'x'.repeat(30_000),
        allowedAdapters: ['fake-coord', 'fake-acp'],
      }),
    });
    assert.equal(badSwarm.status, 400);

    const swarmRes = await fetch(`${baseUrl}/agent-mesh/api/swarms`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        coordinatorAdapterId: 'fake-coord',
        cwd: repo,
        goal: 'Execute plan',
        coordinatorHandoff: handoffJson.handoff.promptBlock,
        // Without a list the swarm allows, and prewarms in worktrees, every agent CLI installed
        // on the machine: real processes this test never uses, slow to start and to tear down.
        allowedAdapters: ['fake-coord', 'fake-acp'],
      }),
    });
    assert.equal(swarmRes.status, 201);
    const swarmDetail = await swarmRes.json();
    const swarmId = swarmDetail.swarm.id;

    const settledCoordinator = (deliveredSeq) => async () => {
      const detail = await (await fetch(`${baseUrl}/agent-mesh/api/swarms/${swarmId}`)).json();
      const member = detail.members.find((m) => m.name === 'coordinator');
      return member && member.deliveredSeq >= deliveredSeq && member.state === 'waiting' && member;
    };
    const coord = await waitFor(settledCoordinator(1), { label: 'coordinator turn 1 to settle' });
    const sessionEvents = service.getSession(coord.sessionId, { includeEvents: true }).session.recentEvents;
    const coordReply = sessionEvents.filter((e) => e.type === 'text_delta').map((e) => e.text).join('');
    assert.match(coordReply, /Plan feature X/);

    // Follow-up swarm directive should NOT repeat the handoff block
    await fetch(`${baseUrl}/agent-mesh/api/swarms/${swarmId}/send`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'second directive', mentions: ['coordinator'] }),
    });
    await waitFor(settledCoordinator(2), { label: 'coordinator turn 2 to settle' });
    const allEvents = service.getSession(coord.sessionId, { includeEvents: true }).session.recentEvents;
    const allCoordReply = allEvents.filter((e) => e.type === 'text_delta').map((e) => e.text).join('');
    assert.equal(allCoordReply.match(/<conversation_handoff/g)?.length ?? 0, 1);
    assert.match(allCoordReply, /second directive/);

    await fetch(`${baseUrl}/agent-mesh/api/swarms/${swarmId}/shutdown`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({}),
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const dispose of disposers) await dispose();
    await fs.rm(path.dirname(repo), { recursive: true, force: true });
    await fs.rm(cfgDir, { recursive: true, force: true });
  }
});

test('extractDshSurfaceMessages and prepareConversationHandoff read sessionQuery.readSurface and fall back cleanly', async () => {
  const repo = await createTempRepo();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-handoff-query-'));
  const configFile = path.join(cfgDir, 'config.json');

  try {
    const surfaceEvents = [
      { type: 'system/message', data: { message: { content: [{ type: 'text', text: 'sys' }] } } },
      { type: 'developer/message', data: { message: { content: [{ type: 'text', text: 'dev' }] } } },
      { type: 'user/message', data: { source: { kind: 'action-cards' }, content: [{ type: 'text', text: 'card event' }] } },
      { type: 'user/message', data: { source: { kind: 'compact-checkpoint' }, content: [{ type: 'text', text: 'Compacted summary' }] } },
      { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '我的桌面现在有哪些文件' }] } },
      {
        type: 'assistant/message',
        data: {
          message: {
            content: [
              { type: 'thinking', thinking: 'internal' },
              { type: 'text', text: '桌面上有 16 个文件夹。' },
            ],
          },
        },
      },
      { type: 'tool/result', data: { message: { content: [{ type: 'text', text: 'dir list' }] } } },
    ];
    assert.deepEqual(extractDshSurfaceMessages({ session: { id: 'cold-1', cwd: repo }, events: surfaceEvents }), [
      { role: 'user', text: 'Compacted summary' },
      { role: 'user', text: '我的桌面现在有哪些文件' },
      { role: 'assistant', text: '桌面上有 16 个文件夹。' },
    ]);

    const bundle = await prepareConversationHandoff(
      {
        service: { getBinding: () => undefined, config: { configFile } },
        getDshSessionQuery: () => ({
          readSurface: async (id) => ({
            session: { id, cwd: repo },
            events: surfaceEvents,
          }),
        }),
      },
      {
        sourceSessionId: 'cold-1',
        sourceAdapterId: 'dsh',
        sourceTitle: '桌面文件盘点',
      },
    );
    assert.ok(bundle);
    assert.equal(bundle.sourceTitle, '桌面文件盘点');
    assert.equal(bundle.messageCount, 3);
    assert.match(bundle.promptBlock, /我的桌面现在有哪些文件/);
    assert.match(bundle.promptBlock, /桌面上有 16 个文件夹/);
    assert.doesNotMatch(bundle.promptBlock, /card event/);

    // Warning + fallback to live sessions store when sessionQuery throws
    const warnings = [];
    const fallbackBundle = await prepareConversationHandoff(
      {
        service: { getBinding: () => undefined, config: { configFile } },
        getDshSessionQuery: () => ({
          readSurface: async () => {
            throw new Error('cold corpus unavailable');
          },
        }),
        getDshSessions: () => ({
          get: (id) => ({
            id,
            header: { cwd: repo },
            deriveMessages: () => [{ role: 'user', source: { kind: 'user' }, content: 'Live fallback question' }],
          }),
        }),
        onWarning: (msg) => warnings.push(msg),
      },
      { sourceSessionId: 'live-only-1', sourceAdapterId: 'dsh' },
    );
    assert.ok(fallbackBundle);
    assert.match(fallbackBundle.promptBlock, /Live fallback question/);
    assert.ok(warnings.some((w) => /cold corpus unavailable/.test(w)));
  } finally {
    await fs.rm(path.dirname(repo), { recursive: true, force: true });
    await fs.rm(cfgDir, { recursive: true, force: true });
  }
});

test('plugin entry uses injected sessionQuery without triggering direct Cordis AccessError on uninjected props', async () => {
  const repo = await createTempRepo();
  const cfgDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-mesh-handoff-cordis-'));
  const configFile = path.join(cfgDir, 'config.json');

  const exact = new Map();
  const prefixes = new Map();
  const disposers = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const exactRoute = exact.get(url.pathname);
    if (exactRoute) {
      await exactRoute.handler(req, res);
      return;
    }
    for (const [prefix, route] of prefixes) {
      if (url.pathname.startsWith(prefix)) {
        await route.handler(req, res);
        return;
      }
    }
    res.writeHead(404).end('not found');
  });
  const webServer = {
    register(route) {
      const table = route.kind === 'exact' ? exact : prefixes;
      table.set(route.path, route);
      return () => table.delete(route.path);
    },
  };
  const sessionQuery = {
    readSurface: async (id) => ({
      session: { id, cwd: repo },
      events: [
        { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Cordis query prompt' }] } },
        { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Cordis query reply' }] } } },
      ],
    }),
  };

  // Strict Cordis-style root context: direct property access throws AccessError, while get() / inject() work cleanly.
  const ctx = {
    get sessions() {
      throw new Error('cannot get property "sessions" without inject');
    },
    get sessionQuery() {
      throw new Error('cannot get property "sessionQuery" without inject');
    },
    get(key) {
      if (key === 'sessionQuery') return undefined;
      return undefined;
    },
    on(event, listener) {
      if (event === 'dispose') disposers.push(listener);
      return () => {};
    },
    inject(deps, cb) {
      if (deps.includes('webServer')) {
        cb({ webServer, get: () => undefined, on: ctx.on });
      }
      if (deps.includes('sessionQuery')) {
        cb({
          get(key) {
            return key === 'sessionQuery' ? sessionQuery : undefined;
          },
          get sessionQuery() {
            return sessionQuery;
          },
          on: ctx.on,
        });
      }
      return () => {};
    },
  };

  apply(ctx, { configFile, swarmDir: path.join(cfgDir, 'swarms') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const res = await fetch(`${baseUrl}/agent-mesh/api/handoff`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sourceSessionId: 'persisted-dsh-1',
        sourceAdapterId: 'dsh',
        sourceTitle: 'Persisted Title',
        cwd: repo,
      }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.ok(json.handoff);
    assert.equal(json.handoff.sourceTitle, 'Persisted Title');
    assert.match(json.handoff.promptBlock, /Cordis query prompt/);
    assert.match(json.handoff.promptBlock, /Cordis query reply/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const dispose of disposers) await dispose();
    await fs.rm(path.dirname(repo), { recursive: true, force: true });
    await fs.rm(cfgDir, { recursive: true, force: true });
  }
});

test('bindings keep the speaker of carried rows and never evict an Agent switch divider before tool noise', () => {
  const messages = [
    { id: 'u1', role: 'user', text: 'Plan login' },
    { id: 'a1', role: 'assistant', text: 'Use JWT', adapterId: 'claude' },
    { id: 'd1', role: 'tool', text: 'Switched to Codex', kind: 'agent_switch', adapterId: 'codex' },
    ...Array.from({ length: 160 }, (_, i) => ({ id: `t${i}`, role: 'tool', text: `read ${i}`, toolCallId: `call-${i}` })),
  ];
  const record = normalizeBindingRecord('conv-1', { adapterId: 'codex', messages });
  assert.equal(record.messages.length, 150);
  assert.deepEqual(record.messages[1], { id: 'a1', role: 'assistant', text: 'Use JWT', adapterId: 'claude' });
  assert.equal(record.messages[2].kind, 'agent_switch');
  assert.equal(record.messages[2].adapterId, 'codex');
});

test('handoff prompts name each speaker only once a conversation has changed Agent', () => {
  const carried = extractBindingMessages([
    { id: 'u1', role: 'user', text: 'Plan login' },
    { id: 'a1', role: 'assistant', text: 'Use JWT', adapterId: 'claude' },
    { id: 'd1', role: 'tool', text: 'Switched', kind: 'agent_switch' },
    { id: 'u2', role: 'user', text: 'Now add tests' },
    { id: 'a2', role: 'assistant', text: 'Tests added' },
  ]);
  assert.deepEqual(carried[1], { role: 'assistant', text: 'Use JWT', agent: 'claude' });
  assert.equal(carried.length, 4, 'the divider is panel chrome, never handed off');
  const mixed = renderHandoffPromptBlock({ sourceAdapterId: 'codex', messages: carried, mode: 'inline' });
  assert.match(mixed, /\[Assistant · claude\]\nUse JWT/);
  assert.match(mixed, /\[Assistant · codex\]\nTests added/);

  const single = renderHandoffPromptBlock({
    sourceAdapterId: 'claude',
    messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'hello' }],
    mode: 'inline',
  });
  assert.match(single, /\[Assistant\]\nhello/);
  assert.doesNotMatch(single, /Assistant ·/);
});

test('a handoff names the Agent that last answered, not one that was picked and never spoke', async () => {
  const silentPick = {
    adapterId: 'antigravity',
    title: 'hi',
    cwd: '',
    messages: [
      { id: 'u1', role: 'user', text: 'hi' },
      { id: 'a1', role: 'assistant', text: 'Hi! 有什么我可以帮你的吗？', adapterId: 'dsh' },
      { id: 'd1', role: 'tool', text: 'switched', kind: 'agent_switch', adapterId: 'antigravity' },
    ],
  };
  const spoke = {
    ...silentPick,
    messages: [...silentPick.messages, { id: 'u2', role: 'user', text: 'go' }, { id: 'a2', role: 'assistant', text: 'done' }],
  };
  const bindings = { silent: silentPick, spoke };
  const deps = { service: { getBinding: (id) => bindings[id], config: { configFile: null } } };

  const fromSilent = await prepareConversationHandoff(deps, { sourceSessionId: 'silent', sourceAdapterId: 'antigravity' });
  assert.equal(fromSilent.sourceAdapterId, 'dsh');
  assert.match(fromSilent.promptBlock, /source_agent="dsh"/);

  const fromSpoke = await prepareConversationHandoff(deps, { sourceSessionId: 'spoke' });
  assert.equal(fromSpoke.sourceAdapterId, 'antigravity', 'untagged answers belong to the bound Agent');
  assert.match(fromSpoke.promptBlock, /\[Assistant · antigravity\]\ndone/);
});
