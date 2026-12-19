import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {
  SWARM_COORDINATOR_NAME,
  SWARM_MAX_BODY_CHARS,
  writeFileAtomically,
  type SwarmBoardMessage,
} from '@agent-mesh/swarm';
import type { SwarmMcpPostInput } from '@agent-mesh/swarm-mcp';
import { errorMessage } from '@agent-mesh/wire';

import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';
import { isExternalSwarm } from './swarm-util.js';

/**
 * Long worker output in swarms an external CLI coordinates. Every character that CLI receives is
 * paid for in its own context, so a worker hands in a short conclusion and the host keeps the full
 * report as a file next to the swarm state, outside the project: read-only members can deliver
 * one too. Swarms of the panel never pass through here.
 */

/** A longer worker post is stored in full and reaches the coordinator as an excerpt. */
export const CONCLUSION_MAX_CHARS = 1_500;
export const EXCERPT_CHARS = 1_000;
/** Cap on any message an external coordinator receives: a conclusion plus host gate evidence. */
export const DELIVERED_BODY_MAX_CHARS = 2_500;
export const REPORT_MAX_CHARS = 1_000_000;

type Weighed = Pick<SwarmBoardMessage, 'kind' | 'priority'> & { sender?: string | null };

/** Questions, blockers, urgent posts and the user's own directives always arrive word for word. */
function mustArriveWhole(post: Weighed): boolean {
  return post.kind === 'question' || post.kind === 'blocker' || post.priority === 'urgent' ||
    (post.sender === null && post.kind === 'directive');
}

/** Stores the text once; a retried post finds the same file. */
async function saveReport(rt: SwarmRuntime, memberName: string, text: string): Promise<string> {
  const dir = `${rt.filePath.replace(/\.json$/, '')}.reports`;
  const digest = createHash('sha256').update(text).digest('hex').slice(0, 12);
  const file = path.join(dir, `${memberName}-${digest}.md`);
  await fs.mkdir(dir, { recursive: true });
  await writeFileAtomically(file, text);
  return file;
}

/** The pointer comes first, so no later cut can drop it. */
function excerptOf(text: string, file: string): string {
  return `[Excerpt: the first ${EXCERPT_CHARS} of ${text.length} characters. Full text: ${file}]\n\n${text.slice(0, EXCERPT_CHARS)}…`;
}

/**
 * Splits a worker post into what the coordinator reads and what the host stores. Posts another
 * member has to act on (reviews, handoffs between workers) keep their body.
 */
export async function storeReport(rt: SwarmRuntime, memberName: string, input: SwarmMcpPostInput): Promise<SwarmMcpPostInput> {
  if (!isExternalSwarm(rt) || rt.store.getMember(memberName).role !== 'worker') return input;
  const { report, ...post } = input;
  const body = post.body.trim();
  const forCoordinator = !post.review_action &&
    (post.mentions ?? []).every((name) => name === SWARM_COORDINATOR_NAME || name === memberName);
  const tooLong = forCoordinator && body.length > CONCLUSION_MAX_CHARS &&
    !mustArriveWhole({ kind: post.kind as SwarmBoardMessage['kind'], priority: post.priority === 'urgent' ? 'urgent' : 'normal' });
  const parts = [...(tooLong ? [body] : []), ...(report?.trim() ? [report.trim()] : [])];
  if (parts.length === 0) return post;
  const full = parts.join('\n\n---\n\n');
  if (full.length > REPORT_MAX_CHARS) {
    throw new Error(`The report has ${full.length} characters (limit ${REPORT_MAX_CHARS}). Shorten it and post again.`);
  }
  const file = await saveReport(rt, memberName, full);
  return {
    ...post,
    body: tooLong ? excerptOf(full, file) : `[Full report: ${file} (${full.length} characters)]\n\n${body}`,
  };
}

/** The final reply of a worker that did not post, ready for a relay; null keeps the board's own cap. */
export async function storeFinalReply(host: SwarmHost, rt: SwarmRuntime, memberName: string, reply: string): Promise<string | null> {
  if (!isExternalSwarm(rt) || reply.length <= CONCLUSION_MAX_CHARS) return null;
  try {
    return excerptOf(reply, await saveReport(rt, memberName, reply));
  } catch (error) {
    host.emitWarning(rt.id, `Could not store the full reply of "${memberName}": ${errorMessage(error)}`);
    return null;
  }
}

/** What an external coordinator sees of a long post: the board keeps the whole text. */
export function cappedBody(message: SwarmBoardMessage, limit: number = DELIVERED_BODY_MAX_CHARS): string {
  if (message.body.length <= limit || mustArriveWhole(message)) return message.body;
  const { seq, body } = message;
  return `${body.slice(0, limit)}…\n\n[Cut at ${limit} of ${body.length} characters. Full text: swarm_read_board from_seq=${seq} to_seq=${seq}]`;
}

/**
 * A worker's turn failed and no batch will report it. The coordinator is a CLI that only learns
 * what is delivered to it, so the host posts the failure in the worker's place.
 */
export async function postExternalFailure(host: SwarmHost, rt: SwarmRuntime, memberName: string, error: string) {
  if (rt.closing || host.isDisposed() || !owesDelivery(rt, memberName)) return null;
  try {
    return await rt.store.post({
      caller: null,
      kind: 'blocker',
      body: `Host notice: the turn of @${memberName} failed and it stopped working: ${error}`.slice(0, SWARM_MAX_BODY_CHARS),
      mentions: [SWARM_COORDINATOR_NAME],
    });
  } catch (cause) {
    host.emitWarning(rt.id, `Could not report the failed turn of "${memberName}": ${errorMessage(cause)}`);
    return null;
  }
}

/** Whether a worker that ends its turn silently would leave its external coordinator with nothing. */
export function owesDelivery(rt: SwarmRuntime, memberName: string): boolean {
  const member = rt.store.findMember(memberName);
  return isExternalSwarm(rt) && member?.role === 'worker' && member.state !== 'killed' &&
    !rt.store.readJoinGroups().some((group) => group.pendingMembers.includes(memberName));
}
