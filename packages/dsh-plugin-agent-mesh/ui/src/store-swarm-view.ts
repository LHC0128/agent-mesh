/**
 * Swarm view-state slice of the mesh store: start drafts, left-pane member focus, the right pane
 * and read-only historical member versions. Pure view state: nothing here starts an ACP call.
 */
import type { MeshStore } from './ui-types.js';
import { apiJson, describeError } from './api.js';
import type { AmMemberVersionTranscript } from './ui-models.js';
import { swarmPermissionFromPolicy } from './config.js';
import { readStoredAutonomyMode, SWARM_COORDINATOR, writeStoredAutonomyMode } from './swarm-shared.js';
import type { AmSwarmDraftSlot } from './ui-composer-types.js';
import type { SwarmDetailView, SwarmMemberRecord } from './contracts.js';
import { tr } from './i18n/index.js';

export function memberVersionKey(swarmId: string, memberName: string): string {
  return `${swarmId}:${memberName}`;
}

function memberVersionTranscriptKey(swarmId: string, memberName: string, version: number): string {
  return `${memberVersionKey(swarmId, memberName)}:${version}`;
}

function findSwarmMember(
  swarms: SwarmDetailView[],
  swarmId: string,
  memberName: string,
): SwarmMemberRecord | null {
  const detail = swarms.find((entry) => entry.swarm.id === swarmId);
  return detail?.members.find((member) => member.name === memberName) ?? null;
}


/** The swarm coordinator row: the default left-pane focus of its DSH session. */
function findSwarmCoordinator(detail: SwarmDetailView): SwarmMemberRecord | null {
  return (
    detail.members.find((member) => member.role === 'coordinator') ??
    detail.members.find((member) => member.name === SWARM_COORDINATOR) ??
    null
  );
}

