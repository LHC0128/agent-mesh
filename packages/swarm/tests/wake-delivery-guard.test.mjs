import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  SWARM_COORDINATOR_NAME,
  SwarmStore,
  openCoordinatorBlockers,
} from '../dist/index.js';

const tempDirs = [];

after(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeStore(overrides = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'am-swarm-delivery-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'swarm.json');
  let clock = Date.parse('2026-12-11T00:00:00.000Z');
  const now = () => new Date(clock);
  const store = await SwarmStore.create(
    { filePath, now },
    {
      projectId: 'proj',
      hostSessionId: 'sess-host',
      coordinatorAdapterId: 'antigravity',
      allowedAdapters: ['antigravity', 'qoder', 'dsh'],
      ...overrides,
    },
  );
  return { store, filePath, advance(ms) { clock += ms; } };
}

async function spawnWorker(store, name, options = {}) {
  return store.spawnMember({
    caller: SWARM_COORDINATOR_NAME,
    name,
    brief: `brief for ${name}`,
    adapterId: options.adapterId ?? 'qoder',
    permission: options.permission ?? 'workspace_full',
    workspaceMode: options.workspaceMode ?? 'worktree',
  });
}

describe('waking-kind post guard', () => {
  it('rejects a member post that wakes nobody instead of accepting a dead drop', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'w2');

    for (const kind of ['blocker', 'question', 'result', 'directive', 'handoff', 'review_request']) {
      await assert.rejects(
        () => store.post({ caller: 'w1', kind, body: 'nobody hears this', mentions: [] }),
        (error) => error.code === 'INVALID_REQUEST' && /must mention at least one member to wake/.test(error.message),
        `${kind} without mentions must fail closed`,
      );
    }
    await assert.rejects(
      () => store.post({ caller: 'w1', kind: 'result', body: 'self only', mentions: ['w1'] }),
      (error) => error.code === 'INVALID_REQUEST' && /must mention at least one member/.test(error.message),
      'a self-mention resolves to no target and must not be accepted',
    );

    // The exact #24 reproduction: a worker blocker with no mention used to wake nobody silently.
    await assert.rejects(
      () => store.post({ caller: 'w1', kind: 'blocker', body: 'need a decision', mentions: [] }),
      (error) =>
        error.code === 'INVALID_REQUEST' &&
        /blocker must mention at least one member/.test(error.message) &&
        /mentions: \["coordinator"\]/.test(error.message),
    );

    // A worker blocker must reach the coordinator, not only a peer.
    await assert.rejects(
      () => store.post({ caller: 'w1', kind: 'blocker', body: 'peer only', mentions: ['w2'] }),
      (error) => error.code === 'INVALID_REQUEST' && /worker blocker must mention coordinator/.test(error.message),
    );

    const blocker = await store.post({
      caller: 'w1',
      kind: 'blocker',
      body: 'need a decision',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.deepEqual(blocker.plannedWakes.map((wake) => wake.memberName), [SWARM_COORDINATOR_NAME]);

    const note = await store.post({ caller: 'w1', kind: 'status_update', body: 'progress', mentions: [] });
    assert.equal(note.message.kind, 'status_update');
    const ack = await store.post({ caller: 'w1', kind: 'ack', body: 'noted', mentions: [] });
    assert.equal(ack.message.kind, 'ack');
  });

  it('keeps host-origin notes and gate-failed review requests postable without mentions', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'rev', { permission: 'read_only', workspaceMode: 'inherit' });
    const host = await store.post({ caller: null, kind: 'status_update', body: 'host note', mentions: [] });
    assert.equal(host.message.sender, null);

    const assignment = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'criteria',
      mentions: ['w1'],
      reviewer: 'rev',
    });
    const held = await store.post({
      caller: 'w1',
      kind: 'review_request',
      reviewAction: 'submit',
      replyToSeq: assignment.message.seq,
      artifactRef: 'v1',
      reviewGateFailed: true,
      body: 'gate failed',
    });
    assert.deepEqual(held.plannedWakes, []);
    assert.equal(held.message.review, undefined);
  });

  it('warns when a waking post resolves only to unreachable targets', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await store.killMember('w1');
    const posted = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'wake nobody',
      mentions: ['w1'],
    });
    assert.deepEqual(posted.plannedWakes, []);
    assert.ok(posted.warnings.some((warning) => /Woke nobody/.test(warning) && /w1:killed/.test(warning)));
  });
});

