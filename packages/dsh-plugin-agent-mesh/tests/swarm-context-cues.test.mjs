import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.join(here, '..', 'ui', 'client.js');

function loadClient() {
  const source = readFileSync(clientPath, 'utf8');
  let loaded;
  const windowStub = { __ModuleLoader__: { load: (mod) => (loaded = mod) } };
  new Function('window', source)(windowStub);
  let stateSlot = [];
  let idx = 0;
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: 'Fragment',
    useState: (initial) => {
      const i = idx++;
      if (!(i in stateSlot)) stateSlot[i] = typeof initial === 'function' ? initial() : initial;
      return [
        stateSlot[i],
        (next) => {
          stateSlot[i] = typeof next === 'function' ? next(stateSlot[i]) : next;
        },
      ];
    },
    useEffect: () => {},
    useRef: (initial) => ({ current: initial ?? null }),
  };
  const mod = loaded.factory((name) => (name === 'react' ? fakeReact : null));
  return {
    ...mod.__testables,
    resetHooks() {
      stateSlot = [];
      idx = 0;
    },
    renderOnce(fn, props) {
      idx = 0;
      return fn(props);
    },
  };
}

function walk(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, out);
    return out;
  }
  out.push(node);
  if (Array.isArray(node.children)) walk(node.children, out);
  return out;
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  return Array.isArray(node.children) ? node.children.map(textOf).join('') : '';
}

test('MemberBriefCard expands by default, clamps beyond 4 lines, and stays hidden for coordinator', () => {
  const { MemberBriefCard, resetHooks, renderOnce } = loadClient();
  const members = [
    { name: 'coordinator', role: 'coordinator', adapterId: 'claude' },
    { name: 'skeleton', role: 'worker', adapterId: 'codex', spawnedBy: 'coordinator', brief: 'Migrate the 6 Outputs analyses.' },
  ];

  // Hidden for coordinator
  resetHooks();
  assert.equal(renderOnce(MemberBriefCard, { member: members[0], members }), null);

  // Short brief: expanded, no clamp, no toggle
  resetHooks();
  const shortTree = walk(renderOnce(MemberBriefCard, { member: members[1], members }));
  const shortCard = shortTree.find((el) => el.props?.['data-role'] === 'member-brief-card');
  assert.ok(shortCard);
  assert.equal(shortCard.props['data-clamped'], 'false');
  assert.equal(shortTree.some((el) => el.props?.className === 'am-brief-toggle'), false);
  assert.ok(textOf(shortCard).includes('Migrate the 6 Outputs analyses.'));

  // Long brief (>4 lines): starts clamped at 4 lines, toggles open on click
  const longMember = {
    ...members[1],
    brief: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6',
  };
  resetHooks();
  const clampedTree = walk(renderOnce(MemberBriefCard, { member: longMember, members }));
  const clampedCard = clampedTree.find((el) => el.props?.['data-role'] === 'member-brief-card');
  assert.equal(clampedCard.props['data-clamped'], 'true');
  const toggleBtn = clampedTree.find((el) => el.props?.className === 'am-brief-toggle');
  assert.ok(toggleBtn);
  toggleBtn.props.onClick();

  const expandedTree = walk(renderOnce(MemberBriefCard, { member: longMember, members }));
  const expandedCard = expandedTree.find((el) => el.props?.['data-role'] === 'member-brief-card');
  assert.equal(expandedCard.props['data-clamped'], 'false');
});

test('SwarmWakeDivider collapses to one line by default and expands to human-readable trigger bodies', () => {
  const { SwarmWakeDivider, resetHooks, renderOnce } = loadClient();
  const message = {
    id: 'wake-1',
    role: 'tool',
    kind: 'swarm_wake',
    text: '@skeleton 交付成果 (#14)',
    wake: {
      memberName: 'coordinator',
      memberRole: 'coordinator',
      posts: [
        { seq: 14, sender: 'skeleton', kind: 'result', body: 'All 105 tests pass.', adapterId: 'codex' },
      ],
    },
  };

  resetHooks();
  const collapsed = walk(renderOnce(SwarmWakeDivider, { message }));
  assert.equal(collapsed.some((el) => el.props?.['data-role'] === 'swarm-wake-body'), false);
  const pill = collapsed.find((el) => el.props?.className === 'am-wake-pill');
  assert.ok(pill);
  assert.ok(textOf(pill).includes('@skeleton'));

  pill.props.onClick();
  const expanded = walk(renderOnce(SwarmWakeDivider, { message }));
  const body = expanded.find((el) => el.props?.['data-role'] === 'swarm-wake-body');
  assert.ok(body);
  assert.ok(textOf(body).includes('All 105 tests pass.'));
  assert.ok(textOf(body).includes('#14'));
});

