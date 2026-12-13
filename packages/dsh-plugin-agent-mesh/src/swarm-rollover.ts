import path from 'node:path';
import type { McpServer } from '@agent-mesh/acp-core';
import {
  SWARM_COORDINATOR_NAME,
  SwarmError,
  assertSessionReason,
  type SwarmMemberRecord,
} from '@agent-mesh/swarm';
import type { ManagedWorktree } from '@agent-mesh/worktree-manager';

import { toAcpPermission } from './permissions.js';
import type { MeshSessionView } from './service.js';
import type { SwarmHost } from './swarm-host.js';
import { recordStructureChange } from './swarm-board-file.js';
import { applyMemberPreferences } from './swarm-members.js';
import { captureWorktreeCommit, writeSessionArchive } from './swarm-history.js';
import { createSwarmMcpServerEntry } from './swarm-mcp-gateway.js';
import { issueMemberToken, unbindToken } from './swarm-tokens.js';
import { clearNativeSubagentTracking, emitMember, scheduleWake } from './swarm-turns.js';
import type { SwarmRolloverOptions, SwarmRolloverResult, SwarmRuntime } from './swarm-types.js';
import { errorMessage, requireRuntime } from './swarm-util.js';
import { collectWorktreeDiffSummary } from './worktree-gate.js';

/**
 * Worker rollover: rotates a member onto a fresh ACP session while keeping its worktree, branch,
 * board cursors and identity; builds the handoff prompt that carries the context across.
 */

async function buildRolloverHandoff(
  rt: SwarmRuntime,
  member: SwarmMemberRecord,
  handoff?: string,
): Promise<string> {
  const swarm = rt.store.readSwarmRecord();
  const lines: string[] = [
    `<rollover_handoff member="${member.name}" branch="${member.branch ?? ''}">`,
    'Your ACP session was rotated to a fresh context window while keeping your workspace and board cursors.',
  ];
  if (swarm.goal) {
    lines.push(`Swarm goal: ${swarm.goal.slice(0, 1000)}`);
  }
  const briefMsg = rt.store
    .readBoard({ mentionsMe: member.name, limit: 20 })
    .find((entry) => entry.kind === 'brief');
  if (briefMsg) {
    lines.push(`Original brief (#${briefMsg.seq}): ${briefMsg.body.slice(0, 2000)}`);
  }
  const trimmedHandoff = handoff?.trim();
  if (trimmedHandoff) {
    lines.push('Handoff summary:');
    lines.push(trimmedHandoff.slice(0, 4000));
  }
  if (member.worktreePath) {
    const { diffStat, changedFiles } = await collectWorktreeDiffSummary(member.worktreePath);
    if (diffStat) {
      lines.push('Current worktree diff_stat:');
      lines.push(diffStat);
    } else if (changedFiles.length > 0) {
      lines.push(`Current worktree changed_files: ${changedFiles.join(', ')}`);
    } else {
      lines.push('Current worktree state: clean');
    }
  }
  lines.push('</rollover_handoff>');
  return lines.join('\n');
}

/**
 * Rotates a worker to a brand-new ACP session while preserving its worktree, branch, member
 * identity and board cursors (Ralph-Loop fresh context). Never rolls over the coordinator.
 */
