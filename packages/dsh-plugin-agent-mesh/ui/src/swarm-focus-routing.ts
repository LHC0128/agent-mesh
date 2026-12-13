/**
 * Focus-aware board routing for the left main conversation (#15).
 *
 * A running swarm has exactly one operator send path: one board `/send`. The left pane's focus
 * decides where an unmentioned message goes (the focused member, else the coordinator), while an
 * explicit `@member` / `@all` mention always wins. Nothing in this module spawns a member: a lone
 * `@Agent` chip is a slot preference carried by that same board message, never an implicit direct
 * dispatch. The per-member state checks only decide the feedback and whether sending is useful.
 */
import type { SwarmMemberRecord } from './contracts.js';
import { parseMentionedMembers } from './components/editor.js';
import { SWARM_COORDINATOR } from './swarm-shared.js';

export type SwarmFocusSendGate = 'ready' | 'queued' | 'blocked';
export type SwarmFocusBlockReason = 'killed' | 'stopped' | 'proposed';

export interface SwarmFocusSendPlan {
  /** Names handed to `/send` as `mentions`; never empty. Explicit mentions win over focus. */
  mentions: string[];
  gate: SwarmFocusSendGate;
  blockReason: SwarmFocusBlockReason | null;
  /** First addressed roster member, used for the target's own state feedback. */
  target: SwarmMemberRecord | null;
  /** State-derived hint shown before sending, or instead of sending when blocked. */
  hint: string;
  /** Confirmation shown after `/send` resolves; empty when the plan is blocked. */
  confirmation: string;
}

/** Members a user-origin post can actually wake; a paused member waits for an explicit resume. */
export function canWakeMember(member: SwarmMemberRecord): boolean {
  return member.state !== 'killed' && member.state !== 'stopped' && member.state !== 'proposed';
}

function blockReasonOf(member: SwarmMemberRecord): SwarmFocusBlockReason | null {
  if (member.state === 'killed') return 'killed';
  if (member.state === 'stopped') return 'stopped';
  if (member.state === 'proposed') return 'proposed';
  return null;
}

function addressed(member: SwarmMemberRecord): string {
  return member.name === SWARM_COORDINATOR ? '@coordinator' : `@${member.name}`;
}

function oneLine(value: string | null | undefined, fallback: string): string {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/**
 * Resolves one composer draft into the board call the left pane must make.
 *
 * Rules, in order:
 * 1. explicit `@member` / `@all` mentions are the route;
 * 2. otherwise the focused member, falling back to the coordinator;
 * 3. a target that can never wake (`killed` / `stopped` / `proposed`) blocks the send unless an
 *    explicit mention names another wakeable member;
 * 4. a single working target is honest about queueing: the board cursor delivers it when the turn
 *    ends, so the composer says 入队 instead of pretending the message was delivered;
 * 5. a failed target keeps the failure reason visible and allows a retry that wakes it again.
 */
export function planFocusedSend(
  body: string,
  members: readonly SwarmMemberRecord[] | undefined,
  focusMember: SwarmMemberRecord | null | undefined,
): SwarmFocusSendPlan {
  const roster = Array.isArray(members) ? [...members] : [];
  const coordinator =
    roster.find((member) => member.role === 'coordinator') ||
    roster.find((member) => member.name === SWARM_COORDINATOR) ||
    null;
  const focused =
    focusMember && roster.some((member) => member.name === focusMember.name)
      ? focusMember
      : coordinator;
  const explicit = parseMentionedMembers(String(body || ''), roster);
  const mentions =
    explicit.length > 0 ? explicit : [focused?.name || coordinator?.name || SWARM_COORDINATOR];

  const addressedMembers: SwarmMemberRecord[] = [];
  for (const name of mentions) {
    if (name === 'all') {
      addressedMembers.push(...roster);
      continue;
    }
    const member = roster.find((entry) => entry.name === name);
    if (member) addressedMembers.push(member);
  }
  const wakeable = addressedMembers.filter(canWakeMember);
  const primary = wakeable[0] || addressedMembers[0] || null;
  const targetText =
    mentions.includes('all')
      ? '全部活跃成员'
      : mentions
          .map((name) => (name === SWARM_COORDINATOR ? '@coordinator' : `@${name}`))
          .join('、');

  if (addressedMembers.length > 0 && wakeable.length === 0) {
    const blockedMember = addressedMembers.find((member) => blockReasonOf(member)) || primary;
    const reason = blockedMember ? blockReasonOf(blockedMember) : null;
    const label =
      reason === 'killed'
        ? '已被终止'
        : reason === 'stopped'
          ? '已暂停（stopped）'
          : reason === 'proposed'
            ? '仍是待审批提案'
            : '当前不可唤醒';
    return {
      mentions,
      gate: 'blocked',
      blockReason: reason,
      target: blockedMember,
      hint: `${blockedMember ? addressed(blockedMember) : '该目标'} ${label}，消息无法送达。请点击「返回协调者」回到协调者会话，或显式 @ 其他活跃成员。`,
      confirmation: '',
    };
  }

  const failed = addressedMembers.find((member) => member.state === 'failed') || null;
  if (failed) {
    const reason = oneLine(failed.lastError, '原因未记录');
    return {
      mentions,
      gate: 'ready',
      blockReason: null,
      target: failed,
      hint: `${addressed(failed)} 上次回合失败：${reason}。继续发送将尝试唤醒该成员。`,
      confirmation: `已发送至 ${targetText}，正在尝试唤醒 ${addressed(failed)}（上次失败：${reason}）。`,
    };
  }

  if (
    mentions.length === 1 &&
    primary &&
    (primary.state === 'working' || primary.state === 'queued')
  ) {
    return {
      mentions,
      gate: 'queued',
      blockReason: null,
      target: primary,
      hint: `${addressed(primary)} 正在执行本轮任务：消息已入队，将在本轮结束后自动送达。`,
      confirmation: `已发送至 ${addressed(primary)}；消息已入队，将在本轮结束后自动送达。`,
    };
  }

  return {
    mentions,
    gate: 'ready',
    blockReason: null,
    target: primary,
    hint: `发送后将经留言板定向唤醒 ${targetText}。`,
    confirmation: `已发送至 ${targetText}。`,
  };
}
