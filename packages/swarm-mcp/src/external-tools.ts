/**
 * Tool surface for an external coordinator: a CLI outside Agent Mesh (Claude Code, Codex,
 * Antigravity…) that drives a swarm through MCP instead of being an ACP session of the mesh.
 *
 * The board semantics are the same as for a mesh coordinator. Only the wake path differs: the
 * mesh cannot prompt an external CLI, so replies are queued and collected with `swarm_wait`
 * (a bounded long poll) instead of "end your turn and get woken".
 */

export interface SwarmMcpWaitInput {
  /** Seconds to hold the call open when nothing is queued yet (clamped to 1..50). */
  timeout_seconds?: number;
}

/** Upper bound of one `swarm_wait` hold: below the 60s tool timeout common MCP clients use. */
export const SWARM_WAIT_MAX_SECONDS = 50;
export const SWARM_WAIT_DEFAULT_SECONDS = 45;

export const WAIT_TOOL_NAME = 'swarm_wait';

export const WAIT_TOOL_DESCRIPTION =
  'Collect replies addressed to you (results, questions, blockers, finished batches). Returns at once when something is queued, else holds up to timeout_seconds. ' +
  'status: "delivered" carries messages (outcome "failed" = that worker could not do its task); "timeout" = still working; "idle" = nothing is running, so nothing will arrive until you post or spawn. ' +
  'Long tasks: run waitCommand in a background shell instead of calling this repeatedly. blockedOnApproval: tell the user to approve in the Agent Mesh panel. silent: those workers sent nothing for that long; a long command or a hang.';

export const WAIT_TOOL_SCHEMA = {
  type: 'object' as const,
  properties: {
    timeout_seconds: {
      type: 'integer',
      minimum: 1,
      maximum: SWARM_WAIT_MAX_SECONDS,
      description: `Default ${SWARM_WAIT_DEFAULT_SECONDS}.`,
    },
  },
  additionalProperties: false as const,
};

/**
 * Texts that replace the mesh-coordinator wording for the external view. The mesh wording says
 * "end your turn, you will be woken": an external CLI that ends its turn is simply done. It also
 * pays for these texts in every session, so each rule is stated once. `omit` drops fields that only
 * a worker can use.
 */
export interface ExternalToolView {
  description?: string;
  params?: Readonly<Record<string, string>>;
  omit?: readonly string[];
}

export const EXTERNAL_TOOL_VIEWS: Readonly<Record<string, ExternalToolView>> = Object.freeze({
  swarm_post: {
    description:
      'Post to the swarm board. Mention member names to give them work; they run asynchronously and keep their own conversation. Collect replies with swarm_wait.',
    params: {
      body: 'Max 16000 characters.',
      mentions: 'Members to wake; "all" for everyone.',
      wake: '"each" (default): deliver every reply by itself. "all": one delivery after all "all" dispatches since your last swarm_wait settled. Questions, blockers and urgent posts never wait.',
    },
  },
  swarm_spawn: {
    description:
      'Start a sub-agent (another CLI) on a brief. The first call creates your swarm in your working directory. ' +
      'Adapters, your permission ceiling and the worker quota: swarm_status.',
    params: {
      name: 'Lowercase, e.g. "frontend".',
      brief: 'The whole assignment; the agent knows nothing else. Max 16000 characters.',
      standby: 'Role-only brief: start without running; post the task later.',
      adapter_id: 'An id from swarm_status.',
      permission: 'read_only can only read and search: edits and most shell commands (rg, git, tests) are refused and may end its turn. workspace_full when the task needs them.',
      workspace_mode: 'Omit normally. "worktree" (default for workspace_full in a Git project): its own checkout of the last commit; it delivers a commit that you check and merge. "inherit" (read_only always): your directory with uncommitted files, shared with everyone.',
      base_ref: 'Commit or branch its worktree starts at, e.g. one to review.',
      model: 'Omit for the default; values: swarm_status adapter_id=...',
      wake: 'As in swarm_post, but "all" is the default.',
    },
  },
  swarm_read_board: {
    description: 'Read board history by sequence, sender or mention. Long messages are cut in a range; from_seq=to_seq returns one whole.',
  },
  swarm_update_goal: {
    description: 'Optional: record a goal (with reason), current focus or final result for the panel. Every worker sees them as background, so never put one worker\'s task here. null clears focus or result. Revision from swarm_status.',
  },
  swarm_retire: {
    description: 'Stop a worker and free its slot; its worktree stays. swarm_restart brings it back.',
    params: {
      remove_worktree: 'Also delete worktree and branch. Refused if work would be lost.',
    },
  },
  swarm_restart: {
    description: 'Restart a retired worker in its worktree. The result says whether it kept its conversation. Then give it work with swarm_post.',
  },
});

export const STATUS_TOOL_NAME = 'swarm_status';

export const STATUS_TOOL_DESCRIPTION =
  'Your swarm and its members. Without a swarm: the adapters you can spawn, your permission ceiling and earlier swarms of this project to resume.';

export const STATUS_TOOL_SCHEMA = {
  type: 'object' as const,
  properties: {
    adapter_id: { type: 'string', pattern: '\\S', description: 'Only this adapter: its models, reasoning efforts and defaults.' },
  },
  additionalProperties: false as const,
};

export const RESUME_TOOL_NAME = 'swarm_resume';

export const RESUME_TOOL_DESCRIPTION =
  'Reconnect to an earlier swarm of this project (ids from swarm_status), e.g. after a restart. Starts no agent; swarm_post then continues a member\'s own conversation, and its result says so if only a new context was possible. ' +
  'Uncollected replies come with the next swarm_wait; maybeSeen marks possible repeats (compare seq).';

export const RESUME_TOOL_SCHEMA = {
  type: 'object' as const,
  properties: { swarm_id: { type: 'string', pattern: '^swarm_[0-9a-f]{16}$' } },
  required: ['swarm_id'] as const,
  additionalProperties: false as const,
};

export function parseWaitInput(args: Record<string, unknown>): SwarmMcpWaitInput {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('swarm_wait arguments must be an object.');
  }
  for (const key of Object.keys(args)) {
    if (key !== 'timeout_seconds') throw new Error(`Unexpected swarm_wait field "${key}".`);
  }
  const raw = args.timeout_seconds;
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error('"timeout_seconds" must be a number.');
  }
  return { timeout_seconds: raw };
}

/** Clamps a requested hold to the supported window, in milliseconds. */
export function waitHoldMs(input: SwarmMcpWaitInput): number {
  const seconds = input.timeout_seconds ?? SWARM_WAIT_DEFAULT_SECONDS;
  return Math.round(Math.min(SWARM_WAIT_MAX_SECONDS, Math.max(1, seconds)) * 1000);
}
