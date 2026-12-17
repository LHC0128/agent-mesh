import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionLifecycle } from '../dist/session-lifecycle.js';
import { permitsQoderRequest, permitsSwarmCall, qoderToolView } from '../dist/swarm-permissions.js';
import { createSwarmMcpServerEntry, visibleTools } from '../dist/swarm-mcp-gateway.js';
import { buildTurnPrompt } from '../dist/swarm-prompt.js';
import { MemberTable } from '../dist/swarm-member-phase.js';
import { SwarmTokenRegistry } from '../dist/swarm-tokens.js';


test('read-only Qoder discovery and reminders agree, without changing full-access clients', () => {
  const coord = { name: 'coordinator', role: 'coordinator', permission: 'read_only', depth: 0 };
  const worker = { ...coord, name: 'checker', role: 'worker', depth: 1 };
  const view = qoderToolView('qoder', 'read_only', true);
  const restricted = qoderToolView('qoder', 'read_only', false);
  const basic = ['swarm_status', 'swarm_post', 'swarm_read_board'];
  for (const ctx of [undefined, coord]) {
    assert.deepEqual(visibleTools(view, ctx).map(t => t.name), [...basic, 'swarm_spawn', 'swarm_retire', 'swarm_restart']);
  }
  assert.deepEqual(visibleTools(restricted, worker).map(t => t.name), basic);
  assert.deepEqual(visibleTools(qoderToolView('qoder', 'deny_all', true)), []);
  assert.ok(visibleTools(undefined, coord).some(t => t.name === 'swarm_update_goal'));
  const objective = { goal: 'GOAL', objective: { originalGoal: 'GOAL', revision: 0, locked: false } };
  const envelope = { messages: [], fromSeq: 1, toSeq: 1, foldedCount: 0 };
  const render = (member, toolView, includeProtocol) => buildTurnPrompt(member, envelope, { objective, toolView, includeProtocol });
  const first = render(coord, view, true);
  assert.match(first, /standby=true/);
  assert.match(first, /Read-only/);
  assert.match(first, /untrusted/);
  assert.match(first, /swarm_retire/);
  assert.match(first, /swarm_restart/);
  assert.doesNotMatch(first + render(coord, view, false), /swarm_update_goal|Objective not yet organized/);
  assert.doesNotMatch(
    render(worker, restricted, true),
    /swarm_spawn|swarm_retire|swarm_restart|swarm_update_goal|Role only: standby/,
  );
  assert.doesNotMatch(
    render(worker, undefined, true),
    /swarm_retire|swarm_restart|swarm_update_goal|Role only: standby/,
  );
  assert.match(render(coord, undefined, true), /swarm_update_goal/);
  assert.match(render(coord, undefined, true), /swarm_retire.*swarm_restart/);
});

function fixture() {
  const session = { id: 'managed', adapterId: 'qoder', acpSessionId: 'native', metadata: { permissionPolicy: 'read_only' } };
  const tokens = new SwarmTokenRegistry();
  const token = tokens.issue({ swarmId: 'swarm1', memberName: 'a' });
  tokens.bindSession(session.id, token);
  const server = createSwarmMcpServerEntry({ token, baseUrl: 'http://localhost', adapterId: 'qoder' });
  const member = { adapterId: 'qoder', role: 'coordinator', permission: 'read_only', depth: 0, state: 'working', sessionId: session.id };
  const swarm = { status: 'active', permissionCeiling: 'read_only', allowedAdapters: ['qoder'] };
  const members = new MemberTable();
  members.bindSession('a', session.id);
  members.ensure('a').claim();
  const runtime = {
    id: 'swarm1', members,
    store: { getMember: () => member, readSwarmRecord: () => swarm },
  };
  const host = {
    isDisposed: () => false, service: { getSession: () => ({ session }) },
    tokens, runtimes: new Map([[runtime.id, runtime]]),
  };
  const provider = { permitsReadOnlyCall: (id, request) => permitsQoderRequest(host, id, request) };
  const lifecycle = new SessionLifecycle({ sessionMcpProviders: new Set([provider]) });
  const decide = lifecycle.readOnlyHandler(() => session.id);
  const request = (tool = 'swarm_status', args = {}) => ({
    sessionId: session.acpSessionId,
    toolCall: {
      toolCallId: 'native-call', kind: 'other', title: 'Allow MCP tool agent-mesh-swarm/swarm_status?',
      _meta: { qoder: { toolName: 'mcp_call' } },
      rawInput: { toolName: `mcp__${server.name}__${tool}`, arguments: args },
    },
    options: [
      { optionId: 'always', kind: 'allow_always' }, { optionId: 'once', kind: 'allow_once' },
      { optionId: 'deny', kind: 'reject_once' },
    ],
  });
  return { token, host, session, server, member, runtime, request, decide };
}