export const swarmViewSlice = {
  getSwarmDraft(sessionId) {
    return (
      this.swarmDraftBySession.get(sessionId) || {
        active: false,
        permissionCeiling: 'workspace_full',
        autonomyMode: readStoredAutonomyMode('supervised'),
        slots: [],
      }
    );
  },

  setSwarmDraft(sessionId, patch) {
    if (!sessionId) return;
    if (patch.autonomyMode) {
      writeStoredAutonomyMode(patch.autonomyMode);
    }
    const prev = this.getSwarmDraft(sessionId);
    this.swarmDraftBySession.set(sessionId, { ...prev, ...patch });
    this.notify();
  },

  addSwarmSlot(sessionId, adapterId, options = {}) {
    if (!sessionId || !adapterId) return null;
    const prev = this.getSwarmDraft(sessionId);
    if (options.reuseExisting) {
      const existing = prev.slots.find((slot) => slot.adapterId === adapterId);
      if (existing) {
        this.ensureProbed(adapterId);
        return existing;
      }
    }
    // Fail-closed defaults: a member is never allowed to be more permissive than the swarm
    // ceiling or the workspace-wide policy, and an empty model/effort/workspace means
    // "跟随全局" (the backend resolves it to the adapter override, then the global setting).
    const ceiling = prev.permissionCeiling || 'workspace_full';
    const globalPermission = swarmPermissionFromPolicy(this.settings?.defaultPermissionPolicy);
    const permission =
      ceiling === 'read_only' || globalPermission === 'read_only' ? 'read_only' : 'workspace_full';
    const slot: AmSwarmDraftSlot = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      adapterId,
      name: '',
      model: '',
      reasoningEffort: '',
      permission,
      workspaceMode: permission === 'read_only' ? 'inherit' : '',
    };
    this.swarmDraftBySession.set(sessionId, {
      ...prev,
      active: true,
      slots: [...prev.slots, slot],
    });
    this.ensureProbed(adapterId);
    this.notify();
    return slot;
  },

  updateSwarmSlot(sessionId, slotId, patch) {
    if (!sessionId) return;
    const prev = this.getSwarmDraft(sessionId);
    this.swarmDraftBySession.set(sessionId, {
      ...prev,
      slots: prev.slots.map((slot) => (slot.id === slotId ? { ...slot, ...patch } : slot)),
    });
    this.notify();
  },

  removeSwarmSlot(sessionId, slotId) {
    if (!sessionId) return;
    const prev = this.getSwarmDraft(sessionId);
    this.swarmDraftBySession.set(sessionId, {
      ...prev,
      slots: prev.slots.filter((slot) => slot.id !== slotId),
    });
    this.notify();
  },

  focusedSwarmMember(dshSessionId) {
    const focus = this.memberFocusBySession.get(dshSessionId);
    const detail = this.swarms.find((entry) => entry.swarm.id === focus?.swarmId) ?? this.findSwarmForSession(dshSessionId);
    if (!detail) return null;
    const coordinator = findSwarmCoordinator(detail);
    // A pin from another swarm, or one whose member vanished, falls back to the coordinator.
    if (!focus || focus.swarmId !== detail.swarm.id) return coordinator;
    const member = detail.members.find((item) => item.name === focus.memberName);
    if (!member || member.role === 'coordinator' || member.name === SWARM_COORDINATOR) {
      return coordinator;
    }
    return member;
  },

  focusedMemberName(dshSessionId) {
    return this.focusedSwarmMember(dshSessionId)?.name || '';
  },

  focusSwarmMember(dshSessionId, memberName, swarmId) {
    const owner = this.findSwarmForSession(dshSessionId);
    const detail = swarmId ? this.swarms.find((entry) => entry.swarm.id === swarmId) : owner;
    if (!detail || !memberName) return false;
    const member = detail.members.find((item) => item.name === memberName);
    if (!member) return false;
    const isCoordinator = member.role === 'coordinator' || member.name === SWARM_COORDINATOR;
    if (isCoordinator && detail === owner) {
      this.memberFocusBySession.delete(dshSessionId);
    } else {
      this.memberFocusBySession.set(dshSessionId, {
        swarmId: detail.swarm.id,
        memberName: member.name,
      });
    }
    // Focus is pure view state: the binding and the swarm's coordinator session stay untouched.
    this.notify();
    if ((!isCoordinator || detail !== owner) && member.sessionId) void this.loadSessionHistory(member.sessionId);
    return true;
  },

  clearSwarmFocus(dshSessionId) {
    if (this.memberFocusBySession.delete(dshSessionId)) this.notify();
  },

  pruneSwarmFocus() {
    let changed = false;
    for (const [dshSessionId, focus] of [...this.memberFocusBySession.entries()]) {
      const detail = this.swarms.find((entry) => entry.swarm.id === focus.swarmId);
      const member = detail?.members.find((item) => item.name === focus.memberName);
      if (!detail || !member || (member.role === 'coordinator' && detail === this.findSwarmForSession(dshSessionId))) {
        this.memberFocusBySession.delete(dshSessionId);
        changed = true;
      }
    }
    return changed;
  },

  setRightPaneState(patch) {
    if (patch.mode) this.rightPaneMode = patch.mode;
    if (patch.dshSessionId !== undefined) this.splitSessionId = patch.dshSessionId;
    if (patch.swarmId !== undefined) {
      this.rightSwarmId = patch.swarmId;
      const owner = patch.forSessionId !== undefined ? patch.forSessionId : patch.dshSessionId;
      this.rightSwarmOwnerSessionId = owner || null;
      if (owner) {
        if (patch.swarmId) this.rightSwarmBySession.set(owner, patch.swarmId);
        else this.rightSwarmBySession.delete(owner);
      }
    }
    if (patch.tab) this.rightSwarmTab = patch.tab;
    if (patch.memberName !== undefined) this.rightInspectMember = patch.memberName;
    this.notify();
  },

  /** Selected historical version, or the member's active version when none is pinned. */
  selectedMemberVersion(swarmId, memberName) {
    const member = findSwarmMember(this.swarms, swarmId, memberName);
    return (
      this.memberVersionSelection.get(memberVersionKey(swarmId, memberName)) ??
      member?.activeVersion ??
      1
    );
  },

  /**
   * Pins the read-only view of one member to a historical version. Selecting the active version
   * clears the pin and restores the live feed; no ACP call is ever made from this path.
   */
  selectMemberVersion(swarmId, memberName, version) {
    const member = findSwarmMember(this.swarms, swarmId, memberName);
    if (!member || !Number.isInteger(version) || version < 1) return;
    const activeVersion = member.activeVersion ?? 1;
    if (!(member.sessionHistory ?? []).some((entry) => entry.version === version)) return;
    const key = memberVersionKey(swarmId, memberName);
    if (version === activeVersion) this.memberVersionSelection.delete(key);
    else this.memberVersionSelection.set(key, version);
    this.notify();
    if (version !== activeVersion) {
      void this.loadMemberVersion(swarmId, memberName, version);
    } else if (member.sessionId) {
      void this.loadSessionHistory(member.sessionId);
    }
  },

  /** Read-only projection for the activity tab; null while the active (live) version is selected. */
  memberHistoryView(swarmId, memberName) {
    const member = findSwarmMember(this.swarms, swarmId, memberName);
    if (!member) return null;
    const selectedVersion = this.selectedMemberVersion(swarmId, memberName);
    if (selectedVersion === (member.activeVersion ?? 1)) return null;
    const meta = (member.sessionHistory ?? []).find((entry) => entry.version === selectedVersion);
    if (!meta) return null;
    const key = memberVersionTranscriptKey(swarmId, memberName, selectedVersion);
    const transcript = this.memberVersionTranscripts.get(key);
    return {
      version: selectedVersion,
      sessionId: transcript?.sessionId ?? meta.sessionId,
      worktreeCommit: transcript?.worktreeCommit ?? meta.worktreeCommit,
      reason: transcript?.reason ?? meta.reason,
      createdAt: transcript?.createdAt ?? meta.createdAt,
      loading: this.memberVersionLoading.has(key),
      error: this.memberVersionErrors.get(key) || '',
      events: transcript?.events ?? [],
    };
  },

  async loadMemberVersion(swarmId, memberName, version) {
    const key = memberVersionTranscriptKey(swarmId, memberName, version);
    if (this.memberVersionTranscripts.has(key) || this.memberVersionLoading.has(key)) return;
    this.memberVersionLoading.add(key);
    this.memberVersionErrors.delete(key);
    this.notify();
    try {
      const data = await apiJson<AmMemberVersionTranscript>(
        `/agent-mesh/api/swarms/${encodeURIComponent(swarmId)}/members/${encodeURIComponent(memberName)}/versions/${version}`,
      );
      this.memberVersionTranscripts.set(key, data);
    } catch (error) {
      this.memberVersionErrors.set(key, describeError(error, tr('swarm.loadVersionFailed')));
    } finally {
      this.memberVersionLoading.delete(key);
      this.notify();
    }
  },
} satisfies Partial<MeshStore> & ThisType<MeshStore>;