export async function rolloverMember(
  host: SwarmHost,
  swarmId: string,
  memberName: string,
  options: SwarmRolloverOptions = {},
): Promise<SwarmRolloverResult> {
  const rt = requireRuntime(host.runtimes, swarmId);
  if (rt.closing || host.isDisposed()) {
    throw new SwarmError('STATE_CONFLICT', `Swarm ${swarmId} is closing.`);
  }
  if (memberName === SWARM_COORDINATOR_NAME) {
    throw new SwarmError(
      'INVALID_REQUEST',
      'Cannot rollover the coordinator session; it belongs to the host entry conversation.',
    );
  }
  const reason = assertSessionReason(options.reason) ?? 'rollover';

  const existing = rt.store.getMember(memberName);
  if (existing.state === 'killed') {
    throw new SwarmError('STATE_CONFLICT', `Member "${memberName}" is killed and cannot rollover.`);
  }

  await host.waitForMemberIdle(rt, memberName);

  const member = rt.store.getMember(memberName);
  if (member.state === 'killed') {
    throw new SwarmError('STATE_CONFLICT', `Member "${memberName}" is killed and cannot rollover.`);
  }

  const previousSessionId = member.sessionId ?? rt.memberSessions.get(memberName) ?? null;
  const previousView = previousSessionId ? host.service.getSession(previousSessionId) : undefined;
  const existingWorktree: ManagedWorktree | undefined =
    member.workspaceMode === 'worktree'
      ? previousView?.worktree ??
        (member.worktreePath && member.branch
          ? {
              id: path.basename(member.worktreePath),
              repoRoot: rt.projectRoot,
              worktreePath: member.worktreePath,
              branch: member.branch,
              baseCommit: 'HEAD',
              createdAt: member.createdAt,
            }
        : undefined)
      : undefined;

  // History is captured before anything is spawned or closed: the old transcript is the only
  // state that cannot be rebuilt once the ACP process is gone, so a failed archive aborts here.
  const worktreeCommit = await captureWorktreeCommit(
    host,
    rt,
    member,
    member.worktreePath ?? existingWorktree?.worktreePath ?? null,
  );
  const previousEvents = previousView?.session.recentEvents.slice() ?? [];
  const previousVersion = previousSessionId
    ? await rt.store.appendSessionVersion(member.name, {
        sessionId: previousSessionId,
        worktreeCommit,
      })
    : null;
  if (previousVersion) {
    await writeSessionArchive({
      swarmDir: host.swarmDir,
      stateFilePath: rt.filePath,
      memberName: member.name,
      record: previousVersion,
      events: previousEvents,
    });
  }

  const baseUrl = await host.ensureGateway();
  const newToken = issueMemberToken(host, rt, member.name);
  let newView: MeshSessionView;
  try {
    newView = await host.service.spawnSession({
      adapterId: member.adapterId,
      cwd: rt.projectRoot,
      workspaceMode: member.workspaceMode,
      ...(existingWorktree ? { worktree: existingWorktree } : {}),
      label: `swarm-${member.name}`,
      permissionPolicy: toAcpPermission(member.permission),
      mcpServers: [createSwarmMcpServerEntry({ baseUrl, token: newToken }) as unknown as McpServer],
      metadata: { swarmId: rt.id, memberName: member.name, rolloverFrom: previousSessionId },
      applySessionPreferences: false,
    });
  } catch (error) {
    unbindToken(host, newToken);
    throw error;
  }

  const newSessionId = newView.session.id;
  host.sessionTokens.set(newSessionId, newToken);
  const tokenRecord = host.tokens.get(newToken);
  if (tokenRecord) tokenRecord.sessionId = newSessionId;

  try {
    await applyMemberPreferences(host, rt, member.name, newSessionId);
  } catch (error) {
    unbindToken(host, newToken);
    host.sessionTokens.delete(newSessionId);
    await host.service
      .closeSession(newSessionId)
      .catch((error) => host.service.reportCleanupFailure('close-rollover-session', error));
    throw error;
  }

  const updated = await rt.store.setMemberSession(member.name, {
    sessionId: newSessionId,
    worktreePath: newView.worktree?.worktreePath ?? member.worktreePath,
    branch: newView.worktree?.branch ?? member.branch,
    worktreeCommit,
    reason,
  });
  rt.memberSessions.set(member.name, newSessionId);
  clearNativeSubagentTracking(rt, member.name);

  let closePrevious: Promise<void> = Promise.resolve();
  if (previousSessionId && previousSessionId !== newSessionId) {
    rt.protocolSentSessions.delete(previousSessionId);
    const oldToken = host.sessionTokens.get(previousSessionId);
    if (oldToken && oldToken !== newToken) {
      unbindToken(host, oldToken);
    }
    closePrevious = host.service.closeSession(previousSessionId).catch((error) => {
      host.emitWarning(
        rt.id,
        `Failed to close rolled-over session ${previousSessionId} of "${member.name}": ${errorMessage(error)}`,
      );
    });
  }

  // Overlap handoff git-stat collection with tearing down the old ACP process tree.
  const [handoffBlock] = await Promise.all([
    buildRolloverHandoff(rt, updated, options.handoff),
    closePrevious,
  ]);
  rt.pendingHandoffs.set(member.name, handoffBlock);

  emitMember(host, rt, updated);
  host.emit({
    type: 'swarm_member_rollover',
    swarmId: rt.id,
    member: updated,
    previousSessionId,
    sessionId: newSessionId,
    timestamp: host.timestamp(),
  });
  // A session change is a roster topology change (#9): other members get one short diff line in
  // their next delta, and the live board is refreshed with the new session/branch.
  await recordStructureChange(host, rt, {
    kind: 'rolled_over',
    memberName: member.name,
    role: updated.role,
    adapterId: updated.adapterId,
  });

  const resumePrompt = options.resumePrompt?.trim();
  if (resumePrompt) {
    await host.send(rt.id, {
      kind: 'directive',
      body: resumePrompt,
      mentions: [member.name],
    });
  } else if (updated.pendingWakeSeq > updated.deliveredSeq) {
    scheduleWake(host, rt, member.name, 0);
  }

  return {
    swarmId: rt.id,
    member: updated,
    previousSessionId,
    sessionId: newSessionId,
    worktreePath: updated.worktreePath,
    branch: updated.branch,
  };
}
