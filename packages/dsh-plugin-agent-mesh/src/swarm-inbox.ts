/**
 * Unified attention inbox: one pure derivation over the live swarm runtimes and the pending ACP
 * approvals. Nothing here is persisted and nothing is polled: the host recomputes this projection
 * on the events that can change it and pushes the result over SSE.
 *
 * Four human-interruption sources are aggregated:
 *  - permission: pending ACP tool approvals (mapped back to a swarm member when possible);
 *  - blocker: open question/blocker board posts addressed to the coordinator (or `all`), plus one
 *    item per paused loop edge (pair breaker) that only an operator release reopens;
 *  - proposal: supervised/manual_step proposals still waiting for the operator;
 *  - deliverable: a passed WorktreeGate whose worktree still holds unmerged work.
 */
import {
  SWARM_BREAKER_BODY_PREFIX,
  SWARM_COORDINATOR_NAME,
  type SwarmBoardMessage,
  type SwarmLoopEdge,
  type SwarmMemberRecord,
} from '@agent-mesh/swarm';

import type { PendingPermissionView } from './approval-queue.js';
import type { SwarmMemberGate, SwarmRuntime } from './swarm-types.js';

/** Board tail inspected for open questions: old archived chatter must not pin the inbox. */
export const SWARM_INBOX_BOARD_WINDOW = 200;
/** One inbox summary is one render line; longer bodies are clipped, never truncated silently. */
export const SWARM_INBOX_SUMMARY_MAX_CHARS = 200;
export const SWARM_INBOX_TITLE_MAX_CHARS = 120;
/** Coalesces a burst of swarm/approval events into one SSE projection. */
export const SWARM_INBOX_DEBOUNCE_MS = 16;

export type SwarmInboxKind = 'permission' | 'blocker' | 'proposal' | 'deliverable';

/** Stable category order: the operator sees the most urgent interruption first. */
export const SWARM_INBOX_KINDS: readonly SwarmInboxKind[] = [
  'permission',
  'blocker',
  'proposal',
  'deliverable',
];

/**
 * Stable priority ranks. A blocked tool call freezes a whole member, an unanswered blocker freezes
 * a turn, a proposal only waits for a decision and a deliverable already finished its work, so
 * they are ordered exactly that way. Lower rank sorts first.
 */
export const SWARM_INBOX_PRIORITY: Readonly<Record<SwarmInboxKind, number>> = {
  permission: 0,
  blocker: 1,
  proposal: 2,
  deliverable: 3,
};

/** One direct action entry rendered under an inbox item; every entry maps to an existing route. */
export type SwarmInboxAction =
  | { kind: 'approval'; label: string; approvalId: string; optionId: string; tone: 'allow' | 'deny' | 'other' }
  | { kind: 'approval_cancel'; label: string; approvalId: string }
  | {
      kind: 'approve_proposal';
      label: string;
      swarmId: string;
      memberName: string;
      mode: 'start' | 'waiting';
    }
  | { kind: 'discard_proposal'; label: string; swarmId: string; memberName: string }
  | {
      kind: 'reply_blocker';
      label: string;
      swarmId: string;
      memberName: string | null;
      seq: number;
    }
  | { kind: 'release_breaker'; label: string; swarmId: string; pairKey: string }
  | { kind: 'view_diff'; label: string; swarmId: string; memberName: string; sessionId: string }
  | { kind: 'merge_dry_run'; label: string; swarmId: string; memberName: string; sessionId: string }
  | { kind: 'locate'; label: string; swarmId: string; memberName: string | null };

/** One derived human interruption. `id` is stable across projections of the same source state. */
export interface SwarmInboxItem {
  id: string;
  kind: SwarmInboxKind;
  /** Stable category rank; lower is more urgent. */
  priority: number;
  swarmId: string | null;
  /** ACP session of a permission approval (null on swarm-anchored kinds); scopes host approvals. */
  sessionId: string | null;
  /** The member this item is about (approval owner, asker, proposed node, deliverer). */
  memberName: string | null;
  /** Who raised the item; differs from `memberName` only for proposals. */
  requestedBy: string | null;
  adapterId: string | null;
  title: string;
  summary: string;
  createdAt: string;
  actions: SwarmInboxAction[];
}

