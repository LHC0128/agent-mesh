/**
 * Every `/agent-mesh/api/swarms*` route: list/create, recovered crash boards and the per-swarm
 * detail/send/refill/shutdown plus member rollover/retire slices. The panel keeps the dispatcher
 * and the error -> HTTP status mapping; this module owns only the request shape of these routes.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SwarmAutonomyMode, SwarmPostKind, SwarmProposalUpdateInput } from '@agent-mesh/swarm';
import { parseSwarmGoalUpdate, SwarmError } from '@agent-mesh/swarm';
import type { SwarmService } from './swarm-service.js';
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

/** decodeURIComponent throws URIError on a malformed `%` escape; that is a 400, not a 500. */
function decodePathSegment(value: string, label: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError(400, `Malformed ${label} in the request path.`);
  }
}

/**
 * Returns true when the request matched a swarm route and a response was written; false lets the
 * caller keep falling through to its own 404.
 */
export async function handleSwarmRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  method: string,
  swarmService: SwarmService | undefined,
): Promise<boolean> {
  const pathname = url.pathname;

  // Unified attention inbox: one pure projection of permissions, proposals, open blockers and
  // passed-gate deliverables. Optional `swarmId` narrows it to one swarm.
  if (pathname === '/agent-mesh/api/inbox' && method === 'GET') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = (url.searchParams.get('swarmId') ?? '').trim();
    sendJson(res, 200, swarmService.inbox(swarmId || undefined));
    return true;
  }

  if (pathname === '/agent-mesh/api/swarms') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    if (method === 'GET') {
      // Detail is inlined so a client renders every swarm with one request instead of N+1.
      // Recovered swarms are read-only crash forensics: display only, never auto-resumed.
      sendJson(res, 200, {
        swarms: swarmService.listDetails(),
        recovered: await swarmService.listRecoveredSwarms(),
      });
      return true;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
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
            ...(posIntOpt(loopPolicyRaw.pairHardCap) !== undefined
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
      const slots = parseSwarmSlots(body.slots);
      const autonomyMode = readAutonomyMode(body, 'autonomyMode');
      const maxActiveWorkers = optionalPositiveInt(body, 'maxActiveWorkers');
      const started = await swarmService.start({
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
      });
      sendJson(res, 201, started);
      return true;
    }
  }

  const recoveredBoardMatch =
    /^\/agent-mesh\/api\/swarms\/recovered\/([^/]+)\/board$/.exec(pathname);
  if (recoveredBoardMatch && method === 'GET') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(recoveredBoardMatch[1]);
    const fromSeqRaw = Number(url.searchParams.get('fromSeq'));
    const limitRaw = Number(url.searchParams.get('limit'));
    // Read-only: invalid ids throw SwarmError(INVALID_REQUEST) and map to 400 below.
    const messages = await swarmService.readRecoveredBoard(swarmId, {
      ...(Number.isFinite(fromSeqRaw) && fromSeqRaw >= 1
        ? { fromSeq: Math.floor(fromSeqRaw) }
        : {}),
      ...(Number.isFinite(limitRaw) && limitRaw >= 1 ? { limit: Math.floor(limitRaw) } : {}),
    });
    sendJson(res, 200, { swarmId, messages });
    return true;
  }

  // Explicit cold resume: mounts an interrupted state file with zero ACP/zero prompts.
  const recoveredResumeMatch =
    /^\/agent-mesh\/api\/swarms\/recovered\/([^/]+)\/resume$/.exec(pathname);
  if (recoveredResumeMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(recoveredResumeMatch[1], 'swarm id');
    const detail = await swarmService.resumeRecoveredSwarm(swarmId);
    sendJson(res, 200, detail);
    return true;
  }

  // Same lazy member start, addressed through the recovered route for clients that only know the
  // interrupted id. After the mount above the swarm is live, so both paths hit one implementation.
  const recoveredMemberResumeMatch =
    /^\/agent-mesh\/api\/swarms\/recovered\/([^/]+)\/members\/([^/]+)\/resume$/.exec(pathname);
  if (recoveredMemberResumeMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(recoveredMemberResumeMatch[1], 'swarm id');
    const memberName = decodePathSegment(recoveredMemberResumeMatch[2], 'member name');
    sendJson(res, 200, await swarmService.resumeColdMember(swarmId, memberName));
    return true;
  }

  const metricsMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/metrics$/.exec(pathname);
  if (metricsMatch && method === 'GET') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    sendJson(res, 200, swarmService.metrics(decodePathSegment(metricsMatch[1], 'swarm id')));
    return true;
  }

  const swarmDetailMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)$/.exec(pathname);
  if (swarmDetailMatch && method === 'GET') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmDetailMatch[1]);
    let detail;
    try {
      detail = swarmService.detail(swarmId);
    } catch (error) {
      throw new HttpError(404, error instanceof Error ? error.message : String(error));
    }
    sendJson(res, 200, detail);
    return true;
  }

  const goalMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/goal$/.exec(pathname);
  if (goalMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(goalMatch[1], 'swarm id');
    const input = parseSwarmGoalUpdate(await readJsonBody(req));
    sendJson(res, 200, await swarmService.updateGoal(swarmId, input));
    return true;
  }

  const swarmSendMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/send$/.exec(pathname);
  if (swarmSendMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmSendMatch[1]);
    const body = await readJsonBody(req);
    const kind = optionalString(body, 'kind');
    const priority = optionalString(body, 'priority');
    const slots = parseSwarmSlots(body.slots);
    const result = await swarmService.send(swarmId, {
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
    return true;
  }

  const swarmRefillMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/refill$/.exec(pathname);
  if (swarmRefillMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmRefillMatch[1]);
    const body = await readJsonBody(req);
    const extra = typeof body.extra === 'number' && Number.isFinite(body.extra) ? body.extra : undefined;
    const snapshot = await swarmService.refill(swarmId, extra);
    sendJson(res, 200, { swarm: snapshot.swarm, budget: snapshot.budget });
    return true;
  }

  const swarmAutonomyMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/autonomy$/.exec(pathname);
  if (swarmAutonomyMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmAutonomyMatch[1]);
    const body = await readJsonBody(req);
    const mode = readAutonomyMode(body, 'mode') ?? readAutonomyMode(body, 'autonomyMode');
    if (!mode) {
      throw new HttpError(400, `Missing required field 'mode' (${AUTONOMY_HINT}).`);
    }
    const swarm = await swarmService.setAutonomyMode(swarmId, mode);
    sendJson(res, 200, { swarm, autonomyMode: swarm.autonomyMode ?? 'autonomous' });
    return true;
  }

  const swarmProposalMatch =
    /^\/agent-mesh\/api\/swarms\/([^/]+)\/members\/([^/]+)\/proposal$/.exec(pathname);
  if (swarmProposalMatch && method === 'DELETE') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(swarmProposalMatch[1], 'swarm id');
    const memberName = decodePathSegment(swarmProposalMatch[2], 'member name');
    // Single-card delete: only a proposed ghost is eligible, and only this member is removed.
    sendJson(res, 200, await swarmService.discardProposal(swarmId, memberName));
    return true;
  }
  if (swarmProposalMatch && method === 'PATCH') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(swarmProposalMatch[1], 'swarm id');
    const memberName = decodePathSegment(swarmProposalMatch[2], 'member name');
    const body = await readJsonBody(req);
    const member = await swarmService.updateProposal(
      swarmId,
      memberName,
      readProposalPatch(body),
    );
    sendJson(res, 200, { member });
    return true;
  }

  const swarmApproveMatch =
    /^\/agent-mesh\/api\/swarms\/([^/]+)\/proposals\/approve$/.exec(pathname);
  if (swarmApproveMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmApproveMatch[1]);
    const body = await readJsonBody(req);
    const modeRaw = body.mode;
    if (modeRaw !== undefined && modeRaw !== 'start' && modeRaw !== 'waiting') {
      throw new HttpError(400, "Field 'mode' must be 'start' or 'waiting'.");
    }
    const names = readMemberNameList(body);
    const result = await swarmService.approveProposals(swarmId, {
      ...(names ? { names } : {}),
      mode: modeRaw === 'waiting' ? 'waiting' : 'start',
    });
    sendJson(res, 200, result);
    return true;
  }

  const swarmDiscardMatch =
    /^\/agent-mesh\/api\/swarms\/([^/]+)\/proposals\/discard$/.exec(pathname);
  if (swarmDiscardMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmDiscardMatch[1]);
    const body = await readJsonBody(req);
    const feedbackRaw = body.feedback;
    if (feedbackRaw !== undefined && feedbackRaw !== null && typeof feedbackRaw !== 'string') {
      throw new HttpError(400, "Field 'feedback' must be a string when present.");
    }
    const names = readMemberNameList(body);
    const result = await swarmService.discardProposals(swarmId, {
      ...(names ? { names } : {}),
      ...(typeof feedbackRaw === 'string' ? { feedback: feedbackRaw } : {}),
    });
    sendJson(res, 200, result);
    return true;
  }

  const swarmShutdownMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/shutdown$/.exec(pathname);
  if (swarmShutdownMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmShutdownMatch[1]);
    const result = await swarmService.shutdown(swarmId);
    sendJson(res, 200, result);
    return true;
  }

  const swarmSpawnMemberMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/members$/.exec(pathname);
  if (swarmSpawnMemberMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmSpawnMemberMatch[1]);
    const body = await readJsonBody(req);
    const permission =
      body.permission === 'read_only' || body.permission === 'workspace_full'
        ? body.permission
        : undefined;
    const workspaceMode =
      body.workspaceMode === 'inherit' || body.workspaceMode === 'worktree'
        ? body.workspaceMode
        : undefined;
    const spawned = await swarmService.spawnMember(swarmId, {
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
    return true;
  }

  const swarmPauseMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/members\/([^/]+)\/(pause|resume)$/.exec(
    pathname,
  );
  if (swarmPauseMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(swarmPauseMatch[1], 'swarm id');
    const memberName = decodePathSegment(swarmPauseMatch[2], 'member name');
    const action = swarmPauseMatch[3];
    // Both actions are idempotent in one direction only; the store decides, and a coordinator
    // target is a structured 400 (INVALID_REQUEST) instead of a silent no-op.
    const result =
      action === 'resume'
        ? await swarmService.resumeMember(swarmId, memberName)
        : await swarmService.pauseMember(swarmId, memberName);
    sendJson(res, 200, result);
    return true;
  }

  const swarmRolloverMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/members\/([^/]+)\/rollover$/.exec(
    pathname,
  );
  if (swarmRolloverMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmRolloverMatch[1]);
    const memberName = decodeURIComponent(swarmRolloverMatch[2]);
    const body = await readJsonBody(req);
    const result = await swarmService.rolloverMember(swarmId, memberName, {
      ...(optionalString(body, 'handoff') ? { handoff: optionalString(body, 'handoff') } : {}),
      ...(optionalString(body, 'resumePrompt')
        ? { resumePrompt: optionalString(body, 'resumePrompt') }
        : {}),
      ...(optionalString(body, 'reason') ? { reason: optionalString(body, 'reason') } : {}),
    });
    sendJson(res, 200, result);
    return true;
  }

  const swarmMemberVersionsMatch =
    /^\/agent-mesh\/api\/swarms\/([^/]+)\/members\/([^/]+)\/versions$/.exec(pathname);
  if (swarmMemberVersionsMatch && method === 'GET') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(swarmMemberVersionsMatch[1], 'swarm id');
    const memberName = decodePathSegment(swarmMemberVersionsMatch[2], 'member name');
    sendJson(res, 200, swarmService.listMemberVersions(swarmId, memberName));
    return true;
  }

  const swarmMemberVersionMatch =
    /^\/agent-mesh\/api\/swarms\/([^/]+)\/members\/([^/]+)\/versions\/([^/]+)$/.exec(pathname);
  if (swarmMemberVersionMatch && method === 'GET') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodePathSegment(swarmMemberVersionMatch[1], 'swarm id');
    const memberName = decodePathSegment(swarmMemberVersionMatch[2], 'member name');
    const versionText = decodePathSegment(swarmMemberVersionMatch[3], 'session version');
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
    sendJson(res, 200, await swarmService.readMemberVersion(swarmId, memberName, version));
    return true;
  }

  const swarmRetireMatch = /^\/agent-mesh\/api\/swarms\/([^/]+)\/members\/([^/]+)\/retire$/.exec(
    pathname,
  );
  if (swarmRetireMatch && method === 'POST') {
    if (!swarmService) throw new HttpError(503, 'Swarm service is not available.');
    const swarmId = decodeURIComponent(swarmRetireMatch[1]);
    const memberName = decodeURIComponent(swarmRetireMatch[2]);
    const result = await swarmService.retireMember(swarmId, memberName);
    sendJson(res, 200, result);
    return true;
  }

  // NOTE: `/swarms/:id/members/:name/resume` is owned by the #5 pause/resume route above; that
  // handler also starts the ACP session of a cold-resumed node (see swarm-pause.ts), so a single
  // operator action serves both panes without a second resume endpoint.
  return false;
}