test('swarm_turn started inserts wake dividers, splits coordinator turns, and avoids duplicating worker initial brief', () => {
  const { store, groupTranscriptItems, groupTranscriptTurns } = loadClient();
  const swarmId = 'sw-wake-test';
  store.swarms = [{
    swarm: {
      id: swarmId,
      title: 'Wake Test',
      status: 'active',
      autonomyMode: 'autonomous',
      permissionCeiling: 'workspace_full',
      createdAt: '2026-12-17T00:00:00Z',
      objective: { revision: 1, originalGoal: 'Ship', focus: '', result: '', locked: false, history: [] },
    },
    coordinatorSessionId: 'acp-coord',
    conversationId: 'dsh-1',
    members: [
      { name: 'coordinator', role: 'coordinator', adapterId: 'claude', sessionId: 'acp-coord', state: 'working' },
      { name: 'skeleton', role: 'worker', adapterId: 'codex', sessionId: 'acp-skel', state: 'working', spawnedBy: 'coordinator', brief: 'Migrate outputs' },
    ],
    board: [],
    edges: [],
    joinGroups: [],
    pendingRestores: [],
    budget: { turnsUsed: 1, maxTurns: 50 },
    filePath: '',
  }];
  store.boundSessionByPair.set('dsh-1:claude', 'acp-coord');
  store.messagesByPair.set('dsh-1:claude', [
    { id: 'u1', role: 'user', text: 'Start migration' },
    { id: 'a1', role: 'assistant', text: 'Merging it now.', streaming: true },
  ]);

  // Coordinator woken by skeleton's result -> finishes previous stream, inserts divider, starts new turn
  store.applySwarmEvent({
    type: 'swarm_turn',
    swarmId,
    memberName: 'coordinator',
    phase: 'started',
    fromSeq: 14,
    toSeq: 14,
    sessionId: 'acp-coord',
    triggerPosts: [{ seq: 14, sender: 'skeleton', kind: 'result', body: 'skeleton finished migration.' }],
    timestamp: '2026-12-17T00:01:00Z',
  });
  store.appendTurnEvent('acp-coord', { type: 'text_delta', text: 'Reviewed and merged.' });

  const coordMessages = store.messagesByPair.get('dsh-1:claude');
  assert.equal(coordMessages[1].text, 'Merging it now.', 'previous bubble must not concatenate next turn text');
  assert.equal(coordMessages[1].streaming, false);
  assert.equal(coordMessages[2].kind, 'swarm_wake');
  assert.equal(coordMessages[2].wake.posts[0].body, 'skeleton finished migration.');
  assert.equal(coordMessages[3].text, 'Reviewed and merged.');

  const turns = groupTranscriptTurns(groupTranscriptItems(coordMessages));
  assert.equal(turns.length, 2, 'wake divider must start a distinct turn');

  // Worker turn 1 with identical initial brief -> skipped (MemberBriefCard already displays it)
  store.applySwarmEvent({
    type: 'swarm_turn',
    swarmId,
    memberName: 'skeleton',
    phase: 'started',
    fromSeq: 1,
    toSeq: 1,
    sessionId: 'acp-skel',
    triggerPosts: [{ seq: 1, sender: 'coordinator', kind: 'brief', body: 'Migrate outputs' }],
    timestamp: '2026-12-17T00:00:10Z',
  });
  assert.equal((store.sessionFeedBySessionId.get('acp-skel') || []).length, 0);

  // Worker turn 2 with follow-up directive -> inserted into worker feed
  store.applySwarmEvent({
    type: 'swarm_turn',
    swarmId,
    memberName: 'skeleton',
    phase: 'started',
    fromSeq: 8,
    toSeq: 8,
    sessionId: 'acp-skel',
    triggerPosts: [{ seq: 8, sender: 'coordinator', kind: 'directive', body: 'Also fix the 2 failing tests.' }],
    timestamp: '2026-12-17T00:02:00Z',
  });
  const workerFeed = store.sessionFeedBySessionId.get('acp-skel');
  assert.equal(workerFeed.length, 1);
  assert.equal(workerFeed[0].kind, 'swarm_wake');
  assert.equal(workerFeed[0].wake.posts[0].body, 'Also fix the 2 failing tests.');
});

test('BackgroundProcessesStrip renders coordinator and worker processes and hides when empty', () => {
  const { BackgroundProcessesStrip, resetHooks, renderOnce } = loadClient();
  resetHooks();
  assert.equal(renderOnce(BackgroundProcessesStrip, { groups: [] }), null);

  resetHooks();
  const tree = walk(renderOnce(BackgroundProcessesStrip, {
    showHibernateHint: true,
    groups: [
      {
        memberName: 'coordinator',
        role: 'coordinator',
        adapterId: 'claude',
        processes: [{ pid: 28384, parentPid: 100, name: 'python.exe', commandLine: 'python -m pytest tests/' }],
      },
      {
        memberName: 'testspeed',
        role: 'worker',
        adapterId: 'antigravity',
        processes: [{ pid: 34432, parentPid: 200, name: 'pytest.exe', commandLine: 'pytest -n auto' }],
      },
    ],
  }));
  const strip = tree.find((el) => el.props?.['data-role'] === 'background-processes-strip');
  assert.ok(strip);
  const text = textOf(strip);
  assert.ok(text.includes('2'));
  assert.ok(text.includes('@coordinator'));
  assert.ok(text.includes('@testspeed'));
  assert.ok(text.includes('28384'));
  assert.ok(text.includes('pytest -n auto'));
});
