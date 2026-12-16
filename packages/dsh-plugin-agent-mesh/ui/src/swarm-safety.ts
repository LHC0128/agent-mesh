import type { AmMergeResult } from './ui-models.js';
import type { SwarmDetailView } from './contracts.js';
import type { SwarmDiffState } from './swarm-pane-types.js';

/** Only the worktree manager's explicit success envelopes are trustworthy. */
export function isCleanMergeResult(result: AmMergeResult | null, dryRun: boolean): boolean {
  if (result?.ok !== true) return false;
  if (result.conflicts !== undefined && (!Array.isArray(result.conflicts) || result.conflicts.length)) return false;
  if (result.conflictedFiles !== undefined && (!Array.isArray(result.conflictedFiles) || result.conflictedFiles.length)) return false;
  return dryRun
    ? result.dryRun === true && result.merged === false && Array.isArray(result.conflictedFiles)
    : result.merged === true && (result.dryRun === undefined || result.dryRun === false);
}

export function canMergePreview(detail: SwarmDetailView, preview: SwarmDiffState, replaySeq: number | null): boolean {
  if (replaySeq !== null || !preview.sessionId || preview.precheckOk !== true || preview.merged) return false;
  const health = detail.worktreeHealth?.[preview.member];
  if (health && health.state !== 'ok') return false;
  return detail.members.some(member => member.name === preview.member && member.sessionId === preview.sessionId &&
    (member.state === 'waiting' || member.state === 'stopped'));
}

/** A quoted @all in a direct instruction must never turn into a broadcast. */
export function postRecipients(direct: string | undefined, mentions: string[], target: string): string[] {
  if (direct) return [direct];
  return mentions.length ? mentions : [target];
}
