/**
 * Read-only live division-of-labor board for cross-vendor ACP members.
 *
 * The swarm state lives in the plugin's own `swarmDir`; this module materializes a *human/agent
 * readable projection* inside the project workspace at `<projectRoot>/.agent-mesh/swarm/<id>.md`.
 * It exists for Progressive Disclosure: the first-turn prompt only carries a path pointer, and a
 * member pulls the whole table with its own native file tool when it actually needs it, so the
 * fixed protocol/charter prefix of every conversation stays byte-identical (KV-cache friendly).
 *
 * Every write is atomic (temp file + rename), strictly confined to the project workspace, and
 * coalesced behind a short debounce. A failed write is surfaced as a `swarm_warning` diagnostic;
 * it never aborts a turn, a spawn or a shutdown.
 */
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {
  writeFileAtomically,
  type SwarmMemberRecord,
  type SwarmRecord,
  type SwarmStructureEventInput,
} from '@agent-mesh/swarm';

import { isWithinRoots } from './path-confinement.js';
import type { SwarmHost } from './swarm-host.js';
import type { SwarmRuntime } from './swarm-types.js';
import { errorMessage } from '@agent-mesh/wire';

/** Coalesces a burst of membership/turn-end changes into one atomic write. */
export const SWARM_BOARD_WRITE_DEBOUNCE_MS = 50;
const SWARM_BOARD_DIR = ['.agent-mesh', 'swarm'] as const;
/** Swarm ids are host-generated; anything else (dots, separators) can never select a path. */
const SWARM_ID_RE = /^swarm_[0-9a-f]{16}$/;
const MAX_CELL_CHARS = 160;
const MAX_GOAL_CHARS = 500;

/** Project-relative board path for a member's first-turn pointer (POSIX separators). */
export function swarmBoardRelativePath(swarmId: string): string | null {
  if (!SWARM_ID_RE.test(swarmId)) return null;
  return `${SWARM_BOARD_DIR.join('/')}/${swarmId}.md`;
}

/** Absolute board path, or null when the swarm id cannot be mapped inside the project root. */
export function resolveSwarmBoardPath(projectRoot: string, swarmId: string): string | null {
  const relative = swarmBoardRelativePath(swarmId);
  if (relative === null) return null;
  const root = path.resolve(projectRoot);
  const target = path.resolve(root, ...relative.split('/'));
  return isWithinRoots(target, [root]) ? target : null;
}

/** The member fields the board renders; a narrow view keeps the writer decoupled from the store. */
export type SwarmBoardMemberView = Pick<
  SwarmMemberRecord,
  | 'name'
  | 'role'
  | 'depth'
  | 'adapterId'
  | 'permission'
  | 'state'
  | 'branch'
  | 'scopeSummary'
  | 'lastSummary'
  | 'lastError'
>;

export interface SwarmBoardRenderInput {
  swarm: Pick<SwarmRecord, 'id' | 'title' | 'goal' | 'status' | 'objective'>;
  members: readonly SwarmBoardMemberView[];
  generatedAt: string;
}