export interface SwarmInboxCounts {
  permission: number;
  blocker: number;
  proposal: number;
  deliverable: number;
  total: number;
}

export interface SwarmInboxView {
  items: SwarmInboxItem[];
  counts: SwarmInboxCounts;
  generatedAt: string;
}

/** Narrow read model of one live swarm; the projection never touches the store itself. */
export interface SwarmInboxSwarmSource {
  swarmId: string;
  coordinatorSessionId: string;
  members: readonly SwarmMemberRecord[];
  board: readonly SwarmBoardMessage[];
  gates: ReadonlyMap<string, SwarmMemberGate>;
  memberSessions: ReadonlyMap<string, string>;
  /** Loop edges; a paused one is a breaker item. Absent = none. */
  edges?: readonly SwarmLoopEdge[];
}

export interface SwarmInboxBuildInput {
  approvals: readonly PendingPermissionView[];
  swarms: readonly SwarmInboxSwarmSource[];
  generatedAt: string;
}

function clipText(value: string | null | undefined, maxChars: number): string {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars - 1)}…` : cleaned;
}

/** One board tail snapshot per swarm, bounded so a long history cannot slow the projection. */
export function readInboxBoard(rt: SwarmRuntime): SwarmBoardMessage[] {
  const head = rt.store.readBoardStats().headSeq;
  return rt.store.readBoard({
    fromSeq: Math.max(1, head - SWARM_INBOX_BOARD_WINDOW + 1),
    limit: SWARM_INBOX_BOARD_WINDOW,
  });
}

/** Builds the narrow read model used by the projection and by the auto-resolution path. */
export function toInboxSwarmSource(rt: SwarmRuntime): SwarmInboxSwarmSource {
  return {
    swarmId: rt.id,
    coordinatorSessionId: rt.coordinatorSessionId,
    members: rt.store.listMembers(),
    board: readInboxBoard(rt),
    gates: rt.gates,
    memberSessions: rt.members.sessions,
    edges: rt.store.readEdges(),
  };
}

/** Only the session fields an operator message needs; no board read involved. */
export interface SwarmInboxSessionSource {
  coordinatorSessionId: string;
  members: readonly SwarmMemberRecord[];
  memberSessions: ReadonlyMap<string, string>;
}

/** Maps one ACP session back to the member that owns it (live binding preferred, then persisted). */
export function findInboxMemberIn(
  source: SwarmInboxSessionSource,
  sessionId: string,
): SwarmMemberRecord | null {
  if (!sessionId) return null;
  for (const [memberName, boundSessionId] of source.memberSessions) {
    if (boundSessionId !== sessionId) continue;
    const member = source.members.find((entry) => entry.name === memberName);
    if (member) return member;
  }
  const direct = source.members.find((member) => member.sessionId === sessionId);
  if (direct) return direct;
  if (source.coordinatorSessionId === sessionId) {
    return source.members.find((member) => member.name === SWARM_COORDINATOR_NAME) ?? null;
  }
  return null;
}

export function findInboxMemberForSession(
  source: SwarmInboxSwarmSource,
  sessionId: string,
): SwarmMemberRecord | null {
  return findInboxMemberIn(source, sessionId);
}

function isInboxBlocker(message: SwarmBoardMessage): boolean {
  if (message.kind !== 'question' && message.kind !== 'blocker') return false;
  // A breaker's host post is history; the paused edge is the live state and has its own item
  // (see breakerItems), which survives the board window and closes exactly on release.
  if (message.sender === null && message.body.startsWith(SWARM_BREAKER_BODY_PREFIX)) return false;
  // The operator watches the coordinator seat: a post is an interruption only when it is
  // addressed there (or to everyone), never when members just talk to each other.
  return (
    message.mentions.includes(SWARM_COORDINATOR_NAME) || message.mentions.includes('all')
  );
}

/**
 * An open question has no answer after it. A board reply is authoritative (`replyToSeq`);
 * otherwise a later coordinator/host post addressed to the asker counts, so a plain directive
 * does close the loop without inventing a second reply channel. Status/ack chatter never closes
 * a different member's question.
 */
function blockerAnsweredBy(
  board: readonly SwarmBoardMessage[],
  blocker: SwarmBoardMessage,
): boolean {
  const asker = blocker.sender;
  for (const message of board) {
    if (message.seq <= blocker.seq) continue;
    if (message.replyToSeq === blocker.seq) return true;
    if (message.kind === 'ack' || message.kind === 'status_update') continue;
    if (message.sender !== null && message.sender !== SWARM_COORDINATOR_NAME) continue;
    if (asker === null) continue;
    if (message.mentions.includes(asker) || message.mentions.includes('all')) return true;
  }
  return false;
}

/** Open question/blocker posts of one swarm, oldest first (board order). */
export function collectOpenBlockers(source: SwarmInboxSwarmSource): SwarmBoardMessage[] {
  return source.board.filter(
    (message) => isInboxBlocker(message) && !blockerAnsweredBy(source.board, message),
  );
}

function approvalTone(optionKind: string | undefined): 'allow' | 'deny' | 'other' {
  if (optionKind?.startsWith('allow')) return 'allow';
  if (optionKind?.startsWith('reject')) return 'deny';
  return 'other';
}

interface ApprovalOwner {
  source: SwarmInboxSwarmSource;
  member: SwarmMemberRecord;
}

function locateApprovalOwner(
  swarms: readonly SwarmInboxSwarmSource[],
  sessionId: string,
): ApprovalOwner | null {
  const hits: ApprovalOwner[] = [];
  for (const source of swarms) {
    const member = findInboxMemberForSession(source, sessionId);
    if (member) hits.push({ source, member });
  }
  if (hits.length === 0) return null;
  // Deterministic even if two runtimes somehow claim the same session id.
  hits.sort((left, right) => {
    if (left.source.swarmId !== right.source.swarmId) {
      return left.source.swarmId < right.source.swarmId ? -1 : 1;
    }
    return left.member.name < right.member.name ? -1 : left.member.name > right.member.name ? 1 : 0;
  });
  return hits[0] ?? null;
}

function permissionItems(input: SwarmInboxBuildInput): SwarmInboxItem[] {
  return input.approvals.map((approval) => {
    const owner = locateApprovalOwner(input.swarms, approval.sessionId);
    const member = owner?.member ?? null;
    const actions: SwarmInboxAction[] = approval.options.map((option) => ({
      kind: 'approval',
      label: option.name?.trim() || option.optionId,
      approvalId: approval.id,
      optionId: option.optionId,
      tone: approvalTone(option.kind),
    }));
    // ACP normally offers an explicit reject option; fail closed with a cancel entry otherwise.
    if (!actions.some((action) => action.kind === 'approval' && action.tone === 'deny')) {
      actions.push({ kind: 'approval_cancel', label: '拒绝', approvalId: approval.id });
    }
    if (owner && member) {
      actions.push({
        kind: 'locate',
        label: '定位节点',
        swarmId: owner.source.swarmId,
        memberName: member.name,
      });
    }
    return {
      id: `permission:${approval.id}`,
      kind: 'permission',
      priority: SWARM_INBOX_PRIORITY.permission,
      swarmId: owner?.source.swarmId ?? null,
      sessionId: approval.sessionId,
      memberName: member?.name ?? null,
      requestedBy: member?.name ?? null,
      adapterId: approval.adapterId || member?.adapterId || null,
      title:
        clipText(approval.title, SWARM_INBOX_TITLE_MAX_CHARS) || 'ACP 工具权限审批',
      summary: clipText(
        `等待你批准或拒绝该 ACP 工具调用（${approval.kind ?? 'tool'}，会话 ${approval.sessionId}）`,
        SWARM_INBOX_SUMMARY_MAX_CHARS,
      ),
      createdAt: approval.createdAt,
      actions,
    };
  });
}

function proposalItems(source: SwarmInboxSwarmSource): SwarmInboxItem[] {
  const items: SwarmInboxItem[] = [];
  for (const member of source.members) {
    if (member.state !== 'proposed') continue;
    const requestedBy = member.spawnedBy ?? SWARM_COORDINATOR_NAME;
    const brief = member.brief || member.scopeSummary || '未填写任务说明';
    const joinGroup = member.joinGroup ? '，本批全部完成后唤醒' : '';
    items.push({
      id: `proposal:${source.swarmId}:${member.name}`,
      kind: 'proposal',
      priority: SWARM_INBOX_PRIORITY.proposal,
      swarmId: source.swarmId,
      sessionId: null,
      memberName: member.name,
      requestedBy,
      adapterId: member.adapterId,
      title: `待批提案：@${member.name}`,
      summary: clipText(
        `${brief}（由 @${requestedBy} 提案${joinGroup}）`,
        SWARM_INBOX_SUMMARY_MAX_CHARS,
      ),
      createdAt: member.createdAt,
      actions: [
        {
          kind: 'approve_proposal',
          label: '批准并启动',
          swarmId: source.swarmId,
          memberName: member.name,
          mode: 'start',
        },
        {
          kind: 'approve_proposal',
          label: '仅创建停驻',
          swarmId: source.swarmId,
          memberName: member.name,
          mode: 'waiting',
        },
        {
          kind: 'discard_proposal',
          label: '驳回',
          swarmId: source.swarmId,
          memberName: member.name,
        },
        {
          kind: 'locate',
          label: '定位节点',
          swarmId: source.swarmId,
          memberName: member.name,
        },
      ],
    });
  }
  return items;
}

function blockerItems(source: SwarmInboxSwarmSource): SwarmInboxItem[] {
  return collectOpenBlockers(source).map((message) => {
    const member = message.sender
      ? source.members.find((entry) => entry.name === message.sender) ?? null
      : null;
    const isQuestion = message.kind === 'question';
    return {
      id: `blocker:${source.swarmId}:${message.seq}`,
      kind: 'blocker',
      priority: SWARM_INBOX_PRIORITY.blocker,
      swarmId: source.swarmId,
      sessionId: null,
      memberName: message.sender,
      requestedBy: message.sender,
      adapterId: member?.adapterId ?? null,
      title: message.sender
        ? `未结案${isQuestion ? '提问' : '阻塞'} #${message.seq}`
        : `宿主${isQuestion ? '提问' : '阻塞'} #${message.seq}`,
      summary: clipText(message.body, SWARM_INBOX_SUMMARY_MAX_CHARS),
      createdAt: message.createdAt,
      actions: [
        {
          kind: 'reply_blocker',
          label: '回复',
          swarmId: source.swarmId,
          memberName: message.sender,
          seq: message.seq,
        },
        {
          kind: 'locate',
          label: '定位节点',
          swarmId: source.swarmId,
          memberName: message.sender,
        },
      ],
    };
  });
}

