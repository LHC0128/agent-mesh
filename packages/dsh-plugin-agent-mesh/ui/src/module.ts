/**
 * Built module exports: the object the DSH loader factory returns.
 */
import { isDshSessionArchived, isDshSessionOpenable, pruneDeadBindings } from './actions.js';
import { apiJson, closeAcpSession, decideApproval, describeError, describeMerge, loadSessionDiff, mergeSession, runSkillSync, saveSettings, setSessionPermissionPolicy } from './api.js';
import { SwarmStartForm } from './components/board.js';
import { StatusPill } from './components/common.js';
import { MeshComposer } from './components/composer.js';
import { ComposerAgentSwitch, MeshConversation, RightPaneConversation, WorktreeActions } from './components/conversation.js';
import { matchMentionTrigger, parseMentionedMembers, resolveSwarmSlots, sortMembersTree } from './components/editor.js';
import { ActiveSessionsSection, AgentProfileCard, AgentRoster } from './components/settings.js';
import { AgentSlotPopover, SwarmComposerBar } from './components/swarm-composer.js';
import { RightPaneSwarm, directedEdges, memberSignals } from './components/swarm.js';
import { SwarmMemberFocusView } from './components/swarm-focus.js';
import { planFocusedSend } from './swarm-focus-routing.js';
import { SYSTEM_WRAPPER_LABELS, SystemWrapperCard, splitSystemWrappers, summarizeSystemWrapper } from './components/swarm-wrappers.js';
import { SwarmSection, SwarmWorkbench, buildSpawnPayload } from './components/swarm-workbench.js';
import { AttentionInbox } from './components/attention-inbox.js';
import { SwarmGraphTab } from './components/swarm-graph-tab.js';
import { SwarmMembersTab } from './components/swarm-members-tab.js';
import { SwarmMemberCard } from './components/swarm-member-card.js';
import { SwarmProposalCard } from './components/swarm-proposal-card.js';
import { SwarmColdResumeNotice, SwarmRecoveredList, SwarmWorktreeHealthRows } from './components/swarm-recovered.js';
import { AgentSwitch, ModelConfigSwitch, PermissionSwitch, WorktreeToggle } from './components/switches.js';
import { ExecutionLog, TranscriptView, groupTranscriptItems, groupTranscriptTurns } from './components/transcript.js';
import { getSwarmTopology } from './components/topology.js';
import { extractCaps } from './config.js';
import { commandInsertText, matchCommandItems, skillComposerCommands, skillInvokeText, sortCommandItems } from './skill-catalog-state.js';
import { SkillBoardTab } from './components/skill-board.js';
import { store } from './store.js';
import { MODE_LABELS, PERMISSION_POLICY_OPTIONS, STATUS_LABELS, STATUS_TONES } from './theme.js';
import { turnTimers } from './turn-timer.js';
import { parseMarkdownProgress } from './markdown.js';
import { streamReveal } from './stream-reveal.js';
import { applyAgentMesh } from './app.js';
import type { AmPluginExports } from './ui-types.js';

/**
 * Module assembly: builds the exports object the DSH loader factory returns.
 *
 * The factory runs after setReact(), so building the test surface here may call memoComponent()
 * (it needs a live React) without ever touching React at import time.
 */
function buildTestables(): Record<string, unknown> {
  return {
    store,
    commandInsertText,
    skillInvokeText,
    matchCommandItems,
    skillComposerCommands,
    sortCommandItems,
    apiJson,
    describeError,
    StatusPill,
    WorktreeActions,
    TranscriptView,
    ExecutionLog,
    groupTranscriptItems,
    groupTranscriptTurns,
    turnTimers,
    streamReveal,
    parseMarkdownProgress,
    loadSessionDiff,
    mergeSession,
    closeAcpSession,
    describeMerge,
    decideApproval,
    runSkillSync,
    saveSettings,
    STATUS_TONES,
    STATUS_LABELS,
    SwarmSection,
    SwarmWorkbench,
    AttentionInbox,
    buildSpawnPayload,
    SwarmStartForm,
    SwarmMemberCard,
    SwarmProposalCard,
    SwarmTopology: getSwarmTopology(),
    memberSignals,
    directedEdges,
    AgentSwitch,
    ComposerAgentSwitch,
    WorktreeToggle,
    ModelConfigSwitch,
    PermissionSwitch,
    AgentProfileCard,
    AgentRoster,
    MeshConversation,
    MeshComposer,
    RightPaneSwarm,
    SwarmMemberFocusView,
    SystemWrapperCard,
    SYSTEM_WRAPPER_LABELS,
    splitSystemWrappers,
    summarizeSystemWrapper,
    SwarmGraphTab,
    SwarmMembersTab,
    SwarmRecoveredList,
    SwarmWorktreeHealthRows,
    SwarmColdResumeNotice,
    SkillBoardTab,
    RightPaneConversation,
    SwarmComposerBar,
    AgentSlotPopover,
    matchMentionTrigger,
    resolveSwarmSlots,
    parseMentionedMembers,
    sortMembersTree,
    planFocusedSend,
    extractCaps,
    MODE_LABELS,
    PERMISSION_POLICY_OPTIONS,
    setSessionPermissionPolicy,
    pruneDeadBindings,
    isDshSessionArchived,
    isDshSessionOpenable,
    ActiveSessionsSection,
  };
}

/** Builds the panel's public exports (identical surface to the former single-file bundle). */
export function createModule(): AmPluginExports {
  return {
    inject: ['slots', 'locale'],
    apply: applyAgentMesh,
    __testables: buildTestables(),
  };
}
