/**
 * Built module exports: the object the DSH loader factory returns.
 */
import { forkConversation, interjectMessage, isDshSessionArchived, isDshSessionOpenable, openRightPane, pruneDeadBindings, rewindConversationToMessage } from './actions.js';
import { apiJson, closeAcpSession, decideApproval, describeError, describeMerge, loadSessionDiff, mergeSession, runSkillSync, saveSettings, setSessionPermissionPolicy } from './api.js';
import { searchProjectFiles } from './prompt.js';
import { SwarmStartForm } from './components/board.js';
import { ConnectionIndicator, StatusPill, ToastStack } from './components/common.js';
import { AgentDiscoveryGuide } from './components/agent-discovery.js';
import { MAX_TOASTS } from './store-notices.js';
import { MeshComposer } from './components/composer.js';
import { ComposerAgentSwitch, MeshConversation, RightPaneConversation, WorktreeActions } from './components/conversation.js';
import { CONVERSATION_CONTENT_MIN, CONVERSATION_EDGE_BUDGET, CONVERSATION_WIDTH_KEY, ConversationWidthHandles, readWidthPreference, resolveContentWidth, writeWidthPreference } from './components/conversation-width.js';
import { HandoffCard, formatHandoffReceipt, handoffQuoteSummary } from './components/handoff-card.js';
import { carryRowsAcrossSwitch, returnToNativeInPlace, switchAgentInPlace, takeOverNativeInPlace } from './agent-switch.js';
import { composerCommands } from './components/composer-submit.js';
import { getCaretTriggerInfo, matchDollarTrigger, matchMentionTrigger, parseMentionedMembers, resolveSwarmSlots, sortMembersTree } from './components/editor.js';
import { ProjectSettingsSection } from './components/project-settings.js';
import { ActiveSessionsSection, AgentProfileCard, AgentRoster, GlobalDefaultsSection, SkillSyncSection } from './components/settings.js';
import { StartupActivity } from './components/startup-activity.js';
import { AdapterQuotaDetails, AdapterQuotaSummary } from './components/quota.js';
import {
  formatCompactBucketLabel,
  formatQuotaResetCountdown,
  quotaTone,
  refreshAdapterQuota,
  refreshAllAdapterQuotas,
} from './quota-state.js';
import { AgentSlotPopover, SwarmComposerBar } from './components/swarm-composer.js';
import { RightPaneSwarm, directedEdges, memberSignals } from './components/swarm.js';
import { SwarmMemberFocusView } from './components/swarm-focus.js';
import { planFocusedSend } from './swarm-focus-routing.js';
import { SYSTEM_WRAPPER_LABELS, SystemWrapperCard, splitSystemWrappers, summarizeSystemWrapper } from './components/swarm-wrappers.js';
import { BackgroundProcessesStrip, MemberBriefCard, SwarmWakeDivider } from './components/swarm-context-cards.js';
import { SwarmWorkbench, buildSpawnPayload } from './components/swarm-workbench.js';
import { SwarmSection } from './components/swarm-section.js';
import { AttentionInbox } from './components/attention-inbox.js';
import { scopeInboxForSwarm } from './swarm-inbox-scope.js';
import { BoardPostCard, SwarmBoardTab, boardPostSummary } from './components/swarm-board-tab.js';
import { SwarmGraphTab } from './components/swarm-graph-tab.js';
import { SwarmObjectiveCard } from './components/swarm-objective-card.js';
import { SwarmMembersTab } from './components/swarm-members-tab.js';
import { SwarmMemberCard } from './components/swarm-member-card.js';
import { SwarmProposalCard } from './components/swarm-proposal-card.js';
import { SwarmRecoveredList, SwarmWorktreeHealthRows } from './components/swarm-recovered.js';
import { AgentSwitch, ModelConfigSwitch, PermissionSwitch, WorktreeToggle } from './components/switches.js';
import { ExecutionLog, PlanBlock, TranscriptView, getToolRow, groupTranscriptItems, groupTranscriptTurns } from './components/transcript.js';
import { renderMeshMenu } from './components/menu.js';
import { CheckField, formatAgo, glyph, pathLabel, shimmerText, tagLabel, ToggleSwitch } from './host-ui.js';
import { turnHasOutcome } from './projection/transcript.js';
import { ApprovalQueueRows, filterSessionApprovals, permissionKindLabel, summarizeApprovalTitle } from './components/approval-card.js';
import { PendingQuestionCard, pendingQuestionOf } from './components/question-card.js';
import { TOPO_OVERVIEW_SCALE, getSwarmTopology, topologyFitScale, topologyUsesOverview, topologyWrapColumns } from './components/topology.js';
import { extractCaps, pickableCaps, sortEfforts } from './config.js';
import { agentApproval, approvalClass, approvalConflict } from './permission-modes.js';
import {
  ContextLimitField,
  ModelConfigDefaults,
  VisibleModelsField,
  isContextWindowConfigId,
  parseContextLimitTokens,
  supportsContextLimit,
} from './components/agent-model-settings.js';
import { commandInsertText, ensureSkillCatalog, filterCommandsBySigil, matchCommandItems, skillComposerCommands, skillInvokeText, sortCommandItems } from './skill-catalog-state.js';
import { attachCursorToLatestUserMessage, sessionSupportsNativeFork, sessionSupportsNativeSteering, sliceMessagesBefore } from './session-rewind.js';
import { ProjectSkillCatalogSection, SkillBoardTab, classifySkillCategory, groupCatalogSkills } from './components/skill-board.js';
import { store } from './store.js';
import { trimTranscriptMessages } from './turn-tool-events.js';
import { buildHistoryFeed } from './swarm-history.js';
import { currentLang, dictionaries, hostDictionaries, normalizeLang, templateFor, tr } from './i18n/index.js';
import { AgentLogo, SendIcon, SendSpinnerIcon, StopIcon } from './marks.js';
import { MODE_LABELS, PERMISSION_POLICY_OPTIONS, STATUS_LABELS, STATUS_TONES } from './theme.js';
import { turnTimers } from './turn-timer.js';
import { getMarkdown, getThoughtBlock, parseMarkdownProgress } from './markdown.js';
import { streamReveal } from './stream-reveal.js';
import { applyAgentMesh } from './app.js';
import { hostCapabilities } from './runtime.js';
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
    hostCapabilities,
    i18n: { currentLang, dictionaries, hostDictionaries, normalizeLang, templateFor, tr },
    trimTranscriptMessages,
    buildHistoryFeed,
    commandInsertText,
    skillInvokeText,
    matchCommandItems,
    filterCommandsBySigil,
    skillComposerCommands,
    sortCommandItems,
    getCaretTriggerInfo,
    matchDollarTrigger,
    attachCursorToLatestUserMessage,
    sliceMessagesBefore,
    sessionSupportsNativeSteering,
    sessionSupportsNativeFork,
    interjectMessage,
    rewindConversationToMessage,
    forkConversation,
    apiJson,
    describeError,
    StatusPill,
    WorktreeActions,
    TranscriptView,
    ExecutionLog,
    PlanBlock,
    getToolRow,
    getThoughtBlock,
    renderMeshMenu,
    CheckField,
    ToggleSwitch,
    glyph,
    tagLabel,
    shimmerText,
    pathLabel,
    formatAgo,
    ApprovalQueueRows,
    PendingQuestionCard,
    pendingQuestionOf,
    filterSessionApprovals,
    permissionKindLabel,
    summarizeApprovalTitle,
    groupTranscriptItems,
    turnHasOutcome,
    groupTranscriptTurns,
    turnTimers,
    streamReveal,
    getMarkdown,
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
    scopeInboxForSwarm,
    buildSpawnPayload,
    SwarmStartForm,
    SwarmMemberCard,
    SwarmProposalCard,
    SwarmTopology: getSwarmTopology(),
    TOPO_OVERVIEW_SCALE,
    topologyFitScale,
    topologyUsesOverview,
    topologyWrapColumns,
    memberSignals,
    directedEdges,
    AgentSwitch,
    AgentLogo,
    SendIcon,
    StopIcon,
    SendSpinnerIcon,
    ComposerAgentSwitch,
    WorktreeToggle,
    ModelConfigSwitch,
    PermissionSwitch,
    AgentProfileCard,
    AgentRoster,
    AdapterQuotaSummary,
    AdapterQuotaDetails,
    formatCompactBucketLabel,
    formatQuotaResetCountdown,
    quotaTone,
    refreshAdapterQuota,
    refreshAllAdapterQuotas,
    MeshConversation,
    MeshComposer,
    HandoffCard,
    formatHandoffReceipt,
    handoffQuoteSummary,
    carryRowsAcrossSwitch,
    composerCommands,
    switchAgentInPlace,
    returnToNativeInPlace,
    takeOverNativeInPlace,
    RightPaneSwarm,
    SwarmMemberFocusView,
    MemberBriefCard,
    SwarmWakeDivider,
    BackgroundProcessesStrip,
    CONVERSATION_WIDTH_KEY,
    CONVERSATION_CONTENT_MIN,
    CONVERSATION_EDGE_BUDGET,
    ConversationWidthHandles,
    readWidthPreference,
    writeWidthPreference,
    resolveContentWidth,
    SystemWrapperCard,
    SYSTEM_WRAPPER_LABELS,
    splitSystemWrappers,
    summarizeSystemWrapper,
    SwarmGraphTab,
    SwarmBoardTab,
    BoardPostCard,
    boardPostSummary,
    SwarmObjectiveCard,
    SwarmMembersTab,
    SwarmRecoveredList,
    SwarmWorktreeHealthRows,
    SkillBoardTab,
    ProjectSkillCatalogSection,
    SkillSyncSection,
    classifySkillCategory,
    groupCatalogSkills,
    ensureSkillCatalog,
    RightPaneConversation,
    SwarmComposerBar,
    AgentSlotPopover,
    matchMentionTrigger,
    resolveSwarmSlots,
    parseMentionedMembers,
    sortMembersTree,
    planFocusedSend,
    extractCaps,
    pickableCaps,
    sortEfforts,
    agentApproval,
    approvalClass,
    approvalConflict,
    VisibleModelsField,
    ModelConfigDefaults,
    ContextLimitField,
    isContextWindowConfigId,
    parseContextLimitTokens,
    supportsContextLimit,
    MODE_LABELS,
    PERMISSION_POLICY_OPTIONS,
    setSessionPermissionPolicy,
    pruneDeadBindings,
    isDshSessionArchived,
    isDshSessionOpenable,
    openRightPane,
    searchProjectFiles,
    ActiveSessionsSection,
    GlobalDefaultsSection,
    ProjectSettingsSection,
    StartupActivity,
    ToastStack,
    ConnectionIndicator,
    AgentDiscoveryGuide,
    MAX_TOASTS,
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