const BREAKER_REASON_TEXT: Readonly<Record<string, (edge: SwarmLoopEdge) => string>> = {
  PAIR_HARD_CAP: (edge) => `窗口内互相唤醒 ${edge.totalHops} 次，超过对子上限`,
  PING_PONG_TEXT_ONLY: (edge) => `连续 ${edge.textOnlyStreak} 轮只有文字、没有外部证据`,
  REVIEW_ROUND_CAP: (edge) => `评审往返 ${edge.reviewRounds ?? 0} 轮，超过评审轮次上限`,
};

/** One item per paused loop edge; it leaves the inbox exactly when the edge is released. */
function breakerItems(source: SwarmInboxSwarmSource): SwarmInboxItem[] {
  return (source.edges ?? [])
    .filter((edge) => edge.paused)
    .map((edge): SwarmInboxItem => {
      const names = edge.pairKey.split('|');
      // Locate the worker side: the coordinator seat is always on screen already.
      const focus = names.find((name) => name !== SWARM_COORDINATOR_NAME) ?? names[0] ?? null;
      const reason = edge.pauseReason ?? '';
      const describe = BREAKER_REASON_TEXT[reason];
      return {
        id: `breaker:${source.swarmId}:${edge.pairKey}`,
        kind: 'blocker',
        priority: SWARM_INBOX_PRIORITY.blocker,
        swarmId: source.swarmId,
        sessionId: null,
        memberName: focus,
        requestedBy: null,
        adapterId: null,
        title: `熔断：${names.map((name) => `@${name}`).join(' ↔ ')}`,
        summary: clipText(
          `${describe ? describe(edge) : reason || '已暂停'}；这对成员之间的自动唤醒已暂停，解除后计数清零。`,
          SWARM_INBOX_SUMMARY_MAX_CHARS,
        ),
        createdAt: edge.updatedAt,
        actions: [
          { kind: 'release_breaker', label: '解除熔断', swarmId: source.swarmId, pairKey: edge.pairKey },
          { kind: 'locate', label: '定位节点', swarmId: source.swarmId, memberName: focus },
        ],
      };
    });
}