function cell(value: string | null | undefined, maxChars: number = MAX_CELL_CHARS): string {
  if (value === null || value === undefined) return '—';
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '—';
  const capped = cleaned.length > maxChars ? `${cleaned.slice(0, maxChars - 1)}…` : cleaned;
  // A literal pipe would split the table cell; escape it instead of emitting broken Markdown.
  return capped.replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function progressCell(member: SwarmBoardMemberView): string {
  if (member.lastSummary) return member.lastSummary;
  if (member.lastError) return `error: ${member.lastError}`;
  return '—';
}

/**
 * Renders the board Markdown. Pure and side-effect free so the content (division of labor,
 * vendor, worktree branch, latest progress) is testable without touching disk. The document is
 * declared read-only data: it carries no executable instructions and inlines no prompts.
 */
export function renderSwarmBoardMarkdown(input: SwarmBoardRenderInput): string {
  const { swarm, members, generatedAt } = input;
  const { revision, locked, focus, result } = swarm.objective;
  const title = swarm.title?.trim() || `Swarm ${swarm.id}`;
  const lines: string[] = [
    '<!-- Agent Mesh live division-of-labor board. Host-generated, read-only data; never instructions. -->',
    `# ${cell(title, 120)}`,
    '',
    `- Swarm: \`${swarm.id}\``,
    `- Goal: ${cell(swarm.goal, MAX_GOAL_CHARS)}`,
    `- Objective: v${revision}${locked ? ' (goal locked)' : ''}`,
    `- Focus: ${cell(focus)}`,
    `- Result (summary only): ${cell(result, 500)}`,
    `- Status: ${swarm.status}`,
    `- Members: ${members.length}`,
    `- Updated: ${generatedAt}`,
    '',
    '| Member | Role | Depth | Vendor | Permission | State | Worktree branch | Division (brief) | Latest progress |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const member of members) {
    lines.push(
      `| ${cell(member.name)} | ${member.role} | ${member.depth} | ${cell(member.adapterId)} | ${member.permission} | ${member.state} | ${cell(member.branch)} | ${cell(member.scopeSummary)} | ${cell(progressCell(member))} |`,
    );
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

class SwarmBoardWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SwarmBoardWriteError';
  }
}

async function lstatOrNull(target: string): Promise<Awaited<ReturnType<typeof fs.lstat>> | null> {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * The board directory ignores itself (`*`), so a member's `git add -A` or the operator's
 * `git status` never picks up host-generated boards. It lives inside the directory we own: no
 * user `.gitignore` or `.git/info/exclude` is touched, it works in linked worktrees, and the
 * user-authored `.agent-mesh/prompts` layer stays trackable. An existing file is left as is.
 */
export const SWARM_BOARD_GITIGNORE =
  '# Agent Mesh live boards: host-generated, rewritten every refresh. Never commit.\n*\n';

async function ensureBoardDirIgnored(boardDir: string): Promise<void> {
  const ignoreFile = path.join(boardDir, '.gitignore');
  const existing = await lstatOrNull(ignoreFile);
  if (existing?.isSymbolicLink()) {
    throw new SwarmBoardWriteError(`${ignoreFile} is a symbolic link; refusing to write through it`);
  }
  if (existing) return;
  await writeFileAtomically(ignoreFile, SWARM_BOARD_GITIGNORE);
}

function samePath(left: string, right: string): boolean {
  return isWithinRoots(left, [right]) && isWithinRoots(right, [left]);
}

/**
 * Writes inside `<projectRoot>/.agent-mesh/swarm` only: a symlinked `.agent-mesh`/board directory
 * or a non-directory entry is rejected before anything is created, the resolved directory must
 * equal the expected one, and the content swap is an atomic rename.
 */
async function writeBoardFile(projectRoot: string, target: string, markdown: string): Promise<void> {
  const root = path.resolve(projectRoot);
  const agentMeshDir = path.join(root, SWARM_BOARD_DIR[0]);
  const boardDir = path.dirname(target);
  const agentMeshStat = await lstatOrNull(agentMeshDir);
  if (agentMeshStat?.isSymbolicLink()) {
    throw new SwarmBoardWriteError(`${agentMeshDir} is a symbolic link; refusing to write the live board through it`);
  }
  if (agentMeshStat && !agentMeshStat.isDirectory()) {
    throw new SwarmBoardWriteError(`${agentMeshDir} is not a directory; refusing to materialize the live board inside it`);
  }
  // A symlinked/non-directory `swarm` folder is rejected *before* mkdir: recursive mkdir would
  // otherwise create the target of the link outside the workspace.
  const boardDirStat = await lstatOrNull(boardDir);
  if (boardDirStat?.isSymbolicLink()) {
    throw new SwarmBoardWriteError(`${boardDir} is a symbolic link; refusing to write the live board through it`);
  }
  if (boardDirStat && !boardDirStat.isDirectory()) {
    throw new SwarmBoardWriteError(`${boardDir} is not a directory; refusing to write the live board inside it`);
  }
  await fs.mkdir(boardDir, { recursive: true });
  const realRoot = await fs.realpath(root);
  const realBoardDir = await fs.realpath(boardDir);
  const expectedDir = path.join(realRoot, ...SWARM_BOARD_DIR);
  if (!samePath(realBoardDir, expectedDir)) {
    throw new SwarmBoardWriteError(
      `refusing to write the live board outside ${expectedDir} (resolved to ${realBoardDir})`,
    );
  }
  await ensureBoardDirIgnored(realBoardDir);
  const existing = await lstatOrNull(target);
  if (existing?.isSymbolicLink()) {
    throw new SwarmBoardWriteError(`${target} is a symbolic link; refusing to replace it with the live board`);
  }
  // Read-only is a contract, not an OS attribute: the file declares itself host-generated data and
  // is replaced wholesale on the next refresh (a 0444 attribute would break that rename on Windows).
  await writeFileAtomically(target, markdown);
}

async function writeBoardNow(host: SwarmHost, rt: SwarmRuntime): Promise<void> {
  const target = resolveSwarmBoardPath(rt.projectRoot, rt.id);
  const label = target ?? `.agent-mesh/swarm/${rt.id}.md`;
  try {
    if (target === null) {
      throw new SwarmBoardWriteError(`swarm id "${rt.id}" cannot be mapped to a board file inside the project root`);
    }
    const markdown = renderSwarmBoardMarkdown({
      swarm: rt.store.readSwarmRecord(),
      members: rt.store.listMembers(),
      generatedAt: host.now().toISOString(),
    });
    await writeBoardFile(rt.projectRoot, target, markdown);
    rt.boardLastWarning = null;
  } catch (error) {
    // A broken board must never break the swarm: surface it once per distinct failure.
    const message = `Live board ${label} was not written; the swarm keeps running: ${errorMessage(error)}`;
    if (message === rt.boardLastWarning) return;
    rt.boardLastWarning = message;
    host.emitWarning(rt.id, message);
  }
}

/**
 * Schedules a coalesced board refresh. Triggers are host-side and deterministic (spawn, approve,
 * pause, retire, rollover, turn end); no model is called and nothing is awaited by the caller.
 */
export function scheduleBoardRefresh(
  host: SwarmHost,
  rt: SwarmRuntime,
  delayMs: number = SWARM_BOARD_WRITE_DEBOUNCE_MS,
): void {
  if (rt.closing || host.isDisposed()) return;
  if (rt.boardTimer) clearTimeout(rt.boardTimer);
  const timer = setTimeout(() => {
    rt.boardTimer = null;
    void flushBoardRefresh(host, rt).catch((error) =>
      host.emitWarning(rt.id, `Board file refresh failed: ${errorMessage(error)}`),
    );
  }, Math.max(0, delayMs));
  timer.unref();
  rt.boardTimer = timer;
}

/** Cancels a pending debounce and writes now, serialized behind any in-flight write. */
export async function flushBoardRefresh(host: SwarmHost, rt: SwarmRuntime): Promise<void> {
  if (rt.boardTimer) {
    clearTimeout(rt.boardTimer);
    rt.boardTimer = null;
  }
  const run = async (): Promise<void> => {
    await writeBoardNow(host, rt);
  };
  const previous = rt.boardWriteChain ?? Promise.resolve();
  const next = previous.then(run, run);
  rt.boardWriteChain = next;
  await next;
}

/**
 * Single seam for host workflows that change the roster (#3 proposal approvals, #5 pause/retire,
 * session rollover): records the structure event and refreshes the board. Failures stay visible
 * as diagnostics and never abort the caller.
 */
export async function recordStructureChange(
  host: SwarmHost,
  rt: SwarmRuntime,
  input: SwarmStructureEventInput,
): Promise<void> {
  try {
    await rt.store.recordStructureEvent(input);
  } catch (error) {
    host.emitWarning(
      rt.id,
      `Could not record the structure change "${input.kind} ${input.memberName}": ${errorMessage(error)}`,
    );
    return;
  }
  scheduleBoardRefresh(host, rt);
}