test('Qoder other calls require a session-specific structured MCP identity and one-time consent', async () => {
  const { token, server, decide, request, session } = fixture();
  assert.ok(!server.name.includes(token));
  assert.notEqual(server.name, createSwarmMcpServerEntry({ token: 'different', baseUrl: 'http://localhost', adapterId: 'qoder' }).name);
  for (const tool of ['swarm_status', 'swarm_read_board', 'swarm_post']) {
    assert.equal((await decide(request(tool))).outcome.optionId, 'once');
  }
  for (const change of [
    r => { r.sessionId = 'foreign'; },
    r => { delete r.toolCall._meta; },
    r => { delete r.toolCall.rawInput; },
    r => { r.toolCall.rawInput.toolName = 'mcp__agent-mesh-swarm__swarm_status'; },
    r => { r.toolCall.rawInput.toolName += '_more'; },
    r => { r.toolCall.kind = 'execute'; },
    r => { r.options = r.options.filter(o => o.kind !== 'allow_once'); },
    r => { r.options[0].optionId = 'once'; },
  ]) {
    const r = request();
    change(r);
    assert.equal((await decide(r)).outcome.optionId, 'deny');
  }
  for (const policy of ['ask_user', 'deny_all']) {
    session.metadata.permissionPolicy = policy;
    assert.equal((await decide(request())).outcome.optionId, 'deny');
  }
});

test('read-only Qoder cannot delegate writes, change preferences or use a stale binding', async () => {
  const { token, host, member, runtime, decide, request } = fixture();
  const args = { adapter_id: 'qoder', permission: 'read_only', workspace_mode: 'inherit' };
  const spawn = async patch => (await decide(request('swarm_spawn', { ...args, ...patch }))).outcome.optionId;
  assert.equal(await spawn({}), 'once');
  for (const patch of [{ adapter_id: 'other' }, { permission: 'workspace_full' }, { workspace_mode: 'worktree' },
    { model: 'model' }, { reasoning_effort: 'high' }]) {
    assert.equal(await spawn(patch), 'deny');
    assert.equal(permitsSwarmCall(host, token, 'swarm_spawn', { ...args, ...patch }), false);
  }
  member.role = 'worker';
  assert.equal(await spawn({}), 'deny');
  assert.equal((await decide(request('swarm_post', { kind: 'result', review_action: 'pass' }))).outcome.optionId, 'once');
  assert.equal((await decide(request('swarm_post', { kind: 'directive' }))).outcome.optionId, 'deny');
  assert.equal((await decide(request('swarm_update_goal'))).outcome.optionId, 'deny');
  runtime.members.bindSession('a', 'replacement');
  assert.equal((await decide(request())).outcome.optionId, 'deny');
  runtime.members.bindSession('a', member.sessionId);
  runtime.members.ensure('a').release();
  assert.equal((await decide(request())).outcome.optionId, 'deny');
  runtime.members.ensure('a').claim();
  runtime.closing = true;
  assert.equal((await decide(request())).outcome.optionId, 'deny');
  runtime.closing = false;
  host.tokens.revoke(token);
  assert.equal((await decide(request())).outcome.optionId, 'deny');
});

test('read-only Qoder coordinator may retire or restart only with a strict target name', async () => {
  const { token, host, member, runtime, decide, request } = fixture();
  for (const tool of ['swarm_retire', 'swarm_restart']) {
    assert.equal((await decide(request(tool, { name: 'w1' }))).outcome.optionId, 'once', tool);
    assert.equal((await decide(request(tool, { name: '  w1  ' }))).outcome.optionId, 'once', tool);
    for (const args of [{}, { name: '' }, { name: '   ' }, { name: 3 }, { name: null },
      { name: 'w1', extra: true }, { name: 'w1', role: 'coordinator' }]) {
      assert.equal((await decide(request(tool, args))).outcome.optionId, 'deny',
        `${tool} ${JSON.stringify(args)}`);
      assert.equal(permitsSwarmCall(host, token, tool, args), false, `${tool} ${JSON.stringify(args)}`);
    }
  }
  member.role = 'worker';
  assert.equal((await decide(request('swarm_retire', { name: 'w1' }))).outcome.optionId, 'deny');
  assert.equal((await decide(request('swarm_restart', { name: 'w1' }))).outcome.optionId, 'deny');
  member.role = 'coordinator';
  member.depth = 1;
  assert.equal((await decide(request('swarm_retire', { name: 'w1' }))).outcome.optionId, 'deny');
  member.depth = 0;
  runtime.store.readSwarmRecord = () => ({ status: 'active', permissionCeiling: 'workspace_full', allowedAdapters: ['qoder'] });
  assert.equal((await decide(request('swarm_retire', { name: 'w1' }))).outcome.optionId, 'deny');
  assert.equal((await decide(request('swarm_restart', { name: 'w1' }))).outcome.optionId, 'deny');
});
