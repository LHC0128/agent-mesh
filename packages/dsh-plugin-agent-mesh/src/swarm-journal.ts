import * as fs from 'node:fs/promises';
import path from 'node:path';
import type { AcpPromptTurnResult, AcpTurnEvent } from '@agent-mesh/acp-core';
import { SwarmError, SWARM_COORDINATOR_NAME, type SwarmMemberRecord, type SwarmPostResult } from '@agent-mesh/swarm';
import { SWARM_MCP_TOOLS } from '@agent-mesh/swarm-mcp';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';
import { assertRecoveredSwarmId } from './swarm-recovery.js';
import { cleanHistoryText, publicArchiveEvents, readSessionArchive, sessionArchivePath, toolSummary } from './swarm-history.js';
import { errorMessage } from '@agent-mesh/wire';

interface JournalItem {
  role: 'user' | 'assistant' | 'tool';
  text: string;
  timestamp: string;
}

export interface JournalPage {
  items: JournalItem[];
  nextBefore: string | null;
  partial: boolean;
}

export interface JournalQuery {
  swarmDir: string;
  swarmId: string;
  memberName: string;
  version: number;
  before?: string;
  limit?: number;
}

function archiveOptions({ swarmDir, swarmId, memberName, version }: JournalQuery) {
  const stateFilePath = path.join(swarmDir, `${assertRecoveredSwarmId(swarmId)}.json`);
  return { swarmDir, stateFilePath, memberName, version };
}

// Serialise only concurrent writes to the same member/version. No idle handles or timers.
const pending = new Map<string, Promise<void>>();
async function append(host: SwarmHost, rt: SwarmRuntime, member: SwarmMemberRecord, items: JournalItem[]) {
  if (!items.length) return;
  const file = sessionArchivePath(archiveOptions({
    swarmDir: host.swarmDir, swarmId: rt.id, memberName: member.name, version: member.activeVersion ?? 1,
  })) + 'l';
  const write = (pending.get(file) ?? Promise.resolve()).then(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.appendFile(file, items.map(item => JSON.stringify(item) + '\n').join(''), { mode: 0o600 });
  }).catch((error: unknown) => {
    host.emitWarning(rt.id, `保存 @${member.name} 对话失败：${errorMessage(error)}`);
  });
  pending.set(file, write);
  try {
    await write;
  } finally {
    if (pending.get(file) === write) pending.delete(file);
  }
}

// Operator text is captured before slot/protocol injection. A replayed post keeps its original id.
const recentPosts = new WeakMap<SwarmRuntime, Set<string>>();
export async function journalUser(host: SwarmHost, rt: SwarmRuntime, body: string, post: SwarmPostResult) {
  const { message } = post;
  const seen = recentPosts.get(rt) ?? new Set<string>();
  if (seen.has(message.id)) return;
  seen.add(message.id);
  if (seen.size > 256) seen.delete(seen.values().next().value ?? message.id);
  recentPosts.set(rt, seen);
  const targets = new Set(message.mentions.length ? message.mentions : [SWARM_COORDINATOR_NAME]);
  await Promise.all(Array.from(targets, async name => {
    try {
      await append(host, rt, rt.store.getMember(name), [{ role: 'user', text: cleanHistoryText(body), timestamp: message.createdAt }]);
    } catch (error) {
      host.emitWarning(rt.id, `保存用户对话失败：${errorMessage(error)}`);
    }
  }));
}

const REFUSAL_MAX_CHARS = 300;
type RefusalSink = (tool: string, reason: string) => void;
const openTurns = new WeakMap<SwarmRuntime, Map<string, RefusalSink>>();

/**
 * Records why the host refused a swarm_* call of a running turn. These are the host's own words, so
 * unlike the output of any other tool they may be kept, redacted and cut.
 */
export function journalRefusedCall(rt: SwarmRuntime | undefined, memberName: string, tool: string, reason: string): void {
  if (rt) openTurns.get(rt)?.get(memberName)?.(tool, reason);
}