function deliverableItems(source: SwarmInboxSwarmSource): SwarmInboxItem[] {
  const items: SwarmInboxItem[] = [];
  for (const [memberName, gate] of source.gates) {
    if (!gate.passed || !gate.unmerged) continue;
    const member = source.members.find((entry) => entry.name === memberName);
    if (!member || !member.sessionId || !member.worktreePath) continue;
    // A killed/retired member's session is gone: a diff or merge there can never succeed.
    if (member.state === 'killed') continue;
    const sessionId = member.sessionId;
    const label = gate.kind === 'result' ? '结果' : '评审';
    items.push({
      id: `deliverable:${source.swarmId}:${memberName}`,
      kind: 'deliverable',
      priority: SWARM_INBOX_PRIORITY.deliverable,
      swarmId: source.swarmId,
      sessionId: null,
      memberName,
      requestedBy: memberName,
      adapterId: member.adapterId,
      title: `待合并交付：@${memberName}`,
      summary: clipText(
        `WorktreeGate 已通过（${label}，${gate.durationMs}ms，${gate.changedFiles} 个文件待合并）`,
        SWARM_INBOX_SUMMARY_MAX_CHARS,
      ),
      createdAt: gate.at,
      actions: [
        {
          kind: 'view_diff',
          label: '看 Diff',
          swarmId: source.swarmId,
          memberName,
          sessionId,
        },
        {
          kind: 'merge_dry_run',
          label: '合并预检',
          swarmId: source.swarmId,
          memberName,
          sessionId,
        },
        { kind: 'locate', label: '定位节点', swarmId: source.swarmId, memberName },
      ],
    });
  }
  return items;
}

function compareInboxItems(left: SwarmInboxItem, right: SwarmInboxItem): number {
  if (left.priority !== right.priority) return left.priority - right.priority;
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1;
  if (left.id !== right.id) return left.id < right.id ? -1 : 1;
  return 0;
}

/** Pure projection: approvals plus live swarm runtimes in, one deterministic inbox out. */
export function buildSwarmInbox(input: SwarmInboxBuildInput): SwarmInboxView {
  const items: SwarmInboxItem[] = [
    ...permissionItems(input),
    ...input.swarms.flatMap((source) => blockerItems(source)),
    ...input.swarms.flatMap((source) => breakerItems(source)),
    ...input.swarms.flatMap((source) => proposalItems(source)),
    ...input.swarms.flatMap((source) => deliverableItems(source)),
  ];
  items.sort(compareInboxItems);
  const counts: SwarmInboxCounts = {
    permission: 0,
    blocker: 0,
    proposal: 0,
    deliverable: 0,
    total: items.length,
  };
  for (const item of items) counts[item.kind] += 1;
  return { items, counts, generatedAt: input.generatedAt };
}
