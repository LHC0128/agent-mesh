/**
 * Every `/agent-mesh/api/swarms*` route (plus the attention inbox) as route-table entries:
 * list/create, history, recovered crash boards and the per-swarm detail/send/refill/shutdown plus
 * member rollover/retire slices. web-router.ts owns dispatch, the cross-site defense and the
 * error -> HTTP status mapping; this module owns only the request shape of these routes.
 */
import type {
  SwarmAutonomyMode,
  SwarmLoopPolicyPatch,
  SwarmPostKind,
  SwarmProposalUpdateInput,
} from '@agent-mesh/swarm';
import { parseSwarmGoalUpdate, SwarmError } from '@agent-mesh/swarm';
import { MAX_HANDOFF_PROMPT_CHARS } from './handoff.js';
import type { SwarmService, SwarmStartInput } from './swarm-service.js';
import { assertRecoveredSwarmId } from './swarm-recovery.js';
import {
  HttpError,
  optionalString,
  optionalPositiveInt,
  parseSwarmSlots,
  readJsonBody,
  requiredString,
  sendJson,
  stringList,
  verifyCommandList,
} from './web-http.js';
import type { ApiRoute } from './web-router.js';

function pageInt(params: URLSearchParams, key: string, fallback: number, min = 1): number {
  const raw = params.get(key);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min) {
    throw new HttpError(400, `Invalid ${key}.`);
  }
  return value;
}

const AUTONOMY_HINT = 'autonomous, supervised, manual_step';

/** Enum gate: an unknown/malformed autonomy value is a 400, never a silent default. */
function readAutonomyMode(
  body: Record<string, unknown>,
  key: string,
): SwarmAutonomyMode | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (value === 'autonomous' || value === 'supervised' || value === 'manual_step') return value;
  throw new HttpError(400, `Field '${key}' must be one of ${AUTONOMY_HINT}.`);
}

/** Batch names are validated as a list of non-empty strings; an empty list is fail-closed. */
function readMemberNameList(body: Record<string, unknown>): string[] | undefined {
  const value = body.names;
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new HttpError(400, "Field 'names' must be an array of member names.");
  }
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new HttpError(400, "Field 'names' must contain only non-empty strings.");
    }
    names.push(item.trim());
  }
  if (names.length === 0) {
    throw new HttpError(400, "Field 'names' must not be an empty list.");
  }
  return names;
}

const PROPOSAL_PATCH_FIELDS = [
  'brief',
  'adapterId',
  'model',
  'reasoningEffort',
  'permission',
  'workspaceMode',
] as const;

/** Proposal-route rejections carry the machine code the panel shows next to the ghost card. */
function proposalInvalid(message: string): never {
  throw new SwarmError('INVALID_REQUEST', message);
}

function proposalString(value: unknown, key: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    proposalInvalid(`Field '${key}' must be a non-empty string.`);
  }
  return value;
}

function proposalNullableString(value: unknown, key: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim()) {
    proposalInvalid(`Field '${key}' must be a non-empty string or null.`);
  }
  return value;
}

/**
 * Strict field whitelist of an operator proposal edit. The member name is immutable, so every
 * unknown key (including 'name') is rejected instead of being silently dropped.
 */
function readProposalPatch(body: Record<string, unknown>): SwarmProposalUpdateInput {
  const allowed = new Set<string>(PROPOSAL_PATCH_FIELDS);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      proposalInvalid(
        `Field '${key}' is not editable on a proposal (allowed: ${PROPOSAL_PATCH_FIELDS.join(', ')}).`,
      );
    }
  }
  const patch: SwarmProposalUpdateInput = {};
  if ('brief' in body) patch.brief = proposalString(body.brief, 'brief');
  if ('adapterId' in body) patch.adapterId = proposalString(body.adapterId, 'adapterId');
  if ('model' in body) patch.model = proposalNullableString(body.model, 'model');
  if ('reasoningEffort' in body) {
    patch.reasoningEffort = proposalNullableString(body.reasoningEffort, 'reasoningEffort');
  }
  if ('permission' in body) {
    if (body.permission !== 'read_only' && body.permission !== 'workspace_full') {
      proposalInvalid("Field 'permission' must be read_only or workspace_full.");
    }
    patch.permission = body.permission;
  }
  if ('workspaceMode' in body) {
    if (body.workspaceMode !== 'inherit' && body.workspaceMode !== 'worktree') {
      proposalInvalid("Field 'workspaceMode' must be inherit or worktree.");
    }
    patch.workspaceMode = body.workspaceMode;
  }
  if (Object.keys(patch).length === 0) {
    proposalInvalid('A proposal patch requires at least one editable field.');
  }
  return patch;
}

