/**
 * How an agent's own approval setting (its ACP mode, or a `_permission` config option) combines
 * with the mesh tool-permission policy. The policy only answers requests the agent sends; a mode
 * that approves tools by itself never sends them, so a restrictive policy silently stops applying.
 */
import type { AcpPermissionPolicy } from './contracts.js';
import type { AmCaps } from './ui-models.js';
import { localizeOption } from './config.js';
import { MODE_LABELS, PERMISSION_POLICY_OPTIONS } from './theme.js';
import { tr } from './i18n/index.js';

/** `asks`: every tool goes through the policy. `partial`/`full`: the agent approves some/all itself. `refuses`: it denies without asking. */
export type AgentApprovalClass = 'asks' | 'partial' | 'full' | 'refuses';

const norm = (id: string) => id.toLowerCase().replace(/[-_\s]/g, '');
const FULL = new Set(['yolo', 'bypass', 'bypasspermissions', 'fullaccess', 'agentfullaccess']);
const PARTIAL = new Set(['acceptedits', 'auto', 'autoedit', 'workspacewrite', 'agent']);
const REFUSES = new Set(['dontask']);
const RANK: Record<AgentApprovalClass, number> = { asks: 0, refuses: 1, partial: 2, full: 3 };

export function approvalClass(id: string | undefined): AgentApprovalClass {
  const key = norm(id || '');
  if (FULL.has(key)) return 'full';
  if (PARTIAL.has(key)) return 'partial';
  if (REFUSES.has(key)) return 'refuses';
  return 'asks';
}

export interface AgentApproval {
  cls: AgentApprovalClass;
  /** Localized name of the setting responsible, for the warning text. */
  label: string;
}

/** The most permissive of the session mode and the agent's `_permission` option. */
export function agentApproval(caps: AmCaps, modeId: string | undefined): AgentApproval {
  const candidates: AgentApproval[] = [];
  if (modeId) {
    const option = caps.modes?.options.find((opt) => opt.id === modeId);
    candidates.push({ cls: approvalClass(modeId), label: localizeOption(MODE_LABELS, modeId, option?.label || modeId) });
  }
  if (caps.approval?.currentId) {
    const option = caps.approval.options.find((opt) => opt.id === caps.approval?.currentId);
    candidates.push({ cls: approvalClass(caps.approval.currentId), label: `${caps.approval.label}: ${option?.label || caps.approval.currentId}` });
  }
  return candidates.reduce<AgentApproval>((worst, next) => (RANK[next.cls] > RANK[worst.cls] ? next : worst), { cls: 'asks', label: '' });
}

/** Why `policy` does not fully apply under `approval`, or null when they agree. */
export function approvalConflict(policy: AcpPermissionPolicy, approval: AgentApproval): string | null {
  const policyLabel = PERMISSION_POLICY_OPTIONS.find((p) => p.id === policy)?.label || policy;
  const vars = { mode: approval.label, policy: policyLabel };
  if (policy === 'auto_allow') return approval.cls === 'refuses' ? tr('chat.approvalConflictRefuses', vars) : null;
  if (approval.cls === 'full') return tr('chat.approvalConflictFull', vars);
  if (approval.cls === 'partial') return tr('chat.approvalConflictPartial', vars);
  return null;
}