describe('penetration flags', () => {
  it('marks urgent, blocker/question and coordinator directives to cut through a working turn', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'w2');

    const directive = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'scope change',
      mentions: ['w1'],
    });
    const directiveWake = directive.plannedWakes.find((wake) => wake.memberName === 'w1');
    assert.equal(directiveWake.penetrate, true, 'a coordinator directive reaches a working worker');

    const result = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'result',
      body: 'informational',
      mentions: ['w1'],
    });
    const resultWake = result.plannedWakes.find((wake) => wake.memberName === 'w1');
    assert.equal(resultWake.penetrate, undefined, 'a plain result stays queued until the turn ends');

    const blocker = await store.post({
      caller: 'w1',
      kind: 'blocker',
      body: 'blocked',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    const blockerWake = blocker.plannedWakes.find((wake) => wake.memberName === SWARM_COORDINATOR_NAME);
    assert.equal(blockerWake.penetrate, true, 'a blocker cuts through to the coordinator');

    const question = await store.post({
      caller: 'w1',
      kind: 'question',
      body: 'which parser?',
      mentions: ['w2'],
    });
    const questionWake = question.plannedWakes.find((wake) => wake.memberName === 'w2');
    assert.equal(questionWake.penetrate, true, 'a question cuts through to the peer it asks');

    const handoff = await store.post({
      caller: 'w2',
      kind: 'handoff',
      body: 'fyi',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    const handoffWake = handoff.plannedWakes.find((wake) => wake.memberName === SWARM_COORDINATOR_NAME);
    assert.equal(handoffWake.penetrate, undefined, 'worker handoffs stay on the cursor');

    const userNormal = await store.post({
      caller: null,
      kind: 'directive',
      body: 'also update README',
      mentions: ['w1'],
    });
    assert.equal(
      userNormal.plannedWakes.find((wake) => wake.memberName === 'w1').penetrate,
      undefined,
      'an ordinary operator message keeps the queued-until-turn-end semantic',
    );

    const userUrgent = await store.post({
      caller: null,
      kind: 'directive',
      priority: 'urgent',
      body: 'stop now',
      mentions: ['w1'],
    });
    assert.equal(
      userUrgent.plannedWakes.find((wake) => wake.memberName === 'w1').penetrate,
      true,
      'an urgent operator message penetrates',
    );
  });
});

describe('review-step vs plain result guidance', () => {
  it('tells the agent how to post a plain result when artifact_ref is used outside a review step', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');

    // The #14 failure: kind=result + artifact_ref with no assigned review step.
    await assert.rejects(
      () => store.post({
        caller: 'w1',
        kind: 'result',
        body: 'done',
        mentions: [SWARM_COORDINATOR_NAME],
        artifactRef: '72c74489',
      }),
      (error) =>
        error.code === 'INVALID_REQUEST' &&
        /artifact_ref only applies to a review step/.test(error.message) &&
        /plain result/.test(error.message) &&
        /body/.test(error.message),
    );

    // The guided retry works: hash in the body, mention coordinator, no artifact_ref.
    const plain = await store.post({
      caller: 'w1',
      kind: 'result',
      body: 'done; commits f994f968 72c74489',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.deepEqual(plain.plannedWakes.map((wake) => wake.memberName), [SWARM_COORDINATOR_NAME]);
    assert.equal(plain.message.review, undefined);
  });

  it('keeps review replies explicit and rejects mentions with a pointer to reply_to_seq', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    await spawnWorker(store, 'rev', { permission: 'read_only', workspaceMode: 'inherit' });
    const assignment = await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'criteria',
      mentions: ['w1'],
      reviewer: 'rev',
    });
    const submitted = await store.post({
      caller: 'w1',
      kind: 'review_request',
      reviewAction: 'submit',
      replyToSeq: assignment.message.seq,
      artifactRef: 'v1',
      body: 'delivered',
    });
    await assert.rejects(
      () => store.post({
        caller: 'rev',
        kind: 'result',
        reviewAction: 'pass',
        replyToSeq: submitted.message.seq,
        body: 'ok',
        mentions: ['w1'],
      }),
      (error) => error.code === 'INVALID_REQUEST' && /Review replies omit mentions/.test(error.message),
    );
    await assert.rejects(
      () => store.post({
        caller: 'rev',
        kind: 'result',
        reviewAction: 'pass',
        replyToSeq: assignment.message.seq,
        body: 'ok',
        mentions: ['w1'],
      }),
      (error) => error.code === 'INVALID_REQUEST' && /omit mentions/.test(error.message),
    );
  });
});

describe('open coordinator blockers', () => {
  it('stays open until the coordinator answers by reply or addressed post', async () => {
    const { store } = await makeStore();
    await spawnWorker(store, 'w1');
    const blocker = await store.post({
      caller: 'w1',
      kind: 'blocker',
      body: 'need decision',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    const openNow = () => openCoordinatorBlockers(store.readBoard({ limit: 200 }), 'w1');
    assert.equal(openNow().length, 1);

    await store.post({ caller: SWARM_COORDINATOR_NAME, kind: 'ack', body: 'seen', mentions: [] });
    assert.equal(openNow().length, 1, 'an ack does not answer a blocker');

    await store.post({
      caller: SWARM_COORDINATOR_NAME,
      kind: 'directive',
      body: 'go ahead',
      mentions: ['w1'],
      replyToSeq: blocker.message.seq,
    });
    assert.equal(openNow().length, 0, 'a coordinator reply addressed to the asker closes it');

    const second = await store.post({
      caller: 'w1',
      kind: 'question',
      body: 'again?',
      mentions: [SWARM_COORDINATOR_NAME],
    });
    assert.equal(second.message.mentions.includes(SWARM_COORDINATOR_NAME), true);
    assert.equal(openNow().length, 1);
    await store.post({
      caller: null,
      kind: 'directive',
      body: 'user answer',
      mentions: ['w1'],
    });
    assert.equal(openNow().length, 0, 'an operator directive to the asker also closes it');
  });
});