/** Every swarm route needs the swarm service; a host without it answers 503, never 404. */
function requireSwarm(swarmService: SwarmService | undefined): SwarmService {
  if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
  return swarmService;
}

/** Shape check only: the store owns field names and ranges and rejects anything it does not know. */
function parseLoopPolicyPatch(body: Record<string, unknown>): SwarmLoopPolicyPatch {
  const patch: Record<string, number | null> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value !== null && typeof value !== 'number') {
      throw new HttpError(400, `Loop policy field '${key}' must be a number or null.`);
    }
    patch[key] = value;
  }
  return patch;
}

function parseSwarmStart(body: Record<string, unknown>): SwarmStartInput {
  const permissionCeiling =
    body.permissionCeiling === 'read_only' || body.permissionCeiling === 'workspace_full'
      ? body.permissionCeiling
      : undefined;
  const verifyTimeoutMs =
    typeof body.verifyTimeoutMs === 'number' &&
    Number.isFinite(body.verifyTimeoutMs) &&
    body.verifyTimeoutMs > 0
      ? body.verifyTimeoutMs
      : undefined;
  const loopPolicyRaw =
    body.loopPolicy && typeof body.loopPolicy === 'object' && !Array.isArray(body.loopPolicy)
      ? (body.loopPolicy as Record<string, unknown>)
      : undefined;
  const posIntOpt = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) && value >= 1
      ? Math.floor(value)
      : undefined;
  const loopPolicy = loopPolicyRaw
    ? {
        ...(posIntOpt(loopPolicyRaw.textOnlySoftWarnHops) !== undefined
          ? { textOnlySoftWarnHops: posIntOpt(loopPolicyRaw.textOnlySoftWarnHops) }
          : {}),
        ...(posIntOpt(loopPolicyRaw.textOnlyHardPauseHops) !== undefined
          ? { textOnlyHardPauseHops: posIntOpt(loopPolicyRaw.textOnlyHardPauseHops) }
          : {}),
        // 0 is the explicit "no pair cap" opt-in.
        ...(loopPolicyRaw.pairHardCap === 0
          ? { pairHardCap: 0 }
          : posIntOpt(loopPolicyRaw.pairHardCap) !== undefined
            ? { pairHardCap: posIntOpt(loopPolicyRaw.pairHardCap) }
            : {}),
        ...(posIntOpt(loopPolicyRaw.maxReviewRoundsPerPair) !== undefined
          ? { maxReviewRoundsPerPair: posIntOpt(loopPolicyRaw.maxReviewRoundsPerPair) }
          : {}),
      }
    : undefined;
  const coordinatorSessionId = optionalString(body, 'coordinatorSessionId');
  const coordinatorAdapterId = optionalString(body, 'coordinatorAdapterId');
  if (!coordinatorSessionId && !coordinatorAdapterId) {
    throw new HttpError(
      400,
      "Missing required string field 'coordinatorSessionId' or 'coordinatorAdapterId'.",
    );
  }
  const coordinatorPermissionPolicy =
    body.coordinatorPermissionPolicy === 'auto_allow' ||
    body.coordinatorPermissionPolicy === 'read_only' ||
    body.coordinatorPermissionPolicy === 'deny_all' ||
    body.coordinatorPermissionPolicy === 'ask_user'
      ? body.coordinatorPermissionPolicy
      : undefined;
  let coordinatorHandoff: string | undefined;
  if (body.coordinatorHandoff !== undefined) {
    if (typeof body.coordinatorHandoff !== 'string' || !body.coordinatorHandoff.trim()) {
      throw new HttpError(400, "Field 'coordinatorHandoff' must be a non-empty string.");
    }
    if (body.coordinatorHandoff.length > MAX_HANDOFF_PROMPT_CHARS) {
      throw new HttpError(
        400,
        `Field 'coordinatorHandoff' exceeds ${MAX_HANDOFF_PROMPT_CHARS} characters.`,
      );
    }
    coordinatorHandoff = body.coordinatorHandoff.trim();
  }
  const slots = parseSwarmSlots(body.slots);
  const autonomyMode = readAutonomyMode(body, 'autonomyMode');
  const maxActiveWorkers = optionalPositiveInt(body, 'maxActiveWorkers');
  return {
    conversationId: optionalString(body, 'conversationId'),
    ...(coordinatorSessionId ? { coordinatorSessionId } : {}),
    ...(coordinatorAdapterId ? { coordinatorAdapterId } : {}),
    ...(optionalString(body, 'cwd') ? { cwd: optionalString(body, 'cwd') } : {}),
    ...(optionalString(body, 'coordinatorModelId')
      ? { coordinatorModelId: optionalString(body, 'coordinatorModelId') }
      : {}),
    ...(optionalString(body, 'coordinatorReasoningEffort')
      ? { coordinatorReasoningEffort: optionalString(body, 'coordinatorReasoningEffort') }
      : {}),
    ...(optionalString(body, 'coordinatorModeId')
      ? { coordinatorModeId: optionalString(body, 'coordinatorModeId') }
      : {}),
    ...(coordinatorPermissionPolicy ? { coordinatorPermissionPolicy } : {}),
    ...(coordinatorHandoff ? { coordinatorHandoff } : {}),
    goal: requiredString(body, 'goal'),
    ...(optionalString(body, 'charter') ? { charter: optionalString(body, 'charter') } : {}),
    ...(optionalString(body, 'title') ? { title: optionalString(body, 'title') } : {}),
    ...(stringList(body.allowedAdapters) ? { allowedAdapters: stringList(body.allowedAdapters) } : {}),
    ...(slots ? { slots } : {}),
    ...(maxActiveWorkers !== undefined ? { maxActiveWorkers } : {}),
    ...(autonomyMode ? { autonomyMode } : {}),
    ...(permissionCeiling ? { permissionCeiling } : {}),
    ...(verifyCommandList(body.verifyCommands)
      ? { verifyCommands: verifyCommandList(body.verifyCommands) }
      : {}),
    ...(verifyTimeoutMs !== undefined ? { verifyTimeoutMs } : {}),
    ...(loopPolicy && Object.keys(loopPolicy).length > 0 ? { loopPolicy } : {}),
  };
}

