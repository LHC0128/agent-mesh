import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { journalRefusedCall, journalUser, readJournal, turnJournal } from '../dist/swarm-journal.js';

const swarmId = 'swarm_0123456789abcdef';
const timestamp = '2026-01-02T00:00:00Z';
const sessionId = 'acp-history';

async function fixture(t) {
  const swarmDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mesh-journal-'));
  t.after(() => fs.rm(swarmDir, { recursive: true, force: true }));
  const warnings = [];
  const host = { swarmDir, timestamp: () => timestamp, emitWarning: (_, text) => warnings.push(text) };
  const rt = { id: swarmId, store: { getMember: name => ({ name, activeVersion: 1 }) } };
  const query = { swarmDir, swarmId, memberName: 'coordinator', version: 1 };
  const file = path.join(swarmDir, `${swarmId}.sessions`, 'coordinator-v1.jsonl');
  return { host, rt, query, warnings, file };
}

function events() {
  return [
    { type: 'thought_delta', text: 'hidden_thought' },
    { type: 'text_delta', text: '开始 API_' },
    { type: 'text_delta', text: 'KEY=hidden_key' },
    { type: 'tool_call', toolCallId: 'hidden_id', kind: 'read', title: 'hidden_command', content: ['hidden_data'] },
    { type: 'tool_update', toolCallId: 'hidden_id', status: 'completed', title: 'hidden_args' },
    { type: 'text_delta', text: '已完成' },
  ].map(event => ({ ...event, sessionId }));
}

test('journal persists only operator/visible text and one safe tool summary per call', async t => {
  const { host, rt, query, file, warnings } = await fixture(t);
  const post = { message: { id: '1', mentions: ['coordinator'], body: 'hidden_slot', createdAt: timestamp } };
  await journalUser(host, rt, '目标 Bearer hidden_user', post);
  await journalUser(host, rt, 'replay', post);
  const turn = turnJournal(host, rt, rt.store.getMember(query.memberName));
  for (const event of events()) turn.observe(event);
  await turn.finish({ text: '已完成', thoughts: 'hidden_thought', toolCalls: [] });
  assert.deepEqual(warnings, []);
  assert.doesNotMatch(await fs.readFile(file, 'utf8'), /hidden_|replay/);
  const page = await readJournal(query);
  assert.deepEqual(page, {
    items: [
      { role: 'user', text: '目标 [redacted]', timestamp },
      { role: 'assistant', text: '开始 [redacted]', timestamp },
      { role: 'tool', text: 'read · completed', timestamp },
      { role: 'assistant', text: '已完成', timestamp },
    ], nextBefore: null, partial: false,
  });
  const worker = turnJournal(host, rt, { name: 'worker', activeVersion: 2 });
  worker.observe({ type: 'text_delta', text: 'partial reply' });
  await worker.finish();
  assert.equal((await readJournal({ ...query, memberName: 'worker', version: 2 })).items[0].text, 'partial reply');
  assert.deepEqual(await readJournal(query), page);
});

test('a refused swarm call keeps the reason of the host, redacted, and only while its turn runs', async t => {
  const { host, rt, query } = await fixture(t);
  const member = rt.store.getMember(query.memberName);
  const turn = turnJournal(host, rt, member);
  turn.observe({ type: 'text_delta', text: 'posting', sessionId });
  journalRefusedCall(rt, member.name, 'swarm_post', 'idempotency_key is required;\n token=hidden_token');
  journalRefusedCall(rt, member.name, 'hidden_tool', 'x'.repeat(5000));
  journalRefusedCall(rt, 'someone-else', 'swarm_post', 'not this member');
  journalRefusedCall(undefined, member.name, 'swarm_post', 'no such swarm');
  await turn.finish();
  journalRefusedCall(rt, member.name, 'swarm_post', 'after the turn');
  const { items } = await readJournal(query);
  assert.deepEqual(items.map(item => item.text), [
    'posting', 'swarm_post · failed · idempotency_key is required; [redacted]', `swarm tool · failed · ${'x'.repeat(300)}`,
  ]);
});

test('backwards cursor crosses UTF-8 chunk boundaries and survives concurrent appends and torn tails', async t => {
  const { host, rt, query, file } = await fixture(t);
  const inputs = ['first', '中文🧭'.repeat(4400), 'third', 'fourth'];
  const send = text => turnJournal(host, rt, rt.store.getMember(query.memberName)).finish({ text });
  await Promise.all(inputs.map(send));
  const latest = await readJournal({ ...query, limit: 2 });
  assert.deepEqual(latest.items.map(x => x.text), inputs.slice(2));
  assert.ok(latest.nextBefore);
  await send('fifth');
  const older = await readJournal({ ...query, limit: 2, before: latest.nextBefore });
  assert.deepEqual(older.items.map(x => x.text), inputs.slice(0, 2));
  assert.equal(older.nextBefore, null);
  await fs.appendFile(file, '{');
  const torn = await readJournal(query);
  assert.equal(torn.partial, true);
  assert.equal(torn.items.at(-1).text, 'fifth');
});

test('legacy fallback stays read-only, partial and sanitised', async t => {
  const { query, file } = await fixture(t);
  const { swarmDir, memberName, version } = query;
  const record = { sessionId, version, createdAt: timestamp, reason: null, worktreeCommit: null };
  await fs.mkdir(path.dirname(file));
  const legacy = file.slice(0, -1);
  await fs.writeFile(legacy, JSON.stringify({ ...record, events: events() }));
  const last = await readJournal({ ...query, limit: 1 });
  assert.equal(last.partial, true);
  assert.equal(last.items[0].text, '已完成');
  const first = await readJournal({ ...query, before: last.nextBefore });
  assert.deepEqual(first.items.map(x => x.text), ['开始 [redacted]', 'read · completed']);
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});

test('journal validates selectors before disk access; failed writes warn without failing the turn', async t => {
  const { host, rt, query, file, warnings } = await fixture(t);
  for (const bad of [{ swarmId: '../outside' }, { memberName: '../worker' }, { version: 0 }, { before: '-1' }, { limit: 201 }]) {
    await assert.rejects(readJournal({ ...query, ...bad }), { code: 'INVALID_REQUEST' });
  }
  assert.deepEqual(await readJournal(query), { items: [], nextBefore: null, partial: true });
  await fs.writeFile(path.dirname(file), 'not a directory');
  await journalUser(host, rt, 'hello', { message: { mentions: [], id: 'a', createdAt: timestamp } });
  await turnJournal(host, rt, rt.store.getMember(query.memberName)).finish({ text: 'reply' });
  assert.equal(warnings.length, 2);
});