// Keep the original turn version even if the member is retired during teardown.
// Never retain the assembled ACP prompt, tool payloads, tool titles, thoughts or notices.
export function turnJournal(host: SwarmHost, rt: SwarmRuntime, member: SwarmMemberRecord) {
  const items: JournalItem[] = [];
  const tools = new Map<string, { item: JournalItem; kind?: string }>();
  let text = '';
  const flush = () => {
    if (text.trim()) items.push({ role: 'assistant', text: cleanHistoryText(text), timestamp: host.timestamp() });
    text = '';
  };
  const update = (id: string, kind?: string, status?: string) => {
    const previous = tools.get(id);
    if (previous) {
      previous.kind ??= kind;
      if (status) previous.item.text = toolSummary(previous.kind, status);
      return;
    }
    flush();
    const item: JournalItem = { role: 'tool', text: toolSummary(kind, status), timestamp: host.timestamp() };
    items.push(item);
    tools.set(id, { item, kind });
  };
  const refused: RefusalSink = (tool, reason) => {
    flush();
    const why = cleanHistoryText(reason).replace(/\s+/g, ' ').trim().slice(0, REFUSAL_MAX_CHARS);
    // The name comes from the agent: only one the host serves is written down.
    const name = SWARM_MCP_TOOLS.some((known) => known.name === tool) ? tool : 'swarm tool';
    items.push({ role: 'tool', text: `${name} · failed · ${why}`, timestamp: host.timestamp() });
  };
  const turns = openTurns.get(rt) ?? new Map<string, RefusalSink>();
  openTurns.set(rt, turns.set(member.name, refused));
  return {
    observe(event: AcpTurnEvent) {
      if (event.type === 'text_delta') text += event.text;
      if (event.type === 'tool_call') update(event.toolCallId, event.kind, event.status);
      if (event.type === 'tool_update') update(event.toolCallId, undefined, event.status);
    },
    async finish(turn?: AcpPromptTurnResult) {
      if (turns.get(member.name) === refused) turns.delete(member.name);
      try {
        for (const call of turn?.toolCalls ?? []) update(call.toolCallId, call.kind, call.status);
        flush();
        if (turn?.text && !items.some(item => item.role === 'assistant')) {
          items.push({ role: 'assistant', text: cleanHistoryText(turn.text), timestamp: host.timestamp() });
        }
        await append(host, rt, member, items);
      } catch (error) {
        host.emitWarning(rt.id, `保存协同回合失败：${errorMessage(error)}`);
      }
    },
  };
}

function parseLine(line: Buffer): JournalItem | null {
  try {
    const value: unknown = JSON.parse(line.toString('utf8'));
    if (!value || typeof value !== 'object' || !('role' in value) || !('text' in value) || !('timestamp' in value)) return null;
    const { role, text, timestamp } = value;
    if (role !== 'user' && role !== 'assistant' && role !== 'tool') return null;
    if (typeof text !== 'string' || typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp))) return null;
    return { role, text: cleanHistoryText(text), timestamp };
  } catch {
    return null; // Torn tail or corrupt line: signal partial and continue into older records.
  }
}

// Backwards by byte, not character: multibyte text can straddle a chunk, never a newline.
async function pageFromTail(handle: fs.FileHandle, end: number, limit: number): Promise<JournalPage> {
  const items: JournalItem[] = [];
  let partial = false;
  let start = end;
  let cursor = end;
  let fragments: Buffer[] = [];
  while (start > 0) {
    const size = Math.min(start, 16 * 1024);
    start -= size;
    const chunk = Buffer.alloc(size);
    const { bytesRead } = await handle.read(chunk, 0, size, start);
    if (bytesRead !== size) throw new SwarmError('STATE_CONFLICT', 'Transcript changed during read.');
    let right = size;
    while (right > 0) {
      const newline = chunk.lastIndexOf(10, right - 1);
      const left = newline + 1;
      if (right > left) fragments.push(chunk.subarray(left, right));
      if (newline < 0 && start > 0) break;
      if (fragments.length) {
        const item = parseLine(Buffer.concat(fragments.reverse()));
        fragments = [];
        if (!item) partial = true;
        else if (items.length === limit) return { items: items.reverse(), nextBefore: String(cursor), partial };
        else {
          items.push(item);
          cursor = start + left;
        }
      }
      right = newline;
    }
  }
  return { items: items.reverse(), nextBefore: null, partial };
}

export async function readJournal(query: JournalQuery): Promise<JournalPage> {
  const options = archiveOptions(query);
  const file = sessionArchivePath(options) + 'l';
  const limit = query.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new SwarmError('INVALID_REQUEST', 'Transcript limit must be between 1 and 200.');
  }
  const before = query.before === undefined ? undefined : Number(query.before);
  if (query.before !== undefined && (!/^[1-9][0-9]*$/.test(query.before) || !Number.isSafeInteger(before))) {
    throw new SwarmError('INVALID_REQUEST', 'Invalid transcript cursor.');
  }
  let handle: fs.FileHandle;
  try {
    handle = await fs.open(file, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    // Pre-journal versions captured recentEvents only. Never claim a complete transcript.
    const archive = await readSessionArchive(options);
    const items: JournalItem[] = [];
    if (archive) {
      const timestamp = archive.createdAt;
      for (const event of publicArchiveEvents(archive.events, archive.sessionId)) {
        if (event.type === 'text_delta') items.push({ role: 'assistant', text: event.text, timestamp });
        if (event.type === 'tool_call') items.push({ role: 'tool', text: event.title, timestamp });
      }
    }
    const end = Math.min(before ?? items.length, items.length);
    const start = Math.max(0, end - limit);
    return { items: items.slice(start, end), nextBefore: start ? String(start) : null, partial: true };
  }
  try {
    const { size } = await handle.stat();
    const end = before ?? size;
    if (before !== undefined) {
      const marker = Buffer.alloc(1);
      if (end > size || !(await handle.read(marker, 0, 1, end - 1)).bytesRead || marker[0] !== 10) {
        throw new SwarmError('INVALID_REQUEST', 'Invalid transcript cursor.');
      }
    }
    return await pageFromTail(handle, end, limit);
  } finally {
    await handle.close();
  }
}