const SWARM = '/agent-mesh/api/swarms';
/** Pattern for `/agent-mesh/api/swarms/:id<suffix>`; the swarm id is params[0]. */
const swarmPath = (suffix: string): RegExp => new RegExp(`^${SWARM}/([^/]+)${suffix}$`);
/** Pattern for `/agent-mesh/api/swarms/:id/members/:name<suffix>`; params are [swarmId, memberName]. */
const memberPath = (suffix: string): RegExp => swarmPath(`/members/([^/]+)${suffix}`);

/**
 * The swarm slice of the route table. Order matters where paths overlap: `/swarms/history` and the
 * `/swarms/recovered/...` routes precede the `/swarms/:id...` patterns that would also match them.
 */
export function buildSwarmRoutes(swarmService: SwarmService | undefined): ApiRoute[] {
  const swarm = (): SwarmService => requireSwarm(swarmService);
  return [
    {
      // Unified attention inbox: one pure projection of permissions, proposals, open blockers and
      // passed-gate deliverables. Optional `swarmId` narrows it to one swarm.
      method: 'GET',
      path: '/agent-mesh/api/inbox',
      handler: ({ res, url }) => {
        const swarmId = (url.searchParams.get('swarmId') ?? '').trim();
        sendJson(res, 200, swarm().inbox(swarmId || undefined));
      },
    },
    {
      // Detail is inlined so a client renders every swarm with one request instead of N+1.
      // Recovered swarms are read-only crash forensics: display only, never auto-resumed.
      method: 'GET',
      path: SWARM,
      handler: async ({ res }) => {
        sendJson(res, 200, {
          swarms: swarm().listDetails(),
          recovered: await swarm().listRecoveredSwarms(),
        });
      },
    },
    {
      method: 'POST',
      path: SWARM,
      handler: async ({ req, res }) => {
        const service = swarm();
        sendJson(res, 201, await service.start(parseSwarmStart(await readJsonBody(req))));
      },
    },
    {
      method: 'GET',
      path: `${SWARM}/history`,
      handler: async ({ res, url: { searchParams: params } }) => {
        const service = swarm();
        const projectId = params.get('projectId')?.trim();
        const conversationId = params.get('conversationId')?.trim();
        const q = params.get('q')?.trim();
        sendJson(res, 200, await service.catalog.list({
          ...(projectId ? { projectId } : {}),
          ...(conversationId ? { conversationId } : {}),
          ...(q ? { q } : {}),
          offset: pageInt(params, 'offset', 0, 0),
          limit: Math.min(100, pageInt(params, 'limit', 30)),
        }));
      },
    },
    {
      method: 'GET',
      path: swarmPath('/history(/transcript)?'),
      handler: async ({ res, url: { searchParams: params }, params: [rawId, transcript] }) => {
        const service = swarm();
        const swarmId = assertRecoveredSwarmId(rawId);
        const limit = Math.min(100, pageInt(params, 'limit', 50));
        if (transcript) {
          const memberName = params.get('member')?.trim();
          if (!memberName || !params.has('version')) throw new HttpError(400, 'Missing member or version.');
          const before = params.get('before');
          sendJson(res, 200, await service.readTranscript({
            swarmId, memberName, version: pageInt(params, 'version', 1), limit,
            ...(before ? { before } : {}),
          }));
          return;
        }
        sendJson(res, 200, await service.catalog.detail(swarmId, {
          limit, beforeSeq: pageInt(params, 'beforeSeq', Number.MAX_SAFE_INTEGER),
        }));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/hibernate'),
      handler: async ({ res, params: [swarmId] }) => {
        sendJson(res, 200, await swarm().hibernate(swarmId));
      },
    },
    {
      method: 'GET',
      path: new RegExp(`^${SWARM}/recovered/([^/]+)/board$`),
      handler: async ({ res, url, params: [swarmId] }) => {
        const service = swarm();
        const fromSeqRaw = Number(url.searchParams.get('fromSeq'));
        const limitRaw = Number(url.searchParams.get('limit'));
        // Read-only: invalid ids throw SwarmError(INVALID_REQUEST) and map to 400.
        const messages = await service.readRecoveredBoard(swarmId, {
          ...(Number.isFinite(fromSeqRaw) && fromSeqRaw >= 1
            ? { fromSeq: Math.floor(fromSeqRaw) }
            : {}),
          ...(Number.isFinite(limitRaw) && limitRaw >= 1 ? { limit: Math.floor(limitRaw) } : {}),
        });
        sendJson(res, 200, { swarmId, messages });
      },
    },
    {
      // Explicit cold resume: mounts an interrupted state file with zero ACP/zero prompts.
      method: 'POST',
      path: new RegExp(`^${SWARM}/recovered/([^/]+)/resume$`),
      handler: async ({ res, params: [swarmId] }) => {
        sendJson(res, 200, await swarm().resumeRecoveredSwarm(swarmId));
      },
    },
    {
      // Same lazy member start, addressed through the recovered route for clients that only know
      // the interrupted id. After the mount above the swarm is live, so both paths hit one
      // implementation.
      method: 'POST',
      path: new RegExp(`^${SWARM}/recovered/([^/]+)/members/([^/]+)/resume$`),
      handler: async ({ res, params: [swarmId, memberName] }) => {
        sendJson(res, 200, await swarm().resumeColdMember(swarmId, memberName));
      },
    },
    {
      method: 'GET',
      path: swarmPath('/metrics'),
      handler: ({ res, params: [swarmId] }) => sendJson(res, 200, swarm().metrics(swarmId)),
    },
    {
      method: 'GET',
      path: swarmPath('/processes'),
      handler: async ({ res, url, params: [swarmId] }) => {
        const force = url.searchParams.get('refresh') === '1';
        sendJson(res, 200, await swarm().listBackgroundProcesses(swarmId, { force }));
      },
    },
    {
      // An unknown id is a 404 (`Unknown swarm: ...`, see the legacy fallback in web-errors.ts).
      method: 'GET',
      path: swarmPath(''),
      handler: ({ res, params: [swarmId] }) => sendJson(res, 200, swarm().detail(swarmId)),
    },
    {
      method: 'POST',
      path: swarmPath('/goal'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const input = parseSwarmGoalUpdate(await readJsonBody(req));
        sendJson(res, 200, await service.updateGoal(swarmId, input));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/send'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const kind = optionalString(body, 'kind');
        const priority = optionalString(body, 'priority');
        const slots = parseSwarmSlots(body.slots);
        const result = await service.send(swarmId, {
          body: requiredString(body, 'body'),
          ...(body.fromConversation === true ? { fromConversation: true } : {}),
          ...(kind ? { kind: kind as SwarmPostKind } : {}),
          ...(stringList(body.mentions) ? { mentions: stringList(body.mentions) } : {}),
          ...(priority === 'normal' || priority === 'urgent' ? { priority } : {}),
          ...(typeof body.replyToSeq === 'number' ? { replyToSeq: body.replyToSeq } : {}),
          ...(optionalString(body, 'idempotencyKey')
            ? { idempotencyKey: optionalString(body, 'idempotencyKey') }
            : {}),
          ...(slots ? { slots } : {}),
        });
        sendJson(res, 200, {
          seq: result.message.seq,
          plannedWakes: result.plannedWakes,
          skipped: result.skipped,
          warnings: result.warnings,
          breakers: result.breakers,
        });
      },
    },
    {
      method: 'POST',
      path: swarmPath('/refill'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const extra = typeof body.extra === 'number' && Number.isFinite(body.extra) ? body.extra : undefined;
        const snapshot = await service.refill(swarmId, extra);
        sendJson(res, 200, { swarm: snapshot.swarm, budget: snapshot.budget });
      },
    },
    {
      method: 'POST',
      path: swarmPath('/edges/release'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        sendJson(res, 200, await service.releaseEdge(swarmId, requiredString(body, 'pairKey')));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/loop-policy'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        sendJson(res, 200, await service.updateLoopPolicy(swarmId, parseLoopPolicyPatch(await readJsonBody(req))));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/autonomy'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const mode = readAutonomyMode(body, 'mode') ?? readAutonomyMode(body, 'autonomyMode');
        if (!mode) {
          throw new HttpError(400, `Missing required field 'mode' (${AUTONOMY_HINT}).`);
        }
        const updated = await service.setAutonomyMode(swarmId, mode);
        sendJson(res, 200, { swarm: updated, autonomyMode: updated.autonomyMode ?? 'autonomous' });
      },
    },
    {
      // Single-card delete: only a proposed ghost is eligible, and only this member is removed.
      method: 'DELETE',
      path: memberPath('/proposal'),
      handler: async ({ res, params: [swarmId, memberName] }) => {
        sendJson(res, 200, await swarm().discardProposal(swarmId, memberName));
      },
    },
    {
      method: 'PATCH',
      path: memberPath('/proposal'),
      handler: async ({ req, res, params: [swarmId, memberName] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const member = await service.updateProposal(swarmId, memberName, readProposalPatch(body));
        sendJson(res, 200, { member });
      },
    },
    {
      method: 'POST',
      path: swarmPath('/proposals/approve'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const modeRaw = body.mode;
        if (modeRaw !== undefined && modeRaw !== 'start' && modeRaw !== 'waiting') {
          throw new HttpError(400, "Field 'mode' must be 'start' or 'waiting'.");
        }
        const names = readMemberNameList(body);
        sendJson(res, 200, await service.approveProposals(swarmId, {
          ...(names ? { names } : {}),
          mode: modeRaw === 'waiting' ? 'waiting' : 'start',
        }));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/proposals/discard'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const feedbackRaw = body.feedback;
        if (feedbackRaw !== undefined && feedbackRaw !== null && typeof feedbackRaw !== 'string') {
          throw new HttpError(400, "Field 'feedback' must be a string when present.");
        }
        const names = readMemberNameList(body);
        sendJson(res, 200, await service.discardProposals(swarmId, {
          ...(names ? { names } : {}),
          ...(typeof feedbackRaw === 'string' ? { feedback: feedbackRaw } : {}),
        }));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/shutdown'),
      handler: async ({ res, params: [swarmId] }) => {
        sendJson(res, 200, await swarm().shutdown(swarmId));
      },
    },
    {
      method: 'POST',
      path: swarmPath('/members'),
      handler: async ({ req, res, params: [swarmId] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        const permission =
          body.permission === 'read_only' || body.permission === 'workspace_full'
            ? body.permission
            : undefined;
        const workspaceMode =
          body.workspaceMode === 'inherit' || body.workspaceMode === 'worktree'
            ? body.workspaceMode
            : undefined;
        const spawned = await service.spawnMember(swarmId, {
          adapterId: requiredString(body, 'adapterId'),
          brief: requiredString(body, 'brief'),
          ...(optionalString(body, 'name') ? { name: optionalString(body, 'name') } : {}),
          // "+ 子节点" prefills the parent; omitted keeps the historical coordinator parent.
          ...(optionalString(body, 'spawnedBy') ? { spawnedBy: optionalString(body, 'spawnedBy') } : {}),
          ...(optionalString(body, 'model') ? { model: optionalString(body, 'model') } : {}),
          ...(optionalString(body, 'reasoningEffort')
            ? { reasoningEffort: optionalString(body, 'reasoningEffort') }
            : {}),
          ...(permission ? { permission } : {}),
          ...(workspaceMode ? { workspaceMode } : {}),
          ...(optionalString(body, 'idempotencyKey')
            ? { idempotencyKey: optionalString(body, 'idempotencyKey') }
            : {}),
        });
        sendJson(res, 201, spawned);
      },
    },
    {
      // Both actions are idempotent in one direction only; the store decides, and a coordinator
      // target is a structured 400 (INVALID_REQUEST) instead of a silent no-op. `resume` also
      // starts the ACP session of a cold-resumed node (see swarm-pause.ts), so one operator action
      // serves both panes without a second resume endpoint.
      method: 'POST',
      path: memberPath('/(pause|resume)'),
      handler: async ({ res, params: [swarmId, memberName, action] }) => {
        const service = swarm();
        sendJson(res, 200, action === 'resume'
          ? await service.resumeMember(swarmId, memberName)
          : await service.pauseMember(swarmId, memberName));
      },
    },
    {
      method: 'POST',
      path: memberPath('/rollover'),
      handler: async ({ req, res, params: [swarmId, memberName] }) => {
        const service = swarm();
        const body = await readJsonBody(req);
        sendJson(res, 200, await service.rolloverMember(swarmId, memberName, {
          ...(optionalString(body, 'handoff') ? { handoff: optionalString(body, 'handoff') } : {}),
          ...(optionalString(body, 'resumePrompt')
            ? { resumePrompt: optionalString(body, 'resumePrompt') }
            : {}),
          ...(optionalString(body, 'reason') ? { reason: optionalString(body, 'reason') } : {}),
        }));
      },
    },
    {
      method: 'GET',
      path: memberPath('/versions'),
      handler: ({ res, params: [swarmId, memberName] }) => {
        sendJson(res, 200, swarm().listMemberVersions(swarmId, memberName));
      },
    },
    {
      method: 'GET',
      path: memberPath('/versions/([^/]+)'),
      handler: async ({ res, params: [swarmId, memberName, versionText] }) => {
        const service = swarm();
        if (!/^[1-9]\d*$/.test(versionText)) {
          throw new HttpError(
            400,
            `Session version must be a positive integer (got "${versionText}").`,
          );
        }
        const version = Number(versionText);
        if (!Number.isSafeInteger(version)) {
          throw new HttpError(400, `Session version is out of range (got "${versionText}").`);
        }
        sendJson(res, 200, await service.readMemberVersion(swarmId, memberName, version));
      },
    },
    {
      method: 'POST',
      path: memberPath('/retire'),
      handler: async ({ res, params: [swarmId, memberName] }) => {
        sendJson(res, 200, await swarm().retireMember(swarmId, memberName));
      },
    },
    {
      method: 'POST',
      path: memberPath('/restart'),
      handler: async ({ res, params: [swarmId, memberName] }) => {
        sendJson(res, 200, await swarm().restartMember(swarmId, memberName));
      },
    },
  ];
}
